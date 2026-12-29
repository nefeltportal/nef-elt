import { getRequestAuth, getTurkeyDateInfo, isAlumniGrade, isValidEmail, jsonResponse } from "./_auth.js";

const ALL_KEYS = [
  "faculty",
  "courses",
  "flaggedQuestions",
  "ydsQuestions",
  "ydsSkills",
  "leaderboard",
  "monthlyChampions",
  "notes",
  "chatMessages",
  "announcements",
  "jobs",
  "mediaPosts",
  "alumniProfiles",
];

const ADMIN_ONLY_KEYS = ["faculty", "courses", "ydsQuestions", "ydsSkills", "monthlyChampions"];

const ALUMNI_SECTORS = [
  "MEB / Public School",
  "Private School / Language Course",
  "Academia / MA & PhD",
  "Abroad / International",
  "Freelance / Other",
];

const ALUMNI_THEMES = ["amber", "blue", "emerald", "purple", "rose"];
const ALUMNI_REACTIONS = ["👏", "❤️", "🎓"];

function sanitizeHttpsUrl(raw) {
  const s = String(raw || "").trim().slice(0, 300);
  return /^https:\/\/[^\s]+$/i.test(s) ? s : "";
}

function sanitizeInstagramUrl(raw) {
  let s = String(raw || "").trim().slice(0, 300);
  if (!s) return "";
  if (/^http:\/\//i.test(s)) s = `https://${s.slice(7)}`;
  if (/^(?:www\.)?(?:instagram\.com|instagr\.am)\//i.test(s)) s = `https://${s}`;
  if (/^https:\/\/[^\s]+$/i.test(s)) return s;
  const handle = s.replace(/^@+/, "");
  if (/^[A-Za-z0-9._]{1,40}$/.test(handle)) return `https://www.instagram.com/${handle}`;
  return "";
}

function mergeCardReactions(prevReactions, incReactions, actorName) {
  const base =
    prevReactions && typeof prevReactions === "object" && !Array.isArray(prevReactions)
      ? prevReactions
      : {};
  const inc =
    incReactions && typeof incReactions === "object" && !Array.isArray(incReactions)
      ? incReactions
      : null;
  const actorLower = normTr(actorName);
  const out = {};

  for (const emo of ALUMNI_REACTIONS) {
    const prevList = Array.isArray(base[emo]) ? base[emo].filter(Boolean) : [];
    const set = new Set(prevList);
    if (inc && actorLower) {
      const incList = Array.isArray(inc[emo]) ? inc[emo] : [];
      const actorInInc = incList.some((n) => normTr(n) === actorLower);
      const actorInPrev = prevList.some((n) => normTr(n) === actorLower);
      if (actorInInc && !actorInPrev) {
        set.add(actorName);
      } else if (!actorInInc && actorInPrev && Object.prototype.hasOwnProperty.call(inc, emo)) {
        for (const v of Array.from(set)) {
          if (normTr(v) === actorLower) set.delete(v);
        }
      }
    }
    if (set.size > 0) out[emo] = Array.from(set);
  }
  return out;
}

function mergeAlumniProfiles(existing, incoming, actorUser, nowMs = Date.now()) {
  const exArr = Array.isArray(existing) ? existing : [];
  const incArr = Array.isArray(incoming) ? incoming : [];
  const actorId = Number(actorUser?.id);
  const actorName = String(actorUser?.name || "").trim();
  const actorIsAlumni = isAlumniGrade(actorUser?.grade);

  const incById = new Map();
  for (const p of incArr) {
    if (p && p.id != null) incById.set(String(p.id), p);
  }

  // Always preserve every other user's card identically, only safely merging actor's own emoji reaction toggles
  const safeOthers = exArr
    .filter((p) => p && Number(p.userId) !== actorId)
    .map((p) => {
      const matchInc = p.id != null ? incById.get(String(p.id)) : null;
      if (!matchInc) return p;
      return {
        ...p,
        reactions: mergeCardReactions(p.reactions, matchInc.reactions, actorName),
      };
    });

  // Non-alumni (Year 1-4 students) can react to cards, NEVER create/edit/delete Alumni cards
  if (!actorIsAlumni) {
    const prevSelf = exArr.find((p) => p && Number(p.userId) === actorId) || null;
    if (prevSelf) {
      const matchInc = prevSelf.id != null ? incById.get(String(prevSelf.id)) : null;
      return [
        matchInc
          ? { ...prevSelf, reactions: mergeCardReactions(prevSelf.reactions, matchInc.reactions, actorName) }
          : prevSelf,
        ...safeOthers,
      ];
    }
    return safeOthers;
  }

  const prev = exArr.find((p) => p && Number(p.userId) === actorId) || null;
  const myIncoming = incArr.find((p) => p && Number(p.userId) === actorId) || null;

  // Self-removal under KVKK: if Alumni previously had a card and omitted it, remove ONLY their card
  if (!myIncoming) {
    return safeOthers;
  }

  const rawYear = String(myIncoming.gradYear || "").trim();
  const fallbackYearMatch = String(actorUser?.grade || "").match(/(19[7-9]\d|20[0-3]\d)/);
  const gradYear = /^(19[7-9]\d|20[0-3]\d)$/.test(rawYear)
    ? rawYear
    : fallbackYearMatch
    ? fallbackYearMatch[1]
    : "";
  const city = String(myIncoming.city || "").trim().slice(0, 80);
  const sector = ALUMNI_SECTORS.includes(myIncoming.sector)
    ? myIncoming.sector
    : ALUMNI_SECTORS[0];
  const theme = ALUMNI_THEMES.includes(myIncoming.theme) ? myIncoming.theme : "amber";
  const roleTitle = String(myIncoming.roleTitle || "").trim().slice(0, 120);
  const bio = String(myIncoming.bio || "").trim().slice(0, 1200);
  const rawEmail = String(myIncoming.contactEmail || "").trim().toLowerCase().slice(0, 120);
  const contactEmail = rawEmail && isValidEmail(rawEmail) ? rawEmail : "";
  const linkedinUrl = sanitizeHttpsUrl(myIncoming.linkedinUrl);
  const instagramUrl = sanitizeInstagramUrl(myIncoming.instagramUrl);
  const websiteUrl = sanitizeHttpsUrl(myIncoming.websiteUrl);

  // Require at least a short role OR intro bio to publish a Padlet post
  if (!prev && roleTitle.length < 2 && bio.length < 2) {
    return safeOthers;
  }

  const updated = {
    id: prev?.id || nowMs,
    userId: actorUser.id,
    name: actorUser.name,
    gradYear,
    city,
    sector,
    theme,
    roleTitle: roleTitle || (prev && myIncoming.roleTitle === undefined ? prev.roleTitle : "") || "",
    bio,
    contactEmail,
    linkedinUrl,
    instagramUrl,
    websiteUrl,
    reactions: mergeCardReactions(prev?.reactions, myIncoming.reactions, actorName),
    // Padlet-style wall: Alumni posts publish immediately to all registered members (Admin retains 1-click Delete)
    status: "approved",
    createdAt: prev?.createdAt || nowMs,
    updatedAt: nowMs,
  };

  return [updated, ...safeOthers];
}

function isGuestOrDeletedName(name) {
  const n = String(name || "").trim().toLowerCase();
  return !n || n === "guest" || n === "guest student" || n === "deleted member" || n === "deleted user";
}

const MESSAGE_EDIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

function normTr(value) {
  return String(value || "").trim().toLocaleLowerCase("tr-TR");
}

function canActorEditItem(prev, actorUser, nowMs) {
  if (!prev || typeof prev !== "object" || !actorUser) return false;
  const prevAuthorNorm = normTr(prev.author);
  if (!prevAuthorNorm || prevAuthorNorm === "deleted member") return false;
  const owns =
    prev.authorUserId != null
      ? Number(prev.authorUserId) === Number(actorUser.id)
      : prevAuthorNorm === normTr(actorUser.name);
  if (!owns) return false;
  const created = Number(prev.createdAt) || 0;
  if (!created) return false;
  const elapsed = nowMs - created;
  return elapsed >= 0 && elapsed <= MESSAGE_EDIT_WINDOW_MS;
}

function applyMonthlyRollover(state, nowMs = Date.now()) {
  const tr = getTurkeyDateInfo(nowMs);
  const currentMonth = tr.monthKey;
  const rawLb = Array.isArray(state?.leaderboard) ? state.leaderboard : [];
  let champions = Array.isArray(state?.monthlyChampions) ? [...state.monthlyChampions] : [];
  let changed = false;

  // Group outdated rows (strictly earlier month than currentMonth) by their monthlyXpMonth
  const outdatedByMonth = new Map();
  let needsBackfill = false;

  for (const u of rawLb) {
    if (!u || typeof u !== "object") continue;
    const uMonth = typeof u.monthlyXpMonth === "string" ? u.monthlyXpMonth.trim() : "";
    if (!uMonth) {
      needsBackfill = true;
    } else if (uMonth < currentMonth) {
      if (!outdatedByMonth.has(uMonth)) outdatedByMonth.set(uMonth, []);
      outdatedByMonth.get(uMonth).push(u);
    }
  }

  // Case 2: Process past months chronologically and crown deterministic #1 winner once per month
  if (outdatedByMonth.size > 0) {
    const existingMonths = new Set(
      champions.filter((c) => c && typeof c.monthKey === "string").map((c) => c.monthKey)
    );
    const pastMonths = Array.from(outdatedByMonth.keys()).sort();
    for (const mKey of pastMonths) {
      if (existingMonths.has(mKey)) continue;
      const candidates = outdatedByMonth
        .get(mKey)
        .filter((u) => (Number(u.monthlyXp) || 0) > 0 && !isGuestOrDeletedName(u.name) && !isAlumniGrade(u.grade));
      if (candidates.length === 0) continue;

      candidates.sort((a, b) => {
        const mDiff = (Number(b.monthlyXp) || 0) - (Number(a.monthlyXp) || 0);
        if (mDiff !== 0) return mDiff;
        const nDiff = (Number(b.notesCount) || 0) - (Number(a.notesCount) || 0);
        if (nDiff !== 0) return nDiff;
        const yDiff = (Number(b.totalYdsCorrect) || 0) - (Number(a.totalYdsCorrect) || 0);
        if (yDiff !== 0) return yDiff;
        const xDiff = (Number(b.xp) || 0) - (Number(a.xp) || 0);
        if (xDiff !== 0) return xDiff;
        return (Number(a.id) || 0) - (Number(b.id) || 0);
      });

      const winner = candidates[0];
      champions.unshift({
        monthKey: mKey,
        userId: winner.userId || null,
        name: winner.name,
        grade: winner.grade || "Year 1",
        monthlyXp: Number(winner.monthlyXp) || 0,
        totalXp: Number(winner.xp) || 0,
        notesCount: Number(winner.notesCount) || 0,
        totalYdsCorrect: Number(winner.totalYdsCorrect) || 0,
        awardedAt: nowMs,
      });
      existingMonths.add(mKey);
    }

    // Deduplicate, sort newest-first, and cap at 120 months (10 years)
    const dedup = new Map();
    for (const c of champions) {
      if (!c || typeof c.monthKey !== "string") continue;
      if (!dedup.has(c.monthKey)) dedup.set(c.monthKey, c);
    }
    champions = Array.from(dedup.values())
      .sort((a, b) => String(b.monthKey).localeCompare(String(a.monthKey)))
      .slice(0, 120);
    changed = true;
  }

  let nextLeaderboard = rawLb;
  if (needsBackfill || outdatedByMonth.size > 0) {
    nextLeaderboard = rawLb.map((u) => {
      if (!u || typeof u !== "object") return u;
      const uMonth = typeof u.monthlyXpMonth === "string" ? u.monthlyXpMonth.trim() : "";
      if (!uMonth) {
        // Legacy backfill: preserve existing XP as current month's starting monthlyXp
        return {
          ...u,
          monthlyXp: Math.max(0, Number(u.xp) || 0),
          monthlyXpMonth: currentMonth,
        };
      }
      if (uMonth < currentMonth) {
        // Automatic monthly reset: zero monthlyXp ONLY — never touch all-time XP, counts, or notebooks!
        return {
          ...u,
          monthlyXp: 0,
          monthlyXpMonth: currentMonth,
        };
      }
      return u;
    });
    changed = true;
  }

  return { changed, leaderboard: nextLeaderboard, monthlyChampions: champions };
}

async function ensureMonthlyRollover(db, state, nowMs = Date.now()) {
  const res = applyMonthlyRollover(state, nowMs);
  if (res.changed) {
    state.leaderboard = res.leaderboard;
    state.monthlyChampions = res.monthlyChampions;
    const upsertStmt = db.prepare(
      "INSERT INTO portal_state (key, data_json, updated_at) VALUES (?, ?, ?) " +
        "ON CONFLICT(key) DO UPDATE SET data_json=excluded.data_json, updated_at=excluded.updated_at"
    );
    await db.batch([
      upsertStmt.bind("leaderboard", JSON.stringify(res.leaderboard), nowMs),
      upsertStmt.bind("monthlyChampions", JSON.stringify(res.monthlyChampions), nowMs),
    ]);
  }
}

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

async function loadActiveWeeklySets(db) {
  const dateInfo = getTurkeyDateInfo();
  const out = {
    vocab: null,
    skills: null,
    weeklyMeta: {
      weekNumber: dateInfo.weekNumber,
      daysUntilNextMonday: dateInfo.daysUntilNextMonday,
      monthKey: dateInfo.monthKey,
      dayKey: dateInfo.dayKey,
      todayDay: dateInfo.day,
      daysInMonth: dateInfo.daysInMonth,
      vocabPackTitle: "",
      skillsPackTitle: "",
      vocabPackCount: 0,
      skillsPackCount: 0,
    },
  };

  try {
    const { results } = await db
      .prepare("SELECT track, pack_index, title, questions_json FROM weekly_packs ORDER BY track, pack_index")
      .all();

    const vocabPacks = (results || []).filter((r) => r.track === "vocab");
    const skillsPacks = (results || []).filter((r) => r.track === "skills");

    if (vocabPacks.length > 0) {
      const idx = Math.abs(dateInfo.weekNumber) % vocabPacks.length;
      const chosen = vocabPacks[idx];
      out.vocab = safeParseArray(chosen.questions_json);
      out.weeklyMeta.vocabPackTitle = chosen.title;
      out.weeklyMeta.vocabPackIndex = chosen.pack_index;
      out.weeklyMeta.vocabPackCount = vocabPacks.length;
    }
    if (skillsPacks.length > 0) {
      const idx = Math.abs(dateInfo.weekNumber) % skillsPacks.length;
      const chosen = skillsPacks[idx];
      out.skills = safeParseArray(chosen.questions_json);
      out.weeklyMeta.skillsPackTitle = chosen.title;
      out.weeklyMeta.skillsPackIndex = chosen.pack_index;
      out.weeklyMeta.skillsPackCount = skillsPacks.length;
    }
  } catch {
    // Fallback cleanly to portal_state arrays
  }

  return out;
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

function mergeNotes(existing, incoming, actorName = "") {
  const normActor = String(actorName || "").trim().toLocaleLowerCase("tr-TR");
  const incomingById = new Map();
  for (const item of incoming) {
    if (item && item.id != null) incomingById.set(String(item.id), item);
  }

  const existingIds = new Set();
  const newlyAddedVotesByAuthor = new Map();
  let newCommentsByActor = 0;

  const merged = existing.map((ex) => {
    const idStr = String(ex?.id);
    existingIds.add(idStr);
    const inc = incomingById.get(idStr);
    if (!inc) return ex;

    const updated = { ...ex };
    if (Array.isArray(inc.helpfulVotes)) {
      const prevVotes = Array.isArray(ex.helpfulVotes) ? ex.helpfulVotes : [];
      const set = new Set(prevVotes);
      let addedCount = 0;
      inc.helpfulVotes.forEach((v) => {
        if (!set.has(v)) {
          set.add(v);
          addedCount++;
        }
      });
      updated.helpfulVotes = Array.from(set);
      if (addedCount > 0 && ex.author && prevVotes.length < 10) {
        const allowed = Math.min(addedCount, 10 - prevVotes.length);
        const authorKey = String(ex.author).trim().toLowerCase();
        newlyAddedVotesByAuthor.set(authorKey, (newlyAddedVotesByAuthor.get(authorKey) || 0) + allowed);
      }
    }
    if (Array.isArray(inc.helpfulVoters)) {
      const set = new Set(Array.isArray(ex.helpfulVoters) ? ex.helpfulVoters : []);
      inc.helpfulVoters.forEach((v) => set.add(v));
      updated.helpfulVoters = Array.from(set);
    }
    if (Array.isArray(inc.comments)) {
      if (normActor) {
        const prevCommentKeys = new Set(
          (Array.isArray(ex.comments) ? ex.comments : [])
            .filter(Boolean)
            .map((c) => (c.id != null ? String(c.id) : `${c.author}|${c.text}|${c.createdAt || ""}`))
        );
        for (const c of inc.comments) {
          if (!c) continue;
          const ck = c.id != null ? String(c.id) : `${c.author}|${c.text}|${c.createdAt || ""}`;
          const cAuthor = String(c.author || "").trim().toLocaleLowerCase("tr-TR");
          if (!prevCommentKeys.has(ck) && cAuthor === normActor) {
            newCommentsByActor += 1;
          }
        }
      }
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
  return {
    notes: [...newItems, ...merged],
    newlyAddedVotesByAuthor,
    newCommentsByActor: Math.min(5, newCommentsByActor),
  };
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

function mergeMediaPosts(existing, incoming, actorKey, actorUser = null, nowMs = Date.now()) {
  const normActor = normTr(actorKey);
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

    const exComments = Array.isArray(ex.comments) ? ex.comments : [];
    const incComments = Array.isArray(inc.comments) ? inc.comments : [];
    const byCommentId = new Map();
    const order = [];

    for (const c of exComments) {
      if (!c) continue;
      const ck = c.id != null ? String(c.id) : `${c.author}|${c.text}|${c.createdAt || ""}`;
      byCommentId.set(ck, {
        ...c,
        reactions: c.reactions && typeof c.reactions === "object" && !Array.isArray(c.reactions) ? { ...c.reactions } : {},
      });
      order.push(ck);
    }

    for (const c of incComments) {
      if (!c) continue;
      const ck = c.id != null ? String(c.id) : `${c.author}|${c.text}|${c.createdAt || ""}`;
      if (byCommentId.has(ck)) {
        const prev = byCommentId.get(ck);
        if (normActor && c.reactions && typeof c.reactions === "object" && !Array.isArray(c.reactions)) {
          const nextReactions = { ...prev.reactions };
          const allEmojis = new Set([...Object.keys(nextReactions), ...Object.keys(c.reactions)]);
          for (const emo of allEmojis) {
            const prevArr = Array.isArray(nextReactions[emo]) ? nextReactions[emo] : [];
            const incArr = Array.isArray(c.reactions[emo]) ? c.reactions[emo] : [];
            const incHasActor = incArr.some((v) => normTr(v) === normActor);
            const cleaned = prevArr.filter((v) => normTr(v) !== normActor);
            if (incHasActor) cleaned.push(normActor);
            if (cleaned.length > 0) {
              nextReactions[emo] = cleaned;
            } else {
              delete nextReactions[emo];
            }
          }
          prev.reactions = nextReactions;
        }
        if (c.text !== undefined) {
          const nextText = String(c.text || "").trim().slice(0, 2000);
          if (nextText && nextText !== String(prev.text || "") && canActorEditItem(prev, actorUser, nowMs)) {
            prev.text = nextText;
            prev.editedAt = nowMs;
          }
        }
        byCommentId.set(ck, prev);
      } else {
        const newComment = { ...c };
        if (actorUser) {
          newComment.author = actorUser.name;
          newComment.authorUserId = actorUser.id;
          newComment.createdAt = nowMs;
          delete newComment.editedAt;
        }
        byCommentId.set(ck, newComment);
        order.push(ck);
      }
    }

    return {
      ...ex,
      comments: order.map((k) => byCommentId.get(k)),
    };
  });

  const newItems = [];
  for (const inc of incoming) {
    if (inc && inc.id != null && !existingIds.has(String(inc.id))) {
      newItems.push({ ...inc, status: "pending" });
    }
  }
  return [...newItems, ...merged];
}

function sanitizeMentions(rawMentions) {
  if (!Array.isArray(rawMentions)) return [];
  const seen = new Set();
  const out = [];
  for (const m of rawMentions) {
    if (!m || typeof m !== "object") continue;
    const userId = Number(m.userId);
    const name = String(m.name || "").trim().slice(0, 60);
    if (!Number.isInteger(userId) || userId <= 0 || name.length < 2) continue;
    if (seen.has(userId)) continue;
    seen.add(userId);
    out.push({ userId, name });
    if (out.length >= 10) break;
  }
  return out;
}

function mergeChatMessages(existing, incoming, actorName = "", actorUser = null, nowMs = Date.now()) {
  const normActor = normTr(actorName);
  const incomingById = new Map();
  for (const msg of incoming) {
    if (msg && msg.id != null) incomingById.set(String(msg.id), msg);
  }

  const existingIds = new Set();
  let newContribsByActor = 0;

  const merged = existing.map((ex) => {
    const idStr = String(ex?.id);
    existingIds.add(idStr);
    const inc = incomingById.get(idStr);
    if (!inc) return ex;
    const updated = { ...ex };

    // Author-only 15-minute edit for main chat message (keeps author, authorUserId, createdAt immutable)
    if (inc.text !== undefined || inc.topic !== undefined) {
      const nextText = inc.text !== undefined ? String(inc.text || "").trim().slice(0, 2000) : String(ex.text || "");
      const nextTopic = inc.topic !== undefined ? String(inc.topic || "").trim().slice(0, 140) : String(ex.topic || "");
      const textChanged = nextText.length > 0 && nextText !== String(ex.text || "");
      const topicChanged = nextTopic !== String(ex.topic || "");
      if ((textChanged || topicChanged) && canActorEditItem(ex, actorUser, nowMs)) {
        if (textChanged) {
          updated.text = nextText;
          if (inc.mentions !== undefined) {
            const nextMentions = sanitizeMentions(inc.mentions);
            if (nextMentions.length) updated.mentions = nextMentions;
            else delete updated.mentions;
          }
        }
        if (topicChanged) updated.topic = nextTopic;
        updated.editedAt = nowMs;
      }
    }

    if (Array.isArray(inc.replies)) {
      const exReplies = Array.isArray(ex.replies) ? ex.replies : [];
      const byReplyId = new Map();
      const order = [];
      for (const r of exReplies) {
        if (!r) continue;
        const rk = r.id != null ? String(r.id) : `${r.author}|${r.text}|${r.createdAt || ""}`;
        byReplyId.set(rk, { ...r });
        order.push(rk);
      }
      for (const r of inc.replies) {
        if (!r) continue;
        const rk = r.id != null ? String(r.id) : `${r.author}|${r.text}|${r.createdAt || ""}`;
        if (byReplyId.has(rk)) {
          const prev = byReplyId.get(rk);
          if (r.reactions && typeof r.reactions === "object") {
            const mergedReactions = { ...(prev.reactions && typeof prev.reactions === "object" ? prev.reactions : {}) };
            for (const [emo, users] of Object.entries(r.reactions)) {
              if (Array.isArray(users)) {
                const set = new Set(Array.isArray(mergedReactions[emo]) ? mergedReactions[emo] : []);
                users.forEach((u) => set.add(u));
                mergedReactions[emo] = Array.from(set);
              }
            }
            prev.reactions = mergedReactions;
          }
          if (r.text !== undefined) {
            const nextReplyText = String(r.text || "").trim().slice(0, 2000);
            if (nextReplyText && nextReplyText !== String(prev.text || "") && canActorEditItem(prev, actorUser, nowMs)) {
              prev.text = nextReplyText;
              if (r.mentions !== undefined) {
                const nextMentions = sanitizeMentions(r.mentions);
                if (nextMentions.length) prev.mentions = nextMentions;
                else delete prev.mentions;
              }
              prev.editedAt = nowMs;
            }
          }
          byReplyId.set(rk, prev);
        } else {
          const newReply = { ...r };
          if (actorUser) {
            newReply.author = actorUser.name;
            newReply.authorUserId = actorUser.id;
            newReply.createdAt = nowMs;
            delete newReply.editedAt;
          }
          const cleanMentions = sanitizeMentions(r.mentions);
          if (cleanMentions.length) newReply.mentions = cleanMentions;
          else delete newReply.mentions;
          if (normActor && normTr(newReply.author) === normActor) {
            newContribsByActor += 1;
          }
          byReplyId.set(rk, newReply);
          order.push(rk);
        }
      }
      updated.replies = order.map((k) => byReplyId.get(k));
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
      const newMsg = { ...inc };
      if (actorUser) {
        newMsg.author = actorUser.name;
        newMsg.authorUserId = actorUser.id;
        newMsg.createdAt = nowMs;
        delete newMsg.editedAt;
      }
      const cleanMentions = sanitizeMentions(inc.mentions);
      if (cleanMentions.length) newMsg.mentions = cleanMentions;
      else delete newMsg.mentions;
      newMsgs.push(newMsg);
      if (normActor && normTr(newMsg.author) === normActor) {
        newContribsByActor += 1;
      }
    }
  }
  return {
    messages: [...newMsgs, ...merged],
    newContribsByActor: Math.min(5, newContribsByActor),
  };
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

function sanitizeLeaderboardForPublic(lb, includeNotebookForUserId = null) {
  const tr = getTurkeyDateInfo();
  return (Array.isArray(lb) ? lb : []).map((u) => {
    if (!u || typeof u !== "object") return u;
    const isSelf = includeNotebookForUserId != null && Number(u.userId) === Number(includeNotebookForUserId);
    const isAlive =
      u.streakMonth === tr.monthKey &&
      (u.lastCheckInDate === tr.dayKey || u.lastCheckInDate === tr.yesterdayDayKey);
    const activeDays = isAlive && Array.isArray(u.checkedInDays) ? u.checkedInDays : [];
    const monthlyXp =
      u.monthlyXpMonth === tr.monthKey
        ? Math.max(0, Number(u.monthlyXp) || 0)
        : u.monthlyXpMonth
        ? 0
        : Math.max(0, Number(u.xp) || 0);
    const copy = {
      id: u.id,
      userId: u.userId || null,
      name: u.name,
      grade: u.grade,
      xp: Number(u.xp) || 0,
      monthlyXp,
      monthlyXpMonth: u.monthlyXpMonth || tr.monthKey,
      notesCount: Number(u.notesCount) || 0,
      totalYdsCorrect: Number(u.totalYdsCorrect) || 0,
      communityContribCount: Number(u.communityContribCount) || 0,
      streak: isAlive ? activeDays.length : 0,
      streakMonth: u.streakMonth || "",
      checkedInDays: activeDays,
      lastCheckInDate: u.lastCheckInDate || "",
    };
    if (isSelf) {
      copy.notebook = Array.isArray(u.notebook) ? u.notebook : [];
      copy.savedNoteIds = Array.isArray(u.savedNoteIds) ? u.savedNoteIds : [];
      copy.wrongQuestions = Array.isArray(u.wrongQuestions) ? u.wrongQuestions : [];
      copy.skillStats = u.skillStats && typeof u.skillStats === "object" ? u.skillStats : {};
      copy.dailyStudyStats = u.dailyStudyStats || null;
      copy.solvedQuestionKeys = Array.isArray(u.solvedQuestionKeys) ? u.solvedQuestionKeys : [];
    }
    return copy;
  });
}

function mergeStudentOwnLeaderboard(
  existing,
  incoming,
  studentUser,
  voteAwards,
  validWeekKeys = new Set(),
  { newCommentsByActor = 0, newChatContribsByActor = 0 } = {}
) {
  const tr = getTurkeyDateInfo();
  const byKey = new Map();
  const order = [];

  const getKey = (u) =>
    u.userId != null ? `uid:${u.userId}` : `name:${String(u.name || "").trim().toLowerCase()}`;

  for (const u of existing) {
    if (!u || !u.name) continue;
    const k = getKey(u);
    if (!byKey.has(k)) order.push(k);
    byKey.set(k, { ...u });
  }

  // Apply legitimate helpful-vote XP awards (+15 per valid new vote) to BOTH total & monthly XP (students only — zero XP for Alumni)
  for (const [authorLower, count] of voteAwards.entries()) {
    for (const u of byKey.values()) {
      if (String(u.name || "").trim().toLowerCase() === authorLower) {
        if (isAlumniGrade(u.grade)) break;
        const delta = count * 15;
        u.xp = (Number(u.xp) || 0) + delta;
        const baseMonthly =
          u.monthlyXpMonth === tr.monthKey
            ? Math.max(0, Number(u.monthlyXp) || 0)
            : u.monthlyXpMonth
            ? 0
            : Math.max(0, Number(u.xp) || 0) - delta;
        u.monthlyXp = Math.max(0, baseMonthly) + delta;
        u.monthlyXpMonth = tr.monthKey;
        break;
      }
    }
  }

  const myKey = `uid:${studentUser.id}`;
  const legacyNameKey = `name:${String(studentUser.name || "").trim().toLowerCase()}`;
  const foldNameTrLocal = (v) =>
    String(v || "")
      .trim()
      .replace(/\s+/g, " ")
      .replace(/İ/g, "i")
      .replace(/I/g, "ı")
      .toLowerCase()
      .replace(/ç/g, "c")
      .replace(/ğ/g, "g")
      .replace(/ı/g, "i")
      .replace(/ö/g, "o")
      .replace(/ş/g, "s")
      .replace(/ü/g, "u");
  let prev = byKey.get(myKey);
  if (!prev && !isAlumniGrade(studentUser.grade)) {
    let claimKey = byKey.has(legacyNameKey) ? legacyNameKey : "";
    if (!claimKey) {
      const targetFold = foldNameTrLocal(studentUser.name);
      for (const k of order) {
        if (!k.startsWith("name:")) continue;
        const cand = byKey.get(k);
        if (cand && cand.userId == null && foldNameTrLocal(cand.name) === targetFold) {
          claimKey = k;
          break;
        }
      }
    }
    if (claimKey) {
      prev = { ...byKey.get(claimKey), userId: studentUser.id };
      byKey.delete(claimKey);
      const oldIdx = order.indexOf(claimKey);
      if (oldIdx > -1) order[oldIdx] = myKey;
      else order.push(myKey);
      byKey.set(myKey, prev);
    }
  }

  // Find authenticated student's incoming entry ONLY (cannot mutate other students)
  const myIncoming = incoming.find(
    (u) =>
      u &&
      ((u.userId != null && Number(u.userId) === Number(studentUser.id)) ||
        String(u.name || "").trim().toLowerCase() === String(studentUser.name || "").trim().toLowerCase())
  );

  const safeCommentDelta = Math.min(5, Math.max(0, Number(newCommentsByActor) || 0));
  const safeChatDelta = Math.min(5, Math.max(0, Number(newChatContribsByActor) || 0));
  let meResult = prev || null;

  if (myIncoming || safeCommentDelta > 0 || safeChatDelta > 0) {
    // 1. Authoritative Consecutive Daily Check-In (strictly ONCE per Turkey calendar day UTC+3)
    const prevSameMonth = Boolean(prev && prev.streakMonth === tr.monthKey);
    const prevDays =
      prevSameMonth && Array.isArray(prev.checkedInDays)
        ? Array.from(
            new Set(
              prev.checkedInDays
                .map(Number)
                .filter((n) => Number.isInteger(n) && n >= 1 && n <= 31)
            )
          ).sort((a, b) => a - b)
        : [];
    const alreadyCheckedToday = Boolean(
      prev && (prev.lastCheckInDate === tr.dayKey || (prevSameMonth && prevDays.includes(tr.day)))
    );
    const checkedYesterday = Boolean(
      prevSameMonth && prev && prev.lastCheckInDate === tr.yesterdayDayKey
    );
    const incomingWantsToday = Boolean(
      myIncoming &&
        (myIncoming.lastCheckInDate === tr.dayKey ||
          (myIncoming.streakMonth === tr.monthKey &&
            Array.isArray(myIncoming.checkedInDays) &&
            myIncoming.checkedInDays.map(Number).includes(tr.day)))
    );

    let nextDays = [];
    if (alreadyCheckedToday || checkedYesterday) {
      nextDays = [...prevDays];
    } else {
      // Missed 1+ days or new month -> streak resets to 0; previously earned XP is NEVER lost
      nextDays = [];
    }
    let nextLastCheckInDate = prev?.lastCheckInDate || "";
    let checkInXpDelta = 0;
    if (!alreadyCheckedToday && incomingWantsToday) {
      if (checkedYesterday) {
        // Consecutive day -> extend streak
        if (!nextDays.includes(tr.day)) {
          nextDays.push(tr.day);
          nextDays.sort((a, b) => a - b);
        }
      } else {
        // First day or missed a day -> start fresh at Day 1
        nextDays = [tr.day];
      }
      nextLastCheckInDate = tr.dayKey;
      const sc = nextDays.length;
      checkInXpDelta = sc > 0 && sc % 30 === 0 ? 100 : sc > 0 && sc % 5 === 0 ? 75 : 20;
    }

    // 2. Authoritative YDS Quiz XP (strictly ONCE per unique valid question per active week)
    const weekPrefix = `${tr.weekNumber}:`;
    const prevSolvedSet = new Set(
      (Array.isArray(prev?.solvedQuestionKeys) ? prev.solvedQuestionKeys : []).filter(
        (k) => typeof k === "string" && k.startsWith(weekPrefix)
      )
    );
    let newlySolvedCount = 0;
    if (myIncoming && Array.isArray(myIncoming.solvedQuestionKeys)) {
      for (const rawKey of myIncoming.solvedQuestionKeys) {
        const k = String(rawKey || "").trim();
        if (k.startsWith(weekPrefix) && validWeekKeys.has(k) && !prevSolvedSet.has(k)) {
          prevSolvedSet.add(k);
          newlySolvedCount += 1;
        }
      }
    }
    const ydsXpDelta = newlySolvedCount * 50;

    // 3. Authoritative Note Comment XP (+15 per genuinely new comment, capped at 5/req)
    const actorIsAlumni = isAlumniGrade(prev?.grade || studentUser.grade);
    const commentXpDelta = safeCommentDelta * 15;
    const totalXpDelta = actorIsAlumni ? 0 : checkInXpDelta + ydsXpDelta + commentXpDelta;
    const prevMonthlyXp = prev
      ? prev.monthlyXpMonth === tr.monthKey
        ? Math.max(0, Number(prev.monthlyXp) || 0)
        : prev.monthlyXpMonth
        ? 0
        : Math.max(0, Number(prev.xp) || 0)
      : 0;

    const updated = {
      id: prev?.id || myIncoming?.id || Date.now(),
      userId: studentUser.id,
      name: studentUser.name,
      // Keep academic year authoritative from /api/auth/update-grade & admin override
      grade: prev?.grade || studentUser.grade,
      xp: actorIsAlumni ? 0 : (Number(prev?.xp) || 0) + totalXpDelta,
      monthlyXp: actorIsAlumni ? 0 : prevMonthlyXp + totalXpDelta,
      monthlyXpMonth: tr.monthKey,
      // notesCount is authoritative from server/admin approval
      notesCount: Number(prev?.notesCount) || 0,
      totalYdsCorrect: (Number(prev?.totalYdsCorrect) || 0) + newlySolvedCount,
      communityContribCount: (Number(prev?.communityContribCount) || 0) + safeCommentDelta + safeChatDelta,
      streakMonth: actorIsAlumni ? "" : tr.monthKey,
      checkedInDays: actorIsAlumni ? [] : nextDays,
      streak: actorIsAlumni ? 0 : nextDays.length,
      lastCheckInDate: actorIsAlumni ? "" : nextLastCheckInDate,
      solvedQuestionKeys: Array.from(prevSolvedSet).slice(0, 250),
      // Authoritatively accept the authenticated student's OWN notebook/savedNotes/mistakes so deletions permanently persist!
      notebook:
        myIncoming && Array.isArray(myIncoming.notebook)
          ? myIncoming.notebook
          : Array.isArray(prev?.notebook)
          ? prev.notebook
          : [],
      savedNoteIds:
        myIncoming && Array.isArray(myIncoming.savedNoteIds)
          ? myIncoming.savedNoteIds.slice(0, 200)
          : Array.isArray(prev?.savedNoteIds)
          ? prev.savedNoteIds
          : [],
      wrongQuestions:
        myIncoming && Array.isArray(myIncoming.wrongQuestions)
          ? myIncoming.wrongQuestions.slice(0, 100)
          : Array.isArray(prev?.wrongQuestions)
          ? prev.wrongQuestions
          : [],
      skillStats:
        myIncoming && myIncoming.skillStats && typeof myIncoming.skillStats === "object"
          ? myIncoming.skillStats
          : prev?.skillStats && typeof prev.skillStats === "object"
          ? prev.skillStats
          : {},
      dailyStudyStats: (myIncoming && myIncoming.dailyStudyStats) || prev?.dailyStudyStats || null,
    };

    if (!byKey.has(myKey)) order.push(myKey);
    byKey.set(myKey, updated);
    meResult = updated;
  }

  return {
    leaderboard: order.map((k) => byKey.get(k)),
    me: meResult,
  };
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) {
    return jsonResponse({ status: "error", error: "Database binding missing" }, 500);
  }
  try {
    const auth = await getRequestAuth(request, env);
    const state = await loadCurrentState(env.DB);
    await ensureMonthlyRollover(env.DB, state);
    const weekly = await loadActiveWeeklySets(env.DB);

    const activeVocab = weekly.vocab && weekly.vocab.length > 0 ? weekly.vocab : state.ydsQuestions;
    const activeSkills = weekly.skills && weekly.skills.length > 0 ? weekly.skills : state.ydsSkills;

    // Strict server-side Visitor Mode: zero department notes, chat, jobs, or announcements exposed!
    if (auth.role === "visitor") {
      return jsonResponse(
        {
          status: "ok",
          access: "visitor",
          faculty: state.faculty,
          courses: state.courses,
          leaderboard: sanitizeLeaderboardForPublic(state.leaderboard, null),
          monthlyChampions: state.monthlyChampions,
          ydsQuestions: activeVocab.slice(0, 1),
          ydsSkills: activeSkills.slice(0, 1),
          totalVocabCount: activeVocab.length,
          totalSkillsCount: activeSkills.length,
          weeklyMeta: weekly.weeklyMeta,
          notes: [],
          chatMessages: [],
          announcements: [],
          jobs: [],
          mediaPosts: [],
          alumniProfiles: [],
          flaggedQuestions: [],
        },
        200
      );
    }

    if (auth.role === "student") {
      return jsonResponse(
        {
          status: "ok",
          access: "student",
          user: auth.user,
          faculty: state.faculty,
          courses: state.courses,
          leaderboard: sanitizeLeaderboardForPublic(state.leaderboard, auth.user.id),
          monthlyChampions: state.monthlyChampions,
          ydsQuestions: activeVocab,
          ydsSkills: activeSkills,
          totalVocabCount: activeVocab.length,
          totalSkillsCount: activeSkills.length,
          weeklyMeta: weekly.weeklyMeta,
          notes: state.notes,
          chatMessages: state.chatMessages,
          announcements: state.announcements,
          jobs: state.jobs,
          mediaPosts: state.mediaPosts,
          alumniProfiles: (state.alumniProfiles || []).filter(
            (p) => p && (p.status === "approved" || Number(p.userId) === Number(auth.user.id))
          ),
          flaggedQuestions: [],
        },
        200
      );
    }

    // Admin sees everything
    return jsonResponse(
      {
        status: "ok",
        access: "admin",
        faculty: state.faculty,
        courses: state.courses,
        leaderboard: state.leaderboard,
        monthlyChampions: state.monthlyChampions,
        ydsQuestions: activeVocab,
        ydsSkills: activeSkills,
        totalVocabCount: activeVocab.length,
        totalSkillsCount: activeSkills.length,
        weeklyMeta: weekly.weeklyMeta,
        notes: state.notes,
        chatMessages: state.chatMessages,
        announcements: state.announcements,
        jobs: state.jobs,
        mediaPosts: state.mediaPosts,
        alumniProfiles: state.alumniProfiles || [],
        flaggedQuestions: state.flaggedQuestions,
      },
      200
    );
  } catch (err) {
    return jsonResponse({ status: "error", error: String(err?.message || err) }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) {
    return jsonResponse({ status: "error", error: "Database binding missing" }, 500);
  }

  const auth = await getRequestAuth(request, env);
  if (auth.role === "visitor") {
    return jsonResponse({ status: "error", error: "Member sign-in required to save changes." }, 401);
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
    const current = await loadCurrentState(env.DB);
    const now = Date.now();
    await ensureMonthlyRollover(env.DB, current, now);
    const trNow = getTurkeyDateInfo(now);
    const statements = [];

    const upsertStmt = env.DB.prepare(
      "INSERT INTO portal_state (key, data_json, updated_at) VALUES (?, ?, ?) " +
        "ON CONFLICT(key) DO UPDATE SET data_json=excluded.data_json, updated_at=excluded.updated_at"
    );

    let sanitizedMe = null;

    if (auth.role === "admin") {
      for (const key of ALL_KEYS) {
        if (key === "leaderboard" && Array.isArray(body.leaderboard)) {
          const normalizedLb = body.leaderboard.map((u) => {
            if (!u || typeof u !== "object") return u;
            return {
              ...u,
              monthlyXpMonth: u.monthlyXpMonth || trNow.monthKey,
              monthlyXp: Math.max(0, Number(u.monthlyXp) || 0),
            };
          });
          statements.push(upsertStmt.bind("leaderboard", JSON.stringify(normalizedLb), now));
        } else if (Array.isArray(body[key])) {
          statements.push(upsertStmt.bind(key, JSON.stringify(body[key]), now));
        }
      }
    } else {
      let voteAwards = new Map();
      let newCommentsByActor = 0;
      let newChatContribsByActor = 0;
      const actorName = auth.user?.name || "";

      if (Array.isArray(body.notes)) {
        const res = mergeNotes(current.notes, body.notes, actorName);
        voteAwards = res.newlyAddedVotesByAuthor;
        newCommentsByActor = res.newCommentsByActor;
        statements.push(upsertStmt.bind("notes", JSON.stringify(res.notes), now));
      }
      if (Array.isArray(body.announcements)) {
        statements.push(
          upsertStmt.bind("announcements", JSON.stringify(mergePendingItems(current.announcements, body.announcements)), now)
        );
      }
      if (Array.isArray(body.jobs)) {
        statements.push(
          upsertStmt.bind("jobs", JSON.stringify(mergePendingItems(current.jobs, body.jobs)), now)
        );
      }
      if (Array.isArray(body.mediaPosts)) {
        statements.push(
          upsertStmt.bind(
            "mediaPosts",
            JSON.stringify(mergeMediaPosts(current.mediaPosts, body.mediaPosts, actorName, auth.user, now)),
            now
          )
        );
      }
      if (Array.isArray(body.alumniProfiles)) {
        statements.push(
          upsertStmt.bind(
            "alumniProfiles",
            JSON.stringify(mergeAlumniProfiles(current.alumniProfiles, body.alumniProfiles, auth.user, now)),
            now
          )
        );
      }
      if (Array.isArray(body.chatMessages)) {
        const chatRes = mergeChatMessages(current.chatMessages, body.chatMessages, actorName, auth.user, now);
        newChatContribsByActor = chatRes.newContribsByActor;
        statements.push(upsertStmt.bind("chatMessages", JSON.stringify(chatRes.messages), now));
      }
      if (Array.isArray(body.flaggedQuestions)) {
        statements.push(
          upsertStmt.bind(
            "flaggedQuestions",
            JSON.stringify(mergeFlaggedQuestions(current.flaggedQuestions, body.flaggedQuestions)),
            now
          )
        );
      }
      if (Array.isArray(body.leaderboard) || voteAwards.size > 0 || newCommentsByActor > 0 || newChatContribsByActor > 0) {
        const weekly = await loadActiveWeeklySets(env.DB);
        const activeVocab = weekly.vocab && weekly.vocab.length > 0 ? weekly.vocab : current.ydsQuestions;
        const activeSkills = weekly.skills && weekly.skills.length > 0 ? weekly.skills : current.ydsSkills;
        const weekNum = weekly.weeklyMeta.weekNumber;
        const validWeekKeys = new Set();
        for (const q of activeVocab) {
          if (q && q.id != null) validWeekKeys.add(`${weekNum}:vocab:${q.id}`);
        }
        for (const q of activeSkills) {
          if (q && q.id != null) validWeekKeys.add(`${weekNum}:skills:${q.id}`);
        }

        const lbRes = mergeStudentOwnLeaderboard(
          current.leaderboard,
          Array.isArray(body.leaderboard) ? body.leaderboard : [],
          auth.user,
          voteAwards,
          validWeekKeys,
          { newCommentsByActor, newChatContribsByActor }
        );
        statements.push(upsertStmt.bind("leaderboard", JSON.stringify(lbRes.leaderboard), now));
        if (lbRes.me) {
          sanitizedMe = sanitizeLeaderboardForPublic([lbRes.me], auth.user.id)[0] || null;
        }
      }
    }

    if (statements.length > 0) {
      await env.DB.batch(statements);
    }

    return jsonResponse(
      {
        status: "ok",
        updatedAt: now,
        role: auth.role,
        isAdmin: auth.role === "admin",
        ...(sanitizedMe ? { me: sanitizedMe } : {}),
      },
      200
    );
  } catch (err) {
    return jsonResponse({ status: "error", error: String(err?.message || err) }, 500);
  }
}
