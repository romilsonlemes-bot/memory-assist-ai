import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { NextRequest } from "next/server";
import { currentAccount, digest, failure, json } from "@/lib/auth";
import pool from "@/lib/db";

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 ** 2 },
      (error, key) => error ? reject(error) : resolve(key));
  });
}

async function signIn(input: Record<string, string>) {
  const email = input.email?.trim().toLowerCase();
  const { password, role } = input;
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      || !password || password.length > 256) return failure("Enter a valid email and password.");

  let id: string;
  if (input.action === "register") {
    const name = input.name?.trim();
    if (!name || name.length > 100 || !["assisted", "caregiver"].includes(role))
      return failure("Enter your name and select an account type.");
    if (password.length < 12) return failure("Use at least 12 characters.");
    const salt = randomBytes(16).toString("hex");
    const hash = salt + ":" + (await derive(password, salt)).toString("hex");
    // Register the profile and credentials atomically, including on duplicate email.
    const result = await pool.query(
      `WITH profile AS (
         INSERT INTO assisted_users(full_name) SELECT $1 WHERE $2::text = 'assisted'
         RETURNING id
       )
       INSERT INTO accounts(full_name, role, email, password_hash, assisted_user_id)
       VALUES ($1, $2, $3, $4, (SELECT id FROM profile)) RETURNING id`,
      [name, role, email, hash]
    );
    id = result.rows[0].id;
  } else {
    const { rows } = await pool.query("SELECT id, password_hash FROM accounts WHERE email=$1", [email]);
    const [salt, hash] = rows[0]?.password_hash.split(":") ?? ["missing", ""];
    const key = await derive(password, salt);
    if (!rows.length || !timingSafeEqual(key, Buffer.from(hash, "hex")))
      return failure("Incorrect email or password.", 401);
    id = rows[0].id;
  }

  const token = randomBytes(32).toString("hex");
  await pool.query("INSERT INTO account_sessions(token_hash, account_id) VALUES ($1,$2)",
    [digest(token), id]);
  const response = json({ ok: true });
  response.cookies.set("session", token, {
    httpOnly: true, secure: process.env.NODE_ENV === "production",
    sameSite: "lax", path: "/", maxAge: 86400,
  });
  return response;
}

export async function GET(request: NextRequest) {
  const account = await currentAccount(request);
  if (!account) return json({ account: null, links: [] });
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
  if ((origin && origin !== `${request.nextUrl.protocol}//${request.headers.get("host")}`) ||
      request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return failure("Expected a same-origin JSON request.", 403);

  const input = await request.json().catch(() => null);
  if (!input || typeof input !== "object" || Object.values(input).some(v => typeof v !== "string"))
    return failure("Invalid request.");

  try {
    const { action } = input;
    if (action === "register" || action === "login") return await signIn(input);
    if (action === "logout") {
      const token = request.cookies.get("session")?.value;
      if (token) await pool.query("DELETE FROM account_sessions WHERE token_hash=$1", [digest(token)]);
      const response = json({ ok: true });
      response.cookies.delete("session");
      return response;
    }

    const account = await currentAccount(request);
    if (!account) return failure("Sign in first.", 401);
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
