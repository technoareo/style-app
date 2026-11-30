import { test, expect } from "./accounts";
import type { Page } from "@playwright/test";

/**
 * Saved laundry feedback about one piece offers a separate, explicit
 * "Mark as laundry" action. Logging the feedback alone leaves the Closet
 * untouched; only the explicit action changes it, the outfit then excludes the
 * piece, and the change persists across a reload.
 */
const piece = (id: string, name: string, category: string, color: string, image: string) => ({
  id, name, category, color, brand: "", size: "", image, warmth: "medium", available: true, reviewed: true,
});
const BACKUP = {
  version: 1,
  name: "Laundry",
  looks: [],
  wardrobe: [
    piece("t1", "White tee", "Tops", "White", "👕"),
    piece("t2", "Navy shirt", "Tops", "Navy", "👔"),
    piece("b1", "Grey trousers", "Bottoms", "Grey", "👖"),
    piece("b2", "Black jeans", "Bottoms", "Black", "👖"),
    piece("s1", "White sneakers", "Shoes", "White", "👟"),
    piece("s2", "Brown loafers", "Shoes", "Brown", "👞"),
  ],
};

async function restore(page: Page) {
  await page.goto("/");
  await expect(page.getByText("Opening your wardrobe…")).not.toBeVisible();
  await page.getByLabel("Restore backup", { exact: true }).setInputFiles({
    name: "laundry.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(BACKUP)),
  });
  await expect(page.getByText(/Backup items added to your account/)).toBeVisible();
  await expect(page.getByText(/all changes saved/i)).toBeVisible();
}

async function storedAvailability(page: Page) {
  const response = await page.request.get("/api/wardrobe");
  expect(response.ok()).toBe(true);
  const body = await response.json();
  return Object.fromEntries(
    (body.wardrobe as Array<{ name: string; available?: boolean }>).map((g) => [g.name, g.available]),
  );
}

async function swapForLaundry(page: Page, pieceName: string) {
  await page.getByRole("button", { name: "Swap it", exact: true }).click();
  await page
    .getByRole("group", { name: "Why did you choose that?" })
    .getByRole("button", { name: "In the laundry", exact: true })
    .click();
  const saved = page.waitForResponse((response) =>
    response.url().endsWith("/api/feedback") && response.request().method() === "POST",
  );
  await page
    .getByRole("group", { name: "Which piece?" })
    .getByRole("button", { name: pieceName, exact: true })
    .click();
  expect((await saved).status()).toBe(201);
}

test("laundry feedback offers an explicit action that excludes the piece and persists", async ({ page }) => {
  await restore(page);
  const stack = page.getByRole("list", { name: "Today’s outfit" });
  await expect(stack).toBeVisible();
  const before = await stack.locator("b").allTextContents();
  const target = before[0];

  await swapForLaundry(page, target);

  // The offer is attached to the piece, survives the swap that changed the outfit,
  // and logging the feedback alone left the Closet untouched.
  const offer = page.getByRole("group", { name: new RegExp(`feedback about ${target} is saved`) });
  await expect(offer).toBeVisible();
  await expect(offer.getByText("Your Closet hasn’t changed.")).toBeVisible();
  await expect(offer.getByRole("button", { name: "Mark as laundry" })).toBeVisible();
  await expect(stack.locator("b")).not.toHaveText(before);
  expect((await storedAvailability(page))[target]).toBe(true);

  // Dismissing leaves everything as it was and says so.
  await offer.getByRole("button", { name: "Not now" }).click();
  await expect(offer).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Closet left unchanged." })).toBeFocused();
  expect((await storedAvailability(page))[target]).toBe(true);
});

test("Mark as laundry changes only that piece, drops it from outfits and persists", async ({ page }) => {
  await restore(page);
  const stack = page.getByRole("list", { name: "Today’s outfit" });
  await expect(stack).toBeVisible();
  const target = (await stack.locator("b").allTextContents())[0];

  await swapForLaundry(page, target);
  const offer = page.getByRole("group", { name: new RegExp(`feedback about ${target} is saved`) });
  await expect(offer.getByText("Your Closet hasn’t changed.")).toBeVisible();

  const saved = page.waitForResponse((response) =>
    response.url().includes("/api/wardrobe") && response.request().method() === "PUT",
  );
  await offer.getByRole("button", { name: "Mark as laundry" }).click();
  expect((await saved).ok()).toBe(true);

  const status = page.getByRole("status").filter({ hasText: `${target} is marked as laundry and saved.` });
  await expect(status).toBeVisible();
  await expect(status).toBeFocused();
  await expect(offer).toHaveCount(0);
  await expect(stack.locator("b")).not.toContainText([target]);
  await expect(page.getByRole("button", { name: `Open ${target} to make it available again` })).toBeVisible();

  const stored = await storedAvailability(page);
  expect(stored[target]).toBe(false);
  expect(Object.entries(stored).filter(([, available]) => available === false)).toHaveLength(1);

  // Persistence: still unavailable after a reload, in Closet, and out of outfits.
  await page.reload();
  await expect(stack).toBeVisible();
  await expect(stack.locator("b")).not.toContainText([target]);
  await page.getByRole("complementary", { name: "Main navigation" })
    .getByRole("button", { name: "Closet", exact: true }).click();
  // Visible in Closet with a status word, and reversible from the existing editor.
  await expect(page.locator('.wardrobe-card[data-status="unavailable"]').filter({ hasText: target })).toBeVisible();
  await page.getByRole("button", { name: new RegExp(`^Edit ${target}$`) }).click();
  const available = page.getByRole("checkbox", { name: "Available to wear" });
  await expect(available).not.toBeChecked();
  await available.check();
  await page.getByRole("dialog", { name: "Edit item details" }).getByRole("button", { name: /^Save/ }).click();
  await expect(page.getByText(/all changes saved/i)).toBeVisible();
  expect((await storedAvailability(page))[target]).toBe(true);
});

test("the offer stays stable and disabled while the write is in flight", async ({ page }) => {
  await restore(page);
  const stack = page.getByRole("list", { name: "Today’s outfit" });
  await expect(stack).toBeVisible();
  const target = (await stack.locator("b").allTextContents())[0];
  await swapForLaundry(page, target);
  const offer = page.getByRole("group", { name: new RegExp(`feedback about ${target} is saved`) });
  await expect(offer.getByRole("button", { name: "Mark as laundry" })).toBeVisible();

  await page.route("**/api/wardrobe", async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return route.continue();
  });
  await offer.getByRole("button", { name: "Mark as laundry" }).click();
  // Optimistic update has already removed the piece from the wardrobe's usable set,
  // but the offer must not flip to the stale-state Dismiss while saving.
  await expect(offer.getByRole("button", { name: "Saving…" })).toBeDisabled();
  await expect(offer.getByRole("button", { name: "Not now" })).toBeDisabled();
  await expect(offer.getByRole("button", { name: "Dismiss" })).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: `${target} is marked as laundry and saved.` })).toBeVisible();
  await expect(offer).toHaveCount(0);
});

test("no laundry action for whole-outfit feedback, other reasons or a worn look", async ({ page }) => {
  await restore(page);
  await expect(page.getByRole("list", { name: "Today’s outfit" })).toBeVisible();

  await page.getByRole("button", { name: "Not today", exact: true }).click();
  await page.getByRole("group", { name: "Why did you choose that?" })
    .getByRole("button", { name: "In the laundry", exact: true }).click();
  const saved = page.waitForResponse((response) =>
    response.url().endsWith("/api/feedback") && response.request().method() === "POST",
  );
  await page.getByRole("group", { name: "Which piece?" })
    .getByRole("button", { name: "Whole outfit", exact: true }).click();
  expect((await saved).status()).toBe(201);
  await expect(page.getByText("Noted for next time.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark as laundry" })).toHaveCount(0);
  await expect(page.getByText("Your Closet hasn’t changed.")).toHaveCount(0);
});

test("a failed feedback save offers no laundry action", async ({ page }) => {
  await restore(page);
  const stack = page.getByRole("list", { name: "Today’s outfit" });
  await expect(stack).toBeVisible();
  const target = (await stack.locator("b").allTextContents())[0];
  await page.route("**/api/feedback", (route) =>
    route.request().method() === "POST" ? route.fulfill({ status: 500, json: { error: "nope" } }) : route.continue());
  await page.getByRole("button", { name: "Swap it", exact: true }).click();
  await page.getByRole("group", { name: "Why did you choose that?" })
    .getByRole("button", { name: "In the laundry", exact: true }).click();
  await page.getByRole("group", { name: "Which piece?" })
    .getByRole("button", { name: target, exact: true }).click();
  await expect(page.getByText("That decision was not saved. Please try again.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark as laundry" })).toHaveCount(0);
  expect((await storedAvailability(page))[target]).toBe(true);
});

test("a piece already made unavailable is not changed again", async ({ page }) => {
  await restore(page);
  const stack = page.getByRole("list", { name: "Today’s outfit" });
  await expect(stack).toBeVisible();
  const target = (await stack.locator("b").allTextContents())[0];

  await swapForLaundry(page, target);
  const offer = page.getByRole("group", { name: new RegExp(`feedback about ${target} is saved`) });
  await expect(offer.getByRole("button", { name: "Mark as laundry" })).toBeVisible();

  // Another change makes it unavailable first (here: the Closet editor in another view of the draft).
  await page.getByRole("button", { name: new RegExp(`^Edit ${target}$`) }).first().click();
  const dialog = page.getByRole("dialog", { name: "Edit item details" });
  await dialog.getByRole("checkbox", { name: "Available to wear" }).uncheck();
  await dialog.getByRole("button", { name: /^Save/ }).click();
  await expect(page.getByText(/all changes saved/i)).toBeVisible();

  await expect(offer.getByText("This piece is already unavailable in your Closet.")).toBeVisible();
  await expect(offer.getByRole("button", { name: "Mark as laundry" })).toHaveCount(0);
  await offer.getByRole("button", { name: "Dismiss" }).click();
  await expect(offer).toHaveCount(0);
});
