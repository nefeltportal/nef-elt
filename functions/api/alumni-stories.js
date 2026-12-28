import { expandAlumniYear, getRequestAuth, getStudentTokenUser, isAlumniGrade, jsonResponse } from "./_auth.js";

const VALID_CATEGORIES = [
  "Classroom & Teaching",
  "Projects & Materials",
  "Career & Exams",
  "Abroad & MA/PhD",
  "Advice & Motivation",
];
const VALID_REACTIONS = ["clap", "heart", "grad"];
const MAX_UPLOADED_PHOTOS_PER_ALUMNI = 3;
const MAX_GLOBAL_UPLOADED_PHOTOS = 120;
const MAX_TOTAL_STORIES = 250;
const MAX_SINGLE_IMAGE_DATA_LEN = 300000; // ~220 KB raw image after client compression
const MAX_TITLE_LEN = 140;
const MAX_STORY_LEN = 3000;
const MAX_LINK_LEN = 500;

async function ensureAlumniStoriesTable(db) {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS alumni_stories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        author_user_id INTEGER NOT NULL,
        author_name TEXT NOT NULL,
        author_grade TEXT NOT NULL DEFAULT 'Alumni',
        category TEXT NOT NULL DEFAULT 'Classroom & Teaching',
        title TEXT NOT NULL,
        story_text TEXT NOT NULL,
        images_json TEXT NOT NULL DEFAULT '[]',
        external_link TEXT NOT NULL DEFAULT '',
        reactions_json TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`
    )
    .run();
}

function safeParseJson(str, fallback) {
  try {
    const parsed = JSON.parse(String(str || ""));
    return parsed !== null && typeof parsed === "object" ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function sanitizeExternalLink(raw) {
  let s = String(raw || "").trim().slice(0, MAX_LINK_LEN);
  if (!s) return { ok: true, value: "" };
  if (/^www\./i.test(s)) s = `https://${s}`;
  if (!/^https?:\/\/[^\s]+$/i.test(s)) {
    return { ok: false, error: "External link must start with https:// or http://." };
  }
  return { ok: true, value: s };
}

function validateImagesArray(rawImages) {
  if (rawImages === undefined || rawImages === null) {
    return { ok: true, images: [] };
  }
  if (!Array.isArray(rawImages)) {
    return { ok: false, error: "Images must be a list." };
  }
  if (rawImages.length > MAX_UPLOADED_PHOTOS_PER_ALUMNI) {
    return {
      ok: false,
      error: `You can attach up to ${MAX_UPLOADED_PHOTOS_PER_ALUMNI} compressed photos. Use Google Drive or YouTube links for extra media!`,
    };
  }
  const clean = [];
  for (const item of rawImages) {
    const s = String(item || "").trim();
    if (!s) continue;
    if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s)) {
      return { ok: false, error: "Only JPG, PNG, or WebP images are supported." };
    }
    if (s.length > MAX_SINGLE_IMAGE_DATA_LEN) {
      return {
        ok: false,
        error: "One of the photos is still too large after compression. Please pick a smaller image or use a Google Drive link.",
      };
    }
    clean.push(s);
  }
  return { ok: true, images: clean };
}

function normalizeReactions(rawObj) {
  const out = {};
  if (!rawObj || typeof rawObj !== "object" || Array.isArray(rawObj)) return out;
  for (const key of VALID_REACTIONS) {
    if (Array.isArray(rawObj[key])) {
      const cleaned = Array.from(
        new Set(rawObj[key].map((v) => String(v || "").trim()).filter(Boolean))
      );
      if (cleaned.length > 0) out[key] = cleaned;
    }
  }
  return out;
}

function countUploadedPhotos(rows, excludeStoryId = null, onlyUserId = null) {
  let count = 0;
  for (const row of rows || []) {
    if (!row) continue;
    if (excludeStoryId != null && Number(row.id) === Number(excludeStoryId)) continue;
    if (onlyUserId != null && Number(row.author_user_id) !== Number(onlyUserId)) continue;
    const imgs = safeParseJson(row.images_json, []);
    if (Array.isArray(imgs)) count += imgs.length;
  }
  return count;
}

function formatStoryRow(row) {
  const images = safeParseJson(row.images_json, []);
  const reactions = normalizeReactions(safeParseJson(row.reactions_json, {}));
  return {
    id: row.id,
    author_user_id: row.author_user_id,
    author_name: row.author_name,
    author_grade: row.author_grade,
    category: row.category,
    title: row.title,
    story_text: row.story_text,
    images: Array.isArray(images) ? images : [],
    external_link: row.external_link || "",
    reactions,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function emptyStats() {
  return {
    total: 0,
    uploadedImages: 0,
    myUploadedImages: 0,
    byAuthor: {},
    maxPerAlumni: MAX_UPLOADED_PHOTOS_PER_ALUMNI,
    maxUploadedImages: MAX_GLOBAL_UPLOADED_PHOTOS,
    maxTotal: MAX_TOTAL_STORIES,
  };
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return jsonResponse({ ok: false, error: "Database unavailable" }, 500);
  try {
    let limit = 10;
    let offset = 0;
    let categoryFilter = "";
    let authorIdFilter = 0;
    let searchQ = "";
    try {
      const url = new URL(request.url);
      const rawLimit = Number(url.searchParams.get("limit"));
      if (Number.isInteger(rawLimit) && rawLimit > 0) limit = Math.min(rawLimit, 50);
      const rawOffset = Number(url.searchParams.get("offset"));
      if (Number.isInteger(rawOffset) && rawOffset >= 0) offset = rawOffset;
      const rawCat = String(url.searchParams.get("category") || "").trim();
      if (VALID_CATEGORIES.includes(rawCat)) categoryFilter = rawCat;
      const rawAuthorId = Number(url.searchParams.get("authorId"));
      if (Number.isInteger(rawAuthorId) && rawAuthorId > 0) authorIdFilter = rawAuthorId;
      searchQ = String(url.searchParams.get("q") || "").trim().toLowerCase().slice(0, 100);
    } catch {
      // ignore malformed URL params
    }

    await ensureAlumniStoriesTable(env.DB);
    const auth = await getRequestAuth(request, env);

    if (auth.role === "visitor") {
      return jsonResponse(
        {
          ok: true,
          access: "visitor",
          stories: [],
          pagination: { offset: 0, limit, returned: 0, filteredTotal: 0, hasMore: false },
          stats: emptyStats(),
        },
        200
      );
    }

    const { results } = await env.DB.prepare(
      "SELECT id, author_user_id, author_name, author_grade, category, title, story_text, images_json, external_link, reactions_json, created_at, updated_at " +
        "FROM alumni_stories ORDER BY created_at DESC LIMIT 250"
    ).all();
    const rows = results || [];
    const uploadedImages = countUploadedPhotos(rows);
    const studentUser = auth.role === "student" ? auth.user : await getStudentTokenUser(request, env);
    const myUploadedImages = studentUser ? countUploadedPhotos(rows, null, studentUser.id) : 0;

    const byAuthor = {};
    for (const row of rows) {
      const uid = String(row.author_user_id);
      if (!byAuthor[uid]) byAuthor[uid] = { stories: 0, photos: 0 };
      byAuthor[uid].stories += 1;
      const imgs = safeParseJson(row.images_json, []);
      if (Array.isArray(imgs)) byAuthor[uid].photos += imgs.length;
    }

    const filteredRows = rows.filter((row) => {
      if (categoryFilter && row.category !== categoryFilter) return false;
      if (authorIdFilter && Number(row.author_user_id) !== authorIdFilter) return false;
      if (!searchQ) return true;
      const fullYear = expandAlumniYear(row.author_grade);
      const hay = `${row.title || ""} ${row.story_text || ""} ${row.author_name || ""} ${row.author_grade || ""} ${fullYear} ${row.category || ""}`.toLowerCase();
      return hay.includes(searchQ);
    });
    const pageRows = filteredRows.slice(offset, offset + limit);

    return jsonResponse(
      {
        ok: true,
        access: auth.role,
        stories: pageRows.map(formatStoryRow),
        pagination: {
          offset,
          limit,
          returned: pageRows.length,
          filteredTotal: filteredRows.length,
          hasMore: offset + pageRows.length < filteredRows.length,
        },
        stats: {
          total: rows.length,
          uploadedImages,
          myUploadedImages,
          byAuthor,
          maxPerAlumni: MAX_UPLOADED_PHOTOS_PER_ALUMNI,
          maxUploadedImages: MAX_GLOBAL_UPLOADED_PHOTOS,
          maxTotal: MAX_TOTAL_STORIES,
        },
      },
      200
    );
  } catch {
    return jsonResponse({ ok: false, error: "Could not load alumni career stories." }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return jsonResponse({ ok: false, error: "Database unavailable" }, 500);

  const studentUser = await getStudentTokenUser(request, env);
  if (!studentUser || !isAlumniGrade(studentUser.grade)) {
    return jsonResponse(
      { ok: false, error: "Only NEF ELT Alumni accounts can publish Career & Work Stories." },
      403
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const category = VALID_CATEGORIES.includes(String(body?.category || "").trim())
    ? String(body.category).trim()
    : VALID_CATEGORIES[0];
  const title = String(body?.title || "").trim().slice(0, MAX_TITLE_LEN);
  const storyText = String(body?.story_text ?? body?.storyText ?? "").trim().slice(0, MAX_STORY_LEN);
  const linkCheck = sanitizeExternalLink(body?.external_link ?? body?.externalLink ?? "");
  const imgCheck = validateImagesArray(body?.images);

  if (title.length < 2) {
    return jsonResponse({ ok: false, error: `Please enter a title (2–${MAX_TITLE_LEN} characters).` }, 400);
  }
  if (storyText.length < 15) {
    return jsonResponse({ ok: false, error: "Please share at least 15 characters about your work or experience." }, 400);
  }
  if (!linkCheck.ok) {
    return jsonResponse({ ok: false, error: linkCheck.error }, 400);
  }
  if (!imgCheck.ok) {
    return jsonResponse({ ok: false, error: imgCheck.error }, 400);
  }

  try {
    await ensureAlumniStoriesTable(env.DB);
    const { results } = await env.DB.prepare(
      "SELECT id, author_user_id, images_json FROM alumni_stories"
    ).all();
    const rows = results || [];

    if (rows.length >= MAX_TOTAL_STORIES) {
      return jsonResponse(
        { ok: false, error: `Maximum ${MAX_TOTAL_STORIES} stories reached. Please ask Admin to remove older items.` },
        400
      );
    }

    if (imgCheck.images.length > 0) {
      const myCurrentPhotos = countUploadedPhotos(rows, null, studentUser.id);
      if (myCurrentPhotos + imgCheck.images.length > MAX_UPLOADED_PHOTOS_PER_ALUMNI) {
        return jsonResponse(
          {
            ok: false,
            error: `Each graduate can upload up to ${MAX_UPLOADED_PHOTOS_PER_ALUMNI} photos in total (you have ${myCurrentPhotos}/${MAX_UPLOADED_PHOTOS_PER_ALUMNI} used). You can still add unlimited Google Drive, YouTube, or portfolio links!`,
          },
          400
        );
      }

      const globalCurrentPhotos = countUploadedPhotos(rows);
      if (globalCurrentPhotos + imgCheck.images.length > MAX_GLOBAL_UPLOADED_PHOTOS) {
        return jsonResponse(
          {
            ok: false,
            error: `Shared free-tier photo archive (${MAX_GLOBAL_UPLOADED_PHOTOS}/${MAX_GLOBAL_UPLOADED_PHOTOS}) is full. Please attach a Google Drive, YouTube, or portfolio link instead!`,
          },
          400
        );
      }
    }

    const now = Date.now();
    const res = await env.DB.prepare(
      "INSERT INTO alumni_stories (author_user_id, author_name, author_grade, category, title, story_text, images_json, external_link, reactions_json, created_at, updated_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?)"
    )
      .bind(
        studentUser.id,
        studentUser.name,
        studentUser.grade,
        category,
        title,
        storyText,
        JSON.stringify(imgCheck.images),
        linkCheck.value,
        now,
        now
      )
      .run();

    const story = formatStoryRow({
      id: res.meta?.last_row_id,
      author_user_id: studentUser.id,
      author_name: studentUser.name,
      author_grade: studentUser.grade,
      category,
      title,
      story_text: storyText,
      images_json: JSON.stringify(imgCheck.images),
      external_link: linkCheck.value,
      reactions_json: "{}",
      created_at: now,
      updated_at: now,
    });

    return jsonResponse({ ok: true, story }, 201);
  } catch {
    return jsonResponse({ ok: false, error: "Could not publish story. Please try again." }, 500);
  }
}

export async function onRequestPut({ request, env }) {
  if (!env.DB) return jsonResponse({ ok: false, error: "Database unavailable" }, 500);

  const auth = await getRequestAuth(request, env);
  if (auth.role !== "student" && auth.role !== "admin") {
    return jsonResponse({ ok: false, error: "Member sign-in required." }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const storyId = Number(body?.id || 0);
  if (!Number.isInteger(storyId) || storyId <= 0) {
    return jsonResponse({ ok: false, error: "Missing valid story id." }, 400);
  }

  try {
    await ensureAlumniStoriesTable(env.DB);

    // Branch 1: Toggle emoji reaction (any signed-in member or admin)
    if (body?.action === "react") {
      const reaction = String(body?.reaction || "").trim();
      if (!VALID_REACTIONS.includes(reaction)) {
        return jsonResponse({ ok: false, error: "Invalid reaction type." }, 400);
      }

      const row = await env.DB.prepare(
        "SELECT id, reactions_json FROM alumni_stories WHERE id = ?"
      )
        .bind(storyId)
        .first();
      if (!row) return jsonResponse({ ok: false, error: "Story not found." }, 404);

      const reactions = normalizeReactions(safeParseJson(row.reactions_json, {}));
      const actorKey = auth.role === "admin" ? "admin" : String(auth.user.id);
      const list = Array.isArray(reactions[reaction]) ? [...reactions[reaction]] : [];
      const idx = list.indexOf(actorKey);
      if (idx > -1) list.splice(idx, 1);
      else list.push(actorKey);
      if (list.length > 0) reactions[reaction] = list;
      else delete reactions[reaction];

      await env.DB.prepare("UPDATE alumni_stories SET reactions_json = ? WHERE id = ?")
        .bind(JSON.stringify(reactions), storyId)
        .run();

      return jsonResponse({ ok: true, id: storyId, reactions }, 200);
    }

    // Branch 2: Edit own story (Author Alumni ONLY)
    const studentUser = auth.role === "student" ? auth.user : await getStudentTokenUser(request, env);
    if (!studentUser || !isAlumniGrade(studentUser.grade)) {
      return jsonResponse({ ok: false, error: "Only the Alumni author can edit this story." }, 403);
    }

    const existing = await env.DB.prepare("SELECT * FROM alumni_stories WHERE id = ?")
      .bind(storyId)
      .first();
    if (!existing) return jsonResponse({ ok: false, error: "Story not found." }, 404);
    if (Number(existing.author_user_id) !== Number(studentUser.id)) {
      return jsonResponse({ ok: false, error: "You can only edit your own story." }, 403);
    }

    const category = VALID_CATEGORIES.includes(String(body?.category || "").trim())
      ? String(body.category).trim()
      : existing.category;
    const title = String(body?.title ?? existing.title).trim().slice(0, MAX_TITLE_LEN);
    const storyText = String(body?.story_text ?? body?.storyText ?? existing.story_text)
      .trim()
      .slice(0, MAX_STORY_LEN);
    const linkCheck = sanitizeExternalLink(
      body?.external_link !== undefined || body?.externalLink !== undefined
        ? body?.external_link ?? body?.externalLink
        : existing.external_link
    );
    const imgCheck =
      body?.images !== undefined
        ? validateImagesArray(body.images)
        : { ok: true, images: safeParseJson(existing.images_json, []) };

    if (title.length < 2) {
      return jsonResponse({ ok: false, error: `Please enter a title (2–${MAX_TITLE_LEN} characters).` }, 400);
    }
    if (storyText.length < 15) {
      return jsonResponse({ ok: false, error: "Please share at least 15 characters about your work or experience." }, 400);
    }
    if (!linkCheck.ok) {
      return jsonResponse({ ok: false, error: linkCheck.error }, 400);
    }
    if (!imgCheck.ok) {
      return jsonResponse({ ok: false, error: imgCheck.error }, 400);
    }

    if (imgCheck.images.length > 0) {
      const { results } = await env.DB.prepare(
        "SELECT id, author_user_id, images_json FROM alumni_stories"
      ).all();
      const rows = results || [];

      const myOtherPhotos = countUploadedPhotos(rows, storyId, studentUser.id);
      if (myOtherPhotos + imgCheck.images.length > MAX_UPLOADED_PHOTOS_PER_ALUMNI) {
        return jsonResponse(
          {
            ok: false,
            error: `Each graduate can upload up to ${MAX_UPLOADED_PHOTOS_PER_ALUMNI} photos in total (${myOtherPhotos}/${MAX_UPLOADED_PHOTOS_PER_ALUMNI} used in your other stories). Use Google Drive or YouTube links for extra media!`,
          },
          400
        );
      }

      const globalOtherPhotos = countUploadedPhotos(rows, storyId);
      if (globalOtherPhotos + imgCheck.images.length > MAX_GLOBAL_UPLOADED_PHOTOS) {
        return jsonResponse(
          {
            ok: false,
            error: `Shared free-tier photo archive (${MAX_GLOBAL_UPLOADED_PHOTOS}/${MAX_GLOBAL_UPLOADED_PHOTOS}) is full. Please attach a Google Drive, YouTube, or portfolio link instead!`,
          },
          400
        );
      }
    }

    const now = Date.now();
    await env.DB.prepare(
      "UPDATE alumni_stories SET category = ?, title = ?, story_text = ?, images_json = ?, external_link = ?, updated_at = ? WHERE id = ?"
    )
      .bind(
        category,
        title,
        storyText,
        JSON.stringify(imgCheck.images),
        linkCheck.value,
        now,
        storyId
      )
      .run();

    const updated = formatStoryRow({
      ...existing,
      category,
      title,
      story_text: storyText,
      images_json: JSON.stringify(imgCheck.images),
      external_link: linkCheck.value,
      updated_at: now,
    });

    return jsonResponse({ ok: true, story: updated }, 200);
  } catch {
    return jsonResponse({ ok: false, error: "Could not update story." }, 500);
  }
}

export async function onRequestDelete({ request, env }) {
  if (!env.DB) return jsonResponse({ ok: false, error: "Database unavailable" }, 500);

  const auth = await getRequestAuth(request, env);
  if (auth.role !== "admin" && auth.role !== "student") {
    return jsonResponse({ ok: false, error: "Authentication required." }, 401);
  }

  let storyId = 0;
  try {
    const url = new URL(request.url);
    storyId = Number(url.searchParams.get("id") || 0);
  } catch {
    // ignore
  }
  if (!storyId) {
    try {
      const body = await request.json();
      storyId = Number(body?.id || 0);
    } catch {
      // ignore
    }
  }
  if (!Number.isInteger(storyId) || storyId <= 0) {
    return jsonResponse({ ok: false, error: "Missing valid story id." }, 400);
  }

  try {
    await ensureAlumniStoriesTable(env.DB);
    const existing = await env.DB.prepare(
      "SELECT id, author_user_id FROM alumni_stories WHERE id = ?"
    )
      .bind(storyId)
      .first();
    if (!existing) return jsonResponse({ ok: false, error: "Story not found." }, 404);

    if (auth.role !== "admin" && Number(existing.author_user_id) !== Number(auth.user.id)) {
      return jsonResponse({ ok: false, error: "Not allowed to delete this story." }, 403);
    }

    await env.DB.prepare("DELETE FROM alumni_stories WHERE id = ?").bind(storyId).run();
    return jsonResponse({ ok: true, id: storyId }, 200);
  } catch {
    return jsonResponse({ ok: false, error: "Could not delete story." }, 500);
  }
}
