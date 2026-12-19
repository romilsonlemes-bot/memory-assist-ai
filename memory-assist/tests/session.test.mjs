import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { base, fixture, link, post, profile, request } from "./helpers.mjs";

test("health remains public and signed-out visitors have no profile", async () => {
  assert.deepEqual((await request("/api/health", 200)).data, { status: "healthy", database: "connected" });
  assert.deepEqual(await profile(""), { account: null, links: [] });
  for (const path of ["/api/people", "/api/memories", "/api/photo", "/api/manage"]) {
    const { headers } = await request(path, 401);
    assert.equal(headers.get("cache-control"), "no-store");
  }
});

for (const [label, fields] of [
  ["blank name", { name: "   " }],
  ["oversized name", { name: "x".repeat(101) }],
  ["invalid email", { email: "missing-domain" }],
  ["short password", { password: "a".repeat(11) }],
  ["oversized password", { password: "b".repeat(257) }],
  ["invalid role", { role: "unknown" }],
  ["non-string password", { password: 12 }],
]) {
  test("registration rejects " + label, async t => {
    const { email, password } = fixture(t);
    const result = await post("", "register", {
      email: email(), name: "Demo", password, role: "assisted", ...fields,
    }, 400);
    assert.equal(result.cookie, undefined);
    assert.ok(result.data.error);
  });
}

test("account actions require JSON and reject malformed input", async () => {
  const invalid = await fetch(base + "/api/account", {
    method: "POST", headers: { "content-type": "application/json" }, body: "{",
  });
  assert.equal(invalid.status, 400);
  await request("/api/account", 403, "", { action: "login" }, { "content-type": "text/plain" });
  for (const action of ["permission", "link", "invite", "unlink"]) await post("", action, {}, 401);
});

test("registration normalizes names and email and hides credentials", async t => {
  const { email } = fixture(t);
  const address = email();
  const result = await post("", "register", {
    name: "  Ada  ", email: " " + address.toUpperCase() + " ", password: "x".repeat(12), role: "assisted",
  });
  const cookie = result.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=lax/i);
  assert.match(cookie, /Max-Age=86400/i);
  const { account } = await profile(result.cookie);
  assert.equal(account.email, address);
  assert.equal(account.full_name, "Ada");
  assert.deepEqual(Object.keys(account).sort(), ["assisted_user_id", "email", "full_name", "id", "role"]);
});

test("duplicate registration rolls back the associated assisted profile", async t => {
  const { db, email, password } = fixture(t);
  const fields = { email: email(), name: randomUUID(), password, role: "assisted" };
  await post("", "register", fields);
  await post("", "register", fields, 409);
  const result = await db.query("SELECT id FROM assisted_users WHERE full_name=$1", [fields.name]);
  assert.equal(result.rowCount, 1);
});

test("signing out one session leaves another session active", async t => {
  const { register, password } = fixture(t);
  const owner = await register("assisted");
  const next = await post("", "login", { email: owner.email.toUpperCase(), password });
  assert.notEqual(next.cookie, owner.cookie);
  await post(owner.cookie, "logout");
  assert.equal((await profile(owner.cookie)).account, null);
  assert.equal((await profile(next.cookie)).account.id, owner.id);
});

test("replacing a code invalidates its predecessor and concurrent redemption links exactly one user", async t => {
  const { register } = fixture(t);
  const caregiver = await register("caregiver");
  const first = await register("assisted");
  const second = await register("assisted");
  const old = await post(caregiver.cookie, "invite");
  const fresh = await post(caregiver.cookie, "invite");
  await post(first.cookie, "link", old.data, 400);
  const responses = await Promise.all([first, second].map(user => fetch(base + "/api/account", {
    method: "POST", headers: { cookie: user.cookie, "content-type": "application/json" },
    body: JSON.stringify({ action: "link", ...fresh.data }),
  })));
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 400]);
  const { links } = await profile(caregiver.cookie);
  assert.equal(links.length, 1);
  assert.equal(links[0].can_manage, false);
  assert.equal(links[0].id, [first, second][responses.findIndex(r => r.ok)].assisted_user_id);
});

test("editing permission is per caregiver and resets after reconnecting", async t => {
  const { register } = fixture(t);
  const owner = await register("assisted");
  const editor = await register("caregiver");
  const reader = await register("caregiver");
  await link(owner, editor, true);
  await link(owner, reader);
  const path = "/api/manage?assistedUserId=" + owner.assisted_user_id;
  await request(path, 200, editor.cookie);
  await request(path, 403, reader.cookie);
  await post(owner.cookie, "permission", { id: reader.id, access: "invalid" }, 400);
  await post(owner.cookie, "unlink", { id: editor.id });
  await link(owner, editor);
  await request(path, 403, editor.cookie);
  assert.equal((await profile(reader.cookie)).links.length, 1);
});
