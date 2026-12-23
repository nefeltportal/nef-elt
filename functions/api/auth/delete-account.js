import { getStudentTokenUser, jsonResponse, verifyPassword } from "../_auth.js";
import { purgeUserAccount } from "../_account.js";

export async function onRequestPost({ request, env }) {
  if (!env.DB) return jsonResponse({ ok: false, error: "Database unavailable" }, 500);

  const student = await getStudentTokenUser(request, env);
  if (!student?.id) {
    return jsonResponse({ ok: false, error: "Please sign in first." }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const password = String(body?.password || "");
  if (!password) {
    return jsonResponse({ ok: false, error: "Please enter your current password to confirm deletion." }, 400);
  }

  try {
    const user = await env.DB.prepare(
      "SELECT id, email, name, password_hash, password_salt FROM users WHERE id = ?"
    )
      .bind(student.id)
      .first();

    if (!user) {
      return jsonResponse({ ok: false, error: "Account not found." }, 404);
    }

    const valid = await verifyPassword(password, user.password_salt, user.password_hash);
    if (!valid) {
      return jsonResponse({ ok: false, error: "Password is incorrect." }, 401);
    }

    await purgeUserAccount(env.DB, user);

    return jsonResponse(
      { ok: true, message: "Your account and personal data have been permanently deleted." },
      200
    );
  } catch {
    return jsonResponse({ ok: false, error: "Could not delete account. Please try again." }, 500);
  }
}
