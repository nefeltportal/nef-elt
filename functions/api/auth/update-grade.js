import { expandAlumniYear, getRequestAuth, jsonResponse, normalizeMemberGrade, signStudentToken } from "../_auth.js";

const MAX_GRADE_CHANGES = 5;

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

  const nextGrade = normalizeMemberGrade(body?.grade, body?.gradYear);
  if (!nextGrade) {
    return jsonResponse({ ok: false, error: "Please choose a valid academic year (Year 1–4) or Alumni." }, 400);
  }

  try {
    const user = await env.DB.prepare(
      "SELECT id, email, name, grade, grade_changes_used FROM users WHERE id = ?"
    )
      .bind(auth.user.id)
      .first();

    if (!user) return jsonResponse({ ok: false, error: "Account not found." }, 404);

    if (nextGrade === user.grade) {
      return jsonResponse(
        { ok: false, error: "You are already set to this academic year." },
        400
      );
    }

    const used = Number(user.grade_changes_used) || 0;
    if (used >= MAX_GRADE_CHANGES) {
      return jsonResponse(
        {
          ok: false,
          error:
            "You have used all 5 academic year changes. Please email nefelt.portal@gmail.com so the NEF ELT Admin can update your year.",
        },
        403
      );
    }

    const nextUsed = used + 1;
    const now = Date.now();

    await env.DB.prepare(
      "UPDATE users SET grade = ?, grade_changes_used = ?, updated_at = ? WHERE id = ?"
    )
      .bind(nextGrade, nextUsed, now, user.id)
      .run();

    // Sync grade into leaderboard entry
    const lbRow = await env.DB.prepare("SELECT data_json FROM portal_state WHERE key = 'leaderboard'").first();
    try {
      const lb = JSON.parse(lbRow?.data_json || "[]");
      if (Array.isArray(lb)) {
        const updatedLb = lb.map((entry) => {
          if (entry && Number(entry.userId) === Number(user.id)) {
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
      // Non-fatal if leaderboard sync fails
    }

    // Sync graduation year into alumniProfiles if user has an alumni card
    const expandedYear = expandAlumniYear(nextGrade);
    if (expandedYear) {
      try {
        const apRow = await env.DB.prepare("SELECT data_json FROM portal_state WHERE key = 'alumniProfiles'").first();
        const ap = JSON.parse(apRow?.data_json || "[]");
        if (Array.isArray(ap)) {
          let apChanged = false;
          const nextAp = ap.map((p) => {
            if (p && Number(p.userId) === Number(user.id) && p.gradYear !== expandedYear) {
              apChanged = true;
              return { ...p, gradYear: expandedYear, updatedAt: now };
            }
            return p;
          });
          if (apChanged) {
            await env.DB.prepare(
              "INSERT INTO portal_state (key, data_json, updated_at) VALUES ('alumniProfiles', ?, ?) " +
                "ON CONFLICT(key) DO UPDATE SET data_json=excluded.data_json, updated_at=excluded.updated_at"
            )
              .bind(JSON.stringify(nextAp), now)
              .run();
          }
        }
      } catch {
        // Non-fatal
      }
    }

    const safeUser = {
      id: user.id,
      email: user.email,
      name: user.name,
      grade: nextGrade,
      gradeChangesUsed: nextUsed,
      remainingGradeChanges: Math.max(0, MAX_GRADE_CHANGES - nextUsed),
    };
    const token = await signStudentToken(safeUser, env.ADMIN_SECRET || env.ADMIN_PASSWORD);

    return jsonResponse(
      {
        ok: true,
        user: safeUser,
        token,
        gradeChangesUsed: nextUsed,
        remainingGradeChanges: safeUser.remainingGradeChanges,
      },
      200
    );
  } catch {
    return jsonResponse({ ok: false, error: "Could not update academic year." }, 500);
  }
}
