import { withSavedFeedback, type StyleFeedback, type StyleInsights } from "./feedback";

/**
 * Keeps the client's copy of the account's style history consistent while reads
 * and saves overlap. It holds no list of past events and never replays one:
 *
 *  - Only the newest read may replace the snapshot. A read that started before a
 *    save, or before a newer read, is stale and is dropped when it arrives.
 *  - An acknowledged save is applied once, to the current snapshot, as a bounded
 *    overlay so the next recommendation boundary sees it immediately. Starting a
 *    read at the same moment supersedes every earlier read, and that fresh read
 *    (taken after the acknowledgement) replaces the overlay with the server's
 *    authoritative counters, so nothing is double-counted.
 */
export class InsightsSync {
  private newest = 0;
  constructor(public current: StyleInsights) {}

  /** Starts a read; any earlier read can no longer apply. */
  startRead(): number {
    return ++this.newest;
  }
  /** Applies a read's result only when it is still the newest. */
  finishRead(read: number, fresh: StyleInsights): boolean {
    if (read !== this.newest) return false;
    this.current = fresh;
    return true;
  }
  /** Whether a read that failed should be reported (a superseded one should not). */
  isNewest(read: number): boolean {
    return read === this.newest;
  }
  /** An acknowledged save: supersede in-flight reads, then overlay it once. */
  saved(entry: StyleFeedback): number {
    const read = this.startRead();
    this.current = withSavedFeedback(this.current, entry);
    return read;
  }
}
