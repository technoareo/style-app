import { ANALYTICS_PRUNE_BATCH, pruneProductEvents } from "./productAnalytics";
import { isWriteContention, runWriteTransaction } from "./writeTransaction";

const HOUR_MS = 60 * 60_000;

/** Called on each minute tick of the mail worker. */
export function createAnalyticsRetentionSweep(
  prune = () => runWriteTransaction((db) => pruneProductEvents(db), { acquireTimeoutMs: 500 }),
  clock = Date.now,
  log: Pick<Console, "info" | "warn" | "error"> = console,
) {
  let nextSweep = 0;
  let failures = 0;
  let contentionSince: number | undefined;
  let warnedAboutContention = false;

  return async function sweep(): Promise<void> {
    if (clock() < nextSweep) return;
    try {
      const removed = await prune();
      if (failures >= 3) log.info("Usage-event retention sweep recovered.");
      failures = 0;
      contentionSince = undefined;
      warnedAboutContention = false;
      nextSweep = removed === ANALYTICS_PRUNE_BATCH ? 0 : clock() + HOUR_MS;
    } catch (error) {
      if (isWriteContention(error)) {
        nextSweep = 0;
        contentionSince ??= clock();
        if (!warnedAboutContention && clock() - contentionSince >= HOUR_MS) {
          warnedAboutContention = true;
          log.warn("Usage-event retention has been waiting for database access for an hour.");
        }
        return;
      }
      contentionSince = undefined;
      warnedAboutContention = false;
      failures += 1;
      if (failures < 3) {
        log.warn("Usage-event retention sweep delayed.");
      } else {
        log.error("Usage-event retention sweep repeatedly failed; retrying in one hour.");
        nextSweep = clock() + HOUR_MS;
      }
    }
  };
}
