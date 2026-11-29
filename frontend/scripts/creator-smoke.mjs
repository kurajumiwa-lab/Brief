/* global document, innerWidth -- evaluated inside Chromium */
// Isolated, local creator-services release journey. Creates two accounts and a booking.
import assert from "node:assert/strict";
import { browser, origin, run, session, button, field, waitText, checkWrite } from "./browser-pilot-helpers.mjs";
const title = `Menu launch ${run}`;
try {
  const creator = await session("creator", "/creator-hub"), brand = await session("brand", "/campaigns");
  await field(creator, "Headline", "Nairobi food films"); await field(creator, "City or base", "Nairobi");
  await field(creator, "Niches (comma-separated)", `food, ${run}`); await button(creator, "Instagram");
  await creator.locator('::-p-aria([name="List my public card in creator discovery and allow campaign invitations"])').click();
  await button(creator, "Add a package"); await field(creator, "Package name", "Recipe reel"); await field(creator, "Price (KES)", "8000");
  await field(creator, "What is included", "Filming, editing"); await button(creator, "Add an extra"); await field(creator, "Add-on name", "Second edit"); await field(creator, "Add-on price (KES)", "2000");
  await button(creator, "Add a reach claim"); await creator.locator('input[placeholder="TikTok"]').fill("Instagram");
  await field(creator, "What the number means", "followers"); await field(creator, "Number", "12500");
  await field(creator, "Reporting date for claim 1", "2026-01-01");
  const saved = await checkWrite(creator, "/creators/workspace", () => button(creator, "Publish"), 200);
  await creator.reload();
  await field(creator, "What is included in a typical job", "Edited film with original captions");
  const edited = await checkWrite(creator, "/creators/workspace", () => button(creator, "Save and publish"), 200);
  assert.equal(edited.rate_card.summary, "Edited film with original captions");
  assert.equal(edited.rate_card.id, saved.rate_card.id, "editing must not create a second card");
  assert.equal(edited.rate_card.packages[0].id, saved.rate_card.packages[0].id, "package identity is stable");
  const share = await creator.$eval('a[target="_blank"][href^="/rate-card/"]', (a) => a.href);
  assert.equal(share, origin + saved.rate_card.public_url);
  const guest = await (await browser.createBrowserContext()).newPage(); await guest.setViewport({ width: 360, height: 800 });
  await guest.goto(share); await waitText(guest, "Edited film with original captions"); await waitText(guest, "KES 8,000"); await waitText(guest, "Self-reported · Reported");
  assert.equal(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "mobile card overflows");
  await field(brand, "Campaign title", title); await field(brand, "What do you need?", "Reach local diners");
  await field(brand, "Campaign objective", "Introduce our menu to diners");
  await field(brand, "Product or service", "Dinner menu"); await field(brand, "Target audience", "Nairobi diners"); await field(brand, "Required deliverables", "One Instagram reel");
  await field(brand, "Preferred creator niches", run); await button(brand, "Instagram"); await field(brand, "Location or online", "Nairobi"); await field(brand, "Budget (KES)", "10000");
  await field(brand, "Campaign delivery deadline", new Date(Date.now() + 86400000 * 10).toISOString().slice(0, 10));
  const campaign = await checkWrite(brand, "/campaigns", () => button(brand, "Post campaign"), 201);
  await brand.locator('::-p-aria(Find creators for this brief)').click(); await waitText(brand, "Matching packages from KES 8,000");
  await brand.locator('::-p-aria(Invite to campaign)').click();
  await checkWrite(brand, "/invitations", () => button(brand, `Invite @creator_${run} to this campaign`), 201);
  await creator.goto(`${origin}/inbox?tab=notifications`); await waitText(creator, "Invitation to collaborate");
  await creator.locator(`.contents:not([inert]) [data-testid="inbox-notification-row"][href="/campaigns?campaign=${campaign.id}"]`).click();
  await waitText(creator, "The brand invited you to apply.");
  await field(creator, "Proposal and deliverables", "One filmed and edited reel with captions"); await field(creator, "Your price (KES)", "8500");
  await creator.locator('::-p-aria(Attach my published rate card)').click(); await checkWrite(creator, "/offers", () => button(creator, "Send offer"), 201);
  await brand.goto(`${origin}/campaigns?campaign=${campaign.id}`); brand.once("dialog", (d) => d.accept());
  await checkWrite(brand, "/book", () => button(brand, "Accept & confirm booking"), 201); await waitText(brand, "Booking confirmed · KES 8,500");
  await creator.reload(); await waitText(creator, "Booking confirmed · KES 8,500");
  console.log("PASS: publish, edit, anonymous mobile share, campaign, filtered discovery, direct invitation via Inbox, attached proposal, confirmed booking in both sessions.");
} finally { await browser.close(); }
