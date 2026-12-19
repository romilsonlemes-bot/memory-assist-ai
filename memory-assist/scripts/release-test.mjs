// Exercise the real production server with a temporary loopback STARTTLS inbox.
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { SMTPServer } from "smtp-server";
import pg from "pg";

const instrumented = process.env.COVERAGE_DIR;
const dir = await mkdtemp(join(tmpdir(), "memory-release-"));
const cert = join(dir, "cert.pem");
const key = join(dir, "key.pem");
const email = randomUUID() + "@example.org";
const db = new pg.Pool();
const origin = "http://127.0.0.1:31848";
let server;
let mail;
let code;
try {
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
    "-keyout", key, "-out", cert, "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1,DNS:localhost"],
    { stdio: "ignore" });
  mail = new SMTPServer({
    key: await readFile(key), cert: await readFile(cert), authOptional: true,
    onData(stream, session, done) {
      let text = "";
      stream.on("data", chunk => { text += chunk; });
      stream.on("end", () => {
        code = session.secure && text.match(/\b[a-f0-9]{32}\b/)?.[0];
        done();
      });
    },
  });
  await new Promise(resolve => mail.listen(0, "127.0.0.1", resolve));
  const env = { ...process.env, REQUIRE_EMAIL_VERIFICATION: "true", APP_ORIGIN: origin, NODE_EXTRA_CA_CERTS: cert,
    SMTP_HOST: "127.0.0.1", SMTP_PORT: String(mail.server.address().port), SMTP_USER: "",
    SMTP_PASSWORD: "", MAIL_FROM: "local@example.org", TEST_PORT: "31848" };
  const command = instrumented ? ["dev", instrumented] : ["start"];
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", ...command,
    "--hostname", "127.0.0.1", "--port", env.TEST_PORT], { env, stdio: "inherit" });
  for (let tries = 0; ; tries++) {
    if (tries > 80 || server.exitCode !== null) throw new Error("Production server unavailable");
    const result = await fetch(origin + "/api/account").catch(() => null);
    if (result?.ok && (await result.json()).verificationRequired) break;
    await delay(250);
  }
  async function post(action, fields, status = 200) {
    const response = await fetch(origin + "/api/account", {
      method: "POST", headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ email, action, ...fields }),
    });
    assert.equal(response.status, status, action + " returned " + response.status);
    return response;
  }
  const fields = { password: randomUUID(), name: "Release test", role: "assisted" };
  await post("register", fields, 400);
  await post("sendCode", { purpose: "verify" });
  assert.ok(code);
  const registration = await post("register", { ...fields, code });
  if (!instrumented) assert.match(registration.headers.get("set-cookie"), /Secure/i);
  await db.query("UPDATE accounts SET verified_at=NULL WHERE email=$1", [email]);
  await post("login", fields, 403);
  await post("sendCode", { purpose: "verify" });
  await post("login", { ...fields, code });
  code = undefined;
  await post("sendCode", { purpose: "reset" });
  assert.ok(code);
  const password = randomUUID();
  await post("reset", { code, password });
  await post("reset", { code, password }, 400);
  await post("login", { password });
  if (instrumented) {
    const result = await (await fetch(origin + "/api/coverage")).json();
    assert.equal(result.run, instrumented);
    await writeFile(join(instrumented, "mail.json"), JSON.stringify(result.coverage));
  }
  console.log("Email verification and recovery passed using local SMTP.");
  if (!instrumented) {
    const load = spawn(process.execPath, ["scripts/load.mjs"], { env, stdio: "inherit" });
    assert.equal((await once(load, "exit"))[0], 0);
  }
} finally {
  if (server && server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }
  mail?.close();
  await rm(dir, { recursive: true, force: true });
  await db.query("DELETE FROM assisted_users WHERE id IN (SELECT assisted_user_id FROM accounts WHERE email=$1)", [email]);
  await db.end();
}
