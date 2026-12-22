import { getRequestAuth, jsonResponse } from "../_auth.js";

export async function onRequestGet({ request, env }) {
  const auth = await getRequestAuth(request, env);
  if (auth.role !== "student" || !auth.user) {
    return jsonResponse({ ok: false }, 401);
  }
  try {
    const row = await env.DB.prepare("SELECT id, email, name, grade FROM users WHERE id = ?")
      .bind(auth.user.id)
      .first();
    if (!row) return jsonResponse({ ok: false }, 401);
    return jsonResponse({ ok: true, user: row }, 200);
  } catch {
    return jsonResponse({ ok: false }, 500);
  }
}
