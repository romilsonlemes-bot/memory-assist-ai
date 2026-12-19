import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { createTransport } from "nodemailer";
import { digest, failure, json } from "@/lib/auth";
import pool from "@/lib/db";

export const verificationRequired = process.env.NODE_ENV === "production" ||
  process.env.REQUIRE_EMAIL_VERIFICATION === "true";

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 ** 2 },
      (error, key) => error ? reject(error) : resolve(key));
  });
}

export async function passwordHash(password: string) {
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + (await derive(password, salt)).toString("hex");
}

export async function matches(password: string, stored?: string) {
  const [salt, hash] = stored?.split(":") ?? ["missing", ""];
  const key = await derive(password, salt);
  return !!hash && timingSafeEqual(key, Buffer.from(hash, "hex"));
}

export async function limited(key: string, limit: number) {
  const { rows } = await pool.query(
    `INSERT INTO request_limits AS r VALUES ($1,1,NOW()+INTERVAL '15 minutes')
     ON CONFLICT(bucket) DO UPDATE SET
       hits=CASE WHEN r.expires_at<=NOW() THEN 1 ELSE r.hits+1 END,
       expires_at=CASE WHEN r.expires_at<=NOW() THEN excluded.expires_at ELSE r.expires_at END
     RETURNING hits`, [digest(key)]);
  return rows[0].hits > limit;
}

export function validEmail(value: string) {
  return value.length <= 254 && /^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(value);
}

export async function sendCode(email: string, purpose: string) {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, MAIL_FROM } = process.env;
  if (!SMTP_HOST || !MAIL_FROM) return failure("Email delivery is not configured.", 503);
  if (await limited("mail:" + email, 4)) return failure("Please try again in 15 minutes.", 429);
  const code = randomBytes(16).toString("hex");
  const account = await pool.query("SELECT id FROM accounts WHERE email=$1", [email]);
  const id = account.rows[0]?.id;
  const reset = purpose === "reset";
  if (!reset || id) {
    await pool.query(
      `INSERT INTO email_codes(address_hash,purpose,code_hash,account_id) VALUES ($1,$2,$3,$4)
       ON CONFLICT(address_hash,purpose) DO UPDATE SET code_hash=excluded.code_hash,
       account_id=excluded.account_id,expires_at=excluded.expires_at`, [digest(email), purpose, digest(code), id]);
    const port = Number(SMTP_PORT || 587);
    const mail = createTransport({
      host: SMTP_HOST, port, secure: port === 465,
      requireTLS: port !== 465 && (process.env.NODE_ENV === "production" || SMTP_HOST !== "127.0.0.1"),
      auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASSWORD } : undefined,
      connectionTimeout: 8000, socketTimeout: 15000, greetingTimeout: 8000,
    });
    try {
      await mail.sendMail({
        from: MAIL_FROM, to: email, subject: reset ? "Reset your Memory Assist password" : "Verify your Memory Assist email",
        text: `Your ${reset ? "password reset" : "verification"} code is\n\n${code}\n\nIt expires in 15 minutes. Never share it. If you did not request it, ignore this message.`,
      });
    } catch {
      console.error("Email delivery failed");
      await pool.query("DELETE FROM email_codes WHERE code_hash=$1", [digest(code)]);
      if (!reset) return failure("Email delivery failed. Please retry.", 503);
    }
  }
  return json({ ok: true });
}

export async function consumeCode(email: string, purpose: string, code: string, id?: string) {
  if (!code || await limited("code:" + email, 10)) return false;
  const result = await pool.query(
    `DELETE FROM email_codes WHERE address_hash=$1 AND purpose=$2 AND code_hash=$3
     AND account_id IS NOT DISTINCT FROM $4::uuid AND expires_at>NOW()`,
    [digest(email), purpose, digest(code.trim()), id ?? null]);
  return result.rowCount === 1;
}

export async function resetPassword(email: string, code: string, password: string) {
  if (!password || password.length < 12 || password.length > 256)
    return failure("Use 12 to 256 characters.");
  const { rows } = await pool.query("SELECT id FROM accounts WHERE email=$1", [email]);
  const id = rows[0]?.id;
  if (!id || !(await consumeCode(email, "reset", code, id)))
    return failure("Invalid or expired code.");
  const hash = await passwordHash(password);
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("UPDATE accounts SET password_hash=$1, verified_at=NOW() WHERE id=$2", [hash, id]);
    await db.query("DELETE FROM account_sessions WHERE account_id=$1", [id]);
    await db.query("DELETE FROM caregiver_codes WHERE caregiver_id=$1", [id]);
    await db.query("DELETE FROM email_codes WHERE account_id=$1", [id]);
    await db.query("DELETE FROM assisted_user_tokens WHERE assisted_user_id=(SELECT assisted_user_id FROM accounts WHERE id=$1)", [id]);
    await db.query("COMMIT");
    return json({ ok: true });
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}
