import sharp from "sharp";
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
  // Editing requires an explicit grant, even for an established read connection.
  const manage = "/api/manage?assistedUserId=" + id;
  const change = async (fields, status = 200, cookie = caregiver) => {
    const body = new FormData();
    for (const [key, value] of Object.entries(fields)) body.set(key, value);
    const result = await fetch(base + manage, {
      method: "POST", body, headers: { cookie, origin: base, "X-Memory-Assist": "manage" },
    });
    const data = await result.json();
    assert.equal(result.status, status, JSON.stringify(data));
    return data;
  };
  const permission = access => post(owner, "permission", { id: caregiverId, access });
  const add = { action: "savePerson", name: "Taylor", relationship: "Sibling" };
  await request(manage, 403, caregiver);
  await change(add, 403);
  await post(caregiver, "permission", { id: caregiverId, access: "edit" }, 403);
  await permission("edit");
  await change(add, 403, owner);
  await change({ ...add, photo: new Blob(["invalid"]) }, 400);
  const photo = new Blob([await sharp({
    create: { width: 5, height: 5, channels: 3, background: "green" },
  }).png().toBuffer()], { type: "image/png" });
  const { id: personId } = await change({ ...add, photo });
  const list = async () => (await request(manage, 200, caregiver)).data;
  const record = async () => (await list()).find(p => p.id === personId);
  const photoPath = (await record()).photo_url;
  const image = await fetch(base + photoPath, { headers: { cookie: owner } });
  assert.equal(image.headers.get("content-type"), "image/jpeg");
  assert.equal(image.headers.get("cache-control"), "private, no-store");
  await request(photoPath, 403, other);
  await request(photoPath, 401);
  await change({ ...add, personId, name: "Taylor Smith" });
  assert.equal((await record()).full_name, "Taylor Smith");
  const read = async () => (await request("/api/memories?personId=" + personId, 200, owner)).data.memories;
  await change({ action: "saveMemory", personId, content: "Picnic" });
  const [entry] = (await record()).entries;
  assert.equal(entry.status, "pending");
  assert.deepEqual(await read(), []);
  const review = { action: "review", personId, memoryId: entry.id, content: entry.content, status: "approved" };
  await change({ ...review, personId: person.id }, 404);
  await change(review);
  assert.deepEqual(await read(), ["Picnic"]);
  await change({ ...review, action: "saveMemory", content: "Park" });
  assert.deepEqual(await read(), []);
  await change(review, 404);
  await change({ ...review, content: "Park", status: "rejected" });
  assert.equal((await record()).entries[0].status, "rejected");
  assert.deepEqual(await read(), []);
  await change({ action: "deleteMemory", personId, memoryId: entry.id });
  assert.deepEqual((await record()).entries, []);
  await permission("read");
  await change({ action: "deletePerson", personId }, 403);
  await request(manage, 403, caregiver);
  await permission("edit");
  await change({ ...add, personId, removePhoto: "on" });
  await request(photoPath, 404, owner);
  await change({ action: "deletePerson", personId });
  assert.equal(await record(), undefined);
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
