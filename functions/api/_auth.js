const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function bytesToBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlToBytes(b64url) {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function sha256Hex(str) {
  const buf = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(String(str ?? ""))));
  return Array.from(buf).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function timingSafeEqual(a, b) {
  const digestA = new Uint8Array(
    await crypto.subtle.digest("SHA-256", encoder.encode(String(a ?? "")))
  );
  const digestB = new Uint8Array(
    await crypto.subtle.digest("SHA-256", encoder.encode(String(b ?? "")))
  );
  if (digestA.length !== digestB.length) return false;
  let diff = 0;
  for (let i = 0; i < digestA.length; i++) {
    diff |= digestA[i] ^ digestB[i];
  }
  return diff === 0;
}

export function randomSalt(byteLen = 16) {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export async function hashPassword(password, salt) {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(String(password)),
    { name: "PBKDF2" },
    false,
    ["deriveBits"]
  );
  const saltBytes = base64UrlToBytes(salt);
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: saltBytes,
      iterations: 100000,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  return bytesToBase64Url(new Uint8Array(bits));
}

export async function verifyPassword(password, salt, expectedHash) {
  if (!password || !salt || !expectedHash) return false;
  const computed = await hashPassword(password, salt);
  return timingSafeEqual(computed, expectedHash);
}

async function importHmacKey(secret) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
}

function getSigningSecret(env) {
  return env.ADMIN_SECRET || env.ADMIN_PASSWORD || "";
}

export async function signToken(payloadObj, secret, ttlMs) {
  const now = Date.now();
  const payload = { ...payloadObj, iat: now, exp: now + ttlMs };
  const payloadB64 = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const sig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(payloadB64))
  );
  return `${payloadB64}.${bytesToBase64Url(sig)}`;
}

export async function verifyTokenPayload(token, secret) {
  if (!token || !secret || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const key = await importHmacKey(secret);
  const expectedSig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(payloadB64))
  );
  const sigValid = await timingSafeEqual(sigB64, bytesToBase64Url(expectedSig));
  if (!sigValid) return null;

  try {
    const payload = JSON.parse(decoder.decode(base64UrlToBytes(payloadB64)));
    if (!payload || Number(payload.exp) <= Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function signAdminToken(secret) {
  return signToken({ role: "admin" }, secret, 24 * 60 * 60 * 1000);
}

export async function signStudentToken(user, secret) {
  return signToken(
    {
      role: "student",
      userId: user.id,
      email: user.email,
      name: user.name,
      grade: user.grade,
    },
    secret,
    30 * 24 * 60 * 60 * 1000
  );
}

export async function verifyAdminToken(token, secret) {
  const payload = await verifyTokenPayload(token, secret);
  return Boolean(payload && payload.role === "admin");
}

function extractBearer(request) {
  const auth = request.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return "";
  return auth.slice(7).trim();
}

export async function isRequestAdmin(request, env) {
  const secret = getSigningSecret(env);
  if (!secret) return false;
  const token = extractBearer(request);
  return verifyAdminToken(token, secret);
}

export async function getStudentTokenUser(request, env) {
  const secret = getSigningSecret(env);
  if (!secret) return null;

  const studentHeader = (request.headers.get("X-Student-Token") || "").trim();
  const bearerToken = extractBearer(request);
  let studentPayload = studentHeader ? await verifyTokenPayload(studentHeader, secret) : null;
  if (!studentPayload && bearerToken) {
    const bp = await verifyTokenPayload(bearerToken, secret);
    if (bp?.role === "student") studentPayload = bp;
  }

  if (!studentPayload || studentPayload.role !== "student" || !studentPayload.userId) {
    return null;
  }

  if (env.DB) {
    try {
      const row = await env.DB.prepare(
        "SELECT id, email, name, grade FROM users WHERE id = ?"
      )
        .bind(studentPayload.userId)
        .first();
      if (!row) return null;
      return {
        id: row.id,
        email: row.email,
        name: row.name,
        grade: row.grade,
      };
    } catch {
      return null;
    }
  }

  return {
    id: studentPayload.userId,
    email: studentPayload.email,
    name: studentPayload.name,
    grade: studentPayload.grade,
  };
}

export async function getRequestAuth(request, env) {
  const secret = getSigningSecret(env);
  if (!secret) return { role: "visitor", user: null };

  const adminToken = extractBearer(request);
  const adminPayload = adminToken ? await verifyTokenPayload(adminToken, secret) : null;
  if (adminPayload?.role === "admin") {
    return { role: "admin", user: null };
  }

  const studentUser = await getStudentTokenUser(request, env);
  if (studentUser) {
    return { role: "student", user: studentUser };
  }

  return { role: "visitor", user: null };
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || "").trim().toLowerCase());
}

export function normalizeMemberGrade(rawGrade, rawGradYear = "") {
  const g = String(rawGrade || "").trim();
  if (["Year 1", "Year 2", "Year 3", "Year 4"].includes(g)) return g;
  if (/^alumni$/i.test(g)) {
    const yr = String(rawGradYear || "").trim();
    if (/^(19[7-9]\d|20[0-3]\d)$/.test(yr)) return `Alumni '${yr.slice(-2)}`;
    const shortM = yr.match(/^['’]?(\d{2})$/);
    if (shortM) return `Alumni '${shortM[1]}`;
    return "Alumni";
  }
  const m = g.match(/^alumni\s*[·\-•('’]?\s*(19[7-9]\d|20[0-3]\d)\s*\)?$/i);
  if (m) return `Alumni '${m[1].slice(-2)}`;
  const mShort = g.match(/^alumni\s*['’]\s*(\d{2})$/i);
  if (mShort) return `Alumni '${mShort[1]}`;
  return null;
}

export function expandAlumniYear(gradeOrYear) {
  const s = String(gradeOrYear || "").trim();
  const mFull = s.match(/(19[7-9]\d|20[0-3]\d)/);
  if (mFull) return mFull[1];
  const mShort = s.match(/['’](\d{2})\b/);
  if (mShort) return Number(mShort[1]) <= 35 ? `20${mShort[1]}` : `19${mShort[1]}`;
  return "";
}

export function isAlumniGrade(grade) {
  return /^alumni\b/i.test(String(grade || "").trim());
}

export function getTurkeyDateInfo(nowMs = Date.now()) {
  // Turkey is permanently UTC+3 (no DST)
  const trDate = new Date(nowMs + 3 * 60 * 60 * 1000);
  const year = trDate.getUTCFullYear();
  const month = trDate.getUTCMonth() + 1;
  const day = trDate.getUTCDate();
  const monthKey = `${year}-${String(month).padStart(2, "0")}`;
  const dayKey = `${monthKey}-${String(day).padStart(2, "0")}`;

  // Epoch week starting Monday (UTC+3 aligned) for deterministic weekly rotation
  const daysSinceEpoch = Math.floor((nowMs + 3 * 60 * 60 * 1000) / 86400000);
  // 1970-01-01 was Thursday (index 3 from Monday), so +3 aligns Monday = 0
  const weekNumber = Math.floor((daysSinceEpoch + 3) / 7);
  const daysUntilNextMonday = 7 - ((daysSinceEpoch + 3) % 7);

  // Yesterday in Turkey UTC+3 for consecutive daily check-in streaks
  const trYesterday = new Date(nowMs + 3 * 60 * 60 * 1000 - 86400000);
  const yesterdayDayKey = `${trYesterday.getUTCFullYear()}-${String(trYesterday.getUTCMonth() + 1).padStart(2, "0")}-${String(trYesterday.getUTCDate()).padStart(2, "0")}`;

  // Days in current Turkey calendar month
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  return { year, month, day, monthKey, dayKey, yesterdayDayKey, weekNumber, daysUntilNextMonday, daysInMonth };
}

export function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
