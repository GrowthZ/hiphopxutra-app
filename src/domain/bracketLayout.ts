import { BattleMatch, BattleSide, BracketId, RoundStage } from './types';
import type { StageFormat } from './format';

// The knockout tree of one category, column by column, for the public bracket screen. Column 0 holds the sides of
// the first stage (Newbie Top 32, Pro Top 16), two slots per battle; each next column holds the next stage's sides,
// down to the final's two. A next-stage battle is only drawn once its whole stage is over (battle.advanceBracket),
// so until then its slots are filled from the winners of the two battles that feed it.
// A bracket that stops before a final (Jungle's 1vs1 Top 16) ends in a column of the winners who go on.

const STAGES: RoundStage[] = ['top32', 'top16', 'top8', 'top4', 'final'];
const SIZE: Record<RoundStage, number> = { top32: 32, top16: 16, top8: 8, top4: 4, final: 2 };
const DEFAULT_LABEL: Record<RoundStage, string> = { top32: 'Top 32', top16: 'Top 16', top8: 'Tứ kết', top4: 'Bán kết', final: 'Chung kết' };

export interface BracketSlot {
  side?: BattleSide; // undefined: still to be decided
  matchId?: string; // the battle this slot plays in
  score?: number; // rounds won in that battle, once it has started
  won?: boolean;
  lost?: boolean;
  forfeit?: boolean; // this side withdrew
  live?: boolean; // its battle is the one on stage
}

export interface BracketLayout {
  stages: RoundStage[]; // one per battle column; with a final, the last is the final
  columns: BracketSlot[][]; // columns[i].length = 2 × battles of stages[i]; `advance` adds the winners' column
  labels: string[]; // one per column (stage names, then the winners' column)
  champion?: BattleSide;
  /** No final: the last column holds the winners who go on (to the team draw). */
  advance?: boolean;
}

/**
 * The layout of a bracket. `format` (the bracket's stages, from the tournament format) sizes the tree even before
 * a battle exists and names the stages; without it, the stages are the ones the matches show, down to a final.
 */
export function bracketLayout(
  matches: BattleMatch[],
  category: BracketId,
  activeMatchId?: string,
  format?: { stages: StageFormat[]; advanceLabel?: string }
): BracketLayout {
  const own = matches.filter((m) => m.category === category);
  let stages: RoundStage[];
  if (format?.stages.length) stages = format.stages.map((s) => s.stage);
  else {
    const first = STAGES.findIndex((s) => own.some((m) => m.stage === s));
    if (first < 0) return { stages: [], columns: [], labels: [] };
    stages = STAGES.slice(first);
  }
  const advance = stages.at(-1) !== 'final';
  const byStage = (stage: RoundStage) =>
    own.filter((m) => m.stage === stage).sort((a, b) => a.matchNumber - b.matchNumber);
  const battlesAt = (column: number) =>
    format?.stages.length ? SIZE[stages[column]] / 2 : Math.max(1, byStage(stages[0]).length >> column);

  const slotFor = (m: BattleMatch, color: 'red' | 'blue'): BracketSlot => {
    const started = m.status !== 'upcoming' || m.roundWinsRed + m.roundWinsBlue > 0;
    const done = m.status === 'finished' && Boolean(m.winnerSide);
    return {
      side: color === 'red' ? m.sideRed : m.sideBlue,
      matchId: m.id,
      score: started && !m.forfeitSide ? (color === 'red' ? m.roundWinsRed : m.roundWinsBlue) : undefined,
      won: done && m.winnerSide === color,
      lost: done && m.winnerSide !== color,
      forfeit: m.forfeitSide === color,
      live: m.id === activeMatchId && m.status !== 'finished',
    };
  };
  const winnerSlot = (m?: BattleMatch): BracketSlot => {
    if (!m || m.status !== 'finished' || !m.winnerSide) return {};
    return { side: m.winnerSide === 'red' ? m.sideRed : m.sideBlue };
  };

  const columns = stages.map((stage, column) => {
    const battles = byStage(stage);
    const previous = column > 0 ? byStage(stages[column - 1]) : [];
    return Array.from({ length: battlesAt(column) }, (_, k) => {
      const m = battles.find((b) => b.matchNumber === k + 1);
      if (m) return [slotFor(m, 'red'), slotFor(m, 'blue')];
      const feed = (n: number) => previous.find((b) => b.matchNumber === n);
      return [winnerSlot(feed(2 * k + 1)), winnerSlot(feed(2 * k + 2))];
    }).flat();
  });
  const name = (stage: RoundStage) => format?.stages.find((s) => s.stage === stage)?.name ?? DEFAULT_LABEL[stage];
  const labels = stages.map(name);

  if (advance) {
    // One slot per battle of the last stage: its winner, once decided.
    const last = stages.length - 1;
    const battles = byStage(stages[last]);
    columns.push(Array.from({ length: battlesAt(last) }, (_, k) => winnerSlot(battles.find((b) => b.matchNumber === k + 1))));
    labels.push(format?.advanceLabel ?? 'Đi tiếp');
    return { stages, columns, labels, advance };
  }

  const final = byStage('final')[0];
  const champion = final?.status === 'finished' && final.winnerSide ? (final.winnerSide === 'red' ? final.sideRed : final.sideBlue) : undefined;
  return { stages, columns, labels, champion };
}
