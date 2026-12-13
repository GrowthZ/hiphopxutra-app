/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';
import { applyFormatSettings, creditOf, DEFAULT_FOOTER_TEXT, sanitizeSettings } from './formatSettings';
import { JUNGLE, XU_TRA } from './format';
import { mixedDrawPools, seedFromPrelim, seedTeamBracket } from './battle';
import { buildSeed, seedStageLabels, seedStagesOf } from './sampleData';

const stages = (f: ReturnType<typeof applyFormatSettings>) =>
  Object.fromEntries(f.brackets.map((b) => [b.id, b.stages.map((s) => `${s.stage}:${s.rounds}`)]));

describe('event settings over a format preset', () => {
  test('no settings: the preset as it is', () => {
    for (const preset of [XU_TRA, JUNGLE]) expect(applyFormatSettings(preset, {})).toEqual(preset);
  });

  test('Jungle Top 8: Newbie 1vs1 Top 8, Pro Top 4 straight into the draw, 4 mixed teams from the semi-final', () => {
    const f = applyFormatSettings(JUNGLE, { qualify: 8 });
    expect(f.categories.map((c) => c.qualify)).toEqual([8, 4]);
    expect(f.teamDraw.teams).toBe(4);
    expect(stages(f)).toEqual({ newbie_1v1: ['top8:1'], mixed_2v2: ['top4:2', 'final:3'] });
  });

  test('Jungle Top 32: 1vs1 Top 32, 16 mixed teams; the new Top 16 2vs2 borrows the first stage rounds', () => {
    const f = applyFormatSettings(JUNGLE, { qualify: 32 });
    expect(f.teamDraw.teams).toBe(16);
    expect(stages(f).mixed_2v2).toEqual(['top16:2', 'top8:2', 'top4:2', 'final:3']);
  });

  test('Xứ Trà Top 16: Newbie from Top 16, Pro 8 teams from Top 8', () => {
    const f = applyFormatSettings(XU_TRA, { qualify: 16 });
    expect(stages(f).newbie_1v1).toEqual(['top16:1', 'top8:1', 'top4:2', 'final:2']);
    expect(stages(f).pro_2v2).toEqual(['top8:2', 'top4:4', 'final:4']);
    expect(f.teamDraw.teams).toBe(8);
  });

  test('rounds and Draw votes override the preset', () => {
    const f = applyFormatSettings(JUNGLE, { drawVotes: false, rounds: { mixed_2v2: { final: 5 }, newbie_1v1: { top16: 2 } } });
    expect(f.drawVotes).toBe(false);
    expect(stages(f)).toMatchObject({ newbie_1v1: ['top16:2'], mixed_2v2: ['top8:2', 'top4:2', 'final:5'] });
  });

  test('brackets seed and draw at the new size', () => {
    const f = applyFormatSettings(JUNGLE, { qualify: 8 });
    const dancer = (cat: string, i: number) => ({ id: `${cat}-${i}`, name: `${cat} ${i}`, sbd: `${i}`, category: cat }) as never;
    const first = seedFromPrelim(f, 'newbie_1v1', Array.from({ length: 8 }, (_, i) => dancer('newbie_1v1', i)));
    expect(first).toHaveLength(4);
    const played = first.map((m) => ({ ...m, status: 'finished' as const, winnerSide: 'red' as const }));
    const proTop = Array.from({ length: 4 }, (_, i) => dancer('pro_2v2', i));
    expect(mixedDrawPools(f, played)).toBeNull(); // Pro not locked yet
    const pools = mixedDrawPools(f, played, { pro_2v2: proTop })!;
    expect(pools.newbie_1v1).toHaveLength(4);
    expect(pools.pro_2v2).toEqual(proTop);
    const teams = pools.newbie_1v1.map((d, i) => ({ id: `t${i}`, teamNumber: i + 1, name: `T${i}`, dancer1: d, dancer2: pools.pro_2v2[i] }));
    expect(seedTeamBracket(f, teams).map((m) => m.stage)).toEqual(['top4', 'top4']);
  });

  test('rehearsal sample data builds at every stage for every Top N', () => {
    for (const preset of [JUNGLE, XU_TRA])
      for (const qualify of [8, 16, 32] as const) {
        const format = applyFormatSettings(preset, { qualify });
        for (const stage of seedStagesOf(format)) {
          const seed = buildSeed(stage, [], { format, counts: { newbie: qualify + 10, pro: qualify + 10, both: 0 } });
          expect(Object.keys(seed.matches).length).toBeGreaterThan(0);
        }
        expect(Object.values(seedStageLabels(format)).join(' ')).not.toContain('?');
      }
    const final = buildSeed('chung-ket', [], { format: applyFormatSettings(JUNGLE, { qualify: 8 }), counts: { newbie: 18, pro: 18, both: 0 } });
    expect(Object.values(final.matches).some((m) => m.stage === 'final' && m.category === 'mixed_2v2' && m.status === 'upcoming')).toBe(true);
  });

  test('credit line: on by default with the CTBattle text; can be turned off, changed or set scrolling', () => {
    expect(creditOf({})).toEqual({ text: DEFAULT_FOOTER_TEXT, marquee: false });
    expect(DEFAULT_FOOTER_TEXT).toBe('CTBattle by Hiphop Chợ Thái - Phần mềm giải đấu hiphop chuyên nghiệp');
    expect(creditOf({ footerEnabled: false })).toBeNull();
    expect(creditOf({ footerText: '   ' })).toBeNull();
    expect(creditOf({ footerText: ' Xin chào ', footerMarquee: true })).toEqual({ text: 'Xin chào', marquee: true });
    expect(sanitizeSettings({ footerText: 'x'.repeat(500), footerMarquee: 'yes' })).toEqual({ footerText: 'x'.repeat(200) });
  });

  test('a bad stored document falls back to the preset', () => {
    expect(sanitizeSettings({ qualify: 12, liveLimit: 'x', minScoredToShow: 500, drawVotes: 'yes', rounds: { pro_2v2: { top16: 0, bogus: 3 } } })).toEqual({
      minScoredToShow: 100,
      rounds: { pro_2v2: { top16: 1 } },
    });
    expect(sanitizeSettings(null)).toEqual({});
  });
});
