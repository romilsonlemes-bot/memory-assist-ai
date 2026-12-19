import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { compileFunction } from "node:vm";
import ts from "typescript";

// Run the same handlers as Next, with request context and database dependencies
// isolated in this test process. Never disconnect the shared development pool.
const root = process.env.COVERAGE_DIR ?? process.cwd();
async function handler(route, pool) {
  const filename = join(root, "src/app/api", route, "route.ts");
  const { outputText } = ts.transpileModule(await readFile(filename, "utf8"), {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const modules = new Map([
    ["next/server", { connection: async () => {} }],
    ["@/lib/auth", { authenticate: async () => "test-owner" }],
    ["@/lib/db", { default: pool }],
  ]);
  const exports = {};
  compileFunction(outputText, ["exports", "require"], { filename })(exports, name => {
    assert.ok(modules.has(name), "Unexpected import: " + name);
    return modules.get(name);
  });
  return exports.GET;
}

after(async () => {
  if (process.env.COVERAGE_DIR) {
    assert.ok(globalThis.__coverage__);
    await writeFile(join(root, "handlers.json"), JSON.stringify(globalThis.__coverage__));
  }
});

for (const [route, status, expected] of [
  ["health", 503, { status: "unhealthy", database: "disconnected" }],
  ["people", 500, { error: "Failed to retrieve people" }],
  ["memories", 500, { error: "Memory retrieval failed" }],
]) {
  test(route + " handles a rejected database query without exposing details", async t => {
    const failure = new Error("simulated database outage");
    const query = t.mock.fn(async () => { throw failure; });
    const log = t.mock.method(console, "error", () => {});
    const get = await handler(route, { query });
    const response = await get(new Request("http://localhost/api/" + route + "?personId=test"));
    assert.equal(query.mock.callCount(), 1);
    assert.equal(log.mock.callCount(), 1);
    assert.ok(log.mock.calls[0].arguments.includes(failure));
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), expected);
  });
}

test("missing person ID returns 400 before querying the database", async t => {
  const query = t.mock.fn();
  const get = await handler("memories", { query });
  const response = await get(new Request("http://localhost/api/memories"));
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "Person ID is required" });
  assert.equal(query.mock.callCount(), 0);
});
