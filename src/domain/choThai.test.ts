/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';
import * as battle from './battle';
import { CHO_THAI, entriesOf, formatById } from './format';
import { applyFormatSettings, sanitizeSettings } from './formatSettings';
import { pairEntries, teamsOfEntries, withTeamPhoto } from './pairDraw';
import { buildSeed, seedStagesOf } from './sampleData';
import { matchFromDoc, teamFromDoc } from './model';
import type { BattleMatch, Dancer, Team2v2 } from './types';

// The Chợ Thái format: one list of kids drawn into 2vs2 teams; no prelim, a prelim of the teams, or of every dancer.

const dancer = (n: number) =>
  ({ id: `N${n}`, sbd: `N${String(n).padStart(3, '0')}`, name: `Kid ${n}`, gender: 'male', category: 'newbie_1v1', prelimScores: {} }) as unknown as Dancer;
const team = (n: number): Team2v2 => ({
  id: `team-${n}`,
  teamNumber: n,
  name: `ĐỘI ${String(n).padStart(2, '0')}`,
  dancer1: dancer(2 * n - 1),
  dancer2: dancer(2 * n),
});
const win = (m: BattleMatch, side: 'red' | 'blue' = 'red'): BattleMatch => battle.declareWinner(m, side, 1);

describe('Chợ Thái settings', () => {
  test('the preset is picked by id; only the dancers register', () => {
    expect(formatById('cho-thai')).toBe(CHO_THAI);
    expect(entriesOf(CHO_THAI)).toEqual(['newbie_1v1']);
  });

  test('no prelim (default): no prelim category, Top 32 = a 16-team bracket', () => {
    const f = applyFormatSettings(CHO_THAI, {});
    expect(f.prelimMode).toBe('none');
    expect(f.categories).toEqual([]);
    expect(f.teamDraw.teams).toBe(16);
    expect(f.brackets[0].stages.map((s) => s.stage)).toEqual(['top16', 'top8', 'top4', 'final']);
  });

  test('single prelim: the dancers, Top N, drawn into N/2 teams', () => {
    const f = applyFormatSettings(CHO_THAI, { prelimMode: 'single', qualify: 16 });
    expect(f.categories.map((c) => [c.id, c.qualify])).toEqual([['newbie_1v1', 16]]);
    expect(f.teamDraw.teams).toBe(8);
    expect(f.brackets[0].stages[0].stage).toBe('top8');
  });

  test('pair prelim: the team entries, Top N/2 teams', () => {
    const f = applyFormatSettings(CHO_THAI, { prelimMode: 'pair', qualify: 16 });
    expect(f.categories.map((c) => [c.id, c.qualify])).toEqual([['pro_2v2', 8]]);
    expect(f.teamDraw.teams).toBe(8);
  });

  test('a bad prelim mode is dropped; other formats ignore the mode', () => {
    expect(sanitizeSettings({ prelimMode: 'duo' })).toEqual({});
    expect(sanitizeSettings({ prelimMode: 'pair' })).toEqual({ prelimMode: 'pair' });
    expect(applyFormatSettings(formatById('jungle'), { prelimMode: 'pair' }).prelimMode).toBeUndefined();
  });
});

describe('Byes', () => {
  const f = applyFormatSettings(CHO_THAI, { qualify: 16 }); // 8 slots

  test('an empty slot is a bye: its opponent goes through at once', () => {
    const slots = [team(1), undefined, team(2), team(3), team(4), undefined, team(5), team(6)];
    const first = battle.seedTeamBracket(f, slots);
    expect(first).toHaveLength(4);
    expect(first[0]).toMatchObject({ status: 'finished', winnerSide: 'red', forfeitSide: 'blue' });
    expect(battle.isByeMatch(first[0])).toBe(true);
    expect(first[1].status).toBe('upcoming');
    expect(first[2]).toMatchObject({ status: 'finished', winnerSide: 'red' });
  });

  test('the bracket moves on as usual once the real battles are over', () => {
    const slots = [team(1), undefined, team(2), team(3), team(4), undefined, team(5), team(6)];
    let all = battle.seedTeamBracket(f, slots);
    all = battle.advanceBracket(all.map((m) => (m.status === 'finished' ? m : win(m, 'blue'))), f);
    const semis = all.filter((m) => m.stage === 'top4');
    expect(semis.map((m) => [m.sideRed.id, m.sideBlue.id])).toEqual([
      ['team-1', 'team-3'],
      ['team-4', 'team-6'],
    ]);
  });

  test('two byes in one battle: the team they meet next goes through too', () => {
    const slots = [team(1), team(2), undefined, undefined, team(3), team(4), team(5), team(6)];
    let all = battle.seedTeamBracket(f, slots);
    expect(all[1]).toMatchObject({ status: 'finished' });
    all = battle.advanceBracket(all.map((m) => (m.status === 'finished' ? m : win(m))), f);
    const semi1 = all.find((m) => m.stage === 'top4' && m.matchNumber === 1)!;
    expect(semi1).toMatchObject({ status: 'finished', winnerSide: 'red' });
    expect(semi1.sideRed.id).toBe('team-1');
  });

  test('a changed result before the next stage starts redraws a bye battle', () => {
    const slots = [team(1), team(2), undefined, undefined, team(3), team(4), team(5), team(6)];
    let all = battle.seedTeamBracket(f, slots).map((m) => (m.status === 'finished' ? m : win(m)));
    all = battle.advanceBracket(all, f);
    all = battle.advanceBracket(all.map((m) => (m.id.endsWith('top8-1') ? win(m, 'blue') : m)), f);
    const semi1 = all.find((m) => m.stage === 'top4' && m.matchNumber === 1)!;
    expect(semi1.sideRed.id).toBe('team-2');
    expect(semi1.status).toBe('finished');
  });

  test('ranked teams: seed 1 vs N over the slots, the top seeds get the byes', () => {
    const ranked = [team(3), team(1), team(5), team(2), team(4), team(6)]; // 6 teams, 8 slots
    const first = battle.seedRankedTeams(f, ranked, 8);
    expect(first.map((m) => [m.sideRed.id, m.sideBlue.id])).toEqual([
      ['team-3', 'bye'],
      ['team-1', 'bye'],
      ['team-5', 'team-6'],
      ['team-2', 'team-4'],
    ]);
  });

  test('bye spread: red corners first, so every battle has a team before any second bye', () => {
    expect(battle.byeSpreadOrder(8)).toEqual([0, 2, 4, 6, 1, 3, 5, 7]);
  });
});

describe('Pair prelim entries', () => {
  test('one entry per team, SBD Đ + team number, linked to its team', () => {
    const [e] = pairEntries([team(3)], [], 5);
    expect(e).toMatchObject({ id: 'entry-team-3', teamId: 'team-3', sbd: 'Đ03', name: 'ĐỘI 03', crew: 'Kid 5 & Kid 6', category: 'pro_2v2', checkedInAt: 5 });
    expect(e.memberIds).toEqual(['N5', 'N6']);
  });

  test('a team with the same two dancers keeps its scores; a changed team starts afresh', () => {
    const [scored] = pairEntries([team(1)], [], 5).map((e) => ({ ...e, prelimScores: { 'gk-1': 80 } }));
    expect(pairEntries([team(1)], [scored], 9)[0].prelimScores).toEqual({ 'gk-1': 80 });
    const changed = { ...team(1), dancer2: dancer(9) };
    expect(pairEntries([changed], [scored], 9)[0].prelimScores).toEqual({});
  });

  test('a ranking of entries gives their teams in that order', () => {
    const teams = [team(1), team(2), team(3)];
    const entries = pairEntries(teams, [], 1);
    expect(teamsOfEntries([entries[2], entries[0]], teams).map((t) => t.id)).toEqual(['team-3', 'team-1']);
  });

  test('an entry carries both dancers, for the judge screen to show the two photos', () => {
    const t = { ...team(1), dancer1: { ...dancer(1), avatarUrl: '/a.webp' } };
    const e = withTeamPhoto(pairEntries([t], [], 1)[0], [t]);
    expect(e.members).toEqual([{ name: 'Kid 1', avatarUrl: '/a.webp' }, { name: 'Kid 2', avatarUrl: undefined }]);
    expect(e.avatarUrl).toBe('/a.webp');
  });
});

describe('Sample day, every prelim mode, registration to champion', () => {
  const MODES = ['none', 'pair', 'single'] as const;
  const docsOf = (docs: Record<string, Record<string, unknown>>, name: string) => Object.entries(docs[name] ?? {});

  for (const mode of MODES) {
    const qualify = mode === 'none' ? 32 : 16; // 30 kids: 16 slots (2 byes) / Top 8 teams / Top 16 kids
    const f = applyFormatSettings(CHO_THAI, { prelimMode: mode, qualify });

    test(`${mode}: every stage builds; the last one plays down to a champion`, () => {
      for (const stage of seedStagesOf(f)) expect(() => buildSeed(stage, [], { format: f })).not.toThrow();

      const docs = buildSeed('chung-ket', [], { format: f });
      const kids = new Map(docsOf(docs, 'newbieDancers').map(([id, d]) => [id, { ...(d as object), id } as Dancer]));
      const teams = new Map(docsOf(docs, 'teams').map(([id, d]) => [id, teamFromDoc(id, d as never)]));
      const matches = docsOf(docs, 'matches').map(([id, d]) => matchFromDoc(id, d as never));
      const final = matches.find((m) => m.stage === 'final')!;
      expect(final.status).toBe('upcoming');
      expect(final.sideRed.dancers).toHaveLength(2);

      // Every team is two different checked-in kids; nobody is in two teams.
      const members = [...teams.values()].flatMap((t) => [t.dancer1.id, t.dancer2.id]);
      expect(new Set(members).size).toBe(members.length);
      expect(members.every((id) => kids.get(id)?.checkedInAt)).toBe(true);

      const champ = battle.declareWinner(final, 'blue', 1);
      expect(champ).toMatchObject({ status: 'finished', winnerSide: 'blue' });
      expect(teams.has(champ.sideBlue.id)).toBe(true);
    });
  }

  test('no prelim: 15 teams in 16 slots, one bye, settled; nobody plays a bye', () => {
    const f = applyFormatSettings(CHO_THAI, { prelimMode: 'none', qualify: 32 });
    const docs = buildSeed('battle', [], { format: f });
    const matches = docsOf(docs, 'matches').map(([id, d]) => matchFromDoc(id, d as never));
    expect(docsOf(docs, 'teams')).toHaveLength(15);
    const byes = matches.filter(battle.isByeMatch);
    expect(byes).toHaveLength(1);
    expect(byes[0].status).toBe('finished');
    expect(matches.filter((m) => m.status !== 'finished')).toHaveLength(7);
  });

  test('pair prelim: each team an entry Đ01…; the Top 8 teams seeded from the ranking', () => {
    const f = applyFormatSettings(CHO_THAI, { prelimMode: 'pair', qualify: 16 });
    const docs = buildSeed('battle', [], { format: f });
    const entries = docsOf(docs, 'proDancers').map(([, d]) => d as Dancer);
    expect(entries).toHaveLength(15);
    expect(entries.every((e) => /^Đ\d\d$/.test(e.sbd) && e.teamId)).toBe(true);
    const first = docsOf(docs, 'matches').map(([id, d]) => matchFromDoc(id, d as never));
    expect(first).toHaveLength(4);
    expect(first.some(battle.isByeMatch)).toBe(false);
  });
});
