import { test, expect } from "./accounts";
import type { Page } from "@playwright/test";

/**
 * "Swap a piece" on Today. The one displayed outfit is what the rack previews,
 * what Save look stores and what feedback is attributed to, by exact item id.
 * Names are unique in every wardrobe here so the visible outfit can be mapped
 * back to the saved ids.
 */
const piece = (id: string, name: string, category: string, color: string, extra: Record<string, unknown> = {}) => ({
  id, name, category, color, brand: "", size: "", image: "👕", warmth: "medium", available: true, reviewed: true, ...extra,
});
const COLD = [
  piece("t1", "White tee", "Tops", "White"),
  piece("t2", "Navy shirt", "Tops", "Navy"),
  piece("t3", "Grey tee", "Tops", "Grey"),
  piece("t4", "Cream knit", "Tops", "Cream"),
  piece("b1", "Grey trousers", "Bottoms", "Grey"),
  piece("b2", "Black jeans", "Bottoms", "Black"),
  piece("s1", "White sneakers", "Shoes", "White"),
  piece("s2", "Brown loafers", "Shoes", "Brown"),
  piece("c1", "Black coat", "Outerwear", "Black", { warmth: "warm" }),
  piece("c2", "Tan jacket", "Outerwear", "Tan", { warmth: "warm" }),
];

async function restore(page: Page, wardrobe: unknown[] = COLD) {
  await page.goto("/");
  await expect(page.getByText("Opening your wardrobe…")).not.toBeVisible();
  await page.getByLabel("Restore backup", { exact: true }).setInputFiles({
    name: "swap.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ version: 1, name: "Swap", looks: [], wardrobe })),
  });
  await expect(page.getByText(/Backup items added to your account/)).toBeVisible();
  await expect(page.getByText(/all changes saved/i)).toBeVisible();
  await expect(page.getByRole("list", { name: "Today’s outfit" })).toBeVisible();
}
const outfit = (page: Page) => page.getByRole("list", { name: "Today’s outfit" }).locator("b");
const names = (page: Page) => outfit(page).allTextContents();
const cold = (page: Page) => page.locator("#style-temperature").fill("10");
const trigger = (page: Page) => page.getByRole("button", { name: "Swap a piece" });
const pick = (page: Page) => page.getByRole("group", { name: "Which piece would you like to swap?" });
const replace = (page: Page, name: string) => page.getByRole("group", { name: `Swap ${name} for` });
async function swap(page: Page, target: string, index = 0) {
  await trigger(page).click();
  await pick(page).getByRole("button", { name: new RegExp(`^${target}\\b`) }).click();
  const offer = replace(page, target);
  const options = offer.getByRole("listitem").getByRole("button");
  await expect(options.first()).toBeVisible();
  const chosen = (await options.nth(index).locator("b").textContent())!;
  await options.nth(index).click();
  await expect(page.getByRole("status").filter({ hasText: `Swapped ${target} for ${chosen}.` })).toBeVisible();
  return chosen;
}
async function idsByName(page: Page) {
  const body = await (await page.request.get("/api/wardrobe")).json();
  return new Map<string, string>(body.wardrobe.map((g: { name: string; id: string }) => [g.name, g.id]));
}

test("a swap keeps every other piece, a layer included, and Save look and feedback use the exact visible ids", async ({ page }) => {
  await restore(page);
  await cold(page);
  const before = await names(page);
  expect(before).toHaveLength(4);
  const target = before[0];
  const chosen = await swap(page, target);
  const after = await names(page);
  expect(after).toEqual([chosen, ...before.slice(1)]);
  expect(chosen).not.toBe(target);
  expect(after[3]).toBe(before[3]);

  // The offer was at most two, like for like.
  await trigger(page).click();
  await pick(page).getByRole("button", { name: new RegExp(`^${after[0]}\\b`) }).click();
  const options = replace(page, after[0]).getByRole("listitem");
  expect(await options.count()).toBeLessThanOrEqual(2);
  for (const text of await options.locator("b").allTextContents()) expect(["White tee", "Navy shirt", "Grey tee", "Cream knit"]).toContain(text);
  await page.getByRole("group", { name: `Swap ${after[0]} for` }).getByRole("button", { name: "Cancel" }).click();

  // Save look stores exactly the visible outfit.
  await page.getByRole("button", { name: "Save look", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saved to Plan" })).toBeVisible();
  await expect(page.getByText(/all changes saved/i)).toBeVisible();
  const ids = await idsByName(page);
  const visible = after.map((name) => ids.get(name)!);
  const stored = await (await page.request.get("/api/wardrobe")).json();
  expect(stored.looks[0].items.map((item: { id: string }) => item.id)).toEqual(visible);

  // Feedback is attributed to those same ids.
  const posted = page.waitForRequest((r) => r.url().endsWith("/api/feedback") && r.method() === "POST");
  await page.getByRole("button", { name: "I wore this" }).click();
  expect([...(await posted).postDataJSON().itemIds].sort()).toEqual([...visible].sort());
});

test("it works with wear feedback paused, and saves the same ids", async ({ page }) => {
  await page.route("**/api/runtime-config", (route) =>
    route.fulfill({ json: { features: { wearFeedback: false, liveWeather: true, pwaCache: true } } }));
  await restore(page);
  await expect(page.getByRole("button", { name: "I wore this" })).toHaveCount(0);
  const before = await names(page);
  const chosen = await swap(page, before[1]);
  const after = await names(page);
  expect(after[1]).toBe(chosen);
  await page.getByRole("button", { name: "Save look", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saved to Plan" })).toBeVisible();
  await expect(page.getByText(/all changes saved/i)).toBeVisible();
  const ids = await idsByName(page);
  const stored = await (await page.request.get("/api/wardrobe")).json();
  expect(stored.looks[0].items.map((item: { id: string }) => item.id)).toEqual(after.map((name) => ids.get(name)));
});

test("cancel and Escape leave the look unchanged and return focus to the control", async ({ page }) => {
  await restore(page);
  const before = await names(page);
  await trigger(page).click();
  await expect(pick(page)).toBeVisible();
  await expect(pick(page).getByText("Which piece would you like to swap?")).toBeFocused();
  await pick(page).getByRole("button", { name: "Cancel" }).click();
  await expect(pick(page)).toHaveCount(0);
  await expect(trigger(page)).toBeFocused();
  expect(await names(page)).toEqual(before);

  await trigger(page).click();
  await pick(page).getByRole("button", { name: new RegExp(`^${before[0]}\\b`) }).click();
  await expect(replace(page, before[0])).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(replace(page, before[0])).toHaveCount(0);
  await expect(trigger(page)).toBeFocused();
  expect(await names(page)).toEqual(before);
  await expect(page.getByRole("button", { name: "Back to the suggested look" })).toHaveCount(0);
});

test("says so clearly when no other piece of that kind is eligible", async ({ page }) => {
  await restore(page, [
    piece("t1", "White tee", "Tops", "White"),
    piece("t2", "Navy shirt", "Tops", "Navy", { available: false }),
    piece("t3", "Grey tee", "Tops", "Grey", { reviewed: false }),
    piece("b1", "Grey trousers", "Bottoms", "Grey"),
    piece("s1", "White sneakers", "Shoes", "White"),
  ]);
  await trigger(page).click();
  await pick(page).getByRole("button", { name: /^White tee\b/ }).click();
  await expect(replace(page, "White tee").getByRole("status")).toContainText("No other top is eligible to replace White tee for this plan.");
  await expect(replace(page, "White tee").getByRole("status")).toContainText("unavailable, still awaiting review or not suited to the plan are left out");
  await page.getByRole("button", { name: "Choose another piece" }).click();
  await pick(page).getByRole("button", { name: /^White sneakers\b/ }).click();
  await expect(replace(page, "White sneakers").getByRole("status")).toHaveText("You have no other pair of shoes in your Closet to replace White sneakers.");
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(await names(page)).toEqual(["White tee", "Grey trousers", "White sneakers"]);
});

test("a whole-look choice or a deliberate plan change starts fresh; so does going back", async ({ page }) => {
  await restore(page);
  await cold(page);
  const suggested = await names(page);
  const back = page.getByRole("button", { name: "Back to the suggested look" });

  await swap(page, suggested[0]);
  await expect(back).toBeVisible();
  await back.click();
  expect(await names(page)).toEqual(suggested);
  await expect(back).toHaveCount(0);

  await swap(page, suggested[0]);
  await page.getByRole("button", { name: "Another combination" }).click();
  await expect(back).toHaveCount(0);

  await swap(page, (await names(page))[0]);
  await page.getByLabel("Occasion").selectOption("work");
  await expect(back).toHaveCount(0);

  await swap(page, (await names(page))[0]);
  await page.getByRole("button", { name: "One degree warmer" }).click();
  await expect(back).toHaveCount(0);

  await swap(page, (await names(page))[0]);
  const alternative = page.getByRole("button", { name: /^Wear instead:/ }).first();
  await alternative.click();
  await expect(back).toHaveCount(0);
});

test("a Closet edit that invalidates a swapped outfit resets it, with no stale unavailable piece", async ({ page }) => {
  await restore(page);
  await cold(page);
  const suggested = await names(page);
  const chosen = await swap(page, suggested[0]);
  expect((await names(page))[0]).toBe(chosen);

  const nav = page.getByRole("complementary", { name: "Main navigation" });
  await nav.getByRole("button", { name: "Closet", exact: true }).click();
  await page.getByRole("button", { name: `Edit ${chosen}` }).click();
  const dialog = page.getByRole("dialog", { name: "Edit item details" });
  await dialog.getByRole("checkbox", { name: "Available to wear" }).uncheck();
  await dialog.getByRole("button", { name: /^Save/ }).click();
  await expect(page.getByText(/all changes saved/i)).toBeVisible();
  await nav.getByRole("button", { name: "Today", exact: true }).click();

  await expect(page.getByRole("list", { name: "Today’s outfit" })).toBeVisible();
  expect(await names(page)).not.toContain(chosen);
  await expect(page.getByRole("button", { name: "Back to the suggested look" })).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "A piece in your swapped outfit changed in your Closet" })).toBeVisible();
  // Nor is it offered as a replacement.
  await trigger(page).click();
  await pick(page).getByRole("button", { name: new RegExp(`^${(await names(page))[0]}\\b`) }).click();
  await expect(page.getByRole("group", { name: /^Swap .* for$/ }).getByRole("button", { name: new RegExp(`^${chosen}\\b`) })).toHaveCount(0);
});

test("a tag mismatch is clearly marked, and a feedback reason can name the swapped-in piece", async ({ page }) => {
  await restore(page, [
    piece("t1", "Office shirt", "Tops", "White", { occasions: ["everyday"] }),
    piece("t2", "Lounge tee", "Tops", "Grey", { occasions: ["lounge"] }),
    piece("t3", "Gym top", "Tops", "Black", { occasions: ["active"] }),
    piece("b1", "Grey trousers", "Bottoms", "Grey"),
    piece("s1", "White sneakers", "Shoes", "White"),
  ]);
  expect(await names(page)).toEqual(["Office shirt", "Grey trousers", "White sneakers"]);
  await trigger(page).click();
  await pick(page).getByRole("button", { name: /^Office shirt\b/ }).click();
  const offer = replace(page, "Office shirt");
  await expect(offer.getByRole("listitem")).toHaveCount(2);
  for (const item of await offer.getByRole("listitem").all()) {
    await expect(item.getByText("Not confirmed for this plan")).toBeVisible();
    await expect(item.getByText(/^Not confirmed for everyday: .*\(occasions: .*, not everyday\)\.$/)).toBeVisible();
  }
  await offer.getByRole("button", { name: /^Lounge tee\b/ }).click();
  await expect(page.getByText("Closest everyday combination")).toHaveCount(0);

  // Feedback for the visible outfit can name the piece that was swapped in.
  await page.getByRole("button", { name: "Not today", exact: true }).click();
  await page.getByRole("group", { name: "Why did you choose that?" }).getByRole("button", { name: "Fit", exact: true }).click();
  const posted = page.waitForRequest((r) => r.url().endsWith("/api/feedback") && r.method() === "POST");
  await page.getByRole("group", { name: "Which piece?" }).getByRole("button", { name: "Lounge tee", exact: true }).click();
  const body = (await posted).postDataJSON();
  const ids = await idsByName(page);
  expect(body.reasonItemId).toBe(ids.get("Lounge tee"));
  expect([...body.itemIds].sort()).toEqual(["Lounge tee", "Grey trousers", "White sneakers"].map((n) => ids.get(n)!).sort());
});

test("ids with spaces and separators are handled safely: valid descriptions, names without the note, no signature collisions", async ({ page, accountId }) => {
  await page.goto("/");
  await expect(page.getByText("Opening your wardrobe…")).not.toBeVisible();
  const origin = new URL(page.url()).origin;
  const empty = await (await page.request.get("/api/wardrobe")).json();
  const wardrobe = [
    piece("a|b", "A pipe B", "Tops", "Navy"), piece("a", "A", "Tops", "Grey"),
    piece("c", "C", "Bottoms", "Black"), piece("b|c", "B pipe C", "Bottoms", "Grey"),
    piece("shoe one", "Shoe", "Shoes", "White"),
  ];
  const put = await page.request.put("/api/wardrobe", {
    headers: { origin, "X-Style-Account": JSON.parse(accountId).id },
    data: { ...empty, wardrobe, looks: [] },
  });
  expect(put.ok()).toBe(true);
  await page.reload();
  await expect(page.getByRole("list", { name: "Today’s outfit" })).toBeVisible();

  const setTop = async (name: string) => {
    if ((await names(page))[0] === name) return;
    await swap(page, (await names(page))[0]);
    expect((await names(page))[0]).toBe(name);
  };
  const setBottom = async (name: string) => {
    if ((await names(page))[1] === name) return;
    await swap(page, (await names(page))[1]);
    expect((await names(page))[1]).toBe(name);
  };
  await setTop("A pipe B");
  await setBottom("C");
  expect(await names(page)).toEqual(["A pipe B", "C", "Shoe"]);

  // Descriptions point at real, whitespace-free ids; the note is not part of the button's name.
  await trigger(page).click();
  await pick(page).getByRole("button", { name: /^C\b/ }).click();
  const choice = replace(page, "C").getByRole("button", { name: /^B pipe C\b/ });
  const describedBy = await choice.getAttribute("aria-describedby");
  expect(describedBy).toMatch(/^\S+$/);
  expect(await page.evaluate((id) => !!document.getElementById(id!), describedBy)).toBe(true);
  await expect(page.getByRole("button", { name: /No tag for this plan yet|Tagged for/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Cancel" }).click();

  // [a|b, c] and [a, b|c] join to the same string with a pipe: they are different outfits.
  await page.getByRole("button", { name: "Save look", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saved to Plan" })).toBeVisible();
  await swap(page, "A pipe B");
  await swap(page, "C");
  expect(await names(page)).toEqual(["A", "B pipe C", "Shoe"]);
  await expect(page.getByRole("button", { name: "Save look", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Saved to Plan" })).toHaveCount(0);
});

for (const size of [{ width: 390, height: 844 }, { width: 360, height: 800 }]) {
  test(`the swap controls are comfortable on a ${size.width}px phone`, async ({ page }) => {
    await page.setViewportSize(size);
    await restore(page);
    await cold(page);
    const target = (await names(page))[0];
    await trigger(page).click();
    const measure = () =>
      page.evaluate(() => {
        const panel = document.getElementById("swap-panel")!;
        const small = [...panel.querySelectorAll<HTMLElement>("button")]
          .map((b) => [b.textContent?.trim().slice(0, 30), Math.round(b.getBoundingClientRect().width), Math.round(b.getBoundingClientRect().height)] as const)
          .filter(([, w, h]) => w < 44 || h < 44);
        return { small, sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
    expect(await measure()).toEqual({ small: [], sideways: 0 });
    await pick(page).getByRole("button", { name: target }).click();
    await expect(replace(page, target)).toBeVisible();
    expect(await measure()).toEqual({ small: [], sideways: 0 });
    await trigger(page).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results-consumer-ui/swap-${size.width}x${size.height}.png` });
  });
}
