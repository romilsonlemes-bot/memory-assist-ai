import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { base, dashboard, link, request } from "./helpers.mjs";

const person = { action: "savePerson", name: "Alex", relationship: "Friend" };

test("person validation and boundary values preserve existing data", async t => {
  const { list, save } = await dashboard(t);
  for (const field of ["name", "relationship"]) {
    for (const value of ["  ", "a".repeat(101)]) await save({ ...person, [field]: value }, 400);
  }
  await save({ ...person, personId: randomUUID() }, 404);
  await save({ action: "unknown" }, 400);
  assert.deepEqual(await list(), []);
  const name = "a".repeat(100);
  const { id } = await save({ ...person, name, relationship: "  Family  " });
  await save({ ...person, personId: id, relationship: " " }, 400);
  assert.deepEqual(await list(), [{ id, full_name: name, relationship: "Family", photo_url: null, entries: [] }]);
});

test("memory length limits, invalid reviews and person deletion cascade", async t => {
  const { db, list, save } = await dashboard(t);
  const { id: personId } = await save(person);
  const action = "saveMemory";
  for (const content of [" ", "x".repeat(2001)]) await save({ action, personId, content }, 400);
  const content = "x".repeat(2000);
  await save({ action, personId, content });
  const [entry] = (await list())[0].entries;
  assert.equal(entry.content, content);
  await save({ action: "review", personId, memoryId: entry.id, status: "invalid", content }, 400);
  assert.equal((await list())[0].entries[0].status, "pending");
  await save({ action: "deletePerson", personId });
  assert.equal((await db.query("SELECT id FROM memories WHERE id=$1", [entry.id])).rowCount, 0);
  await save({ action: "deletePerson", personId }, 404);
});

test("approved memory order and empty profiles agree across both read APIs", async t => {
  const { db, owner, save } = await dashboard(t);
  await save({ ...person, name: "Zoe" });
  const { id } = await save(person);
  await db.query(`INSERT INTO memories(person_id,content,status,created_at) VALUES
    ($1,'later','approved','2025-02-01'), ($1,'hidden','rejected','2025-01-15'),
    ($1,'earlier','approved','2025-01-01'), ($1,'draft','pending','2025-01-16')`, [id]);
  const { data, headers } = await request("/api/people", 200, owner.cookie);
  assert.equal(headers.get("cache-control"), "no-store");
  assert.deepEqual(data.map(p => p.full_name), ["Alex", "Zoe"]);
  assert.deepEqual(data.map(p => p.memories), [["earlier", "later"], []]);
  for (const p of data) {
    const result = await request("/api/memories?personId=" + p.id, 200, owner.cookie);
    assert.deepEqual(result.data, p);
  }
  await request("/api/memories?personId=" + randomUUID(), 404, owner.cookie);
});

test("one caregiver managing two profiles cannot mix their records", async t => {
  const { register, caregiver, save, list } = await dashboard(t);
  const other = await register("assisted");
  await link(other, caregiver, true);
  const otherPath = "/api/manage?assistedUserId=" + other.assisted_user_id;
  const { id: personId } = await save(person);
  await save({ action: "saveMemory", personId, content: "Trip" });
  const before = await list();
  const memoryId = before[0].entries[0].id;
  for (const fields of [
    { ...person, name: "Changed" }, { action: "deletePerson" },
    { action: "saveMemory", content: "New" }, { action: "saveMemory", memoryId, content: "Updated" },
    { action: "review", memoryId, content: "Trip", status: "approved" },
    { action: "deleteMemory", memoryId },
  ]) await save({ ...fields, personId }, 404, otherPath);
  assert.deepEqual(await list(), before);
  assert.deepEqual((await request(otherPath, 200, caregiver.cookie)).data, []);
});

for (const format of ["jpeg", "png", "webp"]) {
  test(format + " photos are normalized, stripped of metadata and retained across edits", async t => {
    const { owner, list, save } = await dashboard(t);
    const bytes = await sharp({ create: { width: 1536, height: 768, channels: 3, background: "blue" } })
      .withMetadata().toFormat(format).toBuffer();
    const { id: personId } = await save({ ...person, photo: new Blob([bytes]) });
    const [record] = await list();
    const read = async () => {
      const image = await fetch(base + record.photo_url, { headers: { cookie: owner.cookie } });
      assert.equal(image.status, 200);
      assert.equal(image.headers.get("content-type"), "image/jpeg");
      return Buffer.from(await image.arrayBuffer());
    };
    const original = await read();
    const meta = await sharp(original).metadata();
    assert.equal(meta.format, "jpeg");
    assert.deepEqual([meta.width, meta.height], [768, 384]);
    assert.equal(meta.exif, undefined);
    await save({ ...person, personId, name: "Renamed" });
    assert.deepEqual(await read(), original);
    await save({ ...person, personId, photo: new Blob(["invalid"]) }, 400);
    assert.deepEqual(await read(), original);
    const replacement = await sharp(bytes).resize(64).png().toBuffer();
    await save({ ...person, personId, photo: new Blob([replacement]) });
    assert.equal((await sharp(await read()).metadata()).width, 64);
    await save({ action: "deletePerson", personId });
    await request(record.photo_url, 404, owner.cookie);
  });
}

test("unsupported or oversized uploads create no records", async t => {
  const { list, save } = await dashboard(t);
  const gif = await sharp({ create: { width: 4, height: 4, channels: 3, background: "red" } }).gif().toBuffer();
  await save({ ...person, photo: new Blob([gif]) }, 400);
  await save({ ...person, photo: new Blob([Buffer.alloc(5 * 1024 ** 2 + 1)]) }, 413);
  assert.deepEqual(await list(), []);
});
