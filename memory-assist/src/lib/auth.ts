import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";

export const digest = (value: string) => createHash("sha256").update(value).digest();
export const json = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
export const failure = (error: string, status = 400) => json({ error }, status);

export type Account = {
  id: string;
  email: string;
  full_name: string;
  role: "assisted" | "caregiver";
  assisted_user_id: string | null;
};

export async function currentAccount(request: NextRequest): Promise<Account | null> {
  const token = request.cookies.get("session")?.value;
  if (!token) return null;
  const { rows } = await pool.query<Account>(
    `SELECT a.id, a.full_name, a.email, a.role, a.assisted_user_id
     FROM account_sessions s JOIN accounts a ON a.id = s.account_id
     WHERE s.token_hash = $1 AND s.expires_at > NOW() AND (NOT $2 OR a.verified_at IS NOT NULL)`,
    [digest(token), process.env.NODE_ENV === "production" || process.env.REQUIRE_EMAIL_VERIFICATION === "true"]
  );
  return rows[0] ?? null;
}

export async function authenticate(request: NextRequest): Promise<string | Response> {
  const authorization = request.headers.get("authorization");
  const target = request.nextUrl.searchParams.get("assistedUserId");
  let owner: string | undefined;
  if (authorization !== null) {
    const match = /^Bearer ([a-f0-9]{64})$/i.exec(authorization);
    if (match) {
      const { rows } = await pool.query(
        `SELECT assisted_user_id FROM assisted_user_tokens
         WHERE token_hash = $1 AND expires_at > NOW()`, [digest(match[1])]
      );
      owner = rows[0]?.assisted_user_id;
    }
  } else {
    const account = await currentAccount(request);
    if (account?.role === "caregiver") {
      if (!target) return failure("Choose an assisted user with assistedUserId.");
      const { rows } = await pool.query(
        `SELECT assisted_user_id FROM caregiver_links
         WHERE caregiver_id = $1 AND assisted_user_id::text = $2`, [account.id, target]
      );
      return rows[0]?.assisted_user_id ?? failure("Access denied.", 403);
    }
    owner = account?.assisted_user_id ?? undefined;
  }
  if (!owner) {
    const response = failure("Authentication required", 401);
    response.headers.set("WWW-Authenticate", "Bearer");
    return response;
  }
  return target !== null && target !== owner ? failure("Access denied.", 403) : owner;
}
