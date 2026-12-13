/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';
import * as battle from './battle';
import { JUNGLE } from './format';
import { applyVotes, panelOf, prelimJudgeIdsFor, recalculateDancers } from './model';
import { createInitialMatch } from './seed';
import { BattleMatch, Dancer, Team2v2 } from './types';

// The Jungle format: 5 judges who may vote Draw, drawn rounds, Top 16 1vs1 per category, mixed 2vs2 from Top 8.

const NOW = 1_700_000_000_000;
const JUDGES = ['gk-1', 'gk-2', 'gk-3', 'gk-4', 'gk-5'];
type V = 'red' | 'blue' | 'draw' | null;

const dancer = (n: number, prefix = 'N') =>
  ({ id: `${prefix}${n}`, sbd: `${prefix}${String(n).padStart(3, '0')}`, name: `Dancer ${prefix}${n}`, gender: 'male', prelimScores: {} }) as unknown as Dancer;
const side = (d: Dancer) => battle.dancerSide(d);
/** A 2-round Jungle battle (Top 8 2vs2 has 2 rounds; sides of one dancer are enough for the rules). */
const newMatch = () => createInitialMatch('mixed_2v2', 'top8', 1, side(dancer(1)), side(dancer(2)), JUNGLE);

/** Votes of judges 1..5 in that round (null: no vote). */
function vote(m: BattleMatch, roundNumber: number, ballots: V[]): BattleMatch {
  const votes = Object.fromEntries(m.rounds.map((r) => [`r${r.roundNumber}`, r.votes]));
  votes[`r${roundNumber}`] = Object.fromEntries(JUDGES.flatMap((j, i) => (ballots[i] ? [[j, ballots[i]]] : [])));
  return applyVotes(m, votes as never);
}
const confirm = (m: BattleMatch, roundNumber: number, ballots: V[]) =>
  battle.confirmRound(vote(m, roundNumber, ballots), roundNumber, NOW, true);

describe('Jungle votes: Red, Blue or Draw', () => {
  test('more votes win the round; Draw votes count for no one', () => {
    expect(battle.roundResult(2, 1, false, true)).toBe('red');
    expect(confirm(newMatch(), 1, ['red', 'red', 'blue', 'draw', 'draw'])!.roundWinner).toBe('red');
  });

  test('as many Red as Blue votes: a drawn round', () => {
    const out = confirm(newMatch(), 1, ['red', 'red', 'blue', 'blue', 'draw'])!;
    expect(out.roundWinner).toBe('draw');
    expect(out.match.rounds[0]).toMatchObject({ winner: 'draw', isConfirmed: true });
    expect(out.match).toMatchObject({ roundWinsRed: 0, roundWinsBlue: 0, currentRound: 2 });
  });

  test('one round won, one drawn: the winner of the one round takes the match', () => {
    const r1 = confirm(newMatch(), 1, ['red', 'red', 'red', 'blue', 'draw'])!.match;
    const out = confirm(r1, 2, ['draw', 'draw', 'draw', 'draw', 'draw'])!;
    expect(out.matchWinner).toBe('red');
    expect(out.match.status).toBe('finished');
  });

  test('round wins level (two drawn rounds): one tie-break round', () => {
    const r1 = confirm(newMatch(), 1, ['draw', 'draw', 'draw', 'draw', 'draw'])!.match;
    const out = confirm(r1, 2, ['red', 'blue', 'draw', 'draw', 'draw'])!;
    expect(out.matchWinner).toBeNull();
    expect(out.match.rounds.at(-1)).toMatchObject({ roundNumber: 3, isTieBreak: true });
    expect(out.match.currentRound).toBe(3);
  });

  test('a level tie-break (a judge missing) cannot be confirmed; a Draw vote there counts for no one', () => {
    const r1 = confirm(newMatch(), 1, ['red', 'red', 'red', 'blue', 'blue'])!.match;
    const tied = confirm(r1, 2, ['blue', 'blue', 'blue', 'red', 'red'])!.match;
    expect(confirm(tied, 3, ['red', 'red', 'blue', 'blue', null])).toBeNull();
    expect(confirm(tied, 3, ['red', 'red', 'blue', 'blue', 'draw'])).toBeNull();
    expect(confirm(tied, 3, ['red', 'red', 'blue', 'blue', 'blue'])!.matchWinner).toBe('blue');
  });

  test('revealAllRounds: a drawn round counts for no one; a level tie-break stays open', () => {
    let m = vote(newMatch(), 1, ['red', 'red', 'blue', 'draw', 'draw']);
    m = vote(m, 2, ['red', 'blue', 'draw', 'draw', 'draw']);
    const won = battle.revealAllRounds(m, NOW, true);
    expect(won.matchWinner).toBe('red');
    expect(won.match.rounds[1]).toMatchObject({ winner: 'draw', drawVotesCount: 3 });

    const level = battle.revealAllRounds(vote(m, 1, ['draw', 'draw', 'draw', 'draw', 'draw']), NOW, true);
    expect(level.tieBreak).toBe(true);
    const tb = level.match;
    const still = battle.revealAllRounds(vote(tb, 3, ['red', 'blue', null, null, null]), NOW, true);
    expect(still.match.status).toBe('ongoing');
    expect(still.match.rounds.filter((r) => r.isTieBreak)).toHaveLength(1);
    expect(still.match.rounds[2].isConfirmed).toBe(false);
  });

  test('Xứ Trà (no draw votes): an even split still goes to red', () => {
    expect(battle.roundResult(4, 4, false, false)).toBe('red');
    expect(battle.roundResult(4, 4, true, false)).toBe('red');
  });
});

describe('Jungle prelim: one floor, 5 judges, Top 16', () => {
  const scored = (n: number, score: number) => ({
    ...dancer(n, 'P'),
    prelimScores: Object.fromEntries(JUDGES.map((j) => [j, score])),
  });

  test('every dancer, odd or even SBD, is scored by the 5 judges, out of 500', () => {
    expect(panelOf('P002', JUNGLE.panels)).toBe('A');
    expect(prelimJudgeIdsFor({ sbd: 'P002', panel: 'B' }, JUNGLE.panels)).toEqual(JUDGES);
    const [top] = recalculateDancers([scored(2, 100), scored(1, 90)], JUNGLE.panels, 16);
    expect(top).toMatchObject({ sbd: 'P002', prelimScoreTotal: 500, prelimScoreAvg: 100 });
  });

  test('the first 16 qualify', () => {
    const ranked = recalculateDancers(Array.from({ length: 20 }, (_, i) => scored(i + 1, 100 - i)), JUNGLE.panels, 16);
    expect(ranked.filter((d) => d.isQualifiedTop32)).toHaveLength(16);
    expect(ranked[15].isQualifiedTop32).toBe(true);
    expect(ranked[16].isQualifiedTop32).toBe(false);
  });
});

describe('Jungle bracket', () => {
  const finish = (m: BattleMatch, s: 'red' | 'blue') => battle.declareWinner(m, s, NOW);
  const newbies = Array.from({ length: 16 }, (_, i) => dancer(i + 1, 'N'));
  const pros = Array.from({ length: 16 }, (_, i) => dancer(i + 1, 'P'));

  test('Top 16 1vs1 per category: seed 1 vs 16, one round, and no automatic Top 8', () => {
    const top16 = battle.seedFromPrelim(JUNGLE, 'newbie_1v1', newbies);
    expect(top16).toHaveLength(8);
    expect(top16[0]).toMatchObject({ stage: 'top16', totalRoundsRequired: 1, title: 'NEWBIE • 1vs1 • Top 16 • Trận 01' });
    expect([top16[0].sideRed.id, top16[0].sideBlue.id]).toEqual(['N1', 'N16']);
    const done = top16.map((m) => finish(m, 'red'));
    expect(battle.advanceBracket(done, JUNGLE)).toBe(done);
  });

  test('Pro has no 1vs1: nothing is seeded for it', () => {
    expect(battle.seedFromPrelim(JUNGLE, 'pro_2v2', pros)).toEqual([]);
  });

  test('mixed draw pools: the 8 Newbie Top 16 winners and the Pro Top 8, once both are known', () => {
    const all = battle.seedFromPrelim(JUNGLE, 'newbie_1v1', newbies);
    const proTop = pros.slice(0, 8);
    expect(battle.mixedDrawPools(JUNGLE, all, { pro_2v2: proTop })).toBeNull(); // no Newbie battle played yet
    const done = all.map((m) => finish(m, 'blue'));
    expect(battle.mixedDrawPools(JUNGLE, done)).toBeNull(); // Pro not locked yet
    expect(battle.mixedDrawPools(JUNGLE, done, { pro_2v2: proTop.slice(0, 7) })).toBeNull(); // short of a Pro
    const pools = battle.mixedDrawPools(JUNGLE, done, { pro_2v2: pros })!;
    expect(pools.newbie_1v1.map((d) => d.id)).toEqual(['N16', 'N15', 'N14', 'N13', 'N12', 'N11', 'N10', 'N9']);
    expect(pools.pro_2v2.map((d) => d.id)).toEqual(['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8']); // the first 8 only
    expect(battle.mixedDrawPools(JUNGLE, [all[0], ...done.slice(1)], { pro_2v2: proTop })).toBeNull(); // one battle not played yet
  });

  test('2vs2: Top 8 (2 rounds) → semi-final (2) → final (3)', () => {
    const teams: Team2v2[] = Array.from({ length: 8 }, (_, i) => ({
      id: `team-${i + 1}`, teamNumber: i + 1, name: `ĐỘI ${i + 1}`, dancer1: newbies[i], dancer2: pros[i],
    }));
    let all = battle.seedTeamBracket(JUNGLE, teams);
    expect(all).toHaveLength(4);
    expect(all[0]).toMatchObject({ category: 'mixed_2v2', stage: 'top8', totalRoundsRequired: 2 });
    expect(battle.isTeamMatch(all[0])).toBe(true);
    all = battle.advanceBracket(all.map((m) => finish(m, 'red')), JUNGLE);
    const semis = all.filter((m) => m.stage === 'top4');
    expect(semis.map((m) => m.rounds.length)).toEqual([2, 2]);
    expect(semis[0].stageName).toBe('Bán kết');
    all = battle.advanceBracket(all.map((m) => (m.stage === 'top4' ? finish(m, 'red') : m)), JUNGLE);
    expect(all.find((m) => m.stage === 'final')).toMatchObject({ totalRoundsRequired: 3, sideRed: { id: 'team-1' }, sideBlue: { id: 'team-5' } });
  });
});
