import { getRequestAuth, jsonResponse } from "./_auth.js";

const VALID_CATEGORIES = ["faculty_projects", "posters", "memories"];
const MAX_INLINE_IMAGE_ITEMS = 40;
const MAX_TOTAL_MEMORIES = 200;
const MAX_IMAGE_DATA_LEN = 360000; // ~265 KB raw image after client compression

async function ensureMemoriesTable(db) {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS department_memories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        category TEXT NOT NULL DEFAULT 'memories',
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        event_date TEXT NOT NULL DEFAULT '',
        people TEXT NOT NULL DEFAULT '',
        image_data TEXT NOT NULL DEFAULT '',
        external_link TEXT NOT NULL DEFAULT '',
        author_name TEXT NOT NULL DEFAULT '',
        author_user_id INTEGER,
        author_grade TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending',
        created_at INTEGER NOT NULL
      )`
    )
    .run();
}

function sanitizeHttpsUrl(raw, maxLen = 500) {
  const s = String(raw || "").trim().slice(0, maxLen);
  return /^https:\/\/[^\s]+$/i.test(s) ? s : "";
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return jsonResponse({ ok: false, error: "Database unavailable" }, 500);
  try {
    await ensureMemoriesTable(env.DB);
    const auth = await getRequestAuth(request, env);

    if (auth.role === "visitor") {
      return jsonResponse({ ok: true, access: "visitor", memories: [], pendingCount: 0 }, 200);
    }

    if (auth.role === "student") {
      const { results } = await env.DB.prepare(
        "SELECT id, category, title, description, event_date, people, image_data, external_link, author_name, author_user_id, author_grade, status, created_at " +
          "FROM department_memories WHERE status = 'approved' OR author_user_id = ? ORDER BY created_at DESC LIMIT 200"
      )
        .bind(auth.user.id)
        .all();
      const rows = results || [];
      return jsonResponse({ ok: true, access: "student", memories: rows, pendingCount: 0 }, 200);
    }

    // Admin sees all (approved + pending)
    const { results } = await env.DB.prepare(
      "SELECT id, category, title, description, event_date, people, image_data, external_link, author_name, author_user_id, author_grade, status, created_at " +
        "FROM department_memories ORDER BY created_at DESC LIMIT 200"
    ).all();
    const rows = results || [];
    const pendingCount = rows.filter((r) => r && r.status === "pending").length;
    return jsonResponse({ ok: true, access: "admin", memories: rows, pendingCount }, 200);
  } catch {
    return jsonResponse({ ok: false, error: "Could not load projects & memories." }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return jsonResponse({ ok: false, error: "Database unavailable" }, 500);

  const auth = await getRequestAuth(request, env);
  if (auth.role !== "admin" && auth.role !== "student") {
    return jsonResponse({ ok: false, error: "Member sign-in required." }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const category = VALID_CATEGORIES.includes(String(body?.category || "").trim())
    ? String(body.category).trim()
    : "memories";
  const title = String(body?.title || "").trim().slice(0, 120);
  const description = String(body?.description || "").trim().slice(0, 600);
  const eventDate = String(body?.event_date || body?.eventDate || "").trim().slice(0, 40);
  const people = String(body?.people || "").trim().slice(0, 120);
  const rawImage = String(body?.image_data || body?.imageData || "").trim();
  const externalLink = sanitizeHttpsUrl(body?.external_link || body?.externalLink || "", 500);

  if (title.length < 2) {
    return jsonResponse({ ok: false, error: "Please enter a title (2–120 characters)." }, 400);
  }

  let imageData = "";
  let isInlineDataUrl = false;
  if (rawImage) {
    if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(rawImage)) {
      if (rawImage.length > MAX_IMAGE_DATA_LEN) {
        return jsonResponse(
          { ok: false, error: "Image is too large after compression. Please pick a smaller image or use a Google Drive link." },
          400
        );
      }
      imageData = rawImage;
      isInlineDataUrl = true;
    } else if (/^https:\/\/[^\s]+$/i.test(rawImage) && rawImage.length <= 500) {
      imageData = rawImage;
    } else {
      return jsonResponse(
        { ok: false, error: "Please provide a valid JPG/PNG/WebP image file or https:// image/Drive URL." },
        400
      );
    }
  }

  if (!imageData && description.length < 10) {
    return jsonResponse(
      { ok: false, error: "Please add a photo/poster OR write a short description (at least 10 characters)." },
      400
    );
  }

  try {
    await ensureMemoriesTable(env.DB);

    const totalRow = await env.DB.prepare("SELECT COUNT(*) AS cnt FROM department_memories").first();
    if (Number(totalRow?.cnt || 0) >= MAX_TOTAL_MEMORIES) {
      return jsonResponse(
        { ok: false, error: `Maximum ${MAX_TOTAL_MEMORIES} entries reached. Admin must remove an older item first.` },
        400
      );
    }

    if (isInlineDataUrl) {
      const imgRow = await env.DB.prepare(
        "SELECT COUNT(*) AS cnt FROM department_memories WHERE image_data LIKE 'data:image/%'"
      ).first();
      if (Number(imgRow?.cnt || 0) >= MAX_INLINE_IMAGE_ITEMS) {
        return jsonResponse(
          {
            ok: false,
            error: `Free-tier uploaded image limit (${MAX_INLINE_IMAGE_ITEMS}) reached. Please share a Google Drive / https:// link instead.`,
          },
          400
        );
      }
    }

    const status = auth.role === "admin" ? "approved" : "pending";
    const authorName = auth.role === "admin" ? "NEF ELT Admin" : auth.user.name;
    const authorUserId = auth.role === "admin" ? null : auth.user.id;
    const authorGrade = auth.role === "admin" ? "Department" : auth.user.grade;
    const now = Date.now();

    const res = await env.DB.prepare(
      "INSERT INTO department_memories (category, title, description, event_date, people, image_data, external_link, author_name, author_user_id, author_grade, status, created_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )
      .bind(
        category,
        title,
        description,
        eventDate,
        people,
        imageData,
        externalLink,
        authorName,
        authorUserId,
        authorGrade,
        status,
        now
      )
      .run();

    const memory = {
      id: res.meta?.last_row_id,
      category,
      title,
      description,
      event_date: eventDate,
      people,
      image_data: imageData,
      external_link: externalLink,
      author_name: authorName,
      author_user_id: authorUserId,
      author_grade: authorGrade,
      status,
      created_at: now,
    };

    return jsonResponse({ ok: true, memory }, 201);
  } catch {
    return jsonResponse({ ok: false, error: "Could not save project/memory entry." }, 500);
  }
}

export async function onRequestPatch({ request, env }) {
  if (!env.DB) return jsonResponse({ ok: false, error: "Database unavailable" }, 500);
  if (!(await isAdminOnly(request, env))) {
    return jsonResponse({ ok: false, error: "Admin access required" }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const id = Number(body?.id);
  const action = String(body?.action || "").trim();
  if (!id || action !== "approve") {
    return jsonResponse({ ok: false, error: "Provide valid id and action ('approve')." }, 400);
  }

  try {
    await ensureMemoriesTable(env.DB);
    await env.DB.prepare("UPDATE department_memories SET status = 'approved' WHERE id = ?")
      .bind(id)
      .run();
    return jsonResponse({ ok: true, id, status: "approved" }, 200);
  } catch {
    return jsonResponse({ ok: false, error: "Could not approve item." }, 500);
  }
}

export async function onRequestDelete({ request, env }) {
  if (!env.DB) return jsonResponse({ ok: false, error: "Database unavailable" }, 500);
  const auth = await getRequestAuth(request, env);
  if (auth.role !== "admin" && auth.role !== "student") {
    return jsonResponse({ ok: false, error: "Sign-in required" }, 401);
  }

  const url = new URL(request.url);
  let id = Number(url.searchParams.get("id"));
  if (!id) {
    try {
      const body = await request.json();
      id = Number(body?.id);
    } catch {
      id = 0;
    }
  }
  if (!id) return jsonResponse({ ok: false, error: "Missing valid item id." }, 400);

  try {
    await ensureMemoriesTable(env.DB);
    if (auth.role === "admin") {
      await env.DB.prepare("DELETE FROM department_memories WHERE id = ?").bind(id).run();
      return jsonResponse({ ok: true, id }, 200);
    }

    const row = await env.DB.prepare(
      "SELECT id, author_user_id FROM department_memories WHERE id = ?"
    )
      .bind(id)
      .first();
    if (!row) return jsonResponse({ ok: false, error: "Item not found." }, 404);
    if (Number(row.author_user_id) !== Number(auth.user.id)) {
      return jsonResponse({ ok: false, error: "You can only delete your own submissions." }, 403);
    }
    await env.DB.prepare("DELETE FROM department_memories WHERE id = ?").bind(id).run();
    return jsonResponse({ ok: true, id }, 200);
  } catch {
    return jsonResponse({ ok: false, error: "Could not delete item." }, 500);
  }
}

async function isAdminOnly(request, env) {
  const auth = await getRequestAuth(request, env);
  return auth.role === "admin";
}
