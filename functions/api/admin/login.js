import { jsonResponse, signAdminToken, timingSafeEqual } from "../_auth.js";

export async function onRequestPost({ request, env }) {
  if (!env.ADMIN_PASSWORD) {
    return jsonResponse({ ok: false, error: "Admin password is not configured" }, 500);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const submitted = String(body?.password ?? "").trim();
  const expected = String(env.ADMIN_PASSWORD).trim();
  const valid = await timingSafeEqual(submitted, expected);

  if (!valid) {
    return jsonResponse({ ok: false, error: "Incorrect admin password" }, 401);
  }

  const token = await signAdminToken(env.ADMIN_SECRET || env.ADMIN_PASSWORD);
  return jsonResponse({ ok: true, token }, 200);
}
