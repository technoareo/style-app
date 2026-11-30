import { test, expect } from "./accounts";
import type { Page } from "@playwright/test";
import { request } from "@playwright/test";

/**
 * Visual and ergonomic checks for the "Rack" consumer UI. Writes screenshots
 * of every main screen at both target phone sizes in light and dark to
 * test-results-consumer-ui/ (git-ignored) and asserts the things a screenshot
 * can hide: no sideways scroll, 44px touch targets, visible status words.
 */
const SIZES = [
  { name: "390x844", width: 390, height: 844 },
  { name: "360x800", width: 360, height: 800 },
] as const;
const SCHEMES = ["light", "dark"] as const;
const OUT = "test-results-consumer-ui";

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "page scrolls sideways").toBeLessThanOrEqual(0);
}

async function smallTargets(page: Page) {
  return page.evaluate(() => {
    const bad: string[] = [];
    const nodes = document.querySelectorAll<HTMLElement>(
      "button, a[href], select, input:not([type=hidden]):not([type=file])",
    );
    for (const el of nodes) {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (!box.width || !box.height || style.visibility === "hidden") continue;
      if (el.closest("[inert]")) continue;
      const label = (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 40);
      // Checkboxes sit inside a 44px row; judge the row.
      const host = el.matches("input[type=checkbox]") ? (el.closest("label") as HTMLElement) ?? el : el;
      const hb = host.getBoundingClientRect();
      if (hb.height < 43.5 || hb.width < 43.5) bad.push(`${label} ${Math.round(hb.width)}x${Math.round(hb.height)}`);
    }
    return bad;
  });
}

for (const size of SIZES) {
  for (const scheme of SCHEMES) {
    test(`rack UI ${size.name} ${scheme}`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "no-preference" });
      const shot = (name: string, fullPage = false) =>
        page.screenshot({ path: `${OUT}/${size.name}-${scheme}-${name}.png`, fullPage });

      await page.goto("/");
      await expect(page.getByText("Let’s build your first look")).toBeVisible();
      await page.waitForTimeout(300);
      await shot("1-today-empty");
      await noSidewaysScroll(page);

      await page
        .getByRole("button", { name: "Explore a clearly labeled sample wardrobe" })
        .click();
      await expect(page.getByRole("list", { name: "Today’s outfit" })).toBeVisible();
      await page.waitForTimeout(400);
      await shot("2-today");
      await shot("2-today-full", true);
      await noSidewaysScroll(page);
      expect(await smallTargets(page), "Today touch targets").toEqual([]);

      await page.getByRole("button", { name: "Another combination" }).click();
      await page.waitForTimeout(700);
      await shot("3-today-rehung");
      await page.getByRole("button", { name: "Save look", exact: true }).click();
      await expect(page.getByRole("button", { name: "Saved to Plan" })).toBeVisible();
      await page.waitForTimeout(500);
      await shot("4-today-saved");

      await page.getByRole("complementary", { name: "Main navigation" }).getByRole("button", { name: "Closet", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Your closet" })).toBeVisible();
      await page.waitForTimeout(250);
      await shot("5-closet");
      await shot("5-closet-full", true);
      await noSidewaysScroll(page);
      expect(await smallTargets(page), "Closet touch targets").toEqual([]);
      await page.getByPlaceholder("Search by name, color or brand").fill("zzz-nothing");
      await expect(page.getByText("No pieces match")).toBeVisible();
      await shot("6-closet-no-match");
      await page.getByRole("button", { name: "Clear search" }).click();

      await page.getByRole("button", { name: /^Edit / }).first().click();
      await expect(page.getByRole("dialog", { name: "Edit item details" })).toBeVisible();
      await shot("7-item-editor");
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: "Add", exact: true }).click();
      await expect(page.getByRole("dialog", { name: "Turn photos into your wardrobe" })).toBeVisible();
      await page.waitForTimeout(200);
      await shot("8-add");
      expect(await smallTargets(page), "Add touch targets").toEqual([]);
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: "Plan", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Saved looks" })).toBeVisible();
      await shot("9-plan");
      await noSidewaysScroll(page);

      await page.getByRole("button", { name: "Insights", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Wardrobe insights" })).toBeVisible();
      await shot("10-insights");
    });
  }
}

test("a logged outfit appears in Insights and the private export", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a clearly labeled sample wardrobe" }).click();
  await page.getByRole("button", { name: "Yesterday", exact: true }).click();
  await page.getByRole("checkbox", { name: "Indoors with air-conditioning" }).check();
  const saved = page.waitForResponse((response) =>
    response.url().endsWith("/api/feedback") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "I wore this" }).evaluate((button) => {
    (button as HTMLButtonElement).click();
    (button as HTMLButtonElement).click();
  });
  const response = await saved;
  expect(response.status()).toBe(201);
  const entry = await response.json();
  expect(entry.indoorAc).toBe(true);
  const yesterday = await page.evaluate(() => {
    const date = new Date();
    date.setDate(date.getDate() - 1);
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
  });
  expect(entry.localDate).toBe(yesterday);
  await page.getByRole("button", { name: "Insights", exact: true }).click();
  await expect(page.locator("article").filter({ hasText: "outfits worn" }).locator("strong")).toHaveText("1");
  const download = await page.request.get("/api/feedback/export");
  expect(download.ok()).toBe(true);
  expect(download.headers()["content-disposition"]).toContain("style-history.json");
  expect((await download.json()).feedback).toEqual([entry]);
  const guest = await request.newContext();
  try {
    const denied = await guest.get(new URL("/api/feedback/export", page.url()).href);
    expect(denied.status()).toBe(401);
    expect(denied.headers()["cache-control"]).toContain("no-store");
  } finally {
    await guest.dispose();
  }
});

for (const action of [
  { button: "Swap it", decision: "swap", swaps: "1", reason: "fit", reasonLabel: "Fit", piece: "Everyday tee" },
  { button: "Not today", decision: "skip", swaps: "0", reason: "laundry", reasonLabel: "In the laundry", piece: "Whole outfit" },
]) {
  test(`${action.button} saves a reason and updates Insights`, async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Explore a clearly labeled sample wardrobe" }).click();
    await page.getByRole("button", { name: action.button, exact: true }).click();
    const reasons = page.getByRole("group", { name: "Why did you choose that?" });
    await expect(reasons.getByRole("button", { name: "Fabric feel" })).toHaveCount(0);
    await reasons.getByRole("button", { name: "More reasons" }).press("Enter");
    await expect(reasons.getByRole("button", { name: "Fewer reasons" })).toHaveAttribute("aria-expanded", "true");
    await expect(reasons.getByRole("button", { name: "Fabric feel" })).toBeVisible();
    await reasons.getByRole("button", { name: "Fewer reasons" }).click();
    const saved = page.waitForResponse((response) =>
      response.url().endsWith("/api/feedback") && response.request().method() === "POST",
    );
    await reasons.getByRole("button", { name: action.reasonLabel, exact: true }).click();
    const pieces = page.getByRole("group", { name: "Which piece?" });
    await expect(pieces.getByText("Which piece? Optional")).toBeFocused();
    await pieces.getByRole("button", { name: action.piece, exact: true }).click();
    const response = await saved;
    expect(response.status()).toBe(201);
    const record = await response.json();
    expect(record).toMatchObject({ decision: action.decision, reason: action.reason });
    if (action.decision === "swap") expect(record.itemIds).toContain(record.reasonItemId);
    else expect(record.reasonItemId).toBeUndefined();
    const exported = await page.request.get("/api/feedback/export");
    expect((await exported.json()).feedback).toEqual([record]);
    await page.getByRole("button", { name: "Insights", exact: true }).click();
    await expect(page.locator("article").filter({ hasText: "style decisions" }).locator("strong")).toHaveText("1");
    await expect(page.locator("article").filter({ hasText: "looks swapped" }).locator("strong")).toHaveText(action.swaps);
    await expect(page.locator("article").filter({ hasText: "outfits worn" }).locator("strong")).toHaveText("0");
  });
}

test("optional usage consent rejects outdated notices and can be revoked", async ({ page, accountId }) => {
  await page.goto("/");
  const headers = {
    Origin: new URL(page.url()).origin,
    "X-Style-Account": JSON.parse(accountId).id as string,
  };
  for (const noticeVersion of [undefined, "0", "invented"]) {
    const rejected = await page.request.put("/api/analytics/consent", {
      headers, data: { granted: true, noticeVersion },
    });
    expect(rejected.status()).toBe(409);
    expect(await rejected.json()).toMatchObject({ code: "usage_notice_changed" });
  }
  const history = await page.request.get("/api/feedback/export");
  expect(history.ok()).toBe(true);
  expect(await history.json()).toMatchObject({ analyticsConsentHistory: [] });
  const account = page.getByRole("button", { name: /^(Your account|Test wearer)$/ }).first();
  await account.click();
  const dialog = page.getByRole("dialog", { name: "Your account" });
  const consent = dialog.getByRole("checkbox", { name: "Share optional usage data with Style Studio" });
  await expect(consent).toBeEnabled();
  await expect(consent).not.toBeChecked();
  await consent.click();
  await expect(consent).toBeChecked();
  await page.keyboard.press("Escape");
  await account.click();
  await expect(consent).toBeChecked();
  await consent.click();
  await expect(consent).not.toBeChecked();
  await page.keyboard.press("Escape");
  await account.click();
  await expect(consent).toBeEnabled();
  await expect(consent).not.toBeChecked();
  const finalHistory = await page.request.get("/api/feedback/export");
  expect(finalHistory.ok()).toBe(true);
  const records = (await finalHistory.json()).analyticsConsentHistory;
  expect(records.map(({ granted }: { granted: boolean }) => granted)).toEqual([true, false]);
});

test("a partial wardrobe lists the pieces still needed", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("A top and bottom, or a dress", { exact: true })).toBeVisible();
  await page.getByLabel("Restore backup", { exact: true }).setInputFiles({
    name: "top-only.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({
      version: 1, name: "Partial wardrobe", looks: [],
      wardrobe: [{ id: "top", name: "White tee", category: "Tops", color: "White",
        brand: "", size: "", image: "👕", available: true, reviewed: true }],
    })),
  });
  await expect(page.getByText("A bottom or a dress", { exact: true })).toBeVisible();
  await expect(page.getByText("A pair of shoes", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add clothes", exact: true })).toBeVisible();
});

test("paused wear feedback leaves outfit planning available", async ({ page }) => {
  await page.route("**/api/runtime-config", (route) =>
    route.fulfill({ json: { features: { wearFeedback: false, liveWeather: true, pwaCache: true } } }));
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a clearly labeled sample wardrobe" }).click();
  await expect(page.getByRole("button", { name: "Use central Singapore weather" })).toBeVisible();
  await expect(page.getByRole("button", { name: "I wore this" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Another combination" })).toBeEnabled();
  await page.getByRole("button", { name: "Save look", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saved to Plan" })).toBeVisible();
});

test("a stale Today screen explains why yesterday's wear log was refused", async ({ page }) => {
  let requests = 0;
  await page.route("**/api/feedback", (route) => {
    if (route.request().method() !== "POST") return route.continue();
    requests += 1;
    return route.fulfill({
      status: 503,
      json: { error: "Wear logging is temporarily paused.", code: "wear_feedback_paused" },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a clearly labeled sample wardrobe" }).click();
  await page.getByRole("group", { name: "Day worn" }).getByRole("button", { name: "Yesterday" }).click();
  await page.getByRole("button", { name: "I wore this" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Wear logging is temporarily paused." })).toBeVisible();
  await expect(page.getByRole("button", { name: "I wore this" })).toHaveCount(0);
  await expect(page.getByText("Added to your rotation.")).toHaveCount(0);
  expect(requests).toBe(1);
});

test("Singapore weather switch leaves manual temperature available", async ({ page }) => {
  await page.route("**/api/runtime-config", (route) =>
    route.fulfill({ json: { features: { liveWeather: false, pwaCache: true } } }));
  const config = page.waitForResponse("**/api/runtime-config");
  await page.goto("/");
  await config;
  const temperature = page.getByRole("spinbutton", { name: /Temperature/ });
  await temperature.fill("24");
  await expect(temperature).toHaveValue("24");
  await expect(page.getByRole("button", { name: "Use central Singapore weather" })).toHaveCount(0);
});

test("Singapore weather applies an observation and allows manual fallback", async ({ page }) => {
  await page.clock.install();
  let fail = false;
  await page.route("**/api/weather/singapore", (route) => fail
    ? route.fulfill({ status: 503, json: { error: "Weather unavailable." } })
    : route.fulfill({ json: {
      temperature: 29,
      observedAt: "2026-11-27T10:40:00+08:00",
      forecast: "Showers",
      forecastEndsAt: "2026-11-27T11:00:00+08:00",
      accessedAt: "2026-11-27T09:30:00+08:00",
      servedAt: Date.parse("2026-11-27T10:59:30+08:00"),
    } }));
  await page.goto("/");
  const weather = page.getByRole("button", { name: "Use central Singapore weather" });
  const temperature = page.getByRole("spinbutton", { name: /Temperature/ });
  await weather.click();
  await expect(temperature).toHaveValue("29");
  await expect(page.getByText(/City 2-hour outlook: Showers/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Singapore Open Data Licence" })).toBeVisible();
  await page.clock.fastForward(31_000);
  await expect(page.getByText(/City 2-hour outlook: Showers/)).toHaveCount(0);
  await expect(temperature).toHaveValue("29");
  await weather.click();
  await expect(page.getByText(/City 2-hour outlook: Showers/)).toBeVisible();
  await expect(page.getByText(/Temperature reading is over an hour old/)).toHaveCount(0);
  // Changing wall time alone simulates a browser whose performance clock
  // stopped while the phone was asleep.
  const wallTime = await page.evaluate(() => Date.now());
  await page.clock.setSystemTime(wallTime + 61 * 60_000);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByText(/City 2-hour outlook: Showers/)).toHaveCount(0);
  await expect(page.getByText(/Temperature reading is over an hour old/)).toBeVisible();
  fail = true;
  await weather.click();
  await expect(page.getByText(/Live weather is unavailable/)).toBeVisible();
  await expect(page.getByText(/City 2-hour outlook: Showers/)).toHaveCount(0);
  await temperature.fill("24");
  await expect(temperature).toHaveValue("24");
});

test("a pending Singapore forecast does not override manual temperature", async ({ page }) => {
  let releaseForecast!: () => void;
  let requestStarted!: () => void;
  const pending = new Promise<void>((resolve) => { releaseForecast = resolve; });
  const started = new Promise<void>((resolve) => { requestStarted = resolve; });
  await page.route("**/api/weather/singapore", async (route) => {
    requestStarted();
    await pending;
    await route.fulfill({ json: { temperature: 29 } }).catch(() => {});
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Use central Singapore weather" }).click();
  try {
    await started;
    const temperature = page.getByRole("spinbutton", { name: /Temperature/ });
    await temperature.fill("24");
    releaseForecast();
    await expect(page.getByRole("button", { name: "Use central Singapore weather" })).toBeEnabled();
    await expect(temperature).toHaveValue("24");
  } finally {
    releaseForecast();
  }
});

test("air-conditioning adds a removable layer to a hot-day outfit", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a clearly labeled sample wardrobe" }).click();
  await page.getByRole("spinbutton", { name: /Temperature/ }).fill("30");
  const ac = page.getByRole("checkbox", { name: "Indoors with air-conditioning" });
  const explanation = page.getByText("A removable layer is included for indoor air-conditioning.");
  await expect(explanation).toHaveCount(0);
  await ac.check();
  await expect(explanation).toBeVisible();
  await ac.uncheck();
  await expect(explanation).toHaveCount(0);
});

test("Today remains usable when wear history cannot load", async ({ page }) => {
  await page.route("**/api/feedback", (route) => route.fulfill({
    status: 503,
    json: { error: "History temporarily unavailable." },
  }));
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a clearly labeled sample wardrobe" }).click();
  await expect(page.getByRole("list", { name: "Today’s outfit" })).toBeVisible();
  await page.getByRole("button", { name: "I wore this" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "That decision was not saved. Please try again." })).toBeVisible();
  await expect(page.getByRole("button", { name: "I wore this" })).toBeEnabled();
  await page.getByRole("button", { name: "Insights", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Your style history could not be loaded." })).toBeVisible();
});

test("rack UI desktop 1440 light and dark", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const scheme of SCHEMES) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "no-preference" });
    await page.goto("/");
    const sample = page.getByRole("button", { name: "Explore a clearly labeled sample wardrobe" });
    await sample.waitFor({ timeout: 8000 }).then(() => sample.click(), () => undefined);
    await expect(page.getByRole("list", { name: "Today’s outfit" })).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/desktop-${scheme}-today.png` });
    await page.getByRole("complementary", { name: "Main navigation" }).getByRole("button", { name: "Closet", exact: true }).click();
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/desktop-${scheme}-closet.png` });
  }
});

test("reduced motion turns off tilt and re-hang animation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a clearly labeled sample wardrobe" }).click();
  const stack = page.getByRole("list", { name: "Today’s outfit" });
  await expect(stack).toBeVisible();
  const box = (await stack.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.1);
  await page.mouse.move(box.x + box.width * 0.95, box.y + box.height * 0.15);
  await page.waitForTimeout(150);
  expect(await stack.evaluate((el) => getComputedStyle(el).transform)).toBe("none");
  await page.getByRole("button", { name: "Another combination" }).click();
  const name = await page
    .locator(".swatch")
    .first()
    .evaluate((el) => getComputedStyle(el).animationName);
  expect(name).toBe("none");
});

test("keyboard can reach and open a rack piece", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a clearly labeled sample wardrobe" }).click();
  const piece = page.locator(".swatch button").first();
  await piece.focus();
  await expect(piece).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Edit item details" })).toBeVisible();
});

test("other ways to wear it offers different combinations and applies one", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  const piece = (id: string, name: string, category: string, color: string, image: string) => ({
    id, name, category, color, brand: "", size: "", image, warmth: "medium", available: true, reviewed: true,
  });
  await page.goto("/");
  await expect(page.getByText("Opening your wardrobe…")).not.toBeVisible();
  await page.getByLabel("Restore backup", { exact: true }).setInputFiles({
    name: "rack.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        name: "Rack",
        looks: [],
        wardrobe: [
          piece("t1", "White tee", "Tops", "White", "👕"),
          piece("t2", "Navy shirt", "Tops", "Navy", "👔"),
          piece("b1", "Grey trousers", "Bottoms", "Grey", "👖"),
          piece("b2", "Black jeans", "Bottoms", "Black", "👖"),
          piece("s1", "White sneakers", "Shoes", "White", "👟"),
          piece("s2", "Brown loafers", "Shoes", "Brown", "👞"),
        ],
      }),
    ),
  });
  await expect(page.getByText(/Backup items added to your account/)).toBeVisible();
  const stack = page.getByRole("list", { name: "Today’s outfit" });
  await expect(stack).toBeVisible();
  const before = await stack.locator("b").allTextContents();
  const options = page.getByRole("button", { name: /^Wear instead:/ });
  await expect(options.first()).toBeVisible();
  expect(await options.count()).toBeGreaterThanOrEqual(1);
  await page.waitForTimeout(3800);
  await options.first().scrollIntoViewIfNeeded();
  await page.locator(".alternatives").screenshot({ path: `${OUT}/390x844-light-11-alternatives.png` });
  await options.first().click();
  await page.waitForTimeout(700);
  const after = await stack.locator("b").allTextContents();
  expect(after).not.toEqual(before);
  await page.screenshot({ path: `${OUT}/390x844-light-12-alternative-applied.png` });
  const nextLook = (await options.first().locator(".alt-names").innerText()).split(" · ");
  await page.getByRole("button", { name: "Swap it", exact: true }).click();
  await page.getByRole("button", { name: "Comfort", exact: true }).click();
  await expect(stack.locator("b")).toHaveText(nextLook);
});
