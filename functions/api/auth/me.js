import { getRequestAuth, jsonResponse } from "../_auth.js";

export async function onRequestGet({ request, env }) {
  const auth = await getRequestAuth(request, env);
  if (auth.role !== "student" || !auth.user) {
    return jsonResponse({ ok: false }, 401);
  }
  try {
    const row = await env.DB.prepare("SELECT id, email, name, grade, grade_changes_used FROM users WHERE id = ?")
      .bind(auth.user.id)
      .first();
    if (!row) return jsonResponse({ ok: false }, 401);
    const used = Number(row.grade_changes_used) || 0;
    return jsonResponse(
      {
        ok: true,
        user: {
          id: row.id,
          email: row.email,
          name: row.name,
          grade: row.grade,
          gradeChangesUsed: used,
          remainingGradeChanges: Math.max(0, 5 - used),
        },
      },
      200
    );
  } catch {
    return jsonResponse({ ok: false }, 500);
  }
}
