import assert from "node:assert/strict";
import test from "node:test";
import { createAnalyticsRetentionSweep } from "../src/server/analyticsRetention";
import { ANALYTICS_PRUNE_BATCH } from "../src/server/productAnalytics";
import { WriteContentionError } from "../src/server/writeTransaction";

const minute = 60_000;
const hour = 60 * minute;

test("unexpected cleanup failures back off hourly and recovery drains a backlog on minute ticks", async () => {
  let now = 0;
  const failure = new Error("Unexpected database failure");
  const outcomes = [failure, failure, failure, ANALYTICS_PRUNE_BATCH, 1, failure];
  const prune = test.mock.fn(async () => {
    const outcome = outcomes.shift();
    if (typeof outcome !== "number") throw outcome;
    return outcome;
  });
  const log = { info: test.mock.fn(), warn: test.mock.fn(), error: test.mock.fn() };
  const sweep = createAnalyticsRetentionSweep(prune, () => now, log);
  const tick = async (elapsed: number) => { now += elapsed; await sweep(); };

  await tick(0);
  await tick(minute);
  await tick(minute);
  assert.equal(log.error.mock.callCount(), 1);
  await tick(hour - minute);
  assert.equal(prune.mock.callCount(), 3);
  await tick(minute);
  assert.equal(log.info.mock.callCount(), 1);
  await tick(minute);
  assert.equal(prune.mock.callCount(), 5);
  await tick(hour - minute);
  assert.equal(prune.mock.callCount(), 5);
  await tick(minute);
  assert.equal(prune.mock.callCount(), 6);
  assert.equal(log.info.mock.callCount(), 1);
  assert.equal(log.error.mock.callCount(), 1);
  assert.equal(log.warn.mock.callCount(), 3);
});

test("sustained contention warns once without escalating to failure backoff", async () => {
  let now = 0;
  const prune = test.mock.fn(async () => { throw new WriteContentionError(); });
  const log = { info: test.mock.fn(), warn: test.mock.fn(), error: test.mock.fn() };
  const sweep = createAnalyticsRetentionSweep(prune, () => now, log);
  for (; now < hour; now += minute) await sweep();
  assert.equal(log.warn.mock.callCount(), 0);
  await sweep();
  now += minute;
  await sweep();
  assert.equal(prune.mock.callCount(), 62);
  assert.equal(log.warn.mock.callCount(), 1);
  assert.equal(log.error.mock.callCount(), 0);
});
