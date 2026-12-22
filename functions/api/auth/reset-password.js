import { hashPassword, isValidEmail, jsonResponse, randomSalt, sha256Hex } from "../_auth.js";

export async function onRequestPost({ request, env }) {
  if (!env.DB) return jsonResponse({ ok: false, error: "Database unavailable" }, 500);

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const email = String(body?.email || "").trim().toLowerCase();
  const code = String(body?.code || "").trim();
  const newPassword = String(body?.newPassword || "");

  if (!isValidEmail(email) || !code || newPassword.length < 6) {
    return jsonResponse(
      { ok: false, error: "Please enter email, 6-digit code, and a new password (min 6 characters)." },
      400
    );
  }

  try {
    const user = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
    if (!user) return jsonResponse({ ok: false, error: "Invalid or expired reset code." }, 400);

    const codeHash = await sha256Hex(`${user.id}:${code}`);
    const resetRow = await env.DB.prepare(
      "SELECT id, expires_at, used FROM password_resets " +
        "WHERE user_id = ? AND code_hash = ? ORDER BY id DESC LIMIT 1"
    )
      .bind(user.id, codeHash)
      .first();

    if (!resetRow || resetRow.used || Number(resetRow.expires_at) <= Date.now()) {
      return jsonResponse({ ok: false, error: "Invalid or expired reset code." }, 400);
    }

    const salt = randomSalt(16);
    const passwordHash = await hashPassword(newPassword, salt);
    const now = Date.now();

    await env.DB.batch([
      env.DB.prepare(
        "UPDATE users SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?"
      ).bind(passwordHash, salt, now, user.id),
      env.DB.prepare("UPDATE password_resets SET used = 1 WHERE id = ?").bind(resetRow.id),
    ]);

    return jsonResponse({ ok: true, message: "Password updated! You can now sign in." }, 200);
  } catch {
    return jsonResponse({ ok: false, error: "Could not reset password." }, 500);
  }
}
