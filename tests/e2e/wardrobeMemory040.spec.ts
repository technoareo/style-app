import { test, expect } from "./accounts";
import { getReadyAuth } from "../../src/server/auth";
import { runWriteTransaction } from "../../src/server/writeTransaction";
import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";

/**
 * Wardrobe Memory: private feedback shapes the NEXT recommendation, never the
 * one being used. Every piece here has a neutral colour and the same dress code,
 * so outfits tie and a demotion is decisive, which keeps these tests exact.
 */
const piece = (id: string, name: string, category: string, color: string, image: string, extra = {}) => ({
  id, name, category, color, brand: "", size: "", image, warmth: "medium", available: true, reviewed: true, ...extra,
});
const BACKUP = (wardrobe: unknown[]) => ({ version: 1, name: "Memory", looks: [], wardrobe });
const SIX = [
  piece("t1", "White tee", "Tops", "White", "👕"),
  piece("t2", "Navy shirt", "Tops", "Navy", "👔"),
  piece("b1", "Grey trousers", "Bottoms", "Grey", "👖"),
  piece("b2", "Black jeans", "Bottoms", "Black", "👖"),
  piece("s1", "White sneakers", "Shoes", "White", "👟"),
  piece("s2", "Brown loafers", "Shoes", "Brown", "👞"),
];
// Large enough that two demoted pieces still leave several clean outfits (a demotion is bounded).
const NINE = [
  ...SIX,
  piece("t3", "Grey tee", "Tops", "Grey", "👕"),
  piece("b3", "Navy chinos", "Bottoms", "Navy", "👖"),
  piece("s3", "Black boots", "Shoes", "Black", "🥾"),
];
const NOTE = "Shaped by your recent feedback";

async function restore(page: Page, wardrobe: unknown[] = SIX) {
  await page.goto("/");
  await expect(page.getByText("Opening your wardrobe…")).not.toBeVisible();
  await page.getByLabel("Restore backup", { exact: true }).setInputFiles({
    name: "memory.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(BACKUP(wardrobe))),
  });
  await expect(page.getByText(/Backup items added to your account/)).toBeVisible();
  await expect(page.getByText(/all changes saved/i)).toBeVisible();
}
const outfit = (page: Page) => page.getByRole("list", { name: "Today’s outfit" }).locator("b");
const alternatives = async (page: Page) => {
  const buttons = page.getByRole("button", { name: /^Wear instead:/ });
  return Promise.all((await buttons.all()).map((button) => button.getAttribute("aria-label")));
};
async function boundary(page: Page) {
  const nav = page.getByRole("complementary", { name: "Main navigation" });
  await nav.getByRole("button", { name: "Closet", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your closet" })).toBeVisible();
  await nav.getByRole("button", { name: "Today", exact: true }).click();
  await expect(page.getByRole("list", { name: "Today’s outfit" })).toBeVisible();
}
async function giveFeedback(
  page: Page,
  button: "Swap it" | "Not today",
  reason: string,
  pieceName: string,
) {
  await page.getByRole("button", { name: button, exact: true }).click();
  await page.getByRole("group", { name: "Why did you choose that?" }).getByRole("button", { name: reason, exact: true }).click();
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/feedback") && r.request().method() === "POST");
  const refreshed = page.waitForResponse((r) => r.url().endsWith("/api/feedback") && r.request().method() === "GET");
  await page.getByRole("group", { name: "Which piece?" }).getByRole("button", { name: pieceName, exact: true }).click();
  expect((await saved).status()).toBe(201);
  await refreshed;
}

test("piece feedback applies at the next boundary and persists to the next visit, never mid-interaction", async ({ page }) => {
  await restore(page);
  await expect(outfit(page).first()).toBeVisible();
  const before = await outfit(page).allTextContents();
  const options = await alternatives(page);
  expect(options.length).toBeGreaterThanOrEqual(1);
  const demoted = before[0];

  await giveFeedback(page, "Not today", "Fit", demoted);
  await expect(page.getByText("Noted for next time.")).toBeVisible();
  // Insights refreshed, yet nothing under the person's hands moved.
  expect(await outfit(page).allTextContents()).toEqual(before);
  expect(await alternatives(page)).toEqual(options);
  await expect(page.getByText(NOTE)).toHaveCount(0);

  // The next boundary (leaving and returning to Today) applies it, and says so truthfully.
  await boundary(page);
  expect(await outfit(page).allTextContents()).not.toContain(demoted);
  for (const label of await alternatives(page)) expect(label).not.toContain(demoted);
  await expect(page.getByText(NOTE)).toBeVisible();
  await expect(page.getByText(`${demoted} is ranked lower for a similar plan: you flagged its fit`)).toBeVisible();
  const afterBoundary = await outfit(page).allTextContents();

  // Next visit: the saved history alone reproduces it.
  await page.reload();
  await expect(outfit(page).first()).toBeVisible();
  expect(await outfit(page).allTextContents()).toEqual(afterBoundary);
  await expect(page.getByText(`${demoted} is ranked lower for a similar plan: you flagged its fit`)).toBeVisible();

  // A different plan is a new question: the same complaint does not follow it.
  await page.getByLabel("Occasion").selectOption("work");
  await expect(page.getByText(NOTE)).toHaveCount(0);
});

test("a chosen swap is not rearranged when insights refresh", async ({ page }) => {
  await restore(page);
  await expect(outfit(page).first()).toBeVisible();
  const before = await outfit(page).allTextContents();
  const [firstAlternative, secondAlternative] = await alternatives(page);
  const named = (label: string | null) => label!.replace("Wear instead: ", "").split(", ");

  await giveFeedback(page, "Swap it", "Fit", before[0]);
  // The swap goes to the alternative that was on screen, and stays there after the refresh.
  await expect(outfit(page)).toHaveText(named(firstAlternative));
  await page.waitForTimeout(500);
  expect(await outfit(page).allTextContents()).toEqual(named(firstAlternative));
  if (secondAlternative) expect((await alternatives(page))[0]).toBe(secondAlternative);
  await expect(page.getByText(NOTE)).toHaveCount(0);
});

test("laundry feedback leaves no lasting implicit penalty", async ({ page }) => {
  await restore(page);
  await expect(outfit(page).first()).toBeVisible();
  const before = await outfit(page).allTextContents();
  await giveFeedback(page, "Not today", "In the laundry", before[0]);
  await page.getByRole("button", { name: "Not now" }).click();
  await boundary(page);
  expect(await outfit(page).allTextContents()).toEqual(before);
  await expect(page.getByText(NOTE)).toHaveCount(0);
  await page.reload();
  await expect(outfit(page).first()).toBeVisible();
  expect(await outfit(page).allTextContents()).toEqual(before);
  await expect(page.getByText(NOTE)).toHaveCount(0);
});

test("whole-outfit feedback demotes only that exact set and never blames a garment", async ({ page }) => {
  await restore(page);
  await expect(outfit(page).first()).toBeVisible();
  const before = await outfit(page).allTextContents();
  await page.getByRole("button", { name: "Not today", exact: true }).click();
  await page.getByRole("group", { name: "Why did you choose that?" }).getByRole("button", { name: "Fit", exact: true }).click();
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/feedback") && r.request().method() === "POST");
  await page.getByRole("group", { name: "Which piece?" }).getByRole("button", { name: "Whole outfit", exact: true }).click();
  expect((await saved).status()).toBe(201);
  await boundary(page);
  const after = await outfit(page).allTextContents();
  expect([...after].sort()).not.toEqual([...before].sort());
  await expect(page.getByText(NOTE)).toBeVisible();
  await expect(page.getByText("You passed on that exact combination for a similar plan recently, so another is shown.")).toBeVisible();
  await expect(page.getByText(/is ranked lower for a similar plan/)).toHaveCount(0);
});

test("hard constraints still win: an unavailable piece never returns and the only complete outfit stays", async ({ page }) => {
  await restore(page, [
    piece("t1", "White tee", "Tops", "White", "👕"),
    piece("t2", "Navy shirt", "Tops", "Navy", "👔", { available: false }),
    piece("b1", "Grey trousers", "Bottoms", "Grey", "👖"),
    piece("b2", "Black jeans", "Bottoms", "Black", "👖"),
    piece("s1", "White sneakers", "Shoes", "White", "👟"),
  ]);
  await expect(outfit(page).first()).toBeVisible();
  const before = await outfit(page).allTextContents();
  expect(before).toContain("White tee");
  await giveFeedback(page, "Not today", "Fit", "White tee");
  await boundary(page);
  const after = await outfit(page).allTextContents();
  // The only available top is demoted, yet it is still shown; the unavailable one is not resurrected.
  expect(after).toContain("White tee");
  expect(after).not.toContain("Navy shirt");
  await expect(page.getByRole("button", { name: /^Wear instead:.*Navy shirt/ })).toHaveCount(0);
  await expect(page.getByText(`White tee is ranked lower`)).toHaveCount(0);
});

test("another account's wardrobe with the same piece ids sees nothing of this account's feedback", async ({ page, browser }) => {
  await restore(page);
  await expect(outfit(page).first()).toBeVisible();
  const before = await outfit(page).allTextContents();
  await giveFeedback(page, "Not today", "Fit", before[0]);
  const mine = await (await page.request.get("/api/wardrobe")).json();

  // A second, verified account that holds the very same item ids.
  const auth = await getReadyAuth();
  const email = `e2e-${randomUUID()}@example.test`;
  const previous = process.env.SMTP_URL;
  process.env.SMTP_URL = "smtp://127.0.0.1:1";
  let userId: string;
  try {
    userId = (await auth.api.signUpEmail({ body: { name: "Other wearer", email, password: "Wardrobe test passphrase 42!" } })).user.id;
  } finally {
    if (previous === undefined) delete process.env.SMTP_URL;
    else process.env.SMTP_URL = previous;
  }
  await runWriteTransaction((db) => {
    db.prepare('UPDATE "user" SET "emailVerified"=1 WHERE id=?').run(userId);
    db.prepare("UPDATE mail_outbox SET status='cancelled', to_address=NULL, subject=NULL, text_body=NULL, html_body=NULL, lease_until=NULL WHERE user_id=? AND status='queued'").run(userId);
  });
  const origin = new URL(page.url()).origin;
  const signedIn = await auth.api.signInEmail({ body: { email, password: "Wardrobe test passphrase 42!" }, asResponse: true });
  const other = await browser.newContext();
  try {
    await other.addCookies(signedIn.headers.getSetCookie().map((cookie) => {
      const [pair] = cookie.split(";");
      const index = pair.indexOf("=");
      return { name: pair.slice(0, index), value: pair.slice(index + 1), url: origin, httpOnly: true, sameSite: "Lax" as const };
    }));
    const otherPage = await other.newPage();
    await otherPage.goto("/");
    await expect(otherPage.getByText("Opening your wardrobe…")).not.toBeVisible();
    const empty = await (await otherPage.request.get("/api/wardrobe")).json();
    const put = await otherPage.request.put("/api/wardrobe", {
      headers: { origin, "X-Style-Account": userId },
      data: { ...empty, name: "Other", wardrobe: mine.wardrobe, looks: [] },
    });
    expect(put.ok()).toBe(true);
    await otherPage.reload();
    await expect(outfit(otherPage).first()).toBeVisible();
    // Same ids, same wardrobe, same day: the other account sees the unadapted look.
    expect(await outfit(otherPage).allTextContents()).toEqual(before);
    await expect(otherPage.getByText(NOTE)).toHaveCount(0);
    const history = await (await otherPage.request.get("/api/feedback")).json();
    expect(history.totalDecisions).toBe(0);
    expect(history.recent).toEqual([]);
  } finally {
    await other.close();
  }
  // And this account still has its own adaptation.
  await boundary(page);
  expect(await outfit(page).allTextContents()).not.toContain(before[0]);
});

test("a slow insights read that started before a save cannot lose that saved decision", async ({ page }) => {
  test.setTimeout(120_000);
  let firstRead = false;
  let staleDelivered = false;
  await page.route("**/api/feedback", async (route) => {
    if (route.request().method() !== "GET" || firstRead) return route.continue();
    firstRead = true;
    // The first read sees the account before anything is saved, then arrives late.
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    await route.fulfill({ response });
    staleDelivered = true;
  });
  await restore(page, NINE);
  await expect(outfit(page).first()).toBeVisible();
  const before = await outfit(page).allTextContents();
  await giveFeedback(page, "Not today", "Fit", before[0]);
  // Navigating straight away, while the old read is still in flight, already uses the saved decision.
  await boundary(page);
  expect(await outfit(page).allTextContents()).not.toContain(before[0]);
  await expect(page.getByText(NOTE)).toBeVisible();

  // A second save while that old read is still in flight (rapid saves).
  const secondPiece = (await outfit(page).allTextContents())[0];
  await giveFeedback(page, "Not today", "Fit", secondPiece);
  await boundary(page);
  const afterTwo = await outfit(page).allTextContents();
  expect(afterTwo).not.toContain(before[0]);
  expect(afterTwo).not.toContain(secondPiece);
  expect(staleDelivered, "the stale read was still pending").toBe(false);

  // When the stale response finally lands it changes nothing, and nothing is counted twice.
  await expect.poll(() => staleDelivered, { timeout: 30_000 }).toBe(true);
  await page.getByRole("complementary", { name: "Main navigation" }).getByRole("button", { name: "Insights", exact: true }).click();
  await expect(page.locator("article").filter({ hasText: "style decisions" }).locator("strong")).toHaveText("2");
  await boundary(page);
  expect(await outfit(page).allTextContents()).toEqual(afterTwo);
  await expect(page.getByText(NOTE)).toBeVisible();
});
