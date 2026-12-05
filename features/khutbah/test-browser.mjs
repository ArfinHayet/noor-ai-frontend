import assert from "node:assert/strict";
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

try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2, hasTouch: true,
    serviceWorkers: "block", permissions: ["clipboard-read", "clipboard-write"],
  });
  const { page, errors } = await openPage(context);
  let acceptedUploads = 0;
  let apiRequests = 0;
  let ended = false;
  page.on("request", request => {
    if (request.url().startsWith(api)) apiRequests++;
  });
  page.on("response", response => {
    if (response.url().startsWith(api) && response.url().endsWith("/chunks") && response.ok()) acceptedUploads++;
    if (response.url().startsWith(api) && response.url().endsWith("/end") && response.ok()) ended = true;
  });
  const language = page.getByLabel("Translation language");
  await language.locator('option[value="ur"]').waitFor({ state: "attached" });
  assert.deepEqual(await language.locator("option").evaluateAll(options => options.map(option => option.value)), ["bn", "en", "ur"]);
  assert.equal(await language.inputValue(), "en");
  await language.selectOption("ur");
  await page.getByText("Show Arabic", { exact: true }).click();
  const [sessionRequest] = await Promise.all([
    page.waitForRequest(request => request.url() === api + "/sessions" && request.method() === "POST"),
    page.getByRole("button", { name: "Start listening" }).click(),
  ]);
  assert.equal(sessionRequest.postDataJSON().targetLanguage, "ur");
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
  }, { selector: '[aria-label="Listening"] [aria-live="off"]', previous: frozenTime });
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
} finally {
  await browser.close();
}
