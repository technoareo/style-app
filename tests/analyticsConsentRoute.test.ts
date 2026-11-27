import "./helpers/wardrobeEnv";
import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { ANALYTICS_NOTICE_VERSION } from "../src/domain/analyticsConsent";
import { GET, PUT } from "../src/app/api/analytics/consent/route";
import { origin } from "./helpers/wardrobeEnv";
import { verifiedSession } from "./helpers/wardrobeFixtures";

test("analytics consent defaults off and only the session account can change it", async () => {
  const alice = await verifiedSession("analytics-alice");
  const bob = await verifiedSession("analytics-bob");
  const url = new URL("/api/analytics/consent", origin);
  const read = async (cookie: string) => {
    const response = await GET(new NextRequest(url, { headers: { cookie } }));
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    return (await response.json()).granted;
  };
  const update = (cookie: string, userId: string, body: unknown, from = origin) =>
    PUT(new NextRequest(url, {
      method: "PUT",
      headers: { cookie, origin: from, "Content-Type": "application/json", "X-Style-Account": userId },
      body: JSON.stringify(body),
    }));

  assert.equal((await GET(new NextRequest(url))).status, 401);
  assert.equal(await read(alice.cookie), false);
  const grant = { granted: true, noticeVersion: ANALYTICS_NOTICE_VERSION };
  const mismatchedAccount = await update(bob.cookie, alice.id, grant);
  assert.equal(mismatchedAccount.status, 409);
  assert.notEqual((await mismatchedAccount.json()).code, "usage_notice_changed");
  assert.equal((await update(alice.cookie, alice.id, grant, "https://example.test")).status, 403);
  assert.equal((await update(alice.cookie, alice.id, { ...grant, extra: "discard me" })).status, 400);
  assert.equal((await update(alice.cookie, alice.id, grant)).status, 200);
  assert.equal(await read(alice.cookie), true);
  assert.equal(await read(bob.cookie), false);
  assert.equal((await update(alice.cookie, alice.id, { ...grant, granted: false })).status, 200);
  assert.equal(await read(alice.cookie), false);
});
