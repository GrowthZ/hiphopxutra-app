/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';
import { firstStageOpen, randomPairs, rankedPairs, seedFromPrelim, seedPairs } from './battle';
import { generateRandomTeams } from './seed';
import { JUNGLE, XU_TRA } from './format';
import type { Dancer } from './types';

const dancers = (n: number, cat: Dancer['category'] = 'newbie_1v1') =>
  Array.from({ length: n }, (_, i) => ({ id: `d${i + 1}`, name: `D${i + 1}`, sbd: `N${i + 1}`, category: cat }) as Dancer);

describe('first knockout stage pairing', () => {
  test('ranked pairs are the prelim seeding (1 vs N, 2 vs N-1)', () => {
    const list = dancers(16);
    const byRank = seedPairs(JUNGLE, 'newbie_1v1', rankedPairs(list));
    const seeded = seedFromPrelim(JUNGLE, 'newbie_1v1', list);
    expect(byRank.map((m) => [m.id, m.sideRed.id, m.sideBlue.id])).toEqual(seeded.map((m) => [m.id, m.sideRed.id, m.sideBlue.id]));
  });

  test('random pairs use every dancer exactly once', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pairs = randomPairs(dancers(16), rnd);
    expect(pairs).toHaveLength(8);
    expect(new Set(pairs.flat().map((d) => d.id)).size).toBe(16);
    expect(pairs.map(([a, b]) => `${a.id}-${b.id}`)).not.toEqual(rankedPairs(dancers(16)).map(([a, b]) => `${a.id}-${b.id}`));
  });

  test('manual pairs become matches 1..N on the first stage, red then blue', () => {
    const [a, b, c, d] = dancers(4);
    const ms = seedPairs(JUNGLE, 'newbie_1v1', [
      [c, a],
      [d, b],
    ]);
    expect(ms.map((m) => [m.stage, m.matchNumber, m.sideRed.id, m.sideBlue.id])).toEqual([
      ['top16', 1, 'd3', 'd1'],
      ['top16', 2, 'd4', 'd2'],
    ]);
  });

  test('open until a battle of the stage has a vote or a result', () => {
    const ms = seedFromPrelim(JUNGLE, 'newbie_1v1', dancers(16));
    expect(firstStageOpen(JUNGLE, ms, 'newbie_1v1')).toBe(true);
    expect(firstStageOpen(JUNGLE, ms, 'pro_2v2')).toBe(false); // nothing seeded yet
    const voted = ms.map((m, i) => (i === 3 ? { ...m, rounds: m.rounds.map((r) => ({ ...r, votes: { 'gk-1': 'red' as const } })) } : m));
    expect(firstStageOpen(JUNGLE, voted, 'newbie_1v1')).toBe(false);
    const done = ms.map((m, i) => (i === 0 ? { ...m, status: 'finished' as const } : m));
    expect(firstStageOpen(JUNGLE, done, 'newbie_1v1')).toBe(false);
  });

  test('random teams follow the number of qualifiers (Top 16 = 8 teams)', () => {
    expect(generateRandomTeams(dancers(16, 'pro_2v2'))).toHaveLength(8);
    expect(generateRandomTeams(dancers(32, 'pro_2v2'))).toHaveLength(16);
    expect(XU_TRA.teamDraw.teams).toBe(16);
  });
});
