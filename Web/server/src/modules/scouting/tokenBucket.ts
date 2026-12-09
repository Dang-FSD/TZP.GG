/**
 * Lightweight in-process Token Bucket rate limiter protecting SC2 Pulse API
 * fair-use boundaries without needing Redis.
 */
export class TokenBucket {
  private tokens: number;
  private lastRefillMs: number;

  constructor(
    private readonly capacity: number,
    private readonly refillPerSecond: number,
  ) {
    this.tokens = capacity;
    this.lastRefillMs = Date.now();
  }

  tryConsume(cost = 1): boolean {
    const now = Date.now();
    const elapsedSec = (now - this.lastRefillMs) / 1000;
    this.tokens = Math.min(this.capacity, this.tokens + elapsedSec * this.refillPerSecond);
    this.lastRefillMs = now;

    if (this.tokens >= cost) {
      this.tokens -= cost;
      return true;
    }
    return false;
  }
}

// Conservative budget: burst 8 requests, refill 1 token every 1.5s
export const sc2PulseBucket = new TokenBucket(8, 1 / 1.5);
