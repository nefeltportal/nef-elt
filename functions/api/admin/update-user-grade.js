import { isRequestAdmin, jsonResponse } from "../_auth.js";

const VALID_GRADES = ["Year 1", "Year 2", "Year 3", "Year 4"];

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
  const nextGrade = String(body?.grade || "").trim();
  const resetLimit = Boolean(body?.resetLimit);

  if (!userId || !VALID_GRADES.includes(nextGrade)) {
    return jsonResponse({ ok: false, error: "Provide a valid userId and academic year (Year 1–4)." }, 400);
  }

  try {
    const user = await env.DB.prepare(
      "SELECT id, email, name, grade, grade_changes_used FROM users WHERE id = ?"
    )
      .bind(userId)
      .first();
    if (!user) return jsonResponse({ ok: false, error: "User not found." }, 404);

    const nextUsed = resetLimit ? 0 : Number(user.grade_changes_used) || 0;
    const now = Date.now();

    await env.DB.prepare(
      "UPDATE users SET grade = ?, grade_changes_used = ?, updated_at = ? WHERE id = ?"
    )
      .bind(nextGrade, nextUsed, now, userId)
      .run();

    // Sync grade into leaderboard entry
    const lbRow = await env.DB.prepare("SELECT data_json FROM portal_state WHERE key = 'leaderboard'").first();
    try {
      const lb = JSON.parse(lbRow?.data_json || "[]");
      if (Array.isArray(lb)) {
        const updatedLb = lb.map((entry) => {
          if (entry && Number(entry.userId) === Number(userId)) {
            return { ...entry, grade: nextGrade };
          }
          return entry;
        });
        await env.DB.prepare(
          "INSERT INTO portal_state (key, data_json, updated_at) VALUES ('leaderboard', ?, ?) " +
            "ON CONFLICT(key) DO UPDATE SET data_json=excluded.data_json, updated_at=excluded.updated_at"
        )
          .bind(JSON.stringify(updatedLb), now)
          .run();
      }
    } catch {
      // Non-fatal
    }

    return jsonResponse(
      {
        ok: true,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          grade: nextGrade,
          gradeChangesUsed: nextUsed,
          remainingGradeChanges: Math.max(0, 5 - nextUsed),
        },
      },
      200
    );
  } catch {
    return jsonResponse({ ok: false, error: "Could not update student year." }, 500);
  }
}
