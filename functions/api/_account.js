const DELETED_LABEL = "Deleted Member";

function norm(value) {
  return String(value || "").trim().toLocaleLowerCase("tr-TR");
}

function safeParseArray(raw) {
  try {
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function purgeUserAccount(db, user) {
  const userId = Number(user?.id);
  const targetNorm = norm(user?.name);
  const now = Date.now();

  await db.prepare("DELETE FROM password_resets WHERE user_id = ?").bind(userId).run();
  await db.prepare("DELETE FROM users WHERE id = ?").bind(userId).run();

  const { results } = await db
    .prepare(
      "SELECT key, data_json FROM portal_state WHERE key IN ('leaderboard', 'monthlyChampions', 'notes', 'chatMessages', 'announcements', 'jobs', 'mediaPosts', 'alumniProfiles')"
    )
    .all();

  const stateMap = new Map();
  for (const row of results || []) {
    stateMap.set(row.key, safeParseArray(row.data_json));
  }

  let leaderboardRemoved = 0;
  const anonymizedCollections = [];

  // 1. Remove user's leaderboard entry (including private notebook, saved notes, stats)
  if (stateMap.has("leaderboard")) {
    const lb = stateMap.get("leaderboard");
    const nextLb = lb.filter((entry) => {
      const match = entry && Number(entry.userId) === userId;
      if (match) leaderboardRemoved += 1;
      return !match;
    });
    if (leaderboardRemoved > 0) {
      await db
        .prepare(
          "INSERT INTO portal_state (key, data_json, updated_at) VALUES ('leaderboard', ?, ?) " +
            "ON CONFLICT(key) DO UPDATE SET data_json=excluded.data_json, updated_at=excluded.updated_at"
        )
        .bind(JSON.stringify(nextLb), now)
        .run();
    }
  }

  // 1b. Anonymize past Monthly Champion records (KVKK erasure)
  if (stateMap.has("monthlyChampions")) {
    let champsChanged = false;
    const nextChamps = stateMap.get("monthlyChampions").map((c) => {
      if (!c || typeof c !== "object") return c;
      const matchesId = c.userId != null && Number(c.userId) === userId;
      const matchesName = Boolean(targetNorm && norm(c.name) === targetNorm);
      if (matchesId || matchesName) {
        champsChanged = true;
        return { ...c, name: DELETED_LABEL, userId: null };
      }
      return c;
    });
    if (champsChanged) {
      await db
        .prepare(
          "INSERT INTO portal_state (key, data_json, updated_at) VALUES ('monthlyChampions', ?, ?) " +
            "ON CONFLICT(key) DO UPDATE SET data_json=excluded.data_json, updated_at=excluded.updated_at"
        )
        .bind(JSON.stringify(nextChamps), now)
        .run();
      anonymizedCollections.push("monthlyChampions");
    }
  }

  // 2. Anonymize shared notes, helpful votes, comments & reactions
  if (targetNorm && stateMap.has("notes")) {
    let changed = false;
    const nextNotes = stateMap.get("notes").map((note) => {
      if (!note || typeof note !== "object") return note;
      let updated = { ...note };
      if (norm(updated.author) === targetNorm) {
        updated.author = DELETED_LABEL;
        changed = true;
      }
      if (Array.isArray(updated.helpfulVotes)) {
        const filtered = updated.helpfulVotes.filter((v) => norm(v) !== targetNorm);
        if (filtered.length !== updated.helpfulVotes.length) {
          updated.helpfulVotes = filtered;
          changed = true;
        }
      }
      if (Array.isArray(updated.helpfulVoters)) {
        const filtered = updated.helpfulVoters.filter((v) => norm(v) !== targetNorm);
        if (filtered.length !== updated.helpfulVoters.length) {
          updated.helpfulVoters = filtered;
          changed = true;
        }
      }
      if (Array.isArray(updated.comments)) {
        updated.comments = updated.comments.map((c) => {
          if (!c || typeof c !== "object") return c;
          let cu = { ...c };
          if (norm(cu.author) === targetNorm) {
            cu.author = DELETED_LABEL;
            changed = true;
          }
          if (cu.reactions && typeof cu.reactions === "object" && !Array.isArray(cu.reactions)) {
            const nextReactions = { ...cu.reactions };
            for (const [emoji, voters] of Object.entries(nextReactions)) {
              if (Array.isArray(voters)) {
                const filtered = voters.filter((v) => norm(v) !== targetNorm);
                if (filtered.length !== voters.length) {
                  nextReactions[emoji] = filtered;
                  changed = true;
                }
              }
            }
            cu.reactions = nextReactions;
          }
          return cu;
        });
      }
      return updated;
    });
    if (changed) {
      anonymizedCollections.push("notes");
      await db
        .prepare(
          "INSERT INTO portal_state (key, data_json, updated_at) VALUES ('notes', ?, ?) " +
            "ON CONFLICT(key) DO UPDATE SET data_json=excluded.data_json, updated_at=excluded.updated_at"
        )
        .bind(JSON.stringify(nextNotes), now)
        .run();
    }
  }

  // 3. Anonymize chatMessages, replies, and scrub mentions (KVKK erasure)
  if (stateMap.has("chatMessages")) {
    let changed = false;
    const scrubMentions = (list) => {
      if (!Array.isArray(list)) return { next: list, removed: false };
      const filtered = list.filter((m) => {
        if (!m || typeof m !== "object") return false;
        const matchesId = m.userId != null && Number(m.userId) === userId;
        const matchesName = Boolean(targetNorm && norm(m.name) === targetNorm);
        return !matchesId && !matchesName;
      });
      return { next: filtered, removed: filtered.length !== list.length };
    };
    const nextChats = stateMap.get("chatMessages").map((msg) => {
      if (!msg || typeof msg !== "object") return msg;
      let updated = { ...msg };
      const msgMatchesId = updated.authorUserId != null && Number(updated.authorUserId) === userId;
      const msgMatchesName = Boolean(targetNorm && norm(updated.author) === targetNorm);
      if (msgMatchesId || msgMatchesName) {
        updated.author = DELETED_LABEL;
        updated.authorUserId = null;
        changed = true;
      }
      if (Array.isArray(updated.mentions)) {
        const res = scrubMentions(updated.mentions);
        if (res.removed) {
          if (res.next.length > 0) updated.mentions = res.next;
          else delete updated.mentions;
          changed = true;
        }
      }
      if (Array.isArray(updated.replies)) {
        updated.replies = updated.replies.map((r) => {
          if (!r || typeof r !== "object") return r;
          let ru = { ...r };
          const rMatchesId = ru.authorUserId != null && Number(ru.authorUserId) === userId;
          const rMatchesName = Boolean(targetNorm && norm(ru.author) === targetNorm);
          if (rMatchesId || rMatchesName) {
            ru.author = DELETED_LABEL;
            ru.authorUserId = null;
            changed = true;
          }
          if (Array.isArray(ru.mentions)) {
            const rRes = scrubMentions(ru.mentions);
            if (rRes.removed) {
              if (rRes.next.length > 0) ru.mentions = rRes.next;
              else delete ru.mentions;
              changed = true;
            }
          }
          return ru;
        });
      }
      return updated;
    });
    if (changed) {
      anonymizedCollections.push("chatMessages");
      await db
        .prepare(
          "INSERT INTO portal_state (key, data_json, updated_at) VALUES ('chatMessages', ?, ?) " +
            "ON CONFLICT(key) DO UPDATE SET data_json=excluded.data_json, updated_at=excluded.updated_at"
        )
        .bind(JSON.stringify(nextChats), now)
        .run();
    }
  }

  // 4. Anonymize announcements & jobs
  for (const key of ["announcements", "jobs"]) {
    if (!targetNorm || !stateMap.has(key)) continue;
    let changed = false;
    const nextItems = stateMap.get(key).map((item) => {
      if (!item || typeof item !== "object") return item;
      if (norm(item.author) === targetNorm) {
        changed = true;
        return { ...item, author: DELETED_LABEL };
      }
      return item;
    });
    if (changed) {
      anonymizedCollections.push(key);
      await db
        .prepare(
          "INSERT INTO portal_state (key, data_json, updated_at) VALUES (?, ?, ?) " +
            "ON CONFLICT(key) DO UPDATE SET data_json=excluded.data_json, updated_at=excluded.updated_at"
        )
        .bind(key, JSON.stringify(nextItems), now)
        .run();
    }
  }

  // 5. Anonymize mediaPosts, comments & reactions
  if (targetNorm && stateMap.has("mediaPosts")) {
    let changed = false;
    const nextMedia = stateMap.get("mediaPosts").map((post) => {
      if (!post || typeof post !== "object") return post;
      let updated = { ...post };
      if (norm(updated.author) === targetNorm) {
        updated.author = DELETED_LABEL;
        changed = true;
      }
      if (Array.isArray(updated.comments)) {
        updated.comments = updated.comments.map((c) => {
          if (!c || typeof c !== "object") return c;
          let cu = { ...c };
          if (norm(cu.author) === targetNorm) {
            cu.author = DELETED_LABEL;
            changed = true;
          }
          if (cu.reactions && typeof cu.reactions === "object" && !Array.isArray(cu.reactions)) {
            const nextReactions = { ...cu.reactions };
            for (const [emoji, voters] of Object.entries(nextReactions)) {
              if (Array.isArray(voters)) {
                const filtered = voters.filter((v) => norm(v) !== targetNorm);
                if (filtered.length !== voters.length) {
                  if (filtered.length > 0) nextReactions[emoji] = filtered;
                  else delete nextReactions[emoji];
                  changed = true;
                }
              }
            }
            cu.reactions = nextReactions;
          }
          return cu;
        });
      }
      return updated;
    });
    if (changed) {
      anonymizedCollections.push("mediaPosts");
      await db
        .prepare(
          "INSERT INTO portal_state (key, data_json, updated_at) VALUES ('mediaPosts', ?, ?) " +
            "ON CONFLICT(key) DO UPDATE SET data_json=excluded.data_json, updated_at=excluded.updated_at"
        )
        .bind(JSON.stringify(nextMedia), now)
        .run();
    }
  }

  // 6. Remove deleted user's Alumni Network profile card & reaction votes (KVKK erasure)
  if (stateMap.has("alumniProfiles")) {
    const ap = stateMap.get("alumniProfiles");
    let apChanged = false;
    const nextAp = ap
      .filter((p) => {
        if (!p || typeof p !== "object") return false;
        const matchesId = p.userId != null && Number(p.userId) === userId;
        const matchesName = p.userId == null && Boolean(targetNorm && norm(p.name) === targetNorm);
        if (matchesId || matchesName) {
          apChanged = true;
          return false;
        }
        return true;
      })
      .map((p) => {
        if (!targetNorm || !p.reactions || typeof p.reactions !== "object" || Array.isArray(p.reactions)) return p;
        const nextReactions = { ...p.reactions };
        let rChanged = false;
        for (const [emoji, voters] of Object.entries(nextReactions)) {
          if (Array.isArray(voters)) {
            const filtered = voters.filter((v) => norm(v) !== targetNorm);
            if (filtered.length !== voters.length) {
              rChanged = true;
              apChanged = true;
              if (filtered.length > 0) nextReactions[emoji] = filtered;
              else delete nextReactions[emoji];
            }
          }
        }
        return rChanged ? { ...p, reactions: nextReactions } : p;
      });
    if (apChanged) {
      anonymizedCollections.push("alumniProfiles");
      await db
        .prepare(
          "INSERT INTO portal_state (key, data_json, updated_at) VALUES ('alumniProfiles', ?, ?) " +
            "ON CONFLICT(key) DO UPDATE SET data_json=excluded.data_json, updated_at=excluded.updated_at"
        )
        .bind(JSON.stringify(nextAp), now)
        .run();
    }
  }

  // 7. Anonymize department_memories authored by deleted user (safe if table not yet created)
  try {
    await db
      .prepare(
        "UPDATE department_memories SET author_name = ?, author_user_id = NULL WHERE author_user_id = ? OR LOWER(author_name) = ?"
      )
      .bind(DELETED_LABEL, userId, targetNorm)
      .run();
  } catch {
    // Table may not exist yet
  }

  // 8. Delete alumni_stories authored by deleted user & scrub reaction votes (KVKK erasure)
  try {
    await db
      .prepare("DELETE FROM alumni_stories WHERE author_user_id = ?")
      .bind(userId)
      .run();
    const { results: storyRows } = await db
      .prepare("SELECT id, reactions_json FROM alumni_stories")
      .all();
    const uidKey = String(userId);
    for (const row of storyRows || []) {
      let reactions;
      try {
        reactions = JSON.parse(String(row.reactions_json || "{}"));
      } catch {
        continue;
      }
      if (!reactions || typeof reactions !== "object" || Array.isArray(reactions)) continue;
      let changed = false;
      for (const [k, voters] of Object.entries(reactions)) {
        if (Array.isArray(voters)) {
          const filtered = voters.filter((v) => String(v) !== uidKey);
          if (filtered.length !== voters.length) {
            changed = true;
            if (filtered.length > 0) reactions[k] = filtered;
            else delete reactions[k];
          }
        }
      }
      if (changed) {
        await db
          .prepare("UPDATE alumni_stories SET reactions_json = ? WHERE id = ?")
          .bind(JSON.stringify(reactions), row.id)
          .run();
      }
    }
  } catch {
    // Table may not exist yet
  }

  return { leaderboardRemoved, anonymizedCollections };
}
