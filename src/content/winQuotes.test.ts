import { describe, expect, it } from 'vitest';
import { ROSTER_ORDER } from '../engine/fighters';
import { pickWinQuote, WIN_QUOTES, type MatchupQuoteLookup } from '../engine/fighterStory';
import type { FighterId } from '../engine/types';
import { MATCHUP_WIN_QUOTES } from './winQuotes';

const MAX_QUOTE_LENGTH = 90;
const DISALLOWED_DASH_RE = /[\u2013\u2014]/;
const TEST_SEEDS = [0, 1, 2, 3, 4, 7, 42, 999, -1, -2, 1.9, Number.NaN, Number.POSITIVE_INFINITY];

function getPairQuote(winner: FighterId, loser: FighterId): string | undefined {
  const byLoser = MATCHUP_WIN_QUOTES[winner] as Partial<Record<FighterId, string>>;
  return byLoser[loser];
}

describe('MATCHUP_WIN_QUOTES and pickWinQuote', () => {
  it('defines exactly 90 non-mirror matchup quotes covering every roster pair', () => {
    const winners = Object.keys(MATCHUP_WIN_QUOTES) as FighterId[];
    expect(winners.length).toBe(ROSTER_ORDER.length);
    expect(new Set(winners)).toEqual(new Set(ROSTER_ORDER));

    let pairCount = 0;
    for (const winner of ROSTER_ORDER) {
      const byLoser = MATCHUP_WIN_QUOTES[winner] as Partial<Record<FighterId, string>>;
      const losers = Object.keys(byLoser) as FighterId[];
      expect(losers.length).toBe(ROSTER_ORDER.length - 1);
      expect(Object.prototype.hasOwnProperty.call(byLoser, winner)).toBe(false);

      for (const loser of ROSTER_ORDER) {
        if (loser === winner) continue;
        const quote = byLoser[loser];
        expect(typeof quote, `Missing quote for ${winner} vs ${loser}`).toBe('string');
        expect(quote!.trim().length, `Empty quote for ${winner} vs ${loser}`).toBeGreaterThan(0);
        expect(quote, `Untrimmed quote for ${winner} vs ${loser}`).toBe(quote!.trim());
        pairCount += 1;
      }
    }

    expect(pairCount).toBe(90);
  });

  it('keeps all 90 matchup quotes unique, within 90 characters, and free of em or en dashes', () => {
    const seen = new Map<string, string>();

    for (const winner of ROSTER_ORDER) {
      for (const loser of ROSTER_ORDER) {
        if (winner === loser) continue;
        const quote = getPairQuote(winner, loser)!;
        const pairLabel = `${winner} -> ${loser}`;

        expect(
          quote.length,
          `${pairLabel} exceeds ${MAX_QUOTE_LENGTH} chars (${quote.length})`,
        ).toBeLessThanOrEqual(MAX_QUOTE_LENGTH);
        expect(
          DISALLOWED_DASH_RE.test(quote),
          `${pairLabel} contains an em or en dash`,
        ).toBe(false);

        const prior = seen.get(quote);
        expect(prior, `Duplicate quote shared by ${prior} and ${pairLabel}`).toBeUndefined();
        seen.set(quote, pairLabel);
      }
    }

    expect(seen.size).toBe(90);
  });

  it('returns the exact matchup quote for all 90 non-mirror pairs regardless of seed', () => {
    for (const winner of ROSTER_ORDER) {
      for (const loser of ROSTER_ORDER) {
        if (winner === loser) continue;
        const expected = getPairQuote(winner, loser)!;
        for (const seed of TEST_SEEDS) {
          expect(
            pickWinQuote(winner, loser, seed),
            `${winner} vs ${loser} with seed ${String(seed)}`,
          ).toBe(expected);
        }
      }
    }
  });

  it('falls back to existing generic WIN_QUOTES for mirror matches across seeds', () => {
    for (const fighter of ROSTER_ORDER) {
      const genericPool = WIN_QUOTES[fighter];
      expect(genericPool.length).toBeGreaterThan(0);

      const observed = new Set<string>();
      for (let seed = 0; seed < genericPool.length; seed += 1) {
        const quote = pickWinQuote(fighter, fighter, seed);
        expect(genericPool).toContain(quote);
        observed.add(quote);
      }
      expect(observed.size).toBe(genericPool.length);

      for (const seed of TEST_SEEDS) {
        expect(genericPool).toContain(pickWinQuote(fighter, fighter, seed));
      }
    }

    const poisonedMirrorTable: MatchupQuoteLookup = {
      kael: { kael: 'Mirror override should never be used.' },
    };
    expect(WIN_QUOTES.kael).toContain(pickWinQuote('kael', 'kael', 0, poisonedMirrorTable));
  });

  it('falls back to existing generic WIN_QUOTES when a matchup entry is missing or invalid', () => {
    const unknownLosers = [
      'unknown_fighter',
      'toString',
      'constructor',
      '__proto__',
    ] as unknown as FighterId[];

    for (const winner of ROSTER_ORDER) {
      const genericPool = WIN_QUOTES[winner];
      for (const invalidLoser of unknownLosers) {
        for (const seed of TEST_SEEDS) {
          const quote = pickWinQuote(winner, invalidLoser, seed);
          expect(
            genericPool,
            `${winner} vs ${invalidLoser} (seed ${String(seed)})`,
          ).toContain(quote);
        }
      }
    }

    const partialTables: MatchupQuoteLookup[] = [
      {},
      { kael: {} },
      { kael: { yumi: undefined } },
      { kael: { yumi: '' } },
      { kael: { yumi: '   ' } },
    ];

    for (const table of partialTables) {
      const seen = new Set<string>();
      for (let seed = 0; seed < WIN_QUOTES.kael.length; seed += 1) {
        const quote = pickWinQuote('kael', 'yumi', seed, table);
        expect(WIN_QUOTES.kael).toContain(quote);
        seen.add(quote);
      }
      expect(seen.size).toBe(WIN_QUOTES.kael.length);
    }
  });
});
