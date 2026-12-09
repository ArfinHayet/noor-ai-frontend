import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { chromium } from "playwright";

const site = "http://127.0.0.1:3147";
const api = "http://127.0.0.1:3148/api/v1/khutbah";
const config = await fetch(api + "/config");
assert.ok(config.ok, "Start the local Khutbah Nest/Postgres browser fixture first.");
assert.equal((await config.json()).data.chunkDurationMs, 2000, "Expected the local two-second browser fixture.");

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH,
  args: ["--autoplay-policy=no-user-gesture-required"],
});

async function openPage(context, denied = false) {
  await context.addInitScript(deny => {
    localStorage.setItem("lang", "en");
    window.khutbahFixtureTracks = 0;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async () => {
        if (deny) throw new DOMException("Denied", "NotAllowedError");
        const audio = new AudioContext();
        await audio.resume();
        const oscillator = audio.createOscillator();
        const gain = audio.createGain();
        gain.gain.value = 0.18;
        const destination = audio.createMediaStreamDestination();
        oscillator.connect(gain).connect(destination);
        oscillator.start();
        const track = destination.stream.getAudioTracks()[0];
        const stop = track.stop.bind(track);
        window.khutbahFixtureTracks++;
        track.stop = () => {
          if (track.readyState === "ended") return;
          window.khutbahFixtureTracks--;
          stop();
          oscillator.stop();
          void audio.close();
        };
        return destination.stream;
      },
    });
  }, denied);
  await context.route("https://challenges.cloudflare.com/turnstile/v0/api.js**", route =>
    route.fulfill({
      body: `window.turnstile = {
        render(element, options) {
          if (options.action !== "khutbah_start") throw new Error("Wrong Turnstile action");
          setTimeout(() => options.callback("fixture"), 0);
          return "fixture";
        },
        remove() {}
      };`,
      contentType: "application/javascript",
    }),
  );
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(site + "/khutbah", { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "NoorAI Live" }).waitFor();
  return { page, errors };
}

async function openAdmin(context) {
  await context.addInitScript(() => {
    localStorage.setItem("sb-127-auth-token", JSON.stringify({
      access_token: "fixture-admin", refresh_token: "fixture-refresh",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: "55f37598-ab14-4d5d-bc3a-e24655d130b8", email: "admin@example.test" },
    }));
  });
  const page = await context.newPage();
  await page.goto(site + "/admin/khutbah", { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Khutba", exact: true }).waitFor();
  return page;
}

async function seedAdminSession() {
  const sessionId = randomUUID();
  const headers = { Authorization: `Bearer ${randomBytes(32).toString("base64url")}` };
  const session = await fetch(api + "/sessions", {
    method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({
      sessionId, sourceLanguage: "ar", targetLanguage: "ur", captchaToken: "fixture",
      refToken: randomBytes(32).toString("base64url"), adminArchiveNoticeVersion: 1,
    }),
  });
  assert.ok(session.ok, await session.text());

  const wav = Buffer.alloc(32_044);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16_000, 24);
  wav.writeUInt32LE(32_000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  for (const sequence of [1, 2]) {
    const body = new FormData();
    body.set("audio", new Blob([wav], { type: "audio/wav" }), "fixture.wav");
    body.set("sequence", String(sequence));
    body.set("startTimeMs", String((sequence - 1) * 1000));
    body.set("endTimeMs", String(sequence * 1000));
    body.set("overlapDurationMs", "0");
    const part = await fetch(`${api}/sessions/${sessionId}/chunks`, { method: "POST", headers, body });
    assert.ok(part.ok, await part.text());
  }
  const end = await fetch(`${api}/sessions/${sessionId}/end`, {
    method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ mode: "drain" }),
  });
  assert.ok(end.ok, await end.text());
  return sessionId;
}

async function checkAdmin(savedId) {
  const adminContext = await browser.newContext({ serviceWorkers: "block" });
  const admin = await openAdmin(adminContext);
  await admin.getByRole("link", { name: "Khutba", exact: true }).waitFor();
  await admin.getByLabel("Session ID", { exact: true }).fill(savedId);
  await admin.getByLabel("IP address", { exact: true }).fill("127.0.0.1");
  const searchResponse = admin.waitForResponse(response => response.url().endsWith("/admin/khutbah/sessions/search") &&
    response.request().postDataJSON()?.sessionId === savedId && response.ok());
  await admin.getByRole("button", { name: "Search", exact: true }).click();
  const searchData = (await (await searchResponse).json()).data;
  assert.deepEqual(searchData.items.map(row => row.sessionId), [savedId]);
  const row = admin.getByRole("row").filter({ hasText: savedId });
  await row.getByText(searchData.items[0].khutbaRefId, { exact: true }).waitFor();
  await row.getByRole("button", { name: "View transcript" }).click();
  const dialog = admin.getByRole("dialog", { name: "Khutba transcript" });
  await dialog.getByText("بے شک اللہ صبر کرنے والوں کے ساتھ ہے۔", { exact: true }).first().waitFor();
  assert.equal(await dialog.locator('p[lang="ar"]').first().getAttribute("dir"), "rtl");
  assert.equal(await dialog.locator('p[lang="ur"]').first().getAttribute("dir"), "rtl");
  assert.equal(await dialog.getByText("اللہ ساتھ ہے", { exact: true }).count(), 0);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  await adminContext.close();

  const mobileAdminContext = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  const mobileAdmin = await openAdmin(mobileAdminContext);
  await mobileAdmin.getByRole("button", { name: "Open admin navigation" }).click();
  await mobileAdmin.getByRole("link", { name: "Khutba", exact: true }).click();
  await mobileAdmin.getByRole("link", { name: "Khutba", exact: true }).waitFor({ state: "hidden" });
  await mobileAdmin.getByRole("row").filter({ hasText: savedId }).getByRole("button", { name: "View transcript" }).click();
  await mobileAdmin.getByRole("dialog", { name: "Khutba transcript" }).getByText("بے شک اللہ صبر کرنے والوں کے ساتھ ہے۔", { exact: true }).first().waitFor();
  await mobileAdminContext.close();
  console.log("PASS Khutba admin navigation, exact filters, and archived RTL transcript on desktop and mobile.");
}

async function checkListening() {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2, hasTouch: true,
    serviceWorkers: "block", permissions: ["clipboard-read", "clipboard-write"],
  });
  const { page, errors } = await openPage(context);
  let acceptedUploads = 0;
  let apiRequests = 0;
  let ended = false;
  const audioResponses = [];
  page.on("request", request => {
    if (request.url().startsWith(api)) apiRequests++;
  });
  page.on("response", response => {
    if (response.url().startsWith(api) && /\/(chunks|gaps)$/.test(response.url())) {
      audioResponses.push([response.url().split("/").at(-1), response.status()]);
    }
    if (response.url().startsWith(api) && response.url().endsWith("/chunks") && response.ok()) acceptedUploads++;
    if (response.url().startsWith(api) && response.url().endsWith("/end") && response.ok()) ended = true;
  });
  const language = page.getByLabel("Translation language");
  await language.locator('option[value="ur"]').waitFor({ state: "attached" });
  assert.deepEqual(await language.locator("option").evaluateAll(options => options.map(option => option.value)), ["bn", "en", "ur"]);
  assert.equal(await language.inputValue(), "en");
  const privacyLink = page.getByRole("link", { name: "Archiving and data retention", exact: true });
  await privacyLink.waitFor();
  assert.equal(await privacyLink.getAttribute("href"), "/privacy");
  assert.equal(await privacyLink.getAttribute("target"), "_blank");
  assert.equal(await page.getByText(/admins can review your Arabic transcript and translation for 24 hours/).count(), 0);
  await language.selectOption("ur");
  await page.getByText("Show Arabic", { exact: true }).click();
  const [sessionRequest] = await Promise.all([
    page.waitForRequest(request => request.url() === api + "/sessions" && request.method() === "POST"),
    page.getByRole("button", { name: "Start listening" }).click(),
  ]);
  assert.equal(sessionRequest.postDataJSON().targetLanguage, "ur");
  assert.equal(sessionRequest.postDataJSON().adminArchiveNoticeVersion, 1);
  const refToken = sessionRequest.postDataJSON().refToken;
  assert.match(refToken, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(await page.evaluate(() => localStorage.getItem("noorai-khutbah-ref-token")), refToken);
  await page.getByText("Listening", { exact: true }).waitFor();
  assert.equal(await language.inputValue(), "ur");
  assert.equal(await language.isDisabled(), true);
  await page.getByText("اللہ ساتھ ہے", { exact: true }).waitFor();
  assert.equal(await page.locator('article[data-status="provisional"] p[lang="ur"]').getAttribute("dir"), "rtl");
  assert.equal(await page.locator('article p[lang="ar"]').first().getAttribute("dir"), "rtl");
  await context.setOffline(true);
  await page.getByText(/Connection interrupted/).waitFor();
  await new Promise(resolve => setTimeout(resolve, 2300));
  await context.setOffline(false);
  await page.getByText("بے شک اللہ صبر کرنے والوں کے ساتھ ہے۔", { exact: true }).first().waitFor();
  assert.equal(await page.getByText("اللہ ساتھ ہے", { exact: true }).count(), 0);
  assert.ok(acceptedUploads >= 2);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await page.getByText("Microphone paused", { exact: true }).waitFor();
  await page.waitForFunction(() => window.khutbahFixtureTracks === 0);
  const clock = page.locator('[aria-label="Microphone paused"] [aria-live="off"]');
  const frozenTime = await clock.textContent();
  const frozenRequests = apiRequests;
  await page.waitForTimeout(2200);
  assert.equal(await clock.textContent(), frozenTime);
  assert.equal(apiRequests, frozenRequests);
  const resumedUpload = page.waitForResponse(response => response.url().endsWith("/chunks") && response.ok());
  await page.getByRole("button", { name: "Resume microphone" }).click();
  await page.getByText("Listening", { exact: true }).waitFor();
  const runningClock = page.locator('[aria-label="Listening"] [aria-live="off"]');
  await page.waitForFunction(({ selector, previous }) => {
    const clock = document.querySelector(selector);
    return clock && clock.textContent !== previous;
  }, { selector: '[aria-label="Listening"] [aria-live="off"]', previous: frozenTime }, { polling: 100, timeout: 10_000 }).catch(async cause => {
    const statuses = await page.getByRole("status").allTextContents();
    const notices = await page.getByRole("alert").allTextContents();
    throw new Error(`Recording did not advance after resume. Status ${JSON.stringify(statuses)}. Notices ${JSON.stringify(notices)}. Audio responses ${JSON.stringify(audioResponses)}.`, { cause });
  });
  assert.ok(await runningClock.isVisible());
  await resumedUpload;
  assert.ok(apiRequests > frozenRequests);
  await page.getByRole("button", { name: "Stop and finish" }).click();
  await page.getByText("Session ended", { exact: true }).waitFor();
  await page.waitForFunction(() => window.khutbahFixtureTracks === 0);
  assert.ok(ended);
  await page.getByRole("button", { name: "Copy translation" }).click();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /صبر/);
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Clear transcript" }).click();
  await page.getByText("Translations will appear here as you listen.").waitFor();

  await page.reload({ waitUntil: "domcontentloaded" });
  const [nextSession] = await Promise.all([
    page.waitForRequest(request => request.url() === api + "/sessions" && request.method() === "POST"),
    page.getByRole("button", { name: "Start listening" }).click(),
  ]);
  assert.equal(nextSession.postDataJSON().refToken, refToken);
  assert.notEqual(nextSession.postDataJSON().sessionId, sessionRequest.postDataJSON().sessionId);
  await page.getByText("Listening", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await page.getByRole("button", { name: "Stop and finish" }).click();
  await page.getByText("Session ended", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
  console.log("PASS Chromium with synthetic microphone, offline recovery, RTL, pause/resume and persistent quota token.");

  const denied = await browser.newContext({ serviceWorkers: "block" });
  const { page: deniedPage, errors: denialErrors } = await openPage(denied, true);
  await deniedPage.getByRole("button", { name: "Start listening" }).click();
  await deniedPage.getByText(/Microphone permission was denied/).waitFor();
  assert.deepEqual(denialErrors, []);
  await denied.close();
  console.log("PASS Chromium microphone permission denial.");
  return sessionRequest.postDataJSON().sessionId;
}

try {
  const sessionId = process.argv.includes("--admin-only") ? await seedAdminSession() : await checkListening();
  await checkAdmin(sessionId);
} finally {
  await browser.close();
}
