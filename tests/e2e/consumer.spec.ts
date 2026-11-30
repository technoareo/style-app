import { test, expect } from "./accounts";

test("retrying an unconfirmed backup saves the existing draft without another copy", async ({ page }) => {
  let writes = 0;
  await page.route("**/api/wardrobe", (route) => {
    if (route.request().method() !== "PUT" || ++writes !== 1) return route.continue();
    return route.fulfill({ status: 503, json: { error: "Simulated restore outage." } });
  });
  await page.goto("/");
  await expect(page.getByText(/ALL CHANGES SAVED/)).toBeVisible();
  const input = page.getByLabel("Restore backup", { exact: true });
  const buffer = Buffer.from(JSON.stringify({
    version: 1, name: "Backup", looks: [],
    wardrobe: [{ id: "tee", name: "Retry tee", category: "Tops", color: "Navy",
      brand: "", size: "", image: "👕", reviewed: true }],
  }));
  await input.setInputFiles({ name: "first.json", mimeType: "application/json", buffer });
  await expect(page.getByText(/Simulated restore outage/)).toBeVisible();
  expect((await (await page.request.get("/api/wardrobe")).json()).wardrobe).toEqual([]);

  await input.setInputFiles({ name: "same-bytes.json", mimeType: "application/json", buffer });
  await expect(page.getByText(/ALL CHANGES SAVED/)).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Restore this backup again?" })).toHaveCount(0);
  const stored = (await (await page.request.get("/api/wardrobe")).json()).wardrobe;
  expect(stored).toMatchObject([{ name: "Retry tee" }]);
  expect(writes).toBe(2);
  await input.setInputFiles({ name: "renamed.json", mimeType: "application/json", buffer });
  await expect(page.getByRole("dialog", { name: "Restore this backup again?" })).toBeVisible();
});

test("older backups require review before importing unlinked saved pieces", async ({ page }) => {
  await page.goto("/");
  const item = (id: string, name: string, category: string) => ({
    id, name, category, color: "Navy", brand: "", size: "", image: "👕", available: true, reviewed: true,
  });
  const top = item("top", "Blue tee", "Tops");
  const bottoms = item("bottom", "Denim", "Bottoms");
  const shoes = item("shoe", "Loafers", "Shoes");
  const accessory = item("bag", "Evening bag", "Accessories");
  await page.getByLabel("Restore backup", { exact: true }).setInputFiles({
    name: "older-look.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({
      version: 1,
      name: "Older Closet",
      wardrobe: [top, bottoms, shoes, accessory, { ...accessory, id: "second-bag" }],
      looks: [{
        id: "older-look", name: "Older look", occasion: "work", createdAt: "2026-01-01T00:00:00.000Z",
        items: [{ ...top, id: "old-top" }, bottoms, shoes, { ...accessory, id: "old-bag" }],
      }],
    })),
  });
  const dialog = page.getByRole("dialog", { name: "Review saved looks before restoring" });
  const before = await page.request.get("/api/wardrobe");
  expect((await before.json()).wardrobe).toEqual([]);
  const next = dialog.getByRole("button", { name: "Next piece" });
  await expect(next).toBeDisabled();
  await dialog.getByRole("combobox").selectOption({ label: "Blue tee · Tops · exact match" });
  await next.click();
  await expect(dialog.getByRole("option", { name: /exact match/ })).toHaveCount(0);
  const restore = dialog.getByRole("button", { name: "Restore reviewed backup" });
  await expect(restore).toBeDisabled();
  await dialog.getByRole("combobox").selectOption({ label: "Leave this piece out" });
  await restore.click();
  await expect(page.getByText(/ALL CHANGES SAVED/)).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Plan", exact: true }).click();
  const look = page.getByRole("article").filter({ hasText: "Older look" });
  await expect(look.getByText("Blue tee")).toBeVisible();
  await expect(look.getByText("Evening bag")).toHaveCount(0);
  await expect(look.getByText("Incomplete look.")).toHaveCount(0);
});

test("a custom saved look can be created, edited, and kept in sync with removed Closet items", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a clearly labeled sample wardrobe" }).click();
  await page.getByRole("button", { name: "Plan", exact: true }).click();
  await page.getByRole("button", { name: "Create a look" }).click();
  const create = page.getByRole("dialog", { name: "Create a look" });
  await expect(create.getByRole("button", { name: "Save look" })).toBeDisabled();
  await create.getByLabel("Look name").fill("Office rotation");
  await create.getByLabel("Occasion").selectOption("work");
  await create.getByRole("checkbox", { name: "Everyday tee" }).check();
  await create.getByRole("checkbox", { name: "Straight-leg denim" }).check();
  await create.getByRole("button", { name: "Save look" }).click();
  const look = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Office rotation" }) });
  await expect(look.getByText("Incomplete look.")).toBeVisible();
  await look.getByRole("button", { name: "Edit look" }).click();
  const edit = page.getByRole("dialog", { name: "Edit saved look" });
  await expect(edit.getByRole("checkbox", { name: "Everyday tee" })).toBeChecked();
  await edit.getByLabel("Find Closet items").fill("loafer");
  await edit.getByRole("checkbox", { name: "Leather loafers" }).check();
  await edit.getByRole("button", { name: "Save look" }).click();
  await expect(look.getByText("Leather loafers")).toBeVisible();
  await expect(look.getByText("Incomplete look.")).toHaveCount(0);
  await expect(page.getByText(/ALL CHANGES SAVED/)).toBeVisible();
  await page.reload();
  await page.getByRole("complementary", { name: "Main navigation" })
    .getByRole("button", { name: "Closet", exact: true }).click();
  await page.getByRole("button", { name: "Edit Leather loafers" }).click();
  await page.getByRole("checkbox", { name: "Available to wear" }).uncheck();
  await page.getByRole("button", { name: "Save details" }).click();
  await page.getByRole("button", { name: "Plan", exact: true }).click();
  await expect(look.getByText("Not available today.")).toBeVisible();
  await expect(look.getByText("Incomplete look.")).toHaveCount(0);
  await page.getByRole("complementary", { name: "Main navigation" })
    .getByRole("button", { name: "Closet", exact: true }).click();
  await page.getByRole("button", { name: "Edit Leather loafers" }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  const confirmation = page.getByRole("dialog", { name: "Remove Closet item?" });
  await expect(confirmation.getByText("This also removes it from 1 saved look.")).toBeVisible();
  await confirmation.getByRole("button", { name: "Keep item" }).click();
  await expect(page.getByRole("dialog", { name: "Edit item details" })).toBeVisible();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await confirmation.getByRole("button", { name: "Remove item", exact: true }).click();
  await page.getByRole("button", { name: "Plan", exact: true }).click();
  await expect(look.getByText("Leather loafers")).toHaveCount(0);
  await expect(look.getByText("Everyday tee")).toBeVisible();
  await expect(look.getByText("Incomplete look.")).toBeVisible();
  await expect(look.getByText("Not available today.")).toHaveCount(0);
  await expect(page.getByText(/ALL CHANGES SAVED/)).toBeVisible();
});

test("consumer can create, style, save, edit and reload wardrobe", async ({
  page,
}) => {
  // This is deliberately a full consumer journey across five screens, two
  // durable saves and a reload. Keep its overall budget realistic on mobile;
  // the config's tighter per-action limit still identifies a stuck control.
  test.setTimeout(60_000);
  await page.goto("/");
  await expect(page.getByText("Opening your wardrobe…")).not.toBeVisible();
  await expect(page.getByText("Let’s build your first look")).toBeVisible();
  await page
    .getByRole("button", { name: "Explore a clearly labeled sample wardrobe" })
    .click();
  await expect(
    page.getByRole("button", { name: "Save look", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save look", exact: true }).click();
  await page.getByRole("button", { name: "Plan", exact: true }).click();
  await expect(page.getByText("Everyday tee", { exact: true })).toBeVisible();
  await page
    .getByRole("complementary")
    .getByRole("button", { name: "Closet", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Edit Everyday tee", exact: true })
    .click();
  await page.getByLabel("Item name", { exact: true }).fill("My white tee");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText(/ALL CHANGES SAVED/)).toBeVisible();
  await page.reload();
  await page
    .getByRole("complementary")
    .getByRole("button", { name: "Closet", exact: true })
    .click();
  await expect(page.getByText("My white tee", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Plan", exact: true }).click();
  await expect(page.getByText("Everyday tee", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Today", exact: true }).click();
  // Documentation captures are useful locally, but full-page screenshots can
  // stall behind fixed mobile navigation on headless Linux. CI validates the
  // journey and responsive-width assertion below instead of creating an
  // uncollected image artifact.
  if (!process.env.CI) {
    await page.screenshot({
      path: `docs/verification/${test.info().project.name}.png`,
      fullPage: true,
    });
  }
  await page.getByLabel("Occasion", { exact: true }).selectOption("formal");
  await expect(page.getByText(/No complete formal outfit yet/)).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
test("backup merges into the signed-in account and invalid backup preserves data", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Explore a clearly labeled sample wardrobe" })
    .click();
  await page.getByRole("button", { name: "Save look", exact: true }).click();
  await expect(page.getByText(/ALL CHANGES SAVED/)).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export backup" }).click();
  const download = await downloadPromise;
  const path = await download.path();
  await page.getByLabel("Restore backup", { exact: true }).setInputFiles(path!);
  await expect(
    page.getByText("Backup items added to your account. Saving…", {
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("complementary")
    .getByRole("button", { name: "Closet", exact: true })
    .click();
  await expect(page.getByText("Everyday tee", { exact: true })).toHaveCount(2);
  await page.getByRole("button", { name: "Plan", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit look", exact: true })).toHaveCount(2);
  await expect(page.getByText("Incomplete look.")).toHaveCount(0);
  await page.getByRole("button", { name: "Edit look", exact: true }).first().click();
  await expect(page.getByRole("dialog")
    .getByRole("checkbox", { name: "Everyday tee", exact: true, checked: true })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.getByRole("complementary", { name: "Main navigation" })
    .getByRole("button", { name: "Closet", exact: true }).click();
  await page.getByLabel("Restore backup", { exact: true }).setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"version":999}'),
  });
  await expect(
    page.getByText(
      "Could not restore this backup. Your current wardrobe is unchanged.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.getByText("Everyday tee", { exact: true })).toHaveCount(2);
  await page.getByLabel("Restore backup", { exact: true }).setInputFiles(path!);
  const repeat = page.getByRole("dialog", { name: "Restore this backup again?" });
  await expect(repeat.getByText(/adds another copy/)).toBeVisible();
  await repeat.getByRole("button", { name: "Cancel restore" }).click();
  await expect(page.getByText("Everyday tee", { exact: true })).toHaveCount(2);
  await page.getByLabel("Restore backup", { exact: true }).setInputFiles(path!);
  await repeat.getByRole("button", { name: "Restore another copy" }).click();
  await expect(page.getByText("Everyday tee", { exact: true })).toHaveCount(3);
  await expect(page.getByText(/ALL CHANGES SAVED/)).toBeVisible();
});
test("upload review validates detections, crop, cancel, and persistence", async ({
  page,
}) => {
  await page.route("**/api/analyze", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { configured: true } });
    const { image } = route.request().postDataJSON();
    return route.fulfill({
      json: {
        image,
        warning: "Approximate crop",
        items: [
          {
            name: "Detected shirt",
            category: "Tops",
            color: "Blue",
            pattern: "Solid",
            formality: "casual",
            brand: "",
            size: "",
            confidence: 0.6,
            evidence: "Short sleeves visible",
            box: [0, 0, 1, 1],
          },
        ],
      },
    });
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Add my clothes", exact: true })
    .click();
  await page.getByLabel("Allow the server to analyze this photo.").check();
  await page
    .getByLabel("Choose a clothing photo", { exact: true })
    .setInputFiles("tests/fixtures/public-shirt.jpg");
  await expect(page.getByText("Review 1 detected item")).toBeVisible();
  const frame = await page.locator(".review-image").boundingBox();
  const photo = await page.locator(".review-image img").boundingBox();
  expect(photo!.height).toBeLessThanOrEqual(frame!.height + 1);
  await expect(
    page.getByRole("button", { name: "Add 1 item to my wardrobe" }),
  ).toBeDisabled();
  await page.getByText("Adjust item crop", { exact: true }).click();
  await page.getByLabel("Left", { exact: true }).fill("10");
  await expect(page.getByLabel("Details checked")).toBeDisabled();
  await page.getByRole("button", { name: "Update crop", exact: true }).click();
  await expect(page.getByLabel("Details checked")).toBeEnabled();
  await page.getByLabel("Details checked").check();
  await page
    .getByRole("button", { name: "Add 1 item to my wardrobe" })
    .click();
  await expect(page.getByText("Detected shirt", { exact: true })).toBeVisible();
  await expect(page.getByText(/ALL CHANGES SAVED/)).toBeVisible();
  await page.reload();
  await page
    .getByRole("complementary")
    .getByRole("button", { name: "Closet", exact: true })
    .click();
  await expect(page.getByText("Detected shirt", { exact: true })).toBeVisible();
});
test("sign-out is guarded while a save is delayed and then fails", async ({
  page,
}) => {
  await page.route("**/api/wardrobe", async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    await new Promise((resolve) => setTimeout(resolve, 300));
    return route.fulfill({
      status: 500,
      json: { error: "Simulated save failure" },
    });
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Explore a clearly labeled sample wardrobe" })
    .click();
  await expect(page.getByText(/CHANGES HAVE NOT BEEN SAVED/)).toBeVisible();
  await page.getByRole("button", { name: "Test wearer", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Your account" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/have not finished saving yet/)).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Sign out", exact: true }),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: "Export draft", exact: true }),
  ).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await dialog
    .getByRole("button", { name: "Export draft", exact: true })
    .click();
  await downloadPromise;
  await dialog
    .getByRole("button", {
      name: "Discard unsaved changes and sign out…",
      exact: true,
    })
    .click();
  await dialog
    .getByRole("button", { name: "Discard and sign out", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Sign in", exact: true }),
  ).toBeVisible();
});
test("manual item entry stays focused and Escape closes dialog", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("complementary")
    .getByRole("button", { name: "Closet", exact: true })
    .click();
  await page.getByRole("button", { name: "Add an item manually" }).click();
  await page
    .getByLabel("Item name", { exact: true })
    .pressSequentially("My linen shirt");
  await expect(page.getByLabel("Item name", { exact: true })).toHaveValue(
    "My linen shirt",
  );
  await page.getByLabel("Category", { exact: true }).selectOption("Tops");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("My linen shirt", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit My linen shirt" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
});
