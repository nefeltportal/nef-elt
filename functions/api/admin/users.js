import { isRequestAdmin, jsonResponse } from "../_auth.js";

export async function onRequestGet({ request, env }) {
  if (!(await isRequestAdmin(request, env))) {
    return jsonResponse({ ok: false, error: "Admin access required" }, 401);
  }
  try {
    const { results } = await env.DB.prepare(
      "SELECT id, email, name, grade, grade_changes_used, created_at, updated_at FROM users ORDER BY created_at DESC"
    ).all();
    const users = (results || []).map((u) => {
      const used = Number(u.grade_changes_used) || 0;
      return {
        ...u,
        gradeChangesUsed: used,
        remainingGradeChanges: Math.max(0, 5 - used),
      };
    });
    return jsonResponse({ ok: true, users }, 200);
  } catch {
    return jsonResponse({ ok: false, error: "Could not load users" }, 500);
  }
}
