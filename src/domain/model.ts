import type { DocumentData } from 'firebase/firestore';
import { BattleMatch, BattleRound, BattleSide, CategoryType, Dancer, Judge, RoundStage, Team2v2 } from './types';

// Pure domain helpers + the mapping between React state and Firestore documents.
// Teams and matches store dancer ids only (photos live once, on the dancer doc, keeping docs under 1MB);
// battle votes live in their own `votes` collection so judges never write match documents.

// ---------- One dancer in both categories ----------
// A dancer who competes in Newbie and Pro has one record in each list, linked by the stage name (as dancer:import
// and the walk-in form already treat it). They share their details and photos: one upload serves both.

export const otherCategory = (c: CategoryType): CategoryType => (c === 'newbie_1v1' ? 'pro_2v2' : 'newbie_1v1');

/** Stage name as stored and compared: "bboy  kenz - x" -> "BBOY KENZ-X". */
export const stageNameKey = (name: string) => name.replace(/\s*-\s*/g, '-').replace(/\s+/g, ' ').trim().toUpperCase();

/** The same dancer's record in the other category's list, if they are registered there too. */
export const twinOf = (dancer: Pick<Dancer, 'name'>, otherList: Dancer[]) =>
  otherList.find((d) => stageNameKey(d.name) === stageNameKey(dancer.name));

const PHOTO_KEYS = ['avatarUrl', 'halfBodyUrl', 'avatarCrop'] as const;
export const photosOf = (d: Dancer): Pick<Dancer, (typeof PHOTO_KEYS)[number]> =>
  Object.fromEntries(PHOTO_KEYS.filter((k) => d[k] !== undefined).map((k) => [k, d[k]]));

/**
 * A record without a photo takes its twin's (e.g. the Pro entry added at the desk after the Newbie photo was taken).
 * Returns the same list when nothing changes, so it can run on every update.
 */
export function fillPhotosFromTwins(list: Dancer[], otherList: Dancer[]): Dancer[] {
  let changed = false;
  const next = list.map((d) => {
    if (d.avatarUrl) return d;
    const twin = twinOf(d, otherList);
    if (!twin?.avatarUrl) return d;
    changed = true;
    return { ...d, ...photosOf(twin) };
  });
  return changed ? next : list;
}

// ---------- Prelim panels ----------
// One floor (B empty, Jungle): every dancer is scored by the judges of A. Two floors (Xứ Trà):
// 8 judges score a category in two panels of 4. A dancer gets their panel (dancer.panel) at check-in, from the
// parity of the SBD they're given; the 4 judges of that panel score them (total /400) and the ranking is one list
// for the whole category. Who sits on A / B and which parity A takes: meta/current.prelimPanels (firestore.rules
// reads it too), editable on the admin prelim page.

export type PanelId = 'A' | 'B';
export interface PrelimPanels {
  A: string[];
  B: string[];
  /** true: panel A scores odd SBDs (N001, N003…), B the even ones. */
  aIsOdd: boolean;
}
/** Judges per dancer on a two-floor prelim (Xứ Trà). */
export const PANEL_SIZE = 4;
export const DEFAULT_PANELS: PrelimPanels = {
  A: ['gk-1', 'gk-2', 'gk-3', 'gk-4'],
  B: ['gk-5', 'gk-6', 'gk-7', 'gk-8'],
  aIsOdd: true,
};

/** One prelim floor: every dancer goes to panel A. */
export const isSingleFloor = (panels: Pick<PrelimPanels, 'B'>) => panels.B.length === 0;

/** Panel an SBD gets at check-in, by its last digit (one floor: always A); null without a number. */
export function panelOf(sbd: string | undefined, panels: PrelimPanels): PanelId | null {
  if (isSingleFloor(panels)) return sbd ? 'A' : null;
  const digit = /(\d)$/.exec(sbd ?? '')?.[1];
  if (digit === undefined) return null;
  return (Number(digit) % 2 === 1) === panels.aIsOdd ? 'A' : 'B';
}

/** The dancer's panel: the one set at check-in, else what their SBD would give (one floor: A). */
export const panelOfDancer = (d: Pick<Dancer, 'sbd' | 'panel'>, panels: PrelimPanels): PanelId | null =>
  isSingleFloor(panels) ? panelOf(d.sbd, panels) : (d.panel ?? panelOf(d.sbd, panels));

/** The judges who score this dancer. */
export const prelimJudgeIdsFor = (d: Pick<Dancer, 'sbd' | 'panel'>, panels: PrelimPanels) => {
  const panel = panelOfDancer(d, panels);
  return panel ? panels[panel] : [];
};

/** Panel a judge sits on (a judge is on at most one). */
export const panelOfJudge = (judgeId: string, panels: PrelimPanels): PanelId | null =>
  panels.A.includes(judgeId) ? 'A' : panels.B.includes(judgeId) ? 'B' : null;

// ---------- Prelim tie-break ----------
// A tie across the Top 32 cut-off: the tied dancers get one more round scored by all 8 prelim judges (0-100 each,
// max 800). It only orders the tied dancers among themselves; their prelim totals (/400) don't change.

export const allPrelimJudgeIds = (panels: PrelimPanels) => [...panels.A, ...panels.B];

/** Tie-break total once all 8 judges have scored, else undefined. */
export function tieBreakTotalOf(d: Pick<Dancer, 'tieBreak' | 'tieBreakScores'>, panels: PrelimPanels): number | undefined {
  if (!d.tieBreak) return undefined;
  const ids = allPrelimJudgeIds(panels);
  const scores = ids.map((j) => d.tieBreakScores?.[j]);
  return scores.every((s): s is number => typeof s === 'number') ? scores.reduce((a, b) => a + b, 0) : undefined;
}

/** Dancers still in the running: a withdrawn dancer keeps their score but takes no place in the ranking. */
const inRunning = (ranked: Dancer[]) => ranked.filter((d) => !d.withdrawn);

/** Dancers sharing the last qualifier's total when that tie crosses the cut-off (rank `qualify` vs `qualify + 1`). */
export function cutoffTie(all: Dancer[], qualify = 32): Dancer[] {
  const ranked = inRunning(all);
  const last = ranked[qualify - 1];
  const next = ranked[qualify];
  if (!last || !next || last.prelimScoreTotal !== next.prelimScoreTotal) return [];
  return ranked.filter((d) => d.prelimScoreTotal === last.prelimScoreTotal);
}

/**
 * The cut-off is still undecided: a tie across it that neither the tie-break nor (tie-break level too) the judges'
 * pick has separated yet.
 */
export function isCutoffUndecided(all: Dancer[], qualify = 32): boolean {
  const ranked = inRunning(all);
  const last = ranked[qualify - 1];
  const next = ranked[qualify];
  if (!last || !next || last.prelimScoreTotal !== next.prelimScoreTotal) return false;
  if (last.tieBreakTotal === undefined || next.tieBreakTotal === undefined) return true;
  return last.tieBreakTotal === next.tieBreakTotal && !(last.judgesPick && !next.judgesPick);
}

/**
 * Tie-break done and still level across the cut-off: the dancers still sharing rank 32's score and tie-break total,
 * and how many Top 32 places they share. The judges confer and pick that many; an admin enters the pick.
 */
export function cutoffStillTied(all: Dancer[], qualify = 32): { group: Dancer[]; places: number } {
  const ranked = inRunning(all);
  const last = ranked[qualify - 1];
  const next = ranked[qualify];
  if (!last || !next || last.tieBreakTotal === undefined || next.tieBreakTotal === undefined) return { group: [], places: 0 };
  if (last.prelimScoreTotal !== next.prelimScoreTotal || last.tieBreakTotal !== next.tieBreakTotal) return { group: [], places: 0 };
  const group = ranked.filter((d) => d.prelimScoreTotal === last.prelimScoreTotal && d.tieBreakTotal === last.tieBreakTotal);
  return { group, places: qualify - ranked.indexOf(group[0]) };
}

export const isPrelimComplete = (d: Dancer, panels: PrelimPanels) => {
  const ids = prelimJudgeIdsFor(d, panels);
  return ids.length > 0 && ids.every((j) => typeof d.prelimScores?.[j] === 'number');
};

export type VoteValue = 'red' | 'blue' | 'draw' | 'hidden';
export type Votes = Record<string, Record<string, VoteValue>>; // `r{round}` -> judgeId -> side ('draw': Hoà)
export interface MatchVotes {
  id: string; // matchId
  rounds: Votes;
}

// Recalculate dancer ranks and scores: the judges of each dancer's panel (4 of a two-floor prelim: max 400; the 5 of
// Jungle's one floor: max 500); one ranking for the category; the first `qualify` go through.
export function recalculateDancers(list: Dancer[], panels: PrelimPanels = DEFAULT_PANELS, qualify = 32): Dancer[] {
  const updated = list.map((d) => {
    const judgeIds = prelimJudgeIdsFor(d, panels);
    const size = judgeIds.length || panels.A.length;
    const total = judgeIds.reduce((acc, jId) => acc + (d.prelimScores?.[jId] ?? 0), 0);
    return {
      ...d,
      prelimScores: d.prelimScores ?? {},
      prelimScoreTotal: Math.min(size * 100, Math.round(total)),
      prelimScoreAvg: Math.round(total / size),
      tieBreakTotal: tieBreakTotalOf(d, panels),
    };
  });

  // Withdrawn dancers last; then total score, then (same total) the tie-break total, then the judges' pick when the
  // tie-break is level too, then SBD
  updated.sort(
    (a, b) =>
      Number(Boolean(a.withdrawn)) - Number(Boolean(b.withdrawn)) ||
      b.prelimScoreTotal - a.prelimScoreTotal ||
      (b.tieBreakTotal ?? -1) - (a.tieBreakTotal ?? -1) ||
      Number(Boolean(b.judgesPick)) - Number(Boolean(a.judgesPick)) ||
      a.sbd.localeCompare(b.sbd)
  );

  // A withdrawn dancer keeps their score but has no rank: the next one moves up into the Top N.
  return updated.map((d, idx) =>
    d.withdrawn ? { ...d, prelimRank: undefined, isQualifiedTop32: false } : { ...d, prelimRank: idx + 1, isQualifiedTop32: idx < qualify }
  );
}

const stubDancer = (id: string): Dancer => ({
  id,
  sbd: '',
  name: '',
  gender: 'male',
  category: 'newbie_1v1',
  prelimScores: {},
  prelimScoreTotal: 0,
  prelimScoreAvg: 0,
});

// ---------- Dancers: derived ranking fields are computed, not stored ----------
export function dancerToDoc(d: Dancer): DocumentData {
  const { prelimScoreTotal: _t, prelimScoreAvg: _a, prelimRank: _r, isQualifiedTop32: _q, tieBreakTotal: _tb, ...stored } = d;
  return stored;
}

// ---------- Teams ----------
export function teamToDoc({ dancer1, dancer2, ...rest }: Team2v2): DocumentData {
  return { ...rest, dancer1Id: dancer1.id, dancer2Id: dancer2.id };
}

export function teamFromDoc(id: string, data: DocumentData): Team2v2 {
  const { dancer1Id, dancer2Id, ...rest } = data;
  return { ...rest, id, dancer1: stubDancer(dancer1Id), dancer2: stubDancer(dancer2Id) } as Team2v2;
}

export const sortTeams = (teams: Team2v2[]) => [...teams].sort((a, b) => a.teamNumber - b.teamNumber);

// ---------- Matches ----------
const sideToDoc = ({ dancers, teamPhotoUrl: _photo, ...rest }: BattleSide): DocumentData => ({
  ...rest,
  dancerIds: dancers.map((d) => d.id),
});

const sideFromDoc = ({ dancerIds = [], ...rest }: DocumentData): BattleSide =>
  ({ ...rest, dancers: (dancerIds as string[]).map(stubDancer) }) as BattleSide;

const roundToDoc = ({ votes: _v, redVotesCount: _r, blueVotesCount: _b, drawVotesCount: _d, ...rest }: BattleRound): DocumentData => rest;

export function matchToDoc(m: BattleMatch): DocumentData {
  return {
    ...m,
    sideRed: sideToDoc(m.sideRed),
    sideBlue: sideToDoc(m.sideBlue),
    rounds: m.rounds.map(roundToDoc),
  };
}

export function matchFromDoc(id: string, data: DocumentData): BattleMatch {
  return {
    ...data,
    id,
    sideRed: sideFromDoc(data.sideRed),
    sideBlue: sideFromDoc(data.sideBlue),
    rounds: (data.rounds as DocumentData[]).map((r) => ({ ...r, votes: {}, redVotesCount: 0, blueVotesCount: 0 })),
  } as BattleMatch;
}

const STAGE_ORDER: RoundStage[] = ['top32', 'top16', 'top8', 'top4', 'final'];

export const sortMatches = (matches: BattleMatch[]) =>
  [...matches].sort(
    (a, b) =>
      a.category.localeCompare(b.category) ||
      STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage) ||
      a.matchNumber - b.matchNumber
  );

/** Votes doc is the source of truth for every round's votes and counts. */
export function applyVotes(m: BattleMatch, votes: Votes | undefined): BattleMatch {
  const rounds = m.rounds.map((r) => {
    const roundVotes = votes?.[`r${r.roundNumber}`] ?? {};
    const sides = Object.values(roundVotes);
    return {
      ...r,
      votes: roundVotes,
      redVotesCount: sides.filter((s) => s === 'red').length,
      blueVotesCount: sides.filter((s) => s === 'blue').length,
      drawVotesCount: sides.filter((s) => s === 'draw').length,
    };
  });
  const hasVotes = rounds.some((r) => Object.keys(r.votes).length > 0);
  return { ...m, rounds, status: m.status === 'upcoming' && hasVotes ? 'ongoing' : m.status };
}

/** Replace dancer stubs with the live dancer (photos, scores) and pull the team photo from the team. */
export function hydrateMatch(m: BattleMatch, dancersById: Map<string, Dancer>, teamsById: Map<string, Team2v2>): BattleMatch {
  const hydrateSide = (side: BattleSide): BattleSide => ({
    ...side,
    dancers: side.dancers.map((d) => dancersById.get(d.id) ?? d),
    teamPhotoUrl: teamsById.get(side.id)?.teamPhotoUrl ?? side.teamPhotoUrl,
  });
  return { ...m, sideRed: hydrateSide(m.sideRed), sideBlue: hydrateSide(m.sideBlue) };
}

export const hydrateTeam = (t: Team2v2, dancersById: Map<string, Dancer>): Team2v2 => ({
  ...t,
  dancer1: dancersById.get(t.dancer1.id) ?? t.dancer1,
  dancer2: dancersById.get(t.dancer2.id) ?? t.dancer2,
});

export const matchVotesFromDoc = (id: string, data: DocumentData): MatchVotes => ({ id, rounds: data as Votes });
export const matchVotesToDoc = (v: MatchVotes): DocumentData => v.rounds;

// ---------- Published copies for guests and the LED (KG-06) ----------
// An admin client derives these from the private collections; rules keep the private ones unreadable to guests.

/**
 * A dancer's prelim scores go public once the 4 judges of their panel have scored, or when the category is locked.
 * Real name and age of the (under-16) dancers stay private.
 */
export function toPublicDancer(d: Dancer, categoryLocked: boolean, panels: PrelimPanels = DEFAULT_PANELS): DocumentData {
  const { realName: _name, ...stored } = dancerToDoc(d);
  const complete = isPrelimComplete(d, panels);
  const tieBreakDone = tieBreakTotalOf(d, panels) !== undefined;
  return {
    ...stored,
    prelimScores: complete || categoryLocked ? d.prelimScores : {},
    ...(d.tieBreak ? { tieBreakScores: tieBreakDone || categoryLocked ? (d.tieBreakScores ?? {}) : {} } : {}),
  };
}

/** What one judge has scored and voted: lets a judge see their own ballots, never the others' (GK-09). */
export interface JudgeBallot {
  id: string; // judgeId
  prelim: Record<string, number>; // dancerId -> score
  tieBreak?: Record<string, number>; // dancerId -> tie-break score
  votes: Record<string, Record<string, 'red' | 'blue' | 'draw'>>; // matchId -> `r{round}` -> side
}

export function toJudgeBallot(judgeId: string, dancers: Dancer[], votes: Record<string, Votes>): JudgeBallot {
  const prelim: Record<string, number> = {};
  const tieBreak: Record<string, number> = {};
  for (const d of dancers) {
    const score = d.prelimScores?.[judgeId];
    if (typeof score === 'number') prelim[d.id] = score;
    const extra = d.tieBreakScores?.[judgeId];
    if (typeof extra === 'number') tieBreak[d.id] = extra;
  }
  const own: JudgeBallot['votes'] = {};
  for (const [matchId, rounds] of Object.entries(votes)) {
    for (const [key, roundVotes] of Object.entries(rounds)) {
      const side = roundVotes[judgeId];
      if (side === 'red' || side === 'blue' || side === 'draw') (own[matchId] ??= {})[key] = side;
    }
  }
  return { id: judgeId, prelim, tieBreak, votes: own };
}

/** A round's sides go public once the admin reveals or confirms it; before that only "has voted" shows. */
export function toPublicVotes(m: BattleMatch, votes: Votes): MatchVotes {
  const rounds = Object.fromEntries(
    Object.entries(votes).map(([key, roundVotes]) => {
      const round = m.rounds.find((r) => `r${r.roundNumber}` === key);
      const open = round?.isConfirmed || round?.isRevealed;
      return [key, open ? roundVotes : Object.fromEntries(Object.keys(roundVotes).map((j) => [j, 'hidden' as const]))];
    })
  );
  return { id: m.id, rounds };
}

/** Friendly id for /ket-qua/tran/{slug}, e.g. `pro-top8-02`. */
const SLUG_PREFIX: Record<BattleMatch['category'], string> = { newbie_1v1: 'newbie', pro_2v2: 'pro', mixed_2v2: 'doi' };
export const matchSlug = (m: BattleMatch) =>
  `${SLUG_PREFIX[m.category]}-${m.stage}-${String(m.matchNumber).padStart(2, '0')}`;

// ---------- Judges ----------
export const sortJudges = (judges: Judge[]) =>
  [...judges].sort((a, b) => Number(a.id.split('-')[1]) - Number(b.id.split('-')[1]));

/** Sides of a round may be shown: revealed/confirmed, and (on public pages) the published votes have arrived. */
export const isRoundOpen = (r: BattleRound) =>
  Boolean(r.isRevealed || r.isConfirmed) && !Object.values(r.votes).includes('hidden');
