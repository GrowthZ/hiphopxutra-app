import { describe, expect, test } from 'bun:test';
import { JUNGLE, XU_TRA, bracketOf, categoryTitle, formatById, genderLabel, qualifyOf } from './format';
import { isSingleFloor } from './model';

const rounds = (f: typeof XU_TRA, id: Parameters<typeof bracketOf>[1]) => bracketOf(f, id)!.stages.map((s) => s.rounds);

describe('tournament format presets', () => {
  test('an empty or unknown id gives Xứ Trà', () => {
    expect(formatById(undefined)).toBe(XU_TRA);
    expect(formatById('')).toBe(XU_TRA);
    expect(formatById('nope')).toBe(XU_TRA);
    expect(formatById('jungle')).toBe(JUNGLE);
  });

  test('Xứ Trà keeps its rounds per stage (docs/main-battle.md 2.3)', () => {
    expect(rounds(XU_TRA, 'newbie_1v1')).toEqual([1, 1, 1, 2, 2]);
    expect(rounds(XU_TRA, 'pro_2v2')).toEqual([2, 2, 4, 4]);
    expect(qualifyOf(XU_TRA, 'newbie_1v1')).toBe(32);
    expect(XU_TRA.drawVotes).toBe(false);
  });

  test('Jungle: Newbie Top 16 1vs1, Pro Top 8 straight into the draw, then 2vs2 rounds 2 / 2 / 3, 5 judges on one floor', () => {
    expect(rounds(JUNGLE, 'newbie_1v1')).toEqual([1]);
    expect(bracketOf(JUNGLE, 'pro_2v2')).toBeUndefined();
    expect(rounds(JUNGLE, 'mixed_2v2')).toEqual([2, 2, 3]);
    expect(qualifyOf(JUNGLE, 'newbie_1v1')).toBe(16);
    expect(qualifyOf(JUNGLE, 'pro_2v2')).toBe(8);
    expect(qualifyOf(JUNGLE, 'pro_2v2')).toBe(JUNGLE.teamDraw.teams);
    expect(JUNGLE.judgeCount).toBe(5);
    expect(isSingleFloor(JUNGLE.panels)).toBe(true);
    expect(isSingleFloor(XU_TRA.panels)).toBe(false);
    expect(JUNGLE.drawVotes).toBe(true);
  });
});

describe('gender label', () => {
  test('BBoy / BGirl at breaking (Xứ Trà), Nam / Nữ at all-style (Jungle)', () => {
    expect([genderLabel(XU_TRA, 'male'), genderLabel(XU_TRA, 'female')]).toEqual(['BBoy', 'BGirl']);
    expect([genderLabel(JUNGLE, 'male'), genderLabel(JUNGLE, 'female'), genderLabel(JUNGLE, undefined)]).toEqual(['Nam', 'Nữ', 'Nam']);
  });
});

describe('prelim categories', () => {
  test('listed in running order with their titles: Xứ Trà Pro first, Jungle Newbie first and no "Kid"', () => {
    expect(XU_TRA.categories.map((c) => [c.id, c.title])).toEqual([
      ['pro_2v2', 'Pro 2vs2'],
      ['newbie_1v1', 'Newbie 1vs1'],
    ]);
    expect(JUNGLE.categories.map((c) => [c.id, c.title])).toEqual([
      ['newbie_1v1', 'Newbie'],
      ['pro_2v2', 'Pro'],
    ]);
    expect(categoryTitle(JUNGLE, 'pro_2v2')).toBe('Pro');
    const jungleText = JSON.stringify(JUNGLE);
    expect(jungleText).not.toMatch(/kid/i);
  });
});
