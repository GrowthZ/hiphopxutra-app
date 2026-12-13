/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';
import { buildSeed, defaultCountsOf, RealDancer, sampleCountsProblem, SEED_STAGES, seedStageLabels, seedStagesOf } from './sampleData';
import { JUNGLE, XU_TRA } from './format';
import type { BattleMatch, Dancer } from './types';
import { recalculateDancers } from './model';

const real = (prefix: string, count: number, withPhoto = (i: number) => i % 3 === 0): RealDancer[] =>
  Array.from({ length: count }, (_, i) => ({
    name: `BBOY ${prefix} ${i + 1}`,
    realName: `Tên thật ${i + 1}`,
    crew: 'CLB Thật',
    gender: 'male',
    ...(withPhoto(i) && { avatarUrl: `https://media.test/${prefix}-${i}-a.webp`, halfBodyUrl: `https://media.test/${prefix}-${i}-h.webp` }),
  }));

const docsOf = (seed: Record<string, Record<string, Record<string, unknown>>>, name: string) => Object.values(seed[name] ?? {});

describe('rehearsal on the real dancer list', () => {
  // Real numbers on 2026-11-01: 54 Newbie, 32 Pro, and some in both.
  const both = real('HAI', 5);
  const lists = { newbie: [...real('NEWBIE', 49), ...both], pro: [...real('PRO', 27), ...both] };

  test('every stage builds, the real dancers keep their names, details and photos', () => {
    for (const stage of SEED_STAGES) {
      const seed = buildSeed(stage, [], { real: lists });
      const newbie = docsOf(seed, 'newbieDancers');
      const named = (name: string) => newbie.find((d) => d.name === name)!;
      expect(named('BBOY NEWBIE 1')).toMatchObject({ realName: 'Tên thật 1', crew: 'CLB Thật', avatarUrl: 'https://media.test/NEWBIE-0-a.webp' });
      expect(named('BBOY NEWBIE 2').avatarUrl).toBeUndefined(); // no photo yet on the real list: none here either
      expect(docsOf(seed, 'matches').length).toBeGreaterThan(0);
    }
  });

  test('a dancer in both lists has the same photo in both', () => {
    const seed = buildSeed('battle', [], { real: lists });
    const inBoth = (col: string) => docsOf(seed, col).find((d) => d.name === 'BBOY HAI 1')!;
    expect(inBoth('newbieDancers').avatarUrl).toBe('https://media.test/HAI-0-a.webp');
    expect(inBoth('proDancers').avatarUrl).toBe('https://media.test/HAI-0-a.webp');
  });

  test('too few for the bracket: topped up with sample dancers (drawn portraits), only as many as needed', () => {
    const pro = docsOf(buildSeed('check-in', [], { real: lists }), 'proDancers');
    expect(pro.length).toBe(32); // enough for the Top 32 placeholder
    const battlePro = docsOf(buildSeed('battle', [], { real: lists }), 'proDancers');
    expect(battlePro.length).toBe(34); // ranks 32-34 for the cut-off tie
    const samples = battlePro.filter((d) => !String(d.name).startsWith('BBOY PRO') && !String(d.name).startsWith('BBOY HAI'));
    expect(samples.length).toBe(2);
    for (const d of samples) expect(String(d.avatarUrl)).toContain('dicebear');
  });
});

describe('rehearsal in the Jungle format', () => {
  const stageOf = (seed: ReturnType<typeof buildSeed>) => docsOf(seed, 'matches') as unknown as BattleMatch[];

  test('every stage builds: 5 judges, Newbie Top 16 1vs1, Pro Top 8 straight in, then mixed 2vs2 teams', () => {
    for (const stage of SEED_STAGES) expect(() => buildSeed(stage, [], { format: JUNGLE })).not.toThrow();
    const battle = buildSeed('battle', [], { format: JUNGLE });
    expect(Object.keys(battle.judges)).toEqual(['gk-1', 'gk-2', 'gk-3', 'gk-4', 'gk-5']);
    expect(battle.teams).toEqual({}); // the draw comes after the Top 16
    const first = stageOf(battle);
    expect(first.filter((m) => m.category === 'newbie_1v1' && m.stage === 'top16')).toHaveLength(8);
    expect(first.filter((m) => m.category === 'pro_2v2')).toHaveLength(0); // Pro goes straight into the draw
    expect(docsOf(battle, 'newbieDancers').filter((d) => d.panel === 'B')).toHaveLength(0); // one floor
    // All-style: plain stage names, no BBOY / BGIRL
    const names = [...docsOf(battle, 'newbieDancers'), ...docsOf(battle, 'proDancers')].map((d) => String(d.name));
    expect(names.filter((n) => /^B(BOY|GIRL)\b/.test(n))).toEqual([]);
    expect(docsOf(buildSeed('battle'), 'newbieDancers').every((d) => /^B(BOY|GIRL) /.test(String(d.name)))).toBe(true); // Xứ Trà keeps them

    // Top 16 played, the draw still to do: every 1vs1 finished, no team yet
    const draw = buildSeed('boc-tham', [], { format: JUNGLE });
    expect(draw.teams).toEqual({});
    expect(stageOf(draw).every((m) => m.stage === 'top16' && m.status === 'finished')).toBe(true);

    const top8 = buildSeed('tu-ket', [], { format: JUNGLE });
    const teams = docsOf(top8, 'teams');
    expect(teams).toHaveLength(8);
    expect(teams.every((t) => String(t.dancer1Id).startsWith('newbie') && String(t.dancer2Id).startsWith('pro'))).toBe(true);
    // The Pro in the teams are exactly the Pro Top 8 of the prelim
    const proTop8 = recalculateDancers(docsOf(top8, 'proDancers') as unknown as Dancer[], JUNGLE.panels, 8)
      .filter((d) => d.isQualifiedTop32)
      .map((d) => d.id);
    expect(proTop8).toHaveLength(8);
    expect(teams.map((t) => t.dancer2Id).sort()).toEqual([...proTop8].sort());
    expect(stageOf(top8).filter((m) => m.category === 'mixed_2v2' && m.stage === 'top8')).toHaveLength(4);

    const final = stageOf(buildSeed('chung-ket', [], { format: JUNGLE })).find((m) => m.stage === 'final');
    expect(final).toMatchObject({ category: 'mixed_2v2', totalRoundsRequired: 3, status: 'upcoming' });
  });

  test('stages, labels and counts fit Jungle: Top 16, a draw stage, nobody in both categories', () => {
    expect(seedStagesOf(JUNGLE)).toContain('boc-tham');
    expect(seedStagesOf(XU_TRA)).not.toContain('boc-tham');
    expect(seedStageLabels(JUNGLE)['chot-top32']).toContain('Top 16');
    expect(Object.values(seedStageLabels(JUNGLE)).join(' ')).not.toContain('Top 32');
    const counts = defaultCountsOf(JUNGLE);
    expect(counts.both).toBe(0);
    for (const stage of seedStagesOf(JUNGLE)) expect(sampleCountsProblem(stage, counts, JUNGLE)).toBeNull();
    expect(sampleCountsProblem('battle', { ...counts, both: 2 }, JUNGLE)).toContain('1 bảng');
    expect(sampleCountsProblem('battle', { newbie: 17, pro: 30, both: 0 }, JUNGLE)).toContain('Newbie cần ít nhất 18');
    // No name sits in both lists
    const seed = buildSeed('check-in', [], { format: JUNGLE });
    const pro = new Set(docsOf(seed, 'proDancers').map((d) => d.name));
    expect(docsOf(seed, 'newbieDancers').some((d) => pro.has(d.name))).toBe(false);
  });
});
