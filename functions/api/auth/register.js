import {
  getTurkeyDateInfo,
  hashPassword,
  isValidEmail,
  jsonResponse,
  normalizeMemberGrade,
  randomSalt,
  signStudentToken,
} from "../_auth.js";

export async function onRequestPost({ request, env }) {
  if (!env.DB) return jsonResponse({ ok: false, error: "Database unavailable" }, 500);

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const name = String(body?.name || "").trim();
  const grade = normalizeMemberGrade(body?.grade || "Year 1", body?.gradYear || "");
  const email = String(body?.email || "").trim().toLowerCase();
  const password = String(body?.password || "");

  if (!grade) {
    return jsonResponse(
      { ok: false, error: "Please select a valid academic year (Year 1–4) or Alumni (with optional 4-digit graduation year)." },
      400
    );
  }
  if (name.length < 2 || name.length > 60) {
    return jsonResponse({ ok: false, error: "Please enter your full name (2–60 characters)." }, 400);
  }
  if (!isValidEmail(email)) {
    return jsonResponse({ ok: false, error: "Please enter a valid email address." }, 400);
  }
  if (password.length < 6) {
    return jsonResponse({ ok: false, error: "Password must be at least 6 characters long." }, 400);
  }

  try {
    const existing = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
    if (existing) {
      return jsonResponse({ ok: false, error: "This email is already registered. Please sign in instead." }, 409);
    }

    const salt = randomSalt(16);
    const passwordHash = await hashPassword(password, salt);
    const now = Date.now();

    const insertRes = await env.DB.prepare(
      "INSERT INTO users (email, name, grade, password_hash, password_salt, created_at, updated_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?)"
    )
      .bind(email, name, grade, passwordHash, salt, now, now)
      .run();

    const userId = insertRes.meta?.last_row_id;
    const user = { id: userId, email, name, grade, gradeChangesUsed: 0, remainingGradeChanges: 5 };

    // Initialize a fresh linked leaderboard row without hijacking any legacy unlinked account
    const row = await env.DB.prepare("SELECT data_json FROM portal_state WHERE key = 'leaderboard'").first();
    let lb = [];
    try {
      const parsed = JSON.parse(row?.data_json || "[]");
      lb = Array.isArray(parsed) ? parsed : [];
    } catch {
      lb = [];
    }

    const { monthKey } = getTurkeyDateInfo(now);
    const alreadyLinked = lb.find((u) => u && Number(u.userId) === Number(userId));
    if (!alreadyLinked) {
      lb.push({
        id: now,
        userId,
        name,
        grade,
        xp: 0,
        monthlyXp: 0,
        monthlyXpMonth: monthKey,
        notesCount: 0,
        totalYdsCorrect: 0,
        communityContribCount: 0,
        streak: 0,
        streakMonth: monthKey,
        checkedInDays: [],
        lastCheckInDate: "",
        notebook: [],
        savedNoteIds: [],
        wrongQuestions: [],
        skillStats: {},
        dailyStudyStats: { date: new Date(now).toDateString(), solved: 0, correct: 0 },
      });
      await env.DB.prepare(
        "INSERT INTO portal_state (key, data_json, updated_at) VALUES ('leaderboard', ?, ?) " +
          "ON CONFLICT(key) DO UPDATE SET data_json=excluded.data_json, updated_at=excluded.updated_at"
      )
        .bind(JSON.stringify(lb), now)
        .run();
    }

    const token = await signStudentToken(user, env.ADMIN_SECRET || env.ADMIN_PASSWORD);
    return jsonResponse({ ok: true, token, user }, 201);
  } catch (err) {
    return jsonResponse({ ok: false, error: "Could not create account. Please try again." }, 500);
  }
}
