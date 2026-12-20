// Token-bucket rate limiter (pure; caller supplies the clock).

export class TokenBucket {
  private tokens: number;
  private last: number;
  violations = 0;

  constructor(
    private readonly capacity: number,
    private readonly refillPerSec: number,
    now: number,
  ) {
    this.tokens = capacity;
    this.last = now;
  }

  /** Returns true when the message is allowed. */
  take(now: number, cost = 1): boolean {
    const elapsed = Math.max(0, now - this.last) / 1000;
    this.last = now;
    this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.refillPerSec);
    if (this.tokens >= cost) {
      this.tokens -= cost;
      return true;
    }
    this.violations++;
    return false;
  }
}

export const LOBBY_LIMIT = { capacity: 12, refillPerSec: 2 };
// Inputs are sent on change + a 30 Hz heartbeat, so ~35/s sustained is legitimate.
export const MATCH_LIMIT = { capacity: 150, refillPerSec: 80 };
export const MAX_VIOLATIONS = 20;
