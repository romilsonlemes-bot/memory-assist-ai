import { createHash } from "node:crypto";
import pool from "@/lib/db";

export async function authenticate(request: Request): Promise<string | Response> {
  const match = /^Bearer ([a-f0-9]{64})$/i.exec(
    request.headers.get("authorization") ?? ""
  );

  if (match) {
    const hash = createHash("sha256").update(match[1]).digest();
    const { rows } = await pool.query<{ assisted_user_id: string }>(
      `SELECT assisted_user_id FROM assisted_user_tokens
       WHERE token_hash = $1 AND expires_at > NOW()`,
      [hash]
    );
    if (rows.length) return rows[0].assisted_user_id;
  }

  return Response.json(
    { error: "Authentication required" },
    {
      status: 401,
      headers: { "WWW-Authenticate": "Bearer", "Cache-Control": "no-store" },
    }
  );
}
