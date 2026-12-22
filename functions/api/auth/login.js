import { isValidEmail, jsonResponse, signStudentToken, verifyPassword } from "../_auth.js";

export async function onRequestPost({ request, env }) {
  if (!env.DB) return jsonResponse({ ok: false, error: "Database unavailable" }, 500);

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const email = String(body?.email || "").trim().toLowerCase();
  const password = String(body?.password || "");

  if (!isValidEmail(email) || !password) {
    return jsonResponse({ ok: false, error: "Please enter your email and password." }, 400);
  }

  try {
    const user = await env.DB.prepare(
      "SELECT id, email, name, grade, grade_changes_used, password_hash, password_salt FROM users WHERE email = ?"
    )
      .bind(email)
      .first();

    if (!user) {
      return jsonResponse({ ok: false, error: "Incorrect email or password." }, 401);
    }

    const valid = await verifyPassword(password, user.password_salt, user.password_hash);
    if (!valid) {
      return jsonResponse({ ok: false, error: "Incorrect email or password." }, 401);
    }

    const used = Number(user.grade_changes_used) || 0;
    const safeUser = {
      id: user.id,
      email: user.email,
      name: user.name,
      grade: user.grade,
      gradeChangesUsed: used,
      remainingGradeChanges: Math.max(0, 5 - used),
    };
    const token = await signStudentToken(safeUser, env.ADMIN_SECRET || env.ADMIN_PASSWORD);
    return jsonResponse({ ok: true, token, user: safeUser }, 200);
  } catch (err) {
    return jsonResponse({ ok: false, error: "Sign in failed. Please try again." }, 500);
  }
}
