import { isRequestAdmin, jsonResponse } from "../_auth.js";
import { purgeUserAccount } from "../_account.js";

export async function onRequestPost({ request, env }) {
  if (!env.DB) return jsonResponse({ ok: false, error: "Database unavailable" }, 500);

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
  if (!userId || !Number.isInteger(userId) || userId <= 0) {
    return jsonResponse({ ok: false, error: "Valid userId is required." }, 400);
  }

  try {
    const user = await env.DB.prepare("SELECT id, email, name FROM users WHERE id = ?")
      .bind(userId)
      .first();

    if (!user) {
      return jsonResponse({ ok: false, error: "User not found." }, 404);
    }

    const result = await purgeUserAccount(env.DB, user);

    return jsonResponse(
      {
        ok: true,
        deleted: { id: user.id, name: user.name, email: user.email },
        ...result,
      },
      200
    );
  } catch {
    return jsonResponse({ ok: false, error: "Could not delete user. Please try again." }, 500);
  }
}
