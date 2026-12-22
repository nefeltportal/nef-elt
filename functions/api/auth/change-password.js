import { getRequestAuth, hashPassword, jsonResponse, randomSalt, verifyPassword } from "../_auth.js";

export async function onRequestPost({ request, env }) {
  if (!env.DB) return jsonResponse({ ok: false, error: "Database unavailable" }, 500);

  const auth = await getRequestAuth(request, env);
  if (auth.role !== "student" || !auth.user?.id) {
    return jsonResponse({ ok: false, error: "Please sign in first." }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const currentPassword = String(body?.currentPassword || "");
  const newPassword = String(body?.newPassword || "");

  if (!currentPassword) {
    return jsonResponse({ ok: false, error: "Please enter your current password." }, 400);
  }
  if (newPassword.length < 6) {
    return jsonResponse({ ok: false, error: "New password must be at least 6 characters long." }, 400);
  }

  try {
    const user = await env.DB.prepare(
      "SELECT id, password_hash, password_salt FROM users WHERE id = ?"
    )
      .bind(auth.user.id)
      .first();

    if (!user) {
      return jsonResponse({ ok: false, error: "Account not found." }, 404);
    }

    const valid = await verifyPassword(currentPassword, user.password_salt, user.password_hash);
    if (!valid) {
      return jsonResponse({ ok: false, error: "Current password is incorrect." }, 401);
    }

    const salt = randomSalt(16);
    const passwordHash = await hashPassword(newPassword, salt);

    await env.DB.prepare(
      "UPDATE users SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?"
    )
      .bind(passwordHash, salt, Date.now(), auth.user.id)
      .run();

    return jsonResponse({ ok: true, message: "Password updated successfully!" }, 200);
  } catch {
    return jsonResponse({ ok: false, error: "Could not update password. Please try again." }, 500);
  }
}
