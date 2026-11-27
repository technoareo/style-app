import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

test("PWA activation and static lookups stay inside Style Studio caches", async () => {
  const listeners = new Map<string, (event: unknown) => void>();
  const deleted: string[] = [];
  const lookedUp: string[] = [];
  let claimed = false;
  const asset = new Response("icon");
  runInNewContext(readFileSync("public/sw.js", "utf8"), {
    URL,
    self: {
      location: { origin: "https://style.example" },
      addEventListener: (name: string, listener: (event: unknown) => void) => listeners.set(name, listener),
      clients: { claim: () => { claimed = true; } },
    },
    caches: {
      keys: async () => ["unrelated-cache", "style-studio-shell-v1", "style-studio-shell-v2"],
      delete: async (key: string) => { deleted.push(key); },
      match: async (_request: Request, options: { cacheName: string }) => {
        lookedUp.push(options.cacheName);
        return asset;
      },
    },
  });
  const activation = new Promise<void>((resolve) =>
    listeners.get("activate")!({ waitUntil: resolve }));
  await activation;
  assert.deepEqual(deleted, ["style-studio-shell-v1"]);
  assert.equal(claimed, true);

  const fetchListener = listeners.get("fetch")!;
  const response = new Promise<Response>((resolve) => fetchListener({
    request: new Request("https://style.example/icon.svg"),
    respondWith: resolve,
  }));
  assert.equal(await response, asset);
  assert.deepEqual(lookedUp, ["style-studio-shell-v2"]);
  for (const path of ["/", "/api/runtime-config", "/api/wardrobe", "/api/photos/item"]) {
    fetchListener({
      request: new Request(`https://style.example${path}`),
      respondWith: () => assert.fail(`Private or runtime route intercepted: ${path}`),
    });
  }
});
