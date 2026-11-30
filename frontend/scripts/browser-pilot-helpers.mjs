/* global document, location, HTMLInputElement -- evaluated inside Chromium */
// Browser smoke tests must never write to a non-local or production API.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
const puppeteer = createRequire(import.meta.url)("puppeteer-core");
const origin = new URL(process.env.BRIEF_TEST_URL || "http://127.0.0.1:8000").origin;
assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname), "local test host required");
const health = await (await fetch(`${origin}/api/health`)).json();
assert.ok(
  health.schema_state?.at_head && health.host === "local" && health.environment === "development",
  "use an isolated migrated development DB",
);
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH,
  headless: true,
  args: process.env.CHROME_NO_SANDBOX === "1" ? ["--no-sandbox", "--disable-dev-shm-usage"] : [],
});
const run = randomBytes(4).toString("hex");
async function session(kind, path) {
  const handle = `${kind}_${run}`;
  const password = `Sm0ke!${randomBytes(15).toString("hex")}`;
  const res = await fetch(`${origin}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      vendor_handle: handle,
      business_name: `QA ${kind}`,
      email: `${handle}@example.org`,
      password,
    }),
  });
  assert.equal(res.status, 201);
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  await page.goto(origin + path);
  await page.waitForSelector('.contents:not([inert]) input[autocomplete="username"]');
  await page.locator('input[autocomplete="username"]').fill(handle);
  await page.locator('input[autocomplete="current-password"]').fill(password);
  await button(page, "Sign in to your network");
  await page.waitForFunction((p) => location.pathname + location.search === p, {}, path);
  return page;
}
async function clickControl(page, name, role) {
  const el = await page.waitForSelector(`::-p-aria([name="${name}"][role="${role}"])`);
  // A control at the edge can be underneath the fixed mobile tabs. Scroll as
  // a person would, then send a real click (not a synthetic form submission).
  await el.evaluate((b) => b.scrollIntoView({ block: "center", behavior: "instant" }));
  await el.click();
}
const button = (page, name) => clickControl(page, name, "button");
const checkbox = (page, name) => clickControl(page, name, "checkbox");
async function field(page, label, value) {
  const handle = await page.waitForFunction(
    (text) =>
      [...document.querySelectorAll("label")].find(
        (l) => !l.closest("[inert]") && l.textContent.trim().replace(/\*$/, "") === text,
      )?.control,
    { timeout: 10000 },
    label,
  );
  if (await handle.evaluate((el) => el.type === "date")) {
    await handle.evaluate((el, day) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, day);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }, value);
  } else await handle.asElement().asLocator().fill(value);
  await handle.dispose();
}
async function waitText(page, text) {
  await page.waitForFunction((s) => document.body.innerText.includes(s), { timeout: 12000 }, text);
}
async function checkWrite(page, path, click, status) {
  const req = page.waitForResponse(
    (r) => new URL(r.url()).pathname.endsWith(path) && ["POST", "PUT"].includes(r.request().method()),
    { timeout: 12000 },
  );
  await click();
  const res = await req;
  assert.equal(res.status(), status, `write ${path}: HTTP ${res.status()}`);
  return res.json();
}
export { browser, origin, run, session, button, checkbox, field, waitText, checkWrite };
