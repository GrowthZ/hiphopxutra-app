import { BattleMatch, BattleRound, BattleSide, BracketId, CategoryType, Dancer, Team2v2 } from './types';
import { createInitialMatch, shuffled } from './seed';
import { TournamentFormat, XU_TRA, bracketOf } from './format';

// Battle rules as pure functions: no React, no Firebase, no sound. TournamentContext applies the returned
// match to state and fires the stage cues (sound, confetti, LED effects) from the returned outcome.

export type Side = 'red' | 'blue';
/** A round's result: a side, or (formats with draw votes) a drawn round. */
export type RoundResult = Side | 'draw';

const countOf = (r: BattleRound, side: 'red' | 'blue' | 'draw') => Object.values(r.votes).filter((v) => v === side).length;

/**
 * Who takes a round from its Red / Blue votes (Draw votes count for no one).
 * Without draw votes (Xứ Trà, 9 judges, never level when all vote): an even split goes to red.
 * With draw votes: more votes wins; level is a drawn round, and a level tie-break has no result yet (null): it cannot
 * be confirmed until a side leads.
 */
export function roundResult(red: number, blue: number, isTieBreak: boolean, drawVotes: boolean): RoundResult | null {
  if (!drawVotes) return red >= blue ? 'red' : 'blue';
  if (red !== blue) return red > blue ? 'red' : 'blue';
  return isTieBreak ? null : 'draw';
}

export const sideName = (m: BattleMatch, side: Side) => (side === 'red' ? m.sideRed.name : m.sideBlue.name);

const blankRound = (roundNumber: number, isTieBreak = false): BattleRound => ({
  roundNumber,
  votes: {},
  redVotesCount: 0,
  blueVotesCount: 0,
  winner: null,
  isConfirmed: false,
  isRevealed: false,
  ...(isTieBreak && { isTieBreak: true }),
});

/** The regulation rounds of a match (1, 2 or 4 by stage), without the tie-break. */
export const regulationRounds = (m: Pick<BattleMatch, 'rounds'>) => m.rounds.filter((r) => !r.isTieBreak);

/** Level after the regulation rounds: add one tie-break round after them (once). */
const withTieBreak = (rounds: BattleRound[]) =>
  rounds.some((r) => r.isTieBreak) ? rounds : [...rounds, blankRound(rounds.length + 1, true)];

export interface RoundOutcome {
  match: BattleMatch;
  roundWinner: RoundResult;
  matchWinner: Side | null;
}

/**
 * Confirm one round from its counted votes. The match goes on through every regulation round (no early finish);
 * after the last one, more round wins decide it (a drawn round counts for no one), a level score adds the tie-break,
 * which decides it. Null when the round can't be confirmed: unknown, or a level tie-break (formats with draw votes).
 */
export function confirmRound(m: BattleMatch, roundNumber: number, now: number, drawVotes = false): RoundOutcome | null {
  const target = m.rounds.find((r) => r.roundNumber === roundNumber);
  if (!target) return null;

  const winner = roundResult(target.redVotesCount, target.blueVotesCount, Boolean(target.isTieBreak), drawVotes);
  if (!winner) return null;
  const winsRed = m.roundWinsRed + (winner === 'red' ? 1 : 0);
  const winsBlue = m.roundWinsBlue + (winner === 'blue' ? 1 : 0);
  let rounds = m.rounds.map((r) =>
    r.roundNumber === roundNumber ? { ...r, winner, isConfirmed: true, isRevealed: true } : r
  );

  let matchWinner: Side | null = null;
  let status = m.status;
  let totalRoundsRequired = m.totalRoundsRequired;
  let currentRound = roundNumber;

  const nextRegulation = rounds.find((r) => !r.isTieBreak && !r.isConfirmed);
  if (target.isTieBreak && winner !== 'draw') {
    matchWinner = winner;
    status = 'finished';
  } else if (nextRegulation) {
    status = 'ongoing';
    currentRound = nextRegulation.roundNumber;
  } else if (winsRed === winsBlue) {
    rounds = withTieBreak(rounds);
    status = 'ongoing';
    totalRoundsRequired = rounds.length;
    currentRound = rounds.length;
  } else {
    matchWinner = winsRed > winsBlue ? 'red' : 'blue';
    status = 'finished';
  }

  return {
    roundWinner: winner,
    matchWinner,
    match: {
      ...m,
      rounds,
      totalRoundsRequired,
      roundWinsRed: winsRed,
      roundWinsBlue: winsBlue,
      winnerSide: matchWinner,
      status,
      currentRound,
      victoryTriggerTimestamp: matchWinner ? now : m.victoryTriggerTimestamp,
    },
  };
}

export interface RevealOutcome {
  match: BattleMatch;
  matchWinner: Side | null;
  tieBreak: boolean;
}

/**
 * Reveal every round at once, recounting votes; a level score opens the tie-break. A tie-break still level (formats
 * with draw votes, a judge missing) stays unconfirmed and the match goes on.
 */
export function revealAllRounds(m: BattleMatch, now: number, drawVotes = false): RevealOutcome {
  let winsRed = 0;
  let winsBlue = 0;
  const counted = m.rounds.map((r) => {
    const red = countOf(r, 'red');
    const blue = countOf(r, 'blue');
    const winner = roundResult(red, blue, Boolean(r.isTieBreak), drawVotes);
    const counts = { ...r, redVotesCount: red, blueVotesCount: blue, ...(drawVotes && { drawVotesCount: countOf(r, 'draw') }) };
    if (!winner) return counts; // a level tie-break: not confirmed yet
    if (winner === 'red') winsRed++;
    else if (winner === 'blue') winsBlue++;
    return { ...counts, winner, isConfirmed: true, isRevealed: true };
  });

  const tieBreak = winsRed === winsBlue;
  const matchWinner: Side | null = tieBreak ? null : winsRed > winsBlue ? 'red' : 'blue';
  const rounds = tieBreak ? withTieBreak(counted) : counted;
  return {
    tieBreak,
    matchWinner,
    match: {
      ...m,
      rounds,
      roundWinsRed: winsRed,
      roundWinsBlue: winsBlue,
      totalRoundsRequired: tieBreak ? rounds.length : m.totalRoundsRequired,
      currentRound: tieBreak ? rounds.length : m.currentRound,
      winnerSide: matchWinner,
      status: tieBreak ? 'ongoing' : 'finished',
      victoryTriggerTimestamp: matchWinner ? now : m.victoryTriggerTimestamp,
    },
  };
}

/** Finish the match for `side` (operator override) and stamp the victory animation. */
export const declareWinner = (m: BattleMatch, side: Side, now: number): BattleMatch => ({
  ...m,
  winnerSide: side,
  status: 'finished',
  victoryTriggerTimestamp: now,
});

/** Side to celebrate when replaying the victory animation: the winner, else whoever leads. */
export const leadingSide = (m: BattleMatch): Side =>
  m.winnerSide || (m.roundWinsRed >= m.roundWinsBlue ? 'red' : 'blue');

export const advanceRound = (m: BattleMatch): BattleMatch =>
  m.currentRound < m.totalRoundsRequired ? { ...m, currentRound: m.currentRound + 1 } : m;

/** Operator-added extra round. */
export function addTieBreakRound(m: BattleMatch): BattleMatch {
  const next = m.rounds.length + 1;
  return {
    ...m,
    rounds: [...m.rounds, blankRound(next, true)],
    totalRoundsRequired: Math.max(m.totalRoundsRequired, next),
    currentRound: next,
    status: 'ongoing',
    winnerSide: null,
  };
}

/** Back to regulation rounds with no votes. */
export function resetMatch(m: BattleMatch): BattleMatch {
  const rounds = m.rounds
    .filter((r) => !r.isTieBreak)
    .map((r) => ({ ...r, votes: {}, redVotesCount: 0, blueVotesCount: 0, winner: null, isConfirmed: false, isRevealed: false }));
  return {
    ...m,
    currentRound: 1,
    roundWinsRed: 0,
    roundWinsBlue: 0,
    totalRoundsRequired: rounds.length,
    rounds,
    winnerSide: null,
    status: 'upcoming',
    forfeitSide: undefined,
  };
}

// ---------- Bracket progression ----------

/** No vote and no announced round yet: its sides can still change. */
const notStarted = (m: BattleMatch) =>
  m.status !== 'finished' && m.rounds.every((r) => !r.isConfirmed && Object.values(r.votes ?? {}).every((v) => !v));

const winnerOf = (m: BattleMatch): BattleSide => (m.winnerSide === 'blue' ? m.sideBlue : m.sideRed);

/** A 2vs2 battle (either side has two dancers). */
export const isTeamMatch = (m: Pick<BattleMatch, 'sideRed' | 'sideBlue'>) =>
  m.sideRed.dancers.length > 1 || m.sideBlue.dancers.length > 1;

const stageMatches = (matches: BattleMatch[], bracket: BracketId, stage: string) =>
  matches.filter((m) => m.category === bracket && m.stage === stage).sort((a, b) => a.matchNumber - b.matchNumber);

/**
 * Winners move on: once every battle of a stage has a winner, the bracket's next stage is drawn, winner of match 1 vs
 * winner of match 2 (red / blue), 3 vs 4, ... up to the final. A next-stage battle not started yet follows a changed
 * result; one already under way is left alone. Returns the same array when nothing changes.
 */
export function advanceBracket(matches: BattleMatch[], format: TournamentFormat = XU_TRA): BattleMatch[] {
  let out = matches;
  for (const bracket of format.brackets) {
    bracket.stages.forEach(({ stage }, i) => {
      const next = bracket.stages[i + 1]?.stage;
      if (!next) return;
      const round = stageMatches(out, bracket.id, stage);
      if (round.length < 2 || round.some((m) => m.status !== 'finished' || !m.winnerSide)) return;
      for (let k = 0; k < Math.floor(round.length / 2); k++) {
        const [red, blue] = [winnerOf(round[2 * k]), winnerOf(round[2 * k + 1])];
        const drawn = settleBye({ ...createInitialMatch(bracket.id, next, k + 1, red, blue, format), status: 'upcoming' as const });
        const existing = out.find((m) => m.id === drawn.id);
        if (!existing) out = [...out, drawn];
        else if (
          (notStarted(existing) || isByeMatch(existing)) &&
          (existing.sideRed.id !== red.id || existing.sideBlue.id !== blue.id)
        ) {
          // A battle with a bye was settled without votes: it is drawn again from scratch.
          const redrawn = (m: BattleMatch) =>
            isByeMatch(m) || isByeMatch(drawn) ? drawn : { ...m, sideRed: red, sideBlue: blue };
          out = out.map((m) => (m.id === drawn.id ? redrawn(m) : m));
        }
      }
    });
  }
  return out;
}

// ---------- Bracket seeding ----------

export const dancerSide = (d: Dancer): BattleSide => ({ id: d.id, name: d.name, dancers: [d], sbdText: `SBD ${d.sbd}` });

/**
 * A category's knockout from its prelim ranking: the first stage of its bracket, seed 1 vs N, 2 vs N-1, ... with N
 * the dancers given (the qualifiers, ranked).
 */
export function seedFromPrelim(format: TournamentFormat, category: CategoryType, ranked: Dancer[]): BattleMatch[] {
  const first = bracketOf(format, category)?.stages[0];
  if (!first) return [];
  const n = ranked.length;
  return Array.from({ length: Math.floor(n / 2) }, (_, m) =>
    createInitialMatch(category, first.stage, m + 1, dancerSide(ranked[m]), dancerSide(ranked[n - 1 - m]), format)
  );
}

/** A category's first stage from pairs chosen by hand or drawn at random: pair k is match k (red, blue). */
export function seedPairs(format: TournamentFormat, category: CategoryType, pairs: [Dancer, Dancer][]): BattleMatch[] {
  const first = bracketOf(format, category)?.stages[0];
  if (!first) return [];
  return pairs.map(([red, blue], m) => createInitialMatch(category, first.stage, m + 1, dancerSide(red), dancerSide(blue), format));
}

/** Pairs in ranking order (1 vs N, 2 vs N-1, ...), as seedFromPrelim plays them. */
export const rankedPairs = <T,>(ranked: T[]): [T, T][] =>
  Array.from({ length: Math.floor(ranked.length / 2) }, (_, m) => [ranked[m], ranked[ranked.length - 1 - m]]);

/** Random pairs: the list shuffled, then 1st vs 2nd, 3rd vs 4th, ... */
export const randomPairs = <T,>(list: T[], rnd: () => number = Math.random): [T, T][] => {
  const s = shuffled(list, rnd);
  return Array.from({ length: Math.floor(s.length / 2) }, (_, m) => [s[2 * m], s[2 * m + 1]]);
};

/**
 * The first stage of a bracket can still be re-paired: it exists and none of its battles has a vote, an announced
 * round or a result.
 */
export function firstStageOpen(format: TournamentFormat, matches: BattleMatch[], bracket: BracketId): boolean {
  const first = bracketOf(format, bracket)?.stages[0];
  const round = first ? stageMatches(matches, bracket, first.stage) : [];
  return round.length > 0 && round.every(notStarted);
}

/** Newbie Top 32 (Xứ Trà): seed 1 vs 32, 2 vs 31, ... (16 matches). */
export const seedNewbieTop32 = (top32: Dancer[]): BattleMatch[] => seedFromPrelim(XU_TRA, 'newbie_1v1', top32.slice(0, 32));

export const teamSide = (t: Team2v2): BattleSide => ({
  id: t.id,
  name: t.name,
  dancers: [t.dancer1, t.dancer2],
  sbdText: `SBD ${t.dancer1.sbd} / ${t.dancer2.sbd}`,
});

// ---------- Byes (Chợ Thái) ----------
// Fewer teams than bracket slots: an empty slot is a bye, and the team drawn against it goes through without a
// battle (a finished battle the bye "forfeits"), so the bracket and its progression stay the usual power of two.

export const BYE_ID = 'bye';
export const byeSide = (): BattleSide => ({ id: BYE_ID, name: 'BYE', dancers: [], sbdText: '' });
export const isBye = (side: Pick<BattleSide, 'id'> | undefined) => side?.id === BYE_ID;
/** A battle against a bye. */
export const isByeMatch = (m: Pick<BattleMatch, 'sideRed' | 'sideBlue'>) => isBye(m.sideRed) || isBye(m.sideBlue);

const settleBye = (m: BattleMatch): BattleMatch =>
  isBye(m.sideBlue)
    ? { ...m, status: 'finished', winnerSide: 'red', forfeitSide: 'blue' }
    : isBye(m.sideRed)
      ? { ...m, status: 'finished', winnerSide: 'blue', forfeitSide: 'red' }
      : m;

const teamOrBye = (t: Team2v2 | undefined) => (t ? teamSide(t) : byeSide());

/**
 * The team bracket's first stage from the drawn teams, paired in order: 1 vs 2, 3 vs 4, ... A missing team (an
 * empty slot of the draw) is a bye: its opponent goes through at once (two byes: a bye goes on, and the team it
 * meets next goes through).
 */
export function seedTeamBracket(format: TournamentFormat, teams: (Team2v2 | undefined)[]): BattleMatch[] {
  const { bracket } = format.teamDraw;
  const first = bracketOf(format, bracket)?.stages[0];
  if (!first) return [];
  return Array.from({ length: Math.floor(teams.length / 2) }, (_, m) =>
    settleBye(createInitialMatch(bracket, first.stage, m + 1, teamOrBye(teams[m * 2]), teamOrBye(teams[m * 2 + 1]), format))
  );
}

/**
 * The team bracket from a prelim ranking of teams (Chợ Thái pair prelim): seed 1 vs N, 2 vs N-1, ... over the
 * bracket's `slots` teams; with fewer teams the top seeds get the byes.
 */
export function seedRankedTeams(format: TournamentFormat, ranked: Team2v2[], slots: number): BattleMatch[] {
  return seedTeamBracket(
    format,
    rankedPairs(Array.from({ length: slots }, (_, i) => ranked[i])).flat()
  );
}

/** Where to put each team so every battle has at least one: first the red corners (teams 1, 3, 5…), then blue. */
export const byeSpreadOrder = (slots: number): number[] => [
  ...Array.from({ length: Math.ceil(slots / 2) }, (_, i) => 2 * i),
  ...Array.from({ length: Math.floor(slots / 2) }, (_, i) => 2 * i + 1),
];

/** Pro Top 16 (Xứ Trà): drawn teams paired in order, 1 vs 2, 3 vs 4, ... (8 matches). */
export const seedProTop16 = (teams: Team2v2[]): BattleMatch[] => seedTeamBracket(XU_TRA, teams.slice(0, 16));

/**
 * Mixed team draw (Jungle): per category, the winners of the last stage of its bracket in match order, or for a
 * category that goes straight into the draw (`direct`, Jungle Pro) its locked prelim qualifiers (`qualifiers`, in
 * rank order). null until every one of those battles has a winner and every direct category is locked.
 */
export function mixedDrawPools(
  format: TournamentFormat,
  matches: BattleMatch[],
  qualifiers: Partial<Record<CategoryType, Dancer[]>> = {}
): Record<CategoryType, Dancer[]> | null {
  const pools = {} as Record<CategoryType, Dancer[]>;
  for (const c of format.categories) {
    if (c.direct) {
      const top = qualifiers[c.id]?.slice(0, c.qualify) ?? [];
      if (top.length < c.qualify) return null;
      pools[c.id] = top;
      continue;
    }
    const bracket = bracketOf(format, c.id);
    const last = bracket?.stages.at(-1);
    if (!bracket || bracket.source !== 'prelim' || !last) return null;
    const round = stageMatches(matches, c.id, last.stage);
    if (!round.length || round.some((m) => m.status !== 'finished' || !m.winnerSide)) return null;
    pools[c.id] = round.flatMap((m) => winnerOf(m).dancers);
  }
  return pools;
}

// ---------- Incidents ----------

/** One side withdraws (bỏ cuộc): the other goes through without a battle; votes so far no longer count. */
export const forfeitMatch = (m: BattleMatch, side: Side): BattleMatch => ({
  ...resetMatch(m),
  status: 'finished',
  winnerSide: side === 'red' ? 'blue' : 'red',
  forfeitSide: side,
});

/** Another team / dancer takes one corner (a swap after the draw, a replacement). */
export const replaceSide = (m: BattleMatch, color: Side, side: BattleSide): BattleMatch =>
  color === 'red' ? { ...m, sideRed: side } : { ...m, sideBlue: side };
