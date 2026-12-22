import { hashPassword, isRequestAdmin, jsonResponse, randomSalt } from "../_auth.js";

function generateTempPassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const part1 = Array.from(bytes.slice(0, 4)).map((b) => chars[b % chars.length]).join("");
  const part2 = Array.from(bytes.slice(4, 8)).map((b) => chars[b % chars.length]).join("");
  return `NEF-${part1}-${part2}`;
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

  const userId = Number(body?.userId);
  if (!userId) return jsonResponse({ ok: false, error: "Invalid userId" }, 400);

  const customTemp = String(body?.tempPassword || "").trim();
  const tempPassword = customTemp.length >= 6 ? customTemp : generateTempPassword();

  try {
    const user = await env.DB.prepare("SELECT id, email, name FROM users WHERE id = ?")
      .bind(userId)
      .first();
    if (!user) return jsonResponse({ ok: false, error: "User not found" }, 404);

    const salt = randomSalt(16);
    const passwordHash = await hashPassword(tempPassword, salt);
    await env.DB.prepare(
      "UPDATE users SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?"
    )
      .bind(passwordHash, salt, Date.now(), userId)
      .run();

    return jsonResponse(
      { ok: true, userId: user.id, email: user.email, name: user.name, tempPassword },
      200
    );
  } catch {
    return jsonResponse({ ok: false, error: "Could not reset password" }, 500);
  }
}
