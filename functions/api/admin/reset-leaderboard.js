import { getTurkeyDateInfo, isRequestAdmin, jsonResponse } from "../_auth.js";

export async function onRequestPost({ request, env }) {
  if (!(await isRequestAdmin(request, env))) {
    return jsonResponse({ ok: false, error: "Admin access required" }, 401);
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const mode = body?.mode === "clear" ? "clear" : "zero";
  const clearChampions = Boolean(body?.clearChampions);
  const now = Date.now();
  const { monthKey } = getTurkeyDateInfo(now);

  try {
    let nextLeaderboard = [];
    if (mode === "zero") {
      const row = await env.DB.prepare("SELECT data_json FROM portal_state WHERE key = 'leaderboard'").first();
      let current = [];
      try {
        const parsed = JSON.parse(row?.data_json || "[]");
        current = Array.isArray(parsed) ? parsed : [];
      } catch {
        current = [];
      }
      nextLeaderboard = current.map((u) => ({
        ...u,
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
        dailyStudyStats: { date: new Date(now).toDateString(), solved: 0, correct: 0 },
        // Preserve notebook words permanently!
        notebook: Array.isArray(u?.notebook) ? u.notebook : [],
      }));
    }

    const statements = [
      env.DB.prepare(
        "INSERT INTO portal_state (key, data_json, updated_at) VALUES ('leaderboard', ?, ?) " +
          "ON CONFLICT(key) DO UPDATE SET data_json=excluded.data_json, updated_at=excluded.updated_at"
      ).bind(JSON.stringify(nextLeaderboard), now),
    ];

    if (clearChampions) {
      statements.push(
        env.DB.prepare(
          "INSERT INTO portal_state (key, data_json, updated_at) VALUES ('monthlyChampions', '[]', ?) " +
            "ON CONFLICT(key) DO UPDATE SET data_json=excluded.data_json, updated_at=excluded.updated_at"
        ).bind(now)
      );
    }

    await env.DB.batch(statements);

    return jsonResponse(
      {
        ok: true,
        mode,
        count: nextLeaderboard.length,
        leaderboard: nextLeaderboard,
        ...(clearChampions ? { monthlyChampions: [] } : {}),
      },
      200
    );
  } catch {
    return jsonResponse({ ok: false, error: "Could not reset leaderboard" }, 500);
  }
}
