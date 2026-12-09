import { BattleMatch, Dancer, Judge, Team2v2 } from '../domain/types';
import {
  DEFAULT_JUDGES,
  INITIAL_NEWBIE_DANCERS,
  INITIAL_PRO_DANCERS,
  INITIAL_PRO_TEAMS,
  buildInitialMatches,
} from '../domain/seed';
import { FORMAT } from '../services/tournamentFormat';

// Pre-Firestore builds kept the tournament in localStorage. It is read once, as the starting state an admin's
// first load migrates into Firestore; afterwards Firestore wins. Guests never see local or sample data.

const KEY = 'hiphop_xu_tra_tournament_v1';
const SUFFIXES = ['newbie', 'pro', 'locked_newbie', 'locked_pro', 'teams', 'matches', 'activeMatchId', 'judges_v2'];

function read<T>(suffix: string, parse: (raw: unknown) => T, fallback: T): T {
  try {
    const saved = localStorage.getItem(`${KEY}_${suffix}`);
    return saved ? parse(JSON.parse(saved)) : fallback;
  } catch {
    return fallback;
  }
}

/** Old saves may hold out-of-range prelim scores: keep the numeric ones, clamped (totals are recomputed per panel). */
function sanitizeDancers(raw: unknown, fallback: Dancer[]): Dancer[] {
  if (!Array.isArray(raw) || raw.length === 0) return fallback;
  return (raw as Dancer[]).map((d) => ({
    ...d,
    prelimScores: Object.fromEntries(
      Object.entries(d.prelimScores ?? {})
        .filter(([, v]) => typeof v === 'number' && !isNaN(v))
        .map(([jId, v]) => [jId, Math.min(100, Math.max(0, Math.round(v)))])
    ),
  }));
}

/** Saved names/photos laid over the default judge list. */
function mergeJudges(raw: unknown): Judge[] {
  const saved = raw as Judge[];
  return DEFAULT_JUDGES.map((dj) => {
    const match = saved.find((pj) => pj.id === dj.id);
    return match
      ? {
          ...dj,
          name: match.name || dj.name,
          judgeName: match.judgeName || dj.judgeName,
          avatar: match.avatar || dj.avatar,
          fullPhotoUrl: match.fullPhotoUrl || dj.fullPhotoUrl,
        }
      : dj;
  });
}

// The built-in demo data is Xứ Trà-shaped; another format starts empty: no dancers (an empty event must stay empty, or
// an admin's first load would push sample dancers into it), no teams (Jungle's draw starts empty) and no battles until
// its prelim is locked.
export const demoNewbieDancers = (): Dancer[] => (FORMAT.id === 'xu-tra' ? INITIAL_NEWBIE_DANCERS : []);
export const demoProDancers = (): Dancer[] => (FORMAT.id === 'xu-tra' ? INITIAL_PRO_DANCERS : []);
export const demoTeams = (): Team2v2[] => (FORMAT.id === 'xu-tra' ? INITIAL_PRO_TEAMS : []);
export const demoMatches = (): BattleMatch[] => (FORMAT.id === 'xu-tra' ? buildInitialMatches() : []);

export const legacy = {
  judges: () => read('judges_v2', mergeJudges, DEFAULT_JUDGES),
  newbieDancers: (isPublic: boolean) =>
    isPublic ? [] : read('newbie', (r) => sanitizeDancers(r, demoNewbieDancers()), demoNewbieDancers()),
  proDancers: (isPublic: boolean) =>
    isPublic ? [] : read('pro', (r) => sanitizeDancers(r, demoProDancers()), demoProDancers()),
  teams: (isPublic: boolean): Team2v2[] => (isPublic ? [] : read('teams', (r) => r as Team2v2[], demoTeams())),
  matches: (isPublic: boolean): BattleMatch[] => (isPublic ? [] : read('matches', (r) => r as BattleMatch[], demoMatches())),
  locked: (category: 'newbie' | 'pro') => localStorage.getItem(`${KEY}_locked_${category}`) === 'true',
  activeMatchId: () => localStorage.getItem(`${KEY}_activeMatchId`) || (FORMAT.id === 'xu-tra' ? 'match-pro_2v2-top16-1' : ''),
  clear: () => SUFFIXES.forEach((s) => localStorage.removeItem(`${KEY}_${s}`)),
};
