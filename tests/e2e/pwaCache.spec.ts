import { expect, test } from "@playwright/test";

test("pausing the PWA removes only Style Studio's worker and caches", async ({ page }) => {
  test.skip(!process.env.CI && process.env.PLAYWRIGHT_STANDALONE !== "1", "PWA registration runs only in the production build.");
  let enabled = true;
  await page.route("**/api/runtime-config", (route) =>
    route.fulfill({ json: { features: { pwaCache: enabled } } }));
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    await navigator.serviceWorker.register("/sw.js?other-app", { scope: "/another-app/" });
    await caches.open("another-app-cache");
  });
  const state = () => page.evaluate(async () => ({
    scopes: (await navigator.serviceWorker.getRegistrations())
      .filter((entry) => entry.active?.state === "activated")
      .map((entry) => new URL(entry.scope).pathname).sort(),
    caches: (await caches.keys()).sort(),
  }));
  await expect.poll(state).toEqual({
    scopes: ["/", "/another-app/"],
    caches: ["another-app-cache", "style-studio-shell-v2"],
  });
  enabled = false;
  await page.reload();
  await expect.poll(state).toEqual({
    scopes: ["/another-app/"],
    caches: ["another-app-cache"],
  });
});
