const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(b64url) {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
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

async function importHmacKey(secret) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
}

export async function signAdminToken(secret) {
  const now = Date.now();
  const payload = {
    role: "admin",
    iat: now,
    exp: now + 24 * 60 * 60 * 1000,
  };
  const payloadB64 = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const sig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(payloadB64))
  );
  return `${payloadB64}.${bytesToBase64Url(sig)}`;
}

export async function verifyAdminToken(token, secret) {
  if (!token || !secret || typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return false;

  const key = await importHmacKey(secret);
  const expectedSig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(payloadB64))
  );
  const expectedSigB64 = bytesToBase64Url(expectedSig);
  const sigValid = await timingSafeEqual(sigB64, expectedSigB64);
  if (!sigValid) return false;

  try {
    const payloadJson = decoder.decode(base64UrlToBytes(payloadB64));
    const payload = JSON.parse(payloadJson);
    return payload && payload.role === "admin" && Number(payload.exp) > Date.now();
  } catch {
    return false;
  }
}

export async function isRequestAdmin(request, env) {
  const secret = env.ADMIN_SECRET || env.ADMIN_PASSWORD;
  if (!secret) return false;
  const auth = request.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return false;
  const token = auth.slice(7).trim();
  return verifyAdminToken(token, secret);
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
