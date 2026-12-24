import { describe, expect, it } from 'vitest';
import { corsHeaders, isOriginAllowed, parseExtraOrigins } from '../src/cors';
import { TokenBucket } from '../src/ratelimit';

describe('cors', () => {
  it('allows Pages, the neonbreaker.xyz domain, the iOS scheme, localhost and null/absent origins', () => {
    for (const o of ['https://kungfudoom.github.io', 'https://neonbreaker.xyz', 'https://www.neonbreaker.xyz', 'nbapp://game', 'http://localhost:5173', 'http://127.0.0.1:4173', 'null', null]) {
      expect(isOriginAllowed(o)).toBe(true);
    }
  });
  it('rejects other origins unless configured', () => {
    expect(isOriginAllowed('https://evil.example')).toBe(false);
    expect(isOriginAllowed('https://localhost.evil.example')).toBe(false);
    expect(isOriginAllowed('https://neonbreaker.xyz.evil.example')).toBe(false);
    expect(isOriginAllowed('http://neonbreaker.xyz')).toBe(false);
    expect(isOriginAllowed('https://game.example', parseExtraOrigins('https://game.example, *'))).toBe(true);
  });
  it('echoes only allowed origins', () => {
    expect(corsHeaders('nbapp://game')['Access-Control-Allow-Origin']).toBe('nbapp://game');
    expect(corsHeaders('https://neonbreaker.xyz')['Access-Control-Allow-Origin']).toBe('https://neonbreaker.xyz');
    expect(corsHeaders('https://www.neonbreaker.xyz')['Access-Control-Allow-Origin']).toBe('https://www.neonbreaker.xyz');
    expect(corsHeaders('https://evil.example')['Access-Control-Allow-Origin']).toBeUndefined();
  });
});

describe('token bucket', () => {
  it('allows bursts then limits and refills', () => {
    const b = new TokenBucket(3, 1, 0);
    expect([b.take(0), b.take(0), b.take(0), b.take(0)]).toEqual([true, true, true, false]);
    expect(b.violations).toBe(1);
    expect(b.take(1000)).toBe(true);
  });
});
