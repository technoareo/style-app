import { test, expect } from "./accounts";

test("a 150-item closet can be searched and filtered without losing items", async ({ page }) => {
  await page.goto("/");
  const categories = ["Tops", "Bottoms", "Shoes"] as const;
  const wardrobe = Array.from({ length: 150 }, (_, index) => ({
    id: `capacity-${index}`,
    name: `Capacity piece ${String(index).padStart(3, "0")}`,
    category: categories[index % categories.length],
    color: "Navy",
    brand: "",
    size: "",
    image: "👕",
    available: index % 5 !== 0,
    reviewed: true,
  }));
  await page.getByLabel("Restore backup", { exact: true }).setInputFiles({
    name: "closet-capacity.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ version: 1, name: "Capacity closet", looks: [], wardrobe })),
  });
  await page.getByRole("complementary", { name: "Main navigation" })
    .getByRole("button", { name: "Closet", exact: true }).click();
  const cards = page.getByRole("button", { name: /^Edit Capacity piece/ });
  await expect(cards).toHaveCount(150);

  await page.getByRole("group", { name: "Filter by category" })
    .getByRole("button", { name: "Shoes", exact: true }).click();
  await expect(cards).toHaveCount(50);
  await expect(page.getByText("Showing 50 of 150")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(cards).toHaveCount(150);

  const search = page.getByRole("searchbox", { name: "Search closet" });
  const elapsedMs = await search.evaluate((input: HTMLInputElement) => new Promise<number>((resolve) => {
    const started = performance.now();
    const observer = new MutationObserver(() => {
      if (!document.querySelector(".result-line")?.textContent?.includes("Showing 1 of 150")) return;
      observer.disconnect();
      resolve(performance.now() - started);
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "Capacity piece 149");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }));
  test.info().annotations.push({ type: "local DOM update time", description: `${elapsedMs.toFixed(1)} ms` });
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toHaveAccessibleName("Edit Capacity piece 149");
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(cards).toHaveCount(150);
});
