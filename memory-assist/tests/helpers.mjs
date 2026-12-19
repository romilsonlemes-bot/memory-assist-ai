import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";

export const base = "http://127.0.0.1:" + (process.env.TEST_PORT ?? "3000");

export async function request(path, status, cookie = "", body, headers = {}) {
  const response = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: { cookie, origin: base, "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  assert.equal(response.status, status, `${body?.action ?? path} returned ${response.status}, expected ${status}`);
  const data = await response.json();
  return { data, headers: response.headers, cookie: response.headers.get("set-cookie")?.split(";")[0] };
}

export const post = (cookie, action, fields = {}, status = 200) =>
  request("/api/account", status, cookie, { action, ...fields });

export const profile = async cookie => (await request("/api/account", 200, cookie)).data;

export function fixture(t) {
  const db = new pg.Pool();
  const password = randomUUID();
  const emails = [];
  function email() {
    const value = randomUUID() + "@example.org";
    emails.push(value);
    return value;
  }
  t.after(async () => {
    try {
      await db.query("DELETE FROM assisted_users WHERE id IN (SELECT assisted_user_id FROM accounts WHERE email=ANY($1))", [emails]);
      await db.query("DELETE FROM accounts WHERE email=ANY($1)", [emails]);
    } finally {
      await db.end();
    }
  });
  async function register(role) {
    const fields = { name: "Test " + role, email: email(), password, role };
    const session = await post("", "register", fields);
    const { account } = await profile(session.cookie);
    return { ...session, ...account };
  }
  return { db, email, password, register };
}

export async function link(owner, caregiver, edit = false) {
  const { data } = await post(caregiver.cookie, "invite");
  await post(owner.cookie, "link", data);
  if (edit) await post(owner.cookie, "permission", { id: caregiver.id, access: "edit" });
}

export async function dashboard(t) {
  const context = fixture(t);
  const owner = await context.register("assisted");
  const caregiver = await context.register("caregiver");
  await link(owner, caregiver, true);
  const path = "/api/manage?assistedUserId=" + owner.assisted_user_id;
  const list = async () => (await request(path, 200, caregiver.cookie)).data;
  async function save(fields, status = 200, target = path) {
    const body = new FormData();
    for (const [key, value] of Object.entries(fields)) body.set(key, value);
    const response = await fetch(base + target, {
      method: "POST", body,
      headers: { cookie: caregiver.cookie, origin: base, "X-Memory-Assist": "manage" },
    });
    assert.equal(response.status, status, fields.action);
    return response.json();
  }
  return { ...context, owner, caregiver, path, list, save };
}
