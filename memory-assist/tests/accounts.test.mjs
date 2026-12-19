import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";

const base = "http://127.0.0.1:3000";
async function request(path, status, cookie = "", body, headers = {}) {
  const response = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: { cookie, origin: base, "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  assert.equal(response.status, status, JSON.stringify(data));
  return { data, cookie: response.headers.get("set-cookie")?.split(";")[0] };
}

test("account lifecycle and caregiver access", async t => {
  const db = new pg.Pool();
  const password = randomUUID();
  const emails = [randomUUID(), randomUUID(), randomUUID()].map(id => id + "@example.org");
  t.after(async () => {
    try {
      await db.query("DELETE FROM assisted_users WHERE id IN (SELECT assisted_user_id FROM accounts WHERE email=ANY($1))", [emails]);
      await db.query("DELETE FROM accounts WHERE email=ANY($1)", [emails]);
    } finally {
      await db.end();
    }
  });
  const post = (cookie, action, fields = {}, status = 200) =>
    request("/api/account", status, cookie, { action, ...fields });
  const register = (email, role, status) =>
    post("", "register", { name: "Test", email, password, role }, status);
  await register(emails[0], "admin", 400);
  const { cookie: owner } = await register(emails[0], "assisted");
  await register(emails[0].toUpperCase(), "assisted", 409);
  const { cookie: other } = await register(emails[1], "assisted");
  const { cookie: caregiver } = await register(emails[2], "caregiver");
  const profile = async cookie => (await request("/api/account", 200, cookie)).data;
  const id = (await profile(owner)).account.assisted_user_id;
  const caregiverId = (await profile(caregiver)).account.id;
  const { rows: [person] } = await db.query(
    "INSERT INTO people(assisted_user_id,full_name,relationship) VALUES ($1,'Test','Friend') RETURNING id", [id]);
  await db.query("INSERT INTO memories(person_id,content,status) VALUES ($1,'shared','approved'),($1,'private','pending')", [person.id]);
  const people = "/api/people?assistedUserId=" + id;
  const memories = "/api/memories?personId=" + person.id + "&assistedUserId=" + id;
  await request(people, 401);
  await request(people, 403, other);
  await request(people, 403, caregiver);
  await request("/api/people", 400, caregiver);
  await post(owner, "invite", {}, 403);
  await post(caregiver, "link", {}, 403);
  await request("/api/account", 403, owner, { action: "logout" }, { origin: "https://example.org" });
  const invite = async () => (await post(caregiver, "invite")).data;
  const expired = await invite();
  await db.query("UPDATE caregiver_codes SET expires_at=now() WHERE caregiver_id=$1", [caregiverId]);
  await post(owner, "link", expired, 400);
  const code = await invite();
  await post(owner, "link", code);
  await post(other, "link", code, 400);
  assert.equal((await profile(owner)).links[0].id, caregiverId);
  assert.equal((await profile(caregiver)).links[0].id, id);
  assert.equal((await request(people, 200, caregiver)).data.length, 1);
  assert.deepEqual((await request(memories, 200, caregiver)).data.memories, ["shared"]);
  await post(other, "unlink", { id: caregiverId }, 404);
  await post(owner, "unlink", { id: caregiverId });
  await request(memories, 403, caregiver);
  await post(owner, "link", await invite());
  await post(caregiver, "unlink", { id });
  await request(people, 403, caregiver);
  await post(owner, "logout");
  await request(people, 401, owner);
  await post("", "login", { email: emails[0], password: "wrong" }, 401);
  const login = await post("", "login", { email: emails[0], password });
  await request(people, 200, login.cookie);
  await db.query("UPDATE account_sessions SET expires_at=now() WHERE account_id=$1", [caregiverId]);
  await request(people, 401, caregiver);
  const token = randomUUID().replaceAll("-", "").repeat(2);
  await db.query("INSERT INTO assisted_user_tokens(token_hash,assisted_user_id) VALUES (sha256(convert_to($1,'UTF8')),$2)", [token, id]);
  await request(people, 200, "", undefined, { authorization: "Bearer " + token });
});
