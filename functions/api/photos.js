import { isRequestAdmin, jsonResponse } from "./_auth.js";

const MAX_PHOTOS = 12;
const MAX_IMAGE_DATA_LEN = 450000; // ~330 KB raw image limit to keep D1 fast and free

export async function onRequestGet({ env }) {
  if (!env.DB) return jsonResponse({ ok: false, error: "Database unavailable" }, 500);
  try {
    const { results } = await env.DB.prepare(
      "SELECT id, caption, event_date, image_data, created_at FROM event_photos ORDER BY created_at DESC LIMIT 12"
    ).all();
    return jsonResponse({ ok: true, photos: results || [] }, 200);
  } catch {
    return jsonResponse({ ok: false, error: "Could not load photos" }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return jsonResponse({ ok: false, error: "Database unavailable" }, 500);
  if (!(await isRequestAdmin(request, env))) {
    return jsonResponse({ ok: false, error: "Admin access required" }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const caption = String(body?.caption || "").trim();
  const eventDate = String(body?.event_date || body?.eventDate || "").trim().slice(0, 40);
  const imageData = String(body?.image_data || body?.imageData || "").trim();

  if (!caption || caption.length > 140) {
    return jsonResponse({ ok: false, error: "Please enter a short caption (1–140 characters)." }, 400);
  }

  const isDataUrl = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(imageData);
  const isHttpsUrl = /^https:\/\/.+/i.test(imageData);

  if (!isDataUrl && !isHttpsUrl) {
    return jsonResponse({ ok: false, error: "Please provide a valid image file (JPG/PNG/WebP) or https:// URL." }, 400);
  }
  if (isDataUrl && imageData.length > MAX_IMAGE_DATA_LEN) {
    return jsonResponse({ ok: false, error: "Image is too large after compression. Please pick a smaller photo." }, 400);
  }

  try {
    const countRow = await env.DB.prepare("SELECT COUNT(*) AS cnt FROM event_photos").first();
    if (Number(countRow?.cnt || 0) >= MAX_PHOTOS) {
      return jsonResponse(
        { ok: false, error: `Maximum ${MAX_PHOTOS} event photos allowed. Please delete an older photo first.` },
        400
      );
    }

    const now = Date.now();
    const res = await env.DB.prepare(
      "INSERT INTO event_photos (caption, event_date, image_data, created_at) VALUES (?, ?, ?, ?)"
    )
      .bind(caption, eventDate, imageData, now)
      .run();

    const photo = {
      id: res.meta?.last_row_id,
      caption,
      event_date: eventDate,
      image_data: imageData,
      created_at: now,
    };
    return jsonResponse({ ok: true, photo }, 201);
  } catch {
    return jsonResponse({ ok: false, error: "Could not save event photo." }, 500);
  }
}

export async function onRequestDelete({ request, env }) {
  if (!env.DB) return jsonResponse({ ok: false, error: "Database unavailable" }, 500);
  if (!(await isRequestAdmin(request, env))) {
    return jsonResponse({ ok: false, error: "Admin access required" }, 401);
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
  if (!id) return jsonResponse({ ok: false, error: "Missing valid photo id." }, 400);

  try {
    await env.DB.prepare("DELETE FROM event_photos WHERE id = ?").bind(id).run();
    return jsonResponse({ ok: true, id }, 200);
  } catch {
    return jsonResponse({ ok: false, error: "Could not delete photo." }, 500);
  }
}
