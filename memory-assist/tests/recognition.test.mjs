import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { dashboard, request, base } from "./helpers.mjs";

const endpoint = "/api/recognition";
const vector = x => [x, ...Array(127).fill(0)];
const match = { action: "match", consent: true, version: "face-api-1.7.15-v1", embedding: vector(1) };

async function setup(t) {
  const context = await dashboard(t);
  const { owner, save, list } = context;
  const call = async (body, status = 200) => (await request(endpoint, status, owner.cookie, body)).data;
  async function contact(name) {
    const bytes = await sharp({ create: { width: 100, height: 100, channels: 3, background: "red" } }).png().toBuffer();
    const { id } = await save({ action: "savePerson", name, relationship: "Friend", photo: new Blob([bytes]) });
    const record = (await list()).find(p => p.id === id);
    const photo = await fetch(base + record.photo_url, { headers: { cookie: owner.cookie } });
    const photoHash = createHash("sha256").update(Buffer.from(await photo.arrayBuffer())).digest("hex");
    return { ...match, action: "enroll", personId: id, photoHash, name, photoUrl: record.photo_url };
  }
  return { ...context, call, contact };
}

test("biometrics require the assisted session, current version, permission and valid descriptor", async t => {
  const { caregiver, owner, call, contact, register } = await setup(t);
  await request(endpoint, 401);
  await request(endpoint, 403, caregiver.cookie);
  await request(endpoint, 403, caregiver.cookie, match);
  await request(endpoint, 403, owner.cookie, match, { authorization: "Bearer invalid" });
  await request(endpoint, 403, owner.cookie, match, { origin: "https://example.org" });
  await call({ ...match, consent: false }, 403);
  await call({ ...match, version: "old" }, 403);
  for (const embedding of [[], vector(0), vector(10), vector("1"), vector(null)])
    await call({ ...match, embedding }, 400);
  const first = await contact("First");
  await call({ ...first, consent: false }, 403);
  await call({ ...first, photoHash: "stale" }, 409);
  await call(first);
  assert.deepEqual(await call(), [{ id: first.personId, active: true }]);
  const other = await register("assisted");
  await request(endpoint, 409, other.cookie, first);
  await request(endpoint, 404, other.cookie, { action: "forget", personId: first.personId });
  assert.deepEqual((await request(endpoint, 200, other.cookie, match)).data, { candidate: null });
  assert.deepEqual(await call(match), { candidate: first.personId });
});

test("nearest-neighbor matching abstains for unknown and ambiguous faces and honors deletion", async t => {
  const { call, contact } = await setup(t);
  const first = await contact("First");
  const second = await contact("Second");
  assert.equal((await call(match)).candidate, null);
  await call(first);
  assert.equal((await call({ ...match, embedding: vector(1.6) })).candidate, null);
  await call({ ...second, embedding: vector(1.04) });
  assert.equal((await call(match)).candidate, null);
  await call({ action: "forget", personId: second.personId });
  assert.equal((await call(match)).candidate, first.personId);
  await call({ action: "clear" });
  assert.deepEqual(await call(), []);
  assert.equal((await call(match)).candidate, null);
});

test("changing a photo or name invalidates the enrolled template", async t => {
  const { call, contact, save } = await setup(t);
  const face = await contact("First");
  const fields = { action: "savePerson", personId: face.personId, name: "First", relationship: "Sibling" };
  await call(face);
  await save(fields);
  assert.equal((await call(match)).candidate, face.personId);
  await save({ ...fields, name: "Changed" });
  assert.deepEqual(await call(), []);
  await call(face, 409);
  await call({ ...face, name: "Changed" });
  await save({ ...fields, name: "Changed", removePhoto: "on" });
  assert.deepEqual(await call(), []);
  await call(face, 409);
});
