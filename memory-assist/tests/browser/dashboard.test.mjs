import { writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { chromium } from "playwright";
import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { base, fixture, dashboard } from "../helpers.mjs";

const click = (page, name) => page.getByRole("button", { name, exact: true }).click();
const visible = (page, text) => page.getByText(text, { exact: true }).waitFor();

async function snapshot(page) {
  if (!process.env.COVERAGE_DIR) return;
  const counters = await page.evaluate(() => window.__coverage__);
  assert.ok(counters, "Browser instrumentation missing");
  await writeFile(join(process.env.COVERAGE_DIR, "browser-" + randomUUID() + ".json"), JSON.stringify(counters));
}

async function reload(page) {
  await snapshot(page);
  await page.reload();
}

async function launch(t) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const errors = [];
  t.after(async () => {
    try {
      for (const context of browser.contexts()) {
        for (const page of context.pages()) await snapshot(page);
      }
    } finally {
      await browser.close();
    }
    assert.deepEqual(errors, []);
  });
  return async viewport => {
    const page = await browser.newPage({ viewport });
    page.setDefaultTimeout(10000);
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(base);
    return page;
  };
}

test("desktop sign-in validation, reload persistence and logout", async t => {
  const { register, password } = fixture(t);
  const user = await register("assisted");
  const open = await launch(t);
  const page = await open({ width: 1280, height: 800 });
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill("wrong");
  await click(page, "Sign in");
  await visible(page, "Incorrect email or password.");
  await page.getByLabel("Password").fill(password);
  await click(page, "Sign in");
  await visible(page, "People I know");
  await reload(page);
  await visible(page, "People I know");
  await click(page, "Sign out");
  await visible(page, "Welcome back");
  await reload(page);
  await visible(page, "Welcome back");
});

test("mobile caregiver and assisted user share only approved memories", async t => {
  const { email, password } = fixture(t);
  const open = await launch(t);
  async function register(role) {
    const page = await open({ width: 390, height: 844 });
    await click(page, "Create an account");
    await page.getByLabel("Full name").fill(role + " Demo");
    await page.getByLabel("Account type").selectOption(role);
    await page.getByLabel("Email").fill(email());
    await page.getByLabel("Password").fill(password);
    await click(page, "Create account");
    await visible(page, "Sign out");
    page.on("dialog", dialog => dialog.accept());
    return page;
  }
  const caregiver = await register("caregiver");
  const owner = await register("assisted");
  await click(caregiver, "Create connection code");
  const code = await caregiver.locator("output").innerText();
  await owner.getByLabel("Caregiver code").fill(code);
  await click(owner, "Grant access");
  await click(owner, "Allow editing");
  await visible(owner, "Stop editing access");
  await click(caregiver, "Refresh connections");
  await click(caregiver, "Manage people");
  await click(caregiver, "Add person");
  await caregiver.getByLabel("Full name").fill("Sam");
  await caregiver.getByLabel("Relationship").fill("Friend");
  const buffer = await sharp({ create: { width: 64, height: 64, channels: 3, background: "orange" } }).png().toBuffer();
  await caregiver.locator("[type=file]").setInputFiles({ name: "sample.png", mimeType: "image/png", buffer });
  await click(caregiver, "Save person");
  await caregiver.waitForFunction(() => document.querySelector(".identity img")?.naturalWidth > 0);
  await caregiver.getByLabel("New memory").fill("A shared trip");
  await click(caregiver, "Add for review");
  await visible(caregiver, "pending");
  await click(caregiver, "← All people");
  await click(caregiver, "Pending review (1)");
  await caregiver.locator(".portraits button").click();

  await click(owner, "Refresh people");
  const search = owner.getByLabel("Find a person");
  await search.fill("unmatched");
  await visible(owner, "No matches. Try another name or change the filter.");
  await search.fill("friend");
  await owner.locator(".portraits button").click();
  await visible(owner, "No shared memories yet.");
  assert.equal(await owner.getByText("A shared trip").count(), 0);
  await click(caregiver, "Approve");
  await visible(caregiver, "approved");
  await click(owner, "Refresh people");
  await visible(owner, "A shared trip");
  for (const page of [owner, caregiver]) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  }
  await click(caregiver, "Edit memory");
  await caregiver.locator("textarea").fill("Another trip");
  await click(caregiver, "Save memory");
  await visible(caregiver, "pending");
  await click(caregiver, "Reject");
  await visible(caregiver, "rejected");
  await click(owner, "Refresh people");
  await visible(owner, "No shared memories yet.");
  await click(caregiver, "Delete memory");
  await caregiver.getByText("Delete memory").waitFor({ state: "detached" });
  await click(caregiver, "Edit person");
  await caregiver.getByLabel("Full name").fill("Sam Smith");
  await caregiver.getByLabel("Remove existing photo").check();
  await click(caregiver, "Save person");
  await visible(caregiver, "Sam Smith");
  assert.equal(await caregiver.locator(".identity img").count(), 0);
  await click(caregiver, "Delete person");
  await visible(caregiver, "No people added yet.");
  await click(owner, "Stop editing access");
  await visible(owner, "Allow editing");
  await reload(caregiver);
  await click(caregiver, "View people");
  await visible(caregiver, "No people added yet.");
  assert.equal(await caregiver.getByText("Add person").count(), 0);
  await click(owner, "Remove");
  await visible(owner, "No connections yet.");
});

test("failed account and people loads show an alert and recover after reload", async t => {
  const { register, password } = fixture(t);
  const user = await register("assisted");
  const open = await launch(t);
  const page = await open({ width: 390, height: 844 });
  await visible(page, "Welcome back");
  const unavailable = route => route.fulfill({ status: 503, json: { error: "Unavailable" } });
  await page.route("**/api/account", unavailable);
  await reload(page);
  await visible(page, "Could not load your account. Refresh to retry.");
  await page.unroute("**/api/account", unavailable);
  await reload(page);
  await page.route("**/api/people?*", unavailable);
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(password);
  await click(page, "Sign in");
  await visible(page, "Unable to open this profile. Check your access and sign in again.");
  await page.unroute("**/api/people?*", unavailable);
  await reload(page);
  await visible(page, "No people added yet.");
  assert.equal(await page.locator("main [role=alert]").count(), 0);
  await page.route("**/api/account", unavailable);
  await click(page, "Refresh connections");
  await visible(page, "Could not refresh connections.");
});

test("failed caregiver save preserves the draft and retry creates one record", async t => {
  const { caregiver, list } = await dashboard(t);
  const open = await launch(t);
  const page = await open({ width: 1280, height: 800 });
  await visible(page, "Welcome back");
  await page.context().addCookies([{ name: "session", value: caregiver.cookie.split("=")[1], url: base }]);
  await reload(page);
  await click(page, "Manage people");
  await click(page, "Add person");
  await page.getByLabel("Full name").fill("Sam");
  await page.getByLabel("Relationship").fill("Friend");
  await page.route("**/api/manage?*", route => route.fulfill({
    status: 500, json: { error: "Unable to save changes." },
  }), { times: 1 });
  await click(page, "Save person");
  await visible(page, "Unable to save changes.");
  assert.equal(await page.getByLabel("Full name").inputValue(), "Sam");
  assert.equal(await page.getByLabel("Relationship").inputValue(), "Friend");
  assert.deepEqual(await list(), []);
  await click(page, "Save person");
  await visible(page, "Changes saved.");
  assert.equal(await page.locator("main [role=alert]").count(), 0);
  assert.deepEqual((await list()).map(p => p.full_name), ["Sam"]);
});

test("face enrollment, camera confirmation and deletion with a local model fixture", async t => {
  const tContext = await dashboard(t);
  const { owner, save } = tContext;
  const photo = await sharp("node_modules/@vladmandic/face-api/demo/sample1.jpg").extract({left: 280, top: 240, width: 440, height: 460}).jpeg().toBuffer();
  const { id } = await save({ action: "savePerson", name: "Demo", relationship: "Friend", photo: new Blob([photo]) });
  await save({ action: "saveMemory", personId: id, content: "Private draft" });
  await tContext.db.query("INSERT INTO memories(person_id, content, status) VALUES ($1,'Family picnic','approved')", [id]);
  const open = await launch(t);
  const page = await open({ width: 390, height: 844 });
  await visible(page, "Welcome back");
  await page.context().addCookies([{ name: "session", value: owner.cookie.split("=")[1], url: base }]);
  await reload(page);
  page.setDefaultTimeout(45000);
  await page.locator(".portraits button").click();
  const consent = page.locator(".recognition input");
  await consent.check();
  await click(page, "Enroll face");
  const status = page.locator(".recognition [role=status]");
  await status.filter({ hasText: /.+/ }).waitFor();
  await page.getByRole("button", { name: "Enroll face" }).and(page.locator(":disabled")).waitFor({ state: "detached" });
  assert.equal(await status.innerText(), "Face saved for recognition.");
  await click(page, "← All people");
  await consent.check();
  await page.evaluate(() => Object.defineProperty(navigator, "mediaDevices", {
    configurable: true, value: { getUserMedia: async () => { throw new Error("denied"); } },
  }));
  await click(page, "Start camera");
  await visible(page, "Camera unavailable. Check camera permission or select a person manually.");
  // Supply a camera stream from the package's demo image. Inference runs normally.
  await page.evaluate(async () => {
    const image = document.querySelector(".portraits img");
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext("2d");
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
      getUserMedia: async () => {
        const media = canvas.captureStream(5);
        window.testTrack = media.getVideoTracks()[0];
        const timer = setInterval(() => {
          if (window.testTrack.readyState === "ended") clearInterval(timer);
          else ctx.drawImage(image, 0, 0);
        }, 100);
        return media;
      },
    } });
  });
  await click(page, "Start camera");
  await page.waitForFunction(() => document.querySelector("video").readyState >= 2);
  await click(page, "Stop camera");
  assert.equal(await page.evaluate(() => window.testTrack.readyState), "ended");
  await consent.check();
  await click(page, "Start camera");
  await page.waitForFunction(() => document.querySelector("video").readyState >= 2);
  await click(page, "Check face");
  await visible(page, "Yes, show memories");
  assert.equal(await page.evaluate(() => window.testTrack.readyState), "ended");
  assert.equal(await page.locator(".identity").count(), 0);
  await click(page, "Yes, show memories");
  await visible(page, "Family picnic");
  assert.equal(await page.getByText("Private draft").count(), 0);
  page.once("dialog", dialog => dialog.accept());
  await click(page, "Delete saved face");
  await visible(page, "Recognition data deleted.");
  await click(page, "← All people");
  await visible(page, "Open a person’s photo to enroll them with permission.");
});

test("enrollment rejects a group photo without storing a descriptor", async t => {
  const { owner, save } = await dashboard(t);
  const photo = await sharp("node_modules/@vladmandic/face-api/demo/sample1.jpg").resize(768).jpeg().toBuffer();
  await save({ action: "savePerson", name: "Group", relationship: "Friends", photo: new Blob([photo]) });
  const open = await launch(t);
  const page = await open({ width: 390, height: 844 });
  await visible(page, "Welcome back");
  await page.context().addCookies([{ name: "session", value: owner.cookie.split("=")[1], url: base }]);
  await reload(page);
  await page.locator(".portraits button").click();
  assert.equal(await page.getByRole("button", { name: "Enroll face" }).isDisabled(), true);
  await page.locator(".recognition input").check();
  await click(page, "Enroll face");
  await page.getByText("More than one face found. Use a view of just one person.").waitFor({ timeout: 60000 });
  assert.deepEqual(await (await page.request.get(base + "/api/recognition")).json(), []);
});

test("reading preferences persist and speech uses only local voices for approved memories", async t => {
  const { owner, save, db } = await dashboard(t);
  const { id } = await save({ action: "savePerson", name: "Sam", relationship: "Friend" });
  await db.query(`INSERT INTO memories(person_id,content,status) VALUES
    ($1,'Picnic','approved'),($1,'Draft','pending')`, [id]);
  const open = await launch(t);
  const page = await open({ width: 390, height: 844 });
  await visible(page, "Welcome back");
  await page.getByText("Reading options").click();
  await click(page, "Larger text");
  await click(page, "High contrast");
  await page.context().addCookies([{ name: "session", value: owner.cookie.split("=")[1], url: base }]);
  await reload(page);
  await page.locator(".portraits button").click();
  assert.equal(await page.locator("html.large.contrast").count(), 1);
  await page.evaluate(() => {
    window.spoken = [];
    window.voices = [{ localService: false, lang: "en-US" }];
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
      getVoices: () => window.voices, speak: u => window.spoken.push(u.text),
      cancel: () => { window.stopped = true; },
    } });
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  });
  await click(page, "Read memories aloud");
  await page.getByText(/on-device English voice/).waitFor();
  assert.deepEqual(await page.evaluate(() => window.spoken), []);
  await page.evaluate(() => window.voices.push({ localService: true, lang: "en-US" }));
  await click(page, "Read memories aloud");
  await click(page, "Stop reading");
  assert.deepEqual(await page.evaluate(() => window.spoken), ["Picnic"]);
  assert.ok(await page.evaluate(() => window.stopped));
});

test("password recovery shows delivery errors and allows returning to sign in", async t => {
  const open = await launch(t);
  const page = await open({ width: 390, height: 844 });
  await click(page, "Forgot password?");
  await page.getByLabel("Email").fill("demo@example.org");
  await page.route("**/api/account", route => route.fulfill({ status: 503, json: { error: "Mail offline" } }));
  await click(page, "Send reset code");
  await visible(page, "Mail offline");
  await page.unroute("**/api/account");
  await page.route("**/api/account", route => route.fulfill({ json: { ok: true } }));
  await click(page, "Send reset code");
  await page.getByText(/check your email for a 15-minute reset code/).waitFor();
  await page.getByLabel("Reset code").fill("reset-code");
  await page.getByLabel("New password").fill(randomUUID());
  await click(page, "Update password");
  await visible(page, "Password updated. Sign in with your new password.");
  await click(page, "Forgot password?");
  await click(page, "Back to sign in");
  await visible(page, "Welcome back");
});

test("account deletion rejects the wrong password and signs out after confirmation", async t => {
  const { register, password } = fixture(t);
  const user = await register("assisted");
  const open = await launch(t);
  const page = await open({ width: 390, height: 844 });
  await visible(page, "Welcome back");
  await page.context().addCookies([{ name: "session", value: user.cookie.split("=")[1], url: base }]);
  await reload(page);
  await page.getByText("Delete my account").click();
  page.on("dialog", dialog => dialog.accept());
  await page.getByLabel("Confirm password").fill("wrong");
  await click(page, "Delete permanently");
  await visible(page, "Incorrect password.");
  await page.getByLabel("Confirm password").fill(password);
  await click(page, "Delete permanently");
  await visible(page, "Welcome back");
});
