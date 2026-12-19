import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import instrument from "istanbul-lib-instrument";
import coverage from "istanbul-lib-coverage";
import report from "istanbul-lib-report";
import reports from "istanbul-reports";

// Keep instrumented sources and the local collection endpoint out of normal builds.
const output = resolve("coverage");
await mkdir(output, { recursive: true });
const app = await mkdtemp(join(output, "run-"));
const port = 31847;
const base = "http://127.0.0.1:" + port;
const map = coverage.createCoverageMap({});
let server;

try {
  for (const item of ["src", "public/face-models", "package.json", "tsconfig.json", "next.config.ts"]) {
    await cp(item, join(app, item), { recursive: true });
  }
  const config = join(app, "next.config.ts");
  await writeFile(config, (await readFile(config, "utf8")).replace("turbopack: {",
    'turbopack: { root: ' + JSON.stringify(process.cwd()) + ','));
  for (const file of await readdir("src", { recursive: true })) {
    if (!/\.tsx?$/.test(file) || file.endsWith(".d.ts")) continue;
    const source = resolve("src", file);
    const tool = instrument.createInstrumenter({
      esModules: true, parserPlugins: ["typescript", "jsx"],
      coverageGlobalScope: "globalThis", coverageGlobalScopeFunc: false,
    });
    const code = tool.instrumentSync(await readFile(source, "utf8"), source);
    map.addFileCoverage(tool.lastFileCoverage());
    await writeFile(join(app, "src", file), code);
  }
  await mkdir(join(app, "src/app/api/coverage"));
  await writeFile(join(app, "src/app/api/coverage/route.js"), `
    export function GET(request) {
      return Response.json({ run: ${JSON.stringify(app)}, url: request.url, coverage: globalThis.__coverage__ });
    }`);
  const env = { ...process.env, SMTP_HOST: "", REQUIRE_EMAIL_VERIFICATION: "false", APP_ORIGIN: "", NEXT_TELEMETRY_DISABLED: "1", TEST_PORT: String(port), COVERAGE_DIR: app };
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", app,
    "--hostname", "127.0.0.1", "--port", String(port)], { env, stdio: "inherit", detached: true });
  for (let attempt = 0; ; attempt++) {
    if (server.exitCode !== null || attempt > 120) throw new Error("Coverage server failed to start");
    const result = await fetch(base + "/api/coverage").catch(() => null);
    if (result?.ok && (await result.json()).run === app) break;
    await delay(250);
  }
  const tests = spawn("npm", ["run", "test:all"], { env, stdio: "inherit" });
  const [status] = await once(tests, "exit");
  if (status !== 0) throw new Error("Tests failed");
  const snapshot = await (await fetch(base + "/api/coverage")).json();
  if (!snapshot.coverage) throw new Error("Missing server coverage");
  map.merge(snapshot.coverage);
  map.merge(JSON.parse(await readFile(join(app, "handlers.json"), "utf8")));
  const browserFiles = (await readdir(app)).filter(name => name.startsWith("browser-"));
  if (!browserFiles.length) throw new Error("Missing browser coverage");
  for (const file of browserFiles) {
    map.merge(JSON.parse(await readFile(join(app, file), "utf8")));
  }
  // Exercise the instrumented routes again with email verification enabled.
  process.kill(-server.pid, "SIGTERM");
  await once(server, "exit");
  server = undefined;
  const mail = spawn(process.execPath, ["scripts/release-test.mjs"], { env, stdio: "inherit" });
  if ((await once(mail, "exit"))[0] !== 0) throw new Error("Mail tests failed");
  map.merge(JSON.parse(await readFile(join(app, "mail.json"), "utf8")));
  const context = report.createContext({ dir: output, coverageMap: map });
  for (const type of ["text", "html", "json-summary", "lcovonly"]) reports.create(type).execute(context);
} finally {
  if (server?.pid && server.exitCode === null) {
    process.kill(-server.pid, "SIGTERM");
    await once(server, "exit");
  }
  await rm(app, { recursive: true, force: true });
}
