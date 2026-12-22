import { getTurkeyDateInfo, isValidEmail, jsonResponse, sha256Hex } from "../_auth.js";

const FREE_DAILY_EMAIL_CAP = 95; // Strictly stay under Resend's 100 free emails/day

export async function onRequestPost({ request, env }) {
  if (!env.DB) return jsonResponse({ ok: false, error: "Database unavailable" }, 500);

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const email = String(body?.email || "").trim().toLowerCase();
  if (!isValidEmail(email)) {
    return jsonResponse({ ok: false, error: "Please enter a valid email address." }, 400);
  }

  // If no free email API key is configured, guide student cleanly to Admin temporary password
  if (!env.RESEND_API_KEY) {
    return jsonResponse(
      {
        ok: true,
        emailSent: false,
        message:
          "Automatic reset emails are not enabled yet (keeping the portal 100% free). Please email nefelt.portal@gmail.com with your registered name & email to get a one-click temporary password from the NEF ELT Admin!",
      },
      200
    );
  }

  try {
    const user = await env.DB.prepare("SELECT id, email, name FROM users WHERE email = ?")
      .bind(email)
      .first();

    // Generic message prevents email enumeration
    if (!user) {
      return jsonResponse(
        {
          ok: true,
          emailSent: true,
          message: "If this email is registered, a 6-digit reset code has been sent.",
        },
        200
      );
    }

    const { dayKey } = getTurkeyDateInfo();
    const quotaRow = await env.DB.prepare("SELECT sent_count FROM email_quota WHERE day = ?")
      .bind(dayKey)
      .first();
    const currentCount = Number(quotaRow?.sent_count || 0);
    if (currentCount >= FREE_DAILY_EMAIL_CAP) {
      return jsonResponse(
        {
          ok: true,
          emailSent: false,
          message:
            "Today's free email limit has been reached to avoid any cost. Please try again tomorrow or email nefelt.portal@gmail.com with your registered name & email for a temporary password.",
        },
        200
      );
    }

    const randBytes = new Uint32Array(1);
    crypto.getRandomValues(randBytes);
    const code = String(100000 + (randBytes[0] % 900000));
    const codeHash = await sha256Hex(`${user.id}:${code}`);
    const now = Date.now();
    const expiresAt = now + 30 * 60 * 1000;

    await env.DB.prepare(
      "INSERT INTO password_resets (user_id, code_hash, expires_at, used, created_at) VALUES (?, ?, ?, 0, ?)"
    )
      .bind(user.id, codeHash, expiresAt, now)
      .run();

    const fromAddr = env.EMAIL_FROM || "NEF ELT Portal <onboarding@resend.dev>";
    const mailRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromAddr,
        to: [user.email],
        subject: "NEF ELT Portal — Password Reset Code",
        html: `<p>Hello ${user.name},</p><p>Your password reset code is:</p><h2 style="letter-spacing:4px;">${code}</h2><p>This code expires in 30 minutes. If you did not request this, you can safely ignore this email.</p>`,
      }),
    });

    if (!mailRes.ok) {
      return jsonResponse(
        {
          ok: true,
          emailSent: false,
          message: "Could not send reset email right now. Please email nefelt.portal@gmail.com with your registered name & email for a temporary password.",
        },
        200
      );
    }

    await env.DB.prepare(
      "INSERT INTO email_quota (day, sent_count) VALUES (?, 1) " +
        "ON CONFLICT(day) DO UPDATE SET sent_count = sent_count + 1"
    )
      .bind(dayKey)
      .run();

    return jsonResponse(
      {
        ok: true,
        emailSent: true,
        message: "A 6-digit reset code has been sent to your email. It expires in 30 minutes.",
      },
      200
    );
  } catch {
    return jsonResponse({ ok: false, error: "Reset request failed. Please try again." }, 500);
  }
}
