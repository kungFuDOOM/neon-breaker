// Pure matchmaking for the online Quick Match queue: first come, first served.
// The Lobby DO persists the queue in SQLite.

export interface QueueEntry {
  /** Per-connection id of the waiting socket (anonymous, not persisted across connections). */
  cid: string;
  /** Epoch ms the player entered the queue. */
  since: number;
}

export const QUEUE_TIMEOUT_MS = 120_000;

/** Pairs the longest-waiting players two at a time. */
export function findPairs(entries: readonly QueueEntry[]): Array<[QueueEntry, QueueEntry]> {
  const sorted = [...entries].sort((x, y) => x.since - y.since || (x.cid < y.cid ? -1 : 1));
  const pairs: Array<[QueueEntry, QueueEntry]> = [];
  for (let i = 0; i + 1 < sorted.length; i += 2) pairs.push([sorted[i], sorted[i + 1]]);
  return pairs;
}

export function isExpired(entry: QueueEntry, now: number): boolean {
  return now - entry.since >= QUEUE_TIMEOUT_MS;
}
