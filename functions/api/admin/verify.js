import { isRequestAdmin, jsonResponse } from "../_auth.js";

export async function onRequestGet({ request, env }) {
  const ok = await isRequestAdmin(request, env);
  if (!ok) {
    return jsonResponse({ ok: false }, 401);
  }
  return jsonResponse({ ok: true }, 200);
}
