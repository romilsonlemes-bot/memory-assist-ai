import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { dashboard, fixture, post, profile, request } from "./helpers.mjs";

test("privacy headers protect API responses", async () => {
  const { headers } = await request("/api/account", 200);
  assert.equal(headers.get("x-frame-options"), "DENY");
  assert.equal(headers.get("referrer-policy"), "no-referrer");
  assert.match(headers.get("permissions-policy"), /camera=\(self\)/);
  assert.match(headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.ok(!headers.has("x-powered-by"));
});

const digest = input => createHash("sha256").update(input).digest();

test("reset is single use, rejects expiry and revokes sessions and tokens", async t => {
  const { db, password, register } = fixture(t);
  const owner = await register("assisted");
  const token = randomUUID().replaceAll("-", "").repeat(2);
  const code = randomUUID();
  const next = randomUUID();
  await db.query("INSERT INTO assisted_user_tokens(token_hash,assisted_user_id) VALUES ($1,$2)",
    [digest(token), owner.assisted_user_id]);
  await db.query(`INSERT INTO email_codes(address_hash,purpose,code_hash,account_id,expires_at)
    VALUES ($1,'reset',$2,$3,NOW())`, [digest(owner.email), digest(code), owner.id]);
  const fields = { email: owner.email, password: next, code };
  await post("", "reset", fields, 400);
  await db.query("UPDATE email_codes SET expires_at=NOW()+INTERVAL '1 minute' WHERE account_id=$1", [owner.id]);
  await post("", "reset", { ...fields, code: "invalid" }, 400);
  await post("", "reset", { ...fields, password: "short" }, 400);
  await post("", "reset", fields);
  await post("", "reset", fields, 400);
  assert.equal((await profile(owner.cookie)).account, null);
  await request("/api/people", 401, "", undefined, { authorization: "Bearer " + token });
  await post("", "login", { email: owner.email, password }, 401);
  await post("", "login", { email: owner.email, password: next });
});

test("rate limits expire and do not affect a second address", async t => {
  const { db, password, register } = fixture(t);
  const first = await register("assisted");
  const bucket = digest("auth:" + first.email);
  await db.query("UPDATE request_limits SET hits=12 WHERE bucket=$1", [bucket]);
  await post("", "login", { email: first.email, password }, 429);
  await register("caregiver");
  await db.query("UPDATE request_limits SET expires_at=NOW() WHERE bucket=$1", [bucket]);
  await post("", "login", { email: first.email, password });
});

test("account deletion needs the password and cascades only the owner's data", async t => {
  const { db, owner, caregiver, save, password } = await dashboard(t);
  const { id } = await save({ action: "savePerson", name: "Demo", relationship: "Test" });
  await post(owner.cookie, "deleteAccount", { password: "invalid" }, 403);
  await post(owner.cookie, "deleteAccount", { password });
  assert.equal((await profile(owner.cookie)).account, null);
  assert.equal((await db.query("SELECT 1 FROM people WHERE id=$1", [id])).rowCount, 0);
  assert.deepEqual((await profile(caregiver.cookie)).links, []);
  const log = await db.query("SELECT event FROM audit_events WHERE subject=$1 ORDER BY occurred_at", [id]);
  assert.deepEqual(log.rows.map(r => r.event), ["people.INSERT", "people.DELETE"]);
  await post(caregiver.cookie, "deleteAccount", { password });
  assert.equal((await profile(caregiver.cookie)).account, null);
});
