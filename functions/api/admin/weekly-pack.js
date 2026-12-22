import { getTurkeyDateInfo, isRequestAdmin, jsonResponse } from "../_auth.js";

export async function onRequestGet({ request, env }) {
  if (!(await isRequestAdmin(request, env))) {
    return jsonResponse({ ok: false, error: "Admin access required" }, 401);
  }
  try {
    const { results } = await env.DB.prepare(
      "SELECT track, pack_index, title, json_array_length(questions_json) AS count, updated_at " +
        "FROM weekly_packs ORDER BY track, pack_index"
    ).all();
    return jsonResponse({ ok: true, packs: results || [], dateInfo: getTurkeyDateInfo() }, 200);
  } catch {
    return jsonResponse({ ok: false, error: "Could not load weekly packs" }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  if (!(await isRequestAdmin(request, env))) {
    return jsonResponse({ ok: false, error: "Admin access required" }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const track = body?.track === "skills" ? "skills" : body?.track === "vocab" ? "vocab" : "";
  const packIndex = Number(body?.packIndex);
  const title = String(body?.title || `Week Pack ${packIndex + 1}`).trim();
  const questions = body?.questions;

  if (!track || !Number.isInteger(packIndex) || packIndex < 0 || !Array.isArray(questions) || questions.length < 1) {
    return jsonResponse({ ok: false, error: "Provide valid track, packIndex, and questions array." }, 400);
  }

  try {
    const now = Date.now();
    await env.DB.prepare(
      "INSERT INTO weekly_packs (track, pack_index, title, questions_json, updated_at) VALUES (?, ?, ?, ?, ?) " +
        "ON CONFLICT(track, pack_index) DO UPDATE SET title=excluded.title, questions_json=excluded.questions_json, updated_at=excluded.updated_at"
    )
      .bind(track, packIndex, title, JSON.stringify(questions), now)
      .run();

    return jsonResponse({ ok: true, track, packIndex, title, count: questions.length }, 200);
  } catch {
    return jsonResponse({ ok: false, error: "Could not save weekly pack" }, 500);
  }
}
