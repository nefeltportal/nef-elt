import { isRequestAdmin, jsonResponse } from "./_auth.js";

const ALL_KEYS = [
  "faculty",
  "courses",
  "flaggedQuestions",
  "ydsQuestions",
  "ydsSkills",
  "leaderboard",
  "notes",
  "chatMessages",
  "announcements",
  "jobs",
];

const ADMIN_ONLY_KEYS = ["faculty", "courses", "ydsQuestions", "ydsSkills"];

function safeParseArray(raw) {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function loadCurrentState(db) {
  const { results } = await db.prepare("SELECT key, data_json FROM portal_state").all();
  const state = {};
  for (const key of ALL_KEYS) {
    state[key] = [];
  }
  for (const row of results || []) {
    if (ALL_KEYS.includes(row.key)) {
      state[row.key] = safeParseArray(row.data_json);
    }
  }
  return state;
}

function mergeCommentsAndReactions(existingComments, incomingComments) {
  const existingArr = Array.isArray(existingComments) ? existingComments : [];
  const incomingArr = Array.isArray(incomingComments) ? incomingComments : [];
  const byId = new Map();
  const ordered = [];

  for (const c of existingArr) {
    if (!c) continue;
    const key = c.id != null ? String(c.id) : `${c.author}|${c.text}|${c.createdAt || ""}`;
    byId.set(key, { ...c });
    ordered.push(key);
  }

  for (const c of incomingArr) {
    if (!c) continue;
    const key = c.id != null ? String(c.id) : `${c.author}|${c.text}|${c.createdAt || ""}`;
    if (byId.has(key)) {
      const prev = byId.get(key);
      if (c.reactions && typeof c.reactions === "object") {
        const mergedReactions = { ...(prev.reactions && typeof prev.reactions === "object" ? prev.reactions : {}) };
        for (const [emo, users] of Object.entries(c.reactions)) {
          if (Array.isArray(users)) {
            const set = new Set(Array.isArray(mergedReactions[emo]) ? mergedReactions[emo] : []);
            users.forEach((u) => set.add(u));
            mergedReactions[emo] = Array.from(set);
          }
        }
        prev.reactions = mergedReactions;
      }
      byId.set(key, prev);
    } else {
      byId.set(key, c);
      ordered.push(key);
    }
  }

  return ordered.map((k) => byId.get(k));
}

function mergeNotes(existing, incoming) {
  const incomingById = new Map();
  for (const item of incoming) {
    if (item && item.id != null) incomingById.set(String(item.id), item);
  }

  const existingIds = new Set();
  const merged = existing.map((ex) => {
    const idStr = String(ex?.id);
    existingIds.add(idStr);
    const inc = incomingById.get(idStr);
    if (!inc) return ex;

    const updated = { ...ex };
    // Allow non-admin community interactions while keeping status/title/author authoritative
    if (Array.isArray(inc.helpfulVotes)) {
      const set = new Set(Array.isArray(ex.helpfulVotes) ? ex.helpfulVotes : []);
      inc.helpfulVotes.forEach((v) => set.add(v));
      updated.helpfulVotes = Array.from(set);
    }
    if (Array.isArray(inc.helpfulVoters)) {
      const set = new Set(Array.isArray(ex.helpfulVoters) ? ex.helpfulVoters : []);
      inc.helpfulVoters.forEach((v) => set.add(v));
      updated.helpfulVoters = Array.from(set);
    }
    if (Array.isArray(inc.comments)) {
      updated.comments = mergeCommentsAndReactions(ex.comments, inc.comments);
    }
    if (typeof inc.discussionLink === "string" && inc.discussionLink.trim()) {
      updated.discussionLink = inc.discussionLink;
    }
    if (inc.suspiciousFlag === true) {
      updated.suspiciousFlag = true;
    }
    return updated;
  });

  const newItems = [];
  for (const inc of incoming) {
    if (inc && inc.id != null && !existingIds.has(String(inc.id))) {
      newItems.push({ ...inc, status: "pending" });
    }
  }
  return [...newItems, ...merged];
}

function mergePendingItems(existing, incoming) {
  const existingIds = new Set(existing.map((item) => String(item?.id)));
  const newItems = [];
  for (const inc of incoming) {
    if (inc && inc.id != null && !existingIds.has(String(inc.id))) {
      newItems.push({ ...inc, status: "pending" });
    }
  }
  return [...newItems, ...existing];
}

function mergeChatMessages(existing, incoming) {
  const incomingById = new Map();
  for (const msg of incoming) {
    if (msg && msg.id != null) incomingById.set(String(msg.id), msg);
  }

  const existingIds = new Set();
  const merged = existing.map((ex) => {
    const idStr = String(ex?.id);
    existingIds.add(idStr);
    const inc = incomingById.get(idStr);
    if (!inc) return ex;
    const updated = { ...ex };
    if (Array.isArray(inc.replies)) {
      updated.replies = mergeCommentsAndReactions(ex.replies, inc.replies);
    }
    if (inc.reactions && typeof inc.reactions === "object") {
      const mergedReactions = { ...(ex.reactions && typeof ex.reactions === "object" ? ex.reactions : {}) };
      for (const [emo, users] of Object.entries(inc.reactions)) {
        if (Array.isArray(users)) {
          const set = new Set(Array.isArray(mergedReactions[emo]) ? mergedReactions[emo] : []);
          users.forEach((u) => set.add(u));
          mergedReactions[emo] = Array.from(set);
        }
      }
      updated.reactions = mergedReactions;
    }
    return updated;
  });

  const newMsgs = [];
  for (const inc of incoming) {
    if (inc && inc.id != null && !existingIds.has(String(inc.id))) {
      newMsgs.push(inc);
    }
  }
  return [...newMsgs, ...merged];
}

function mergeFlaggedQuestions(existing, incoming) {
  const existingIds = new Set(existing.map((item) => String(item?.id)));
  const newItems = [];
  for (const inc of incoming) {
    if (inc && inc.id != null && !existingIds.has(String(inc.id))) {
      newItems.push(inc);
    }
  }
  return [...newItems, ...existing];
}

function mergeLeaderboard(existing, incoming) {
  const byName = new Map();
  const order = [];

  for (const u of existing) {
    if (!u || !u.name) continue;
    const key = String(u.name).trim().toLowerCase();
    if (!byName.has(key)) order.push(key);
    byName.set(key, { ...u });
  }

  for (const u of incoming) {
    if (!u || !u.name) continue;
    const key = String(u.name).trim().toLowerCase();
    if (!byName.has(key)) {
      byName.set(key, { ...u });
      order.push(key);
      continue;
    }
    const prev = byName.get(key);
    const merged = { ...prev, ...u };
    merged.xp = Math.max(Number(prev.xp) || 0, Number(u.xp) || 0);
    merged.notesCount = Math.max(Number(prev.notesCount) || 0, Number(u.notesCount) || 0);
    merged.totalYdsCorrect = Math.max(Number(prev.totalYdsCorrect) || 0, Number(u.totalYdsCorrect) || 0);
    merged.communityContribCount = Math.max(
      Number(prev.communityContribCount) || 0,
      Number(u.communityContribCount) || 0
    );
    merged.streak = Math.max(Number(prev.streak) || 0, Number(u.streak) || 0);
    if (!u.lastCheckInDate && prev.lastCheckInDate) {
      merged.lastCheckInDate = prev.lastCheckInDate;
    }

    // Union notebook entries by lowercase word
    const nbMap = new Map();
    const prevNb = Array.isArray(prev.notebook) ? prev.notebook : [];
    const incNb = Array.isArray(u.notebook) ? u.notebook : [];
    for (const entry of [...prevNb, ...incNb]) {
      if (entry && entry.word) {
        const wKey = String(entry.word).toLowerCase();
        if (!nbMap.has(wKey)) nbMap.set(wKey, entry);
      }
    }
    merged.notebook = Array.from(nbMap.values());

    // Merge dailyStudyStats cleanly (keep latest date, or max counts if same date)
    const prevStats = prev.dailyStudyStats && typeof prev.dailyStudyStats === "object" ? prev.dailyStudyStats : {};
    const incStats = u.dailyStudyStats && typeof u.dailyStudyStats === "object" ? u.dailyStudyStats : {};
    if (prevStats.date && incStats.date && prevStats.date === incStats.date) {
      merged.dailyStudyStats = {
        date: incStats.date,
        solved: Math.max(Number(prevStats.solved) || 0, Number(incStats.solved) || 0),
        correct: Math.max(Number(prevStats.correct) || 0, Number(incStats.correct) || 0),
      };
    } else if (incStats.date) {
      const prevTime = Date.parse(prevStats.date || "") || 0;
      const incTime = Date.parse(incStats.date || "") || 0;
      merged.dailyStudyStats = incTime >= prevTime ? incStats : prevStats;
    } else if (prevStats.date) {
      merged.dailyStudyStats = prevStats;
    }

    byName.set(key, merged);
  }

  return order.map((k) => byName.get(k));
}

export async function onRequestGet({ env }) {
  if (!env.DB) {
    return jsonResponse({ status: "error", error: "Database binding missing" }, 500);
  }
  try {
    const state = await loadCurrentState(env.DB);
    return jsonResponse({ status: "ok", ...state }, 200);
  } catch (err) {
    return jsonResponse({ status: "error", error: String(err?.message || err) }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) {
    return jsonResponse({ status: "error", error: "Database binding missing" }, 500);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ status: "error", error: "Invalid JSON body" }, 400);
  }

  if (!body || typeof body !== "object") {
    return jsonResponse({ status: "error", error: "Expected JSON object" }, 400);
  }

  try {
    const isAdmin = await isRequestAdmin(request, env);
    const current = await loadCurrentState(env.DB);
    const now = Date.now();
    const statements = [];

    const upsertStmt = env.DB.prepare(
      "INSERT INTO portal_state (key, data_json, updated_at) VALUES (?, ?, ?) " +
        "ON CONFLICT(key) DO UPDATE SET data_json=excluded.data_json, updated_at=excluded.updated_at"
    );

    if (isAdmin) {
      for (const key of ALL_KEYS) {
        if (Array.isArray(body[key])) {
          statements.push(upsertStmt.bind(key, JSON.stringify(body[key]), now));
        }
      }
    } else {
      for (const key of ALL_KEYS) {
        if (ADMIN_ONLY_KEYS.includes(key)) continue;
        if (!Array.isArray(body[key])) continue;

        let nextVal;
        if (key === "notes") {
          nextVal = mergeNotes(current.notes, body.notes);
        } else if (key === "announcements") {
          nextVal = mergePendingItems(current.announcements, body.announcements);
        } else if (key === "jobs") {
          nextVal = mergePendingItems(current.jobs, body.jobs);
        } else if (key === "chatMessages") {
          nextVal = mergeChatMessages(current.chatMessages, body.chatMessages);
        } else if (key === "flaggedQuestions") {
          nextVal = mergeFlaggedQuestions(current.flaggedQuestions, body.flaggedQuestions);
        } else if (key === "leaderboard") {
          nextVal = mergeLeaderboard(current.leaderboard, body.leaderboard);
        } else {
          continue;
        }

        statements.push(upsertStmt.bind(key, JSON.stringify(nextVal), now));
      }
    }

    if (statements.length > 0) {
      await env.DB.batch(statements);
    }

    return jsonResponse({ status: "ok", updatedAt: now, isAdmin }, 200);
  } catch (err) {
    return jsonResponse({ status: "error", error: String(err?.message || err) }, 500);
  }
}
