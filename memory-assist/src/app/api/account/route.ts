import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { currentAccount, digest, failure, json } from "@/lib/auth";
import pool from "@/lib/db";

import { consumeCode, limited, matches, passwordHash, resetPassword, sendCode, validEmail, verificationRequired } from "@/lib/identity";

async function signIn(input: Record<string, string>) {
  const email = input.email?.trim().toLowerCase();
  const { password, role } = input;
  if (!email || !validEmail(email) || !password || password.length > 256)
    return failure("Enter a valid email and password.");
  if (await limited("auth:" + email, 12)) return failure("Please try again in 15 minutes.", 429);

  let hash: string;
  let id: string;
  if (input.action === "register") {
    const name = input.name?.trim();
    if (!name || name.length > 100 || !["assisted", "caregiver"].includes(role))
      return failure("Enter your name and select an account type.");
    if (password.length < 12) return failure("Use at least 12 characters.");
    if (verificationRequired && !await consumeCode(email, "verify", input.code))
      return failure("Enter a valid verification code.");
    hash = await passwordHash(password);
    // Register the profile and credentials atomically, including on duplicate email.
    const result = await pool.query(
      `WITH profile AS (
         INSERT INTO assisted_users(full_name) SELECT $1 WHERE $2::text = 'assisted'
         RETURNING id
       )
       INSERT INTO accounts(full_name, role, email, password_hash, assisted_user_id, verified_at)
       VALUES ($1, $2, $3, $4, (SELECT id FROM profile), CASE WHEN $5 THEN NOW() END) RETURNING id`,
      [name, role, email, hash, verificationRequired]
    );
    id = result.rows[0].id;
  } else {
    const { rows } = await pool.query("SELECT id,password_hash,verified_at FROM accounts WHERE email=$1", [email]);
    hash = rows[0]?.password_hash;
    if (!await matches(password, hash)) return failure("Incorrect email or password.", 401);
    id = rows[0].id;
    if (verificationRequired && !rows[0].verified_at) {
      if (!await consumeCode(email, "verify", input.code, id))
        return failure("Verify your email to finish signing in.", 403);
      await pool.query("UPDATE accounts SET verified_at=NOW() WHERE id=$1", [id]);
    }
  }

  const token = randomBytes(32).toString("hex");
  const session = await pool.query(
    `INSERT INTO account_sessions(token_hash, account_id)
     SELECT $1,id FROM accounts WHERE id=$2 AND password_hash=$3 FOR SHARE`,
    [digest(token), id, hash]);
  if (!session.rowCount) return failure("Sign in again.", 401);
  const response = json({ ok: true });
  response.cookies.set("session", token, {
    httpOnly: true, secure: process.env.NODE_ENV === "production",
    sameSite: "lax", path: "/", maxAge: 86400,
  });
  return response;
}

export async function GET(request: NextRequest) {
  const account = await currentAccount(request);
  if (!account) return json({ account: null, links: [], ...(verificationRequired && { verificationRequired }) });
  const caregiver = account.role === "caregiver";
  const links = await pool.query(
    caregiver
      ? `SELECT a.assisted_user_id AS id, a.full_name, l.can_manage FROM caregiver_links l
         JOIN accounts a USING (assisted_user_id) WHERE l.caregiver_id=$1 ORDER BY a.full_name`
      : `SELECT a.id, a.full_name, l.can_manage FROM caregiver_links l
         JOIN accounts a ON a.id=l.caregiver_id WHERE l.assisted_user_id=$1 ORDER BY a.full_name`,
    [caregiver ? account.id : account.assisted_user_id]
  );
  return json({ account, links: links.rows });
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if ((origin && origin !== (process.env.APP_ORIGIN || `${request.nextUrl.protocol}//${request.headers.get("host")}`)) ||
      request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return failure("Expected a same-origin JSON request.", 403);

  if (Number(request.headers.get("content-length")) > 8192) return failure("Request too large.", 413);
  const input = await request.json().catch(() => null);
  if (!input || typeof input !== "object" || Object.values(input).some(v => typeof v !== "string"))
    return failure("Invalid request.");

  try {
    const { action } = input;
    if (["register", "login", "sendCode", "reset"].includes(action)) {
      if (verificationRequired) {
        const client = process.env.TRUST_PROXY === "true" ? request.headers.get("x-real-ip") : "all";
        if (await limited("client:" + client, 60)) return failure("Please try again later.", 429);
      }
      if (action === "register" || action === "login") return await signIn(input);
      const email = input.email?.trim().toLowerCase();
      if (!email || !validEmail(email)) return failure("Enter a valid email.");
      if (action === "reset") return await resetPassword(email, input.code, input.password);
      if (!["verify", "reset"].includes(input.purpose)) return failure("Invalid purpose.");
      return await sendCode(email, input.purpose);
    }
    if (action === "logout") {
      const token = request.cookies.get("session")?.value;
      if (token) await pool.query("DELETE FROM account_sessions WHERE token_hash=$1", [digest(token)]);
      const response = json({ ok: true });
      response.cookies.delete("session");
      return response;
    }

    const account = await currentAccount(request);
    if (!account) return failure("Sign in first.", 401);
    if (await limited("account:" + account.id, 100)) return failure("Please try again later.", 429);
    if (action === "deleteAccount") {
      if (!input.password || await limited("delete:" + account.id, 5)) return failure("Check your password or try later.", 403);
      const { rows } = await pool.query("SELECT password_hash FROM accounts WHERE id=$1", [account.id]);
      const hash = rows[0]?.password_hash;
      if (!await matches(input.password, hash)) return failure("Incorrect password.", 403);
      const deleted = await pool.query(account.assisted_user_id
        ? "DELETE FROM assisted_users WHERE id=(SELECT assisted_user_id FROM accounts WHERE id=$1 AND password_hash=$2)"
        : "DELETE FROM accounts WHERE id=$1 AND password_hash=$2", [account.id, hash]);
      if (!deleted.rowCount) return failure("Sign in again.", 401);
      const response = json({ ok: true });
      response.cookies.delete("session");
      return response;
    }
    if (action === "permission") {
      if (account.role !== "assisted") return failure("Only assisted users can change access.", 403);
      if (!["edit", "read"].includes(input.access)) return failure("Invalid permission.");
      const result = await pool.query(
        "UPDATE caregiver_links SET can_manage=$1 WHERE assisted_user_id=$2 AND caregiver_id::text=$3",
        [input.access === "edit", account.assisted_user_id, input.id]
      );
      return result.rowCount ? json({ ok: true }) : failure("Connection not found.", 404);
    }
    if (action === "invite") {
      if (account.role !== "caregiver") return failure("Only caregivers can create codes.", 403);
      const code = randomBytes(16).toString("hex");
      await pool.query(
        `INSERT INTO caregiver_codes(caregiver_id, code_hash) VALUES ($1,$2)
         ON CONFLICT (caregiver_id) DO UPDATE SET code_hash=excluded.code_hash,
         expires_at=excluded.expires_at`, [account.id, digest(code)]
      );
      return json({ code });
    }
    if (action === "link") {
      if (account.role !== "assisted") return failure("Only assisted users can accept codes.", 403);
      if (!input.code?.trim()) return failure("Enter a code.");
      const result = await pool.query(
        `WITH redeemed AS (
           DELETE FROM caregiver_codes WHERE code_hash=$1 AND expires_at > NOW()
           RETURNING caregiver_id
         )
         INSERT INTO caregiver_links(caregiver_id, assisted_user_id)
         SELECT caregiver_id, $2 FROM redeemed ON CONFLICT DO NOTHING`,
        [digest(input.code.trim()), account.assisted_user_id]
      );
      if (!result.rowCount) return failure("Code invalid, expired or already linked.");
    } else if (action === "unlink") {
      const caregiver = account.role === "caregiver";
      const result = await pool.query(
        "DELETE FROM caregiver_links WHERE caregiver_id::text=$1 AND assisted_user_id::text=$2",
        caregiver ? [account.id, input.id] : [input.id, account.assisted_user_id]
      );
      if (!result.rowCount) return failure("Connection not found.", 404);
    } else return failure("Unknown action.");
    return json({ ok: true });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") return failure("Email already registered.", 409);
    return failure("Unable to update account.", 500);
  }
}
