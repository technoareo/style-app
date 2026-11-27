import "./helpers/wardrobeEnv";
import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { GET } from "../src/app/api/feedback/export/route";
import { GET as getInsights, POST } from "../src/app/api/feedback/route";
import { origin } from "./helpers/wardrobeEnv";
import { verifiedSession } from "./helpers/wardrobeFixtures";

test("the wear-history export requires a session and forbids caching the refusal", async () => {
  const response = await GET(new NextRequest(new URL("/api/feedback/export", origin)));
  assert.equal(response.status, 401);
  assert.match(response.headers.get("cache-control") ?? "", /\bno-store\b/);
  assert.equal(response.headers.get("content-disposition"), null);
  assert.deepEqual(await response.json(), { error: "Please sign in to continue." });
});

test("swap and skip update private Insights and replay does not inflate totals", async () => {
  const session = await verifiedSession("choices");
  const url = new URL("/api/feedback", origin);
  const headers = {
    cookie: session.cookie,
    origin,
    "Content-Type": "application/json",
    "X-Style-Account": session.id,
  };
  for (const decision of ["swap", "skip"]) {
    const body = JSON.stringify({
      requestId: randomUUID(),
      localDate: "2026-11-26",
      decision,
      reason: "comfort",
      indoorAc: decision === "swap",
      itemIds: ["top"],
      occasion: "work",
      temperature: 24,
    });
    const first = await POST(new NextRequest(url, { method: "POST", headers, body }));
    assert.equal(first.status, 201);
    const replay = await POST(new NextRequest(url, { method: "POST", headers, body }));
    assert.equal(replay.status, 201);
    assert.deepEqual(await replay.json(), await first.json());
  }
  const response = await getInsights(new NextRequest(url, { headers }));
  assert.equal(response.status, 200);
  const insights = await response.json();
  assert.equal(insights.totalDecisions, 2);
  assert.equal(insights.swaps, 1);
  assert.equal(insights.skips, 1);
  assert.equal(insights.outfitsWorn, 0);
  assert.equal(insights.recent.find((entry: { decision: string }) => entry.decision === "swap").indoorAc, true);
  assert.equal(insights.recent.find((entry: { decision: string }) => entry.decision === "skip").indoorAc, false);
});

test("the authenticated export uses the session account, even if another account is requested", async () => {
  const alice = await verifiedSession("alice");
  const bob = await verifiedSession("bob");
  const submitted = await POST(new NextRequest(new URL("/api/feedback", origin), {
    method: "POST",
    headers: {
      cookie: alice.cookie,
      origin,
      "Content-Type": "application/json",
      "X-Style-Account": alice.id,
    },
    body: JSON.stringify({
      requestId: randomUUID(),
      localDate: "2026-11-26",
      decision: "wore",
      itemIds: ["top"],
      occasion: "work",
      temperature: 24,
    }),
  }));
  assert.equal(submitted.status, 201);
  const previous = process.env.STYLE_WEAR_FEEDBACK_ENABLED;
  process.env.STYLE_WEAR_FEEDBACK_ENABLED = "false";
  try {
    const paused = await POST(new NextRequest(new URL("/api/feedback", origin), {
      method: "POST",
      headers: { cookie: alice.cookie, origin, "X-Style-Account": alice.id },
      body: JSON.stringify({
        requestId: randomUUID(), decision: "wore", itemIds: ["top"],
        localDate: "2026-11-26", occasion: "work", temperature: 24,
      }),
    }));
    assert.equal(paused.status, 503);
    const existing = await getInsights(new NextRequest(new URL("/api/feedback", origin), {
      headers: { cookie: alice.cookie },
    }));
    assert.equal(existing.status, 200);
    assert.equal((await existing.json()).outfitsWorn, 1);
    const exported = await GET(new NextRequest(new URL("/api/feedback/export", origin), {
      headers: { cookie: alice.cookie },
    }));
    assert.equal(exported.status, 200);
    assert.deepEqual((await exported.json()).feedback, [await submitted.json()]);
  } finally {
    if (previous === undefined) delete process.env.STYLE_WEAR_FEEDBACK_ENABLED;
    else process.env.STYLE_WEAR_FEEDBACK_ENABLED = previous;
  }

  const other = new URL("/api/feedback/export", origin);
  other.searchParams.set("userId", alice.id);
  const isolated = await GET(new NextRequest(other, {
    headers: { cookie: bob.cookie, "X-Style-Account": alice.id },
  }));
  assert.equal(isolated.status, 200);
  assert.deepEqual((await isolated.json()).feedback, []);
});
