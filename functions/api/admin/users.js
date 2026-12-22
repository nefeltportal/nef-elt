import { isRequestAdmin, jsonResponse } from "../_auth.js";

export async function onRequestGet({ request, env }) {
  if (!(await isRequestAdmin(request, env))) {
    return jsonResponse({ ok: false, error: "Admin access required" }, 401);
  }
  try {
    const { results } = await env.DB.prepare(
      "SELECT id, email, name, grade, created_at, updated_at FROM users ORDER BY created_at DESC"
    ).all();
    return jsonResponse({ ok: true, users: results || [] }, 200);
  } catch {
    return jsonResponse({ ok: false, error: "Could not load users" }, 500);
  }
}
