/* global document, innerWidth -- evaluated inside Chromium */
// Local setup only. A merchant, a referrer and a signed-out customer. No real money.
import assert from "node:assert/strict";
import {
  browser,
  origin,
  run,
  session,
  button,
  checkbox,
  field,
  waitText,
  checkWrite,
} from "./browser-pilot-helpers.mjs";
try {
  const area = `Umoja pilot ${run}`;
  // Real phone entry path, not only a bookmarked internal URL.
  const merchant = await session("shop", "/");
  await merchant.setViewport({ width: 360, height: 800 });
  await merchant.waitForSelector('nav[aria-labelledby="home-quick-actions"] a[href="/grabhub"]', { visible: true });
  await merchant.locator('[data-testid="tab-you"]').click(); // the tab is labelled Profile
  await merchant.waitForSelector('[aria-labelledby="capabilities-heading"]');
  await merchant.locator('nav[aria-labelledby="profile-sales-tools"] a[href="/grabhub"]').click();
  await merchant.locator('a[href="/grabhub?tab=publish"]').click();
  await button(merchant, "Salon · first customer");
  await field(merchant, "Town and area", area);
  await field(
    merchant,
    "Where and how to buy",
    "Test counter next to the market. Show the code before paying.",
  );
  const offer = await checkWrite(
    merchant,
    "/grabhub/offers",
    () => button(merchant, "Publish public offer"),
    201,
  );
  await waitText(merchant, "No paid result recorded");
  const partner = await session("scout", "/grabhub");
  await field(partner, "Search town or area", area);
  await Promise.all([
    partner.waitForResponse((r) => r.url().includes("view=discover") && r.url().includes(run)),
    button(partner, "Find"),
  ]);
  const link = await checkWrite(
    partner,
    `/${offer.id}/link`,
    () => button(partner, "Get my referral code"),
    200,
  );
  const href = await partner.$eval('a[target="_blank"][href*="/grabhub/r/"]', (el) => el.href);
  assert.equal(href, origin + link.path);
  const buyer = await (await browser.createBrowserContext()).newPage();
  await buyer.setViewport({ width: 360, height: 800 });
  await buyer.goto(href);
  await waitText(buyer, "Show this code before paying");
  await waitText(buyer, link.code);
  assert.equal(
    await buyer.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
    "counter offer overflows phone width",
  );
  await field(merchant, "Buyer’s referral code", link.code);
  await field(merchant, "Amount paid for this item (KES)", "800");
  await field(merchant, "Shop order number", "120");
  await field(merchant, "Shop customer number", "23");
  await checkbox(merchant, "I checked the completed payment in my till or cash book. The buyer agreed to use this code and is not the referrer.");
  await checkbox(merchant, "I checked my shop records: this is the customer’s first paid purchase.");
  const row = await checkWrite(merchant, "/results", () => button(merchant, "Record paid result"), 201);
  await waitText(merchant, "Order #120 is recorded once");
  await partner.goto(origin + "/grabhub?tab=shared");
  await waitText(partner, "From your code: 1 paid · KES 800 sales · KES 80 in calculated rewards.");
  await button(merchant, "Reverse order #120");
  await checkWrite(merchant, `/${row.id}/reverse`, () => button(merchant, "Confirm reversal"), 200);
  await waitText(merchant, "Reversed: refund");
  await partner.reload();
  await waitText(partner, "From your code: 0 paid");
  console.log(
    `PASS: mobile Home and Profile entry, merchant offer, real member code, anonymous 360px checkout card, merchant-reported sale, referrer totals and refund. Local example: ${link.path}`,
  );
} finally {
  await browser.close();
}
