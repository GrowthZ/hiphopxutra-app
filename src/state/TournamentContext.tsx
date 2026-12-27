import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { User } from 'firebase/auth';
import { onSnapshot } from 'firebase/firestore';
import {
  CategoryType,
  BracketId,
  ActiveViewType,
  Dancer,
  Judge,
  Team2v2,
  BattleMatch,
  BattleSide,
  GoogleSheetConfig,
  StorageConfig,
} from '../domain/types';
import { effectivePanels, ENTRY_ORDER, FORMAT, PAIR_DRAW, PRELIM_ORDER } from '../services/tournamentFormat';
import { bracketOf, PAIR_ENTRIES, qualifyOf } from '../domain/format';
import { pairEntries, teamsOfEntries, withTeamPhoto } from '../domain/pairDraw';
import { DEFAULT_JUDGES, generateRandomTeams } from '../domain/seed';
import {
  MatchVotes,
  Votes,
  recalculateDancers,
  PrelimPanels,
  dancerToDoc,
  teamToDoc,
  teamFromDoc,
  sortTeams,
  matchToDoc,
  matchFromDoc,
  sortMatches,
  applyVotes,
  hydrateMatch,
  hydrateTeam,
  matchVotesFromDoc,
  matchVotesToDoc,
  toPublicDancer,
  toPublicVotes,
  toJudgeBallot,
  JudgeBallot,
  sortJudges,
  cutoffTie,
  isCutoffUndecided,
  isPrelimComplete,
  prelimJudgeIdsFor,
  fillPhotosFromTwins,
  otherCategory,
  photosOf,
  twinOf,
} from '../domain/model';
import * as battle from '../domain/battle';
import { IS_PUBLIC_SOURCE } from '../app/routes';
import { getSavedStorageConfig, saveStorageConfig } from '../services/storageService';
import { clearVotes, eventDoc, registerWalkIn, StaffRole, writeBattleVote, writeDancerFields, writePrelimScore, writeTieBreakScore } from '../services/firestore';
import { soundFX } from '../services/soundEffects';
import * as cues from '../services/stageCues';
import { useSyncedCollection } from './useSyncedCollection';
import { useNavigation } from './useNavigation';
import { useAuthSession } from './useAuthSession';
import { useGoogleSheets } from './useGoogleSheets';
import { usePublisherHeartbeat } from './usePublisher';
import { revealMs } from '../domain/reveal';
import { demoMatches, demoNewbieDancers, demoProDancers, demoTeams, legacy } from './legacyStorage';

export type DancerMediaUpdate = Partial<Pick<Dancer, 'avatarUrl' | 'halfBodyUrl' | 'avatarCrop' | 'gender'>>;
export interface DancerInfoUpdate {
  name: string;
  realName: string;
  crew: string;
  gender: Dancer['gender'];
}
type Side = 'red' | 'blue';
/** incomplete: scores still missing · tie-opened: tie-break just opened · tie-pending: tie-break still being scored (or tied again) */
export type PublishPrelimResult = 'incomplete' | 'locked' | 'tie-opened' | 'tie-pending';

interface TournamentContextType {
  // Judges
  judges: Judge[];
  /** The 8 prelim judges: panel A, then panel B. */
  prelimJudges: Judge[];
  /** Prelim panels: who scores the odd / even SBDs (meta/current). */
  prelimPanels: PrelimPanels;
  setPrelimPanels: (panels: PrelimPanels) => void;
  selectedJudgeId: string;
  setSelectedJudgeId: (id: string) => void;
  activeJudge: Judge;
  updateJudgePhotos: (
    judgeId: string,
    photos: { avatar?: string; fullPhotoUrl?: string; name?: string; judgeName?: string }
  ) => void;
  isJudgeConfigModalOpen: boolean;
  setIsJudgeConfigModalOpen: (open: boolean) => void;

  // Dancers & Prelims
  activeCategory: CategoryType;
  setActiveCategory: (cat: CategoryType) => void;
  /** Knockout bracket shown by the bracket screens (a category, or Jungle's 2vs2 bracket); picking a category's
   *  bracket also makes it the active category. */
  activeBracket: BracketId;
  setActiveBracket: (id: BracketId) => void;
  newbieDancers: Dancer[];
  proDancers: Dancer[];
  updatePrelimScore: (category: CategoryType, dancerId: string, judgeId: string, score: number) => Promise<boolean>;
  /** Tie-break score (any of the 8 prelim judges) for a dancer tied across the Top 32 cut-off. */
  updateTieBreakScore: (category: CategoryType, dancerId: string, judgeId: string, score: number) => Promise<boolean>;
  /** Admin: put these tied dancers into a tie-break scored by all 8 prelim judges. */
  openTieBreak: (category: CategoryType, dancerIds: string[]) => void;
  isNewbieTop32Locked: boolean;
  isProTop32Locked: boolean;
  lockTop32: (category: CategoryType) => void;
  publishPrelim: (category: CategoryType) => PublishPrelimResult;
  setJudgesPick: (category: CategoryType, groupIds: string[], pickedIds: string[]) => void;
  /** Bỏ cuộc: keeps the prelim score, leaves the ranking and the Top 32 (the next dancer moves up). */
  setWithdrawn: (category: CategoryType, dancerId: string, withdrawn: boolean) => void;

  // Teams (Pro 2vs2)
  proTeams: Team2v2[];
  shuffleProTeams: () => void;
  /** The live draw, entered by hand: team N = pairs[N-1] (dancer ids); Top 16 is team 1 vs 2, 3 vs 4, ...
   *  Chợ Thái: null leaves that team empty (a bye). */
  saveProLineup: (pairs: ([string, string] | null)[]) => void;
  /** Re-pairs the first knockout stage of a category (manual or random); false when refused. */
  pairFirstStage: (category: CategoryType, pairs: [string, string][]) => boolean;
  /** Incidents: another team / dancer takes a corner, or a side withdraws (the other goes through). */
  replaceMatchSide: (matchId: string, color: Side, candidateId: string) => void;
  forfeitMatch: (matchId: string, side: Side) => void;

  // Battles & Bracket
  matches: BattleMatch[];
  activeMatchId: string;
  setActiveMatchId: (id: string) => void;
  activeMatch: BattleMatch | undefined;
  /** 'draw': Hoà (formats with draw votes). */
  submitJudgeVote: (matchId: string, roundNumber: number, judgeId: string, side: Side | 'draw') => Promise<boolean>;
  /** `winnerDelay` (s): the LED lights the result up that long after the last pill has turned; cues wait for it. */
  confirmRoundResult: (matchId: string, roundNumber: number, winnerDelay?: number) => void;
  revealAllRounds: (matchId: string, winnerDelay?: number) => void;
  declareMatchWinner: (matchId: string, side: Side) => void;
  triggerVictoryAnimation: (matchId: string) => void;
  triggerTeamEntrance: (matchId: string) => void;
  resetMatch: (matchId: string) => void;
  advanceToNextRound: (matchId: string) => void;
  addTieBreakRound: (matchId: string) => void;

  // Photos & placeholders
  storageConfig: StorageConfig;
  setStorageConfig: (config: StorageConfig) => void;
  updateDancerMedia: (category: CategoryType, dancerId: string, photos: DancerMediaUpdate) => void;
  updateDancerGender: (category: CategoryType, dancerId: string, gender: 'male' | 'female') => void;
  updateDancerInfo: (category: CategoryType, dancerId: string, info: DancerInfoUpdate) => void;
  /** Registers the dancer in the other category too (same details and photo); returns the new id. */
  addOtherCategory: (category: CategoryType, dancerId: string) => Promise<string>;
  updateTeamPhoto: (teamId: string, teamPhotoUrl: string) => void;
  isStorageModalOpen: boolean;
  setIsStorageModalOpen: (open: boolean) => void;

  // Google Sheets
  googleUser: User | null;
  sheetConfig: GoogleSheetConfig;
  handleGoogleLogin: () => Promise<void>;
  handleGoogleLogout: () => Promise<void>;
  createNewGoogleSheet: (title?: string) => Promise<{ success: boolean; message: string; url?: string; spreadsheetId?: string }>;
  syncWithGoogleSheet: () => Promise<{ success: boolean; message: string }>;
  setSheetId: (id: string) => void;

  // Navigation (each view has its own URL, see app/routes.ts)
  activeView: ActiveViewType;
  setActiveView: (view: ActiveViewType) => void;
  /** Current URL path (for views with a parameter, e.g. /ket-qua/tran/{slug}). */
  pathname: string;
  navigate: (path: string) => void;

  // Auth & Firestore sync
  authUser: User | null;
  authReady: boolean;
  isAdmin: boolean;
  /** 'checkin' = check-in desk staff: sees dancers, checks them in, registers walk-ins; nothing else. */
  staffRole: StaffRole | null;
  syncError: string | null;
  /** Judge id when this device is signed in with a judge account, else null. */
  judgeAccountId: string | null;
  /** MC id ('mc-1' / 'mc-2') when this device is signed in with an MC account, else null. */
  mcAccountId: string | null;
  judgeNotice: string | null;
  judgeSignOut: () => Promise<void>;

  resetAllData: () => void;
}

const TournamentContext = createContext<TournamentContextType | null>(null);

export const TournamentProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigation = useNavigation();
  const [actionError, setActionError] = useState<string | null>(null);
  const auth = useAuthSession(navigation.activeView, setActionError);
  const { isAdmin, staffRole, judgeAccountId } = auth;

  // ---------- Local UI state ----------
  const [selectedJudgeId, setSelectedJudgeId] = useState('gk-1');
  // Start on the category whose prelim runs first: Pro at Xứ Trà, Newbie at Jungle.
  // No prelim (Chợ Thái): the dancers' list and the team bracket.
  const [activeCategory, setActiveCategoryState] = useState<CategoryType>(PRELIM_ORDER[0] ?? ENTRY_ORDER[0]);
  const [activeBracket, setActiveBracketState] = useState<BracketId>(
    PRELIM_ORDER[0] && bracketOf(FORMAT, PRELIM_ORDER[0]) ? PRELIM_ORDER[0] : FORMAT.teamDraw.bracket
  );
  const setActiveCategory = useCallback((c: CategoryType) => {
    setActiveCategoryState(c);
    // A category with no bracket of its own (Jungle Pro, Chợ Thái) shows the team bracket.
    setActiveBracketState(bracketOf(FORMAT, c) ? c : FORMAT.teamDraw.bracket);
  }, []);
  const setActiveBracket = useCallback((id: BracketId) => {
    setActiveBracketState(id);
    if (id !== 'mixed_2v2') setActiveCategoryState(id);
  }, []);
  const [isStorageModalOpen, setIsStorageModalOpen] = useState(false);
  const [isJudgeConfigModalOpen, setIsJudgeConfigModalOpen] = useState(false);
  const [storageConfig, setStorageConfigState] = useState<StorageConfig>(getSavedStorageConfig);
  const setStorageConfig = (cfg: StorageConfig) => {
    setStorageConfigState(cfg);
    saveStorageConfig(cfg);
  };

  useEffect(() => {
    if (judgeAccountId) setSelectedJudgeId(judgeAccountId);
  }, [judgeAccountId]);

  // ---------- Tournament data (Firestore-backed, see the sync section) ----------
  const [judgesBase, setJudges] = useState<Judge[]>(legacy.judges);
  // The format's judges only (gk-1 .. gk-N): a project seeded with more keeps the extra docs out of every screen.
  const judges = useMemo(() => judgesBase.filter((j) => Number(j.id.split('-')[1]) <= FORMAT.judgeCount), [judgesBase]);
  const [newbieBase, setNewbieDancers] = useState<Dancer[]>(() => legacy.newbieDancers(IS_PUBLIC_SOURCE));
  const [proBase, setProDancers] = useState<Dancer[]>(() => legacy.proDancers(IS_PUBLIC_SOURCE));
  const [isNewbieTop32Locked, setIsNewbieTop32Locked] = useState(() => legacy.locked('newbie'));
  const [isProTop32Locked, setIsProTop32Locked] = useState(() => legacy.locked('pro'));
  const [teamsBase, setProTeams] = useState<Team2v2[]>(() => legacy.teams(IS_PUBLIC_SOURCE));
  const [matchesBase, setMatchesBase] = useState<BattleMatch[]>(() => legacy.matches(IS_PUBLIC_SOURCE));
  const [activeMatchId, setActiveMatchId] = useState(legacy.activeMatchId);
  const [prelimPanels, setPrelimPanels] = useState<PrelimPanels>(FORMAT.panels);

  const [votes, setVotes] = useState<Record<string, Votes>>({});
  const votesRef = useRef(votes);
  useEffect(() => {
    votesRef.current = votes;
  }, [votes]);

  // Updaters see matches with the latest judge votes applied (votes live in their own collection).
  const setMatches = useCallback((next: BattleMatch[] | ((prev: BattleMatch[]) => BattleMatch[])) => {
    setMatchesBase((prev) =>
      typeof next === 'function' ? next(prev.map((m) => applyVotes(m, votesRef.current[m.id]))) : next
    );
  }, []);

  /** Applies a pure battle transition to one match; a stage that is now complete draws the next one. */
  const updateMatch = (matchId: string, update: (m: BattleMatch) => BattleMatch) =>
    setMatches((prev) => battle.advanceBracket(prev.map((m) => (m.id === matchId ? update(m) : m)), FORMAT));

  /** The match as the next updater will see it, for deciding which cues to play. */
  const currentMatch = (matchId: string) => {
    const m = matchesBase.find((x) => x.id === matchId);
    return m && applyVotes(m, votesRef.current[matchId]);
  };

  // ---------- Who reads what ----------
  // Admins read the raw data. Guests, the LED and judges read the published copies; a judge also gets their
  // own ballot (judgeBallots/{judgeId}) laid over it, so they see their own scores/votes but never others' (GK-09).
  const judgeMode = !IS_PUBLIC_SOURCE && !isAdmin && Boolean(judgeAccountId);
  const readsPublic = IS_PUBLIC_SOURCE || judgeMode;
  const [ownBallot, setOwnBallot] = useState<JudgeBallot | null>(null);

  useEffect(() => {
    if (!judgeMode || !judgeAccountId) return setOwnBallot(null);
    return onSnapshot(eventDoc('judgeBallots', judgeAccountId), (snap) =>
      setOwnBallot(snap.exists() ? ({ prelim: {}, votes: {}, ...snap.data(), id: snap.id } as JudgeBallot) : null)
    );
  }, [judgeMode, judgeAccountId]);

  const withOwnScores = useCallback(
    (list: Dancer[]) =>
      !ownBallot
        ? list
        : list.map((d) =>
            d.id in ownBallot.prelim || d.id in (ownBallot.tieBreak ?? {})
              ? {
                  ...d,
                  prelimScores:
                    d.id in ownBallot.prelim ? { ...d.prelimScores, [ownBallot.id]: ownBallot.prelim[d.id] } : d.prelimScores,
                  tieBreakScores:
                    d.id in (ownBallot.tieBreak ?? {})
                      ? { ...d.tieBreakScores, [ownBallot.id]: ownBallot.tieBreak![d.id] }
                      : d.tieBreakScores,
                }
              : d
          ),
    [ownBallot]
  );
  const visibleVotes = useMemo(() => {
    if (!ownBallot) return votes;
    const merged: Record<string, Votes> = { ...votes };
    for (const [matchId, rounds] of Object.entries(ownBallot.votes)) {
      merged[matchId] = { ...merged[matchId] };
      for (const [key, side] of Object.entries(rounds)) {
        merged[matchId][key] = { ...merged[matchId][key], [ownBallot.id]: side };
      }
    }
    return merged;
  }, [votes, ownBallot]);

  /** Judge device: show a just-sent score/vote at once; the published ballot confirms it shortly after. */
  const recordOwnBallot = (update: (b: JudgeBallot) => JudgeBallot) => {
    if (judgeMode && judgeAccountId) {
      setOwnBallot((prev) => update(prev ?? { id: judgeAccountId, prelim: {}, votes: {} }));
    }
  };

  // ---------- Derived views exposed to components ----------
  const newbieDancers = useMemo(
    () => recalculateDancers(withOwnScores(newbieBase), prelimPanels, qualifyOf(FORMAT, 'newbie_1v1')),
    [newbieBase, withOwnScores, prelimPanels]
  );
  const proDancers = useMemo(() => {
    const list = recalculateDancers(withOwnScores(proBase), prelimPanels, qualifyOf(FORMAT, 'pro_2v2'));
    if (!PAIR_DRAW) return list;
    // Chợ Thái pair prelim entries show their team's photo
    const dancers = new Map(newbieBase.map((d) => [d.id, d]));
    const teams = teamsBase.map((t) => hydrateTeam(t, dancers));
    return list.map((e) => withTeamPhoto(e, teams));
  }, [proBase, withOwnScores, prelimPanels, newbieBase, teamsBase]);
  const dancersById = useMemo(
    () => new Map([...newbieDancers, ...proDancers].map((d) => [d.id, d])),
    [newbieDancers, proDancers]
  );
  const proTeams = useMemo(() => teamsBase.map((t) => hydrateTeam(t, dancersById)), [teamsBase, dancersById]);
  const matches = useMemo(() => {
    const teamsById = new Map(proTeams.map((t) => [t.id, t]));
    return matchesBase.map((m) => hydrateMatch(applyVotes(m, visibleVotes[m.id]), dancersById, teamsById));
  }, [matchesBase, visibleVotes, dancersById, proTeams]);
  const activeJudge = useMemo(() => judges.find((j) => j.id === selectedJudgeId) || judges[0], [judges, selectedJudgeId]);
  const activeMatch = useMemo(() => matches.find((m) => m.id === activeMatchId), [matches, activeMatchId]);

  // ---------- Firestore sync (events/{EVENT_ID}/...) ----------
  // Public pages (/ket-qua/*, /led and its admin preview iframe) only read the published copies, never write.
  const canWrite = isAdmin && !IS_PUBLIC_SOURCE;
  const meta = useMemo(
    () => [{ id: 'current', activeMatchId, isNewbieTop32Locked, isProTop32Locked, prelimPanels }],
    [activeMatchId, isNewbieTop32Locked, isProTop32Locked, prelimPanels]
  );
  const privateOnly = { enabled: canWrite }; // raw scores and votes: admins only
  // Check-in and "Cập nhật thí sinh" staff read the dancer lists, but never write through the sync.
  const editorMode = staffRole === 'editor' && !IS_PUBLIC_SOURCE;
  // Both write a dancer's photos straight to its document (check-in staff: photos only, see firestore.rules).
  const photoWriter = editorMode || (staffRole === 'checkin' && !IS_PUBLIC_SOURCE);
  const dancerRead = { enabled: canWrite || ((staffRole === 'checkin' || editorMode) && !IS_PUBLIC_SOURCE) };
  const syncStates = [
    useSyncedCollection('newbieDancers', newbieBase, setNewbieDancers, { canWrite, toDoc: dancerToDoc, ...dancerRead }),
    useSyncedCollection('proDancers', proBase, setProDancers, { canWrite, toDoc: dancerToDoc, ...dancerRead }),
    useSyncedCollection('teams', teamsBase, (list: Team2v2[]) => setProTeams(sortTeams(list)), {
      canWrite,
      toDoc: teamToDoc,
      fromDoc: teamFromDoc,
    }),
    useSyncedCollection('matches', matchesBase, (list: BattleMatch[]) => setMatchesBase(sortMatches(list)), {
      canWrite,
      toDoc: matchToDoc,
      fromDoc: matchFromDoc,
    }),
    useSyncedCollection('judges', judgesBase, (list: Judge[]) => setJudges(sortJudges(list)), { canWrite }),
    useSyncedCollection('meta', meta, applyRemoteMeta, { canWrite }),
    useSyncedCollection('votes', [] as MatchVotes[], applyRemoteVotes, {
      canWrite: false,
      fromDoc: matchVotesFromDoc,
      keepLocalWhenEmpty: false,
      ...privateOnly,
    }),
  ];

  // Publishing (KG-06): an admin client keeps publicDancers / publicVotes in step with the private data,
  // hiding prelim scores until a dancer is fully scored and battle sides until a round is revealed.
  const canPublish = canWrite && syncStates.every((s) => s.hydrated);
  const publicDancers = useMemo(
    () => [
      ...newbieBase.map((d) => ({ ...toPublicDancer(d, isNewbieTop32Locked, prelimPanels), id: d.id }) as Dancer),
      ...proBase.map((d) => ({ ...toPublicDancer(d, isProTop32Locked, prelimPanels), id: d.id }) as Dancer),
    ],
    [newbieBase, proBase, isNewbieTop32Locked, isProTop32Locked, prelimPanels]
  );
  const publicVotes = useMemo(
    () => matchesBase.filter((m) => votes[m.id]).map((m) => toPublicVotes(m, votes[m.id])),
    [matchesBase, votes]
  );
  const judgeBallots = useMemo(
    () => judges.map((j) => toJudgeBallot(j.id, [...newbieBase, ...proBase], votes)),
    [judges, newbieBase, proBase, votes]
  );
  const publicSync = [
    useSyncedCollection('publicDancers', publicDancers, applyRemotePublicDancers, {
      canWrite: canPublish,
      keepLocalWhenEmpty: !readsPublic,
      enabled: readsPublic || canWrite,
    }),
    useSyncedCollection('publicVotes', publicVotes, (list: MatchVotes[]) => readsPublic && applyRemoteVotes(list), {
      canWrite: canPublish,
      toDoc: matchVotesToDoc,
      fromDoc: matchVotesFromDoc,
      keepLocalWhenEmpty: !readsPublic,
      enabled: readsPublic || canWrite,
    }),
    useSyncedCollection('judgeBallots', judgeBallots, () => {}, { canWrite: canPublish, enabled: canWrite }),
  ];
  usePublisherHeartbeat(canPublish);

  // One photo per dancer: a record added in the other category (at the desk, by import) takes the photo already
  // taken. The admin client does it, so it also covers records the check-in desk creates (it can't write photos).
  useEffect(() => {
    if (!canWrite) return;
    setNewbieDancers((prev) => fillPhotosFromTwins(prev, proBase));
    setProDancers((prev) => fillPhotosFromTwins(prev, newbieBase));
  }, [canWrite, newbieBase, proBase]);
  const syncError = actionError ?? [...syncStates, ...publicSync].find((s) => s.error)?.error ?? null;

  function applyRemotePublicDancers(list: Dancer[]) {
    if (!readsPublic) return; // the publisher keeps its private data
    setNewbieDancers(list.filter((d) => d.category === 'newbie_1v1'));
    setProDancers(list.filter((d) => d.category === 'pro_2v2'));
  }
  function applyRemoteMeta([m]: typeof meta) {
    if (!m) return;
    setActiveMatchId(m.activeMatchId);
    setIsNewbieTop32Locked(Boolean(m.isNewbieTop32Locked));
    setIsProTop32Locked(Boolean(m.isProTop32Locked));
    setPrelimPanels((prev) => {
      const next = effectivePanels(m.prelimPanels);
      return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
    });
  }
  function applyRemoteVotes(list: MatchVotes[]) {
    setVotes(Object.fromEntries(list.map((v) => [v.id, v.rounds])));
  }

  const sheets = useGoogleSheets({ newbieDancers, proDancers, proTeams, judges, matches });

  // Same-machine stage cues from other tabs (e.g. the operator tab driving the LED tab's speakers).
  useEffect(() => cues.listenForCues(), []);

  // ---------- Actions ----------
  const updateJudgePhotos = useCallback(
    (judgeId: string, photos: { avatar?: string; fullPhotoUrl?: string; name?: string; judgeName?: string }) => {
      setJudges((prev) =>
        prev.map((j) =>
          j.id !== judgeId
            ? j
            : {
                ...j,
                ...(photos.name ? { name: photos.name } : {}),
                ...(photos.judgeName ? { judgeName: photos.judgeName } : {}),
                ...(photos.avatar !== undefined ? { avatar: photos.avatar } : {}),
                ...(photos.fullPhotoUrl !== undefined ? { fullPhotoUrl: photos.fullPhotoUrl } : {}),
              }
        )
      );
    },
    []
  );

  // Written straight to Firestore (single field); the snapshot updates every screen, including this one.
  const updatePrelimScore = (category: CategoryType, dancerId: string, judgeId: string, score: number) => {
    const validScore = Math.min(100, Math.max(0, Math.round(score)));
    // Resolves once the server has the score (offline: stays pending and is resent automatically).
    return writePrelimScore(category, dancerId, judgeId, validScore).then(
      () => {
        recordOwnBallot((b) => ({ ...b, prelim: { ...b.prelim, [dancerId]: validScore } }));
        return true;
      },
      (err: Error) => {
        setActionError(`Không lưu được điểm: ${err.message}`);
        return false;
      }
    );
  };

  // Regenerated matches reuse ids like `match-pro_2v2-top16-1`, so votes from the previous draw must go.
  const replaceCategoryMatches = (category: BracketId, newMatches: BattleMatch[]) => {
    setMatches((prev) => [...prev.filter((m) => m.category !== category), ...newMatches]);
    clearVotes(newMatches.map((m) => m.id).filter((id) => votes[id])).catch((err: Error) =>
      setActionError(`Không xoá được phiếu cũ: ${err.message}`)
    );
  };

  // Shuffle the Pro qualifiers into teams and seed the team bracket (Xứ Trà: Pro Top 32 into 16 teams, Top 16)
  const shuffleProTeams = () => {
    const newTeams = generateRandomTeams(proDancers.slice(0, FORMAT.teamDraw.teams * 2));
    setProTeams(newTeams);
    const newMatches = battle.seedTeamBracket(FORMAT, newTeams);
    replaceCategoryMatches(FORMAT.teamDraw.bracket, newMatches);
    setActiveMatchId(newMatches[0]?.id || '');
  };

  /**
   * Saves the drawn teams (dancer ids, in team order) and seeds the team bracket; refused with a missing or repeated
   * dancer. Chợ Thái: an empty team (null) is a bye in the bracket; in a pair prelim the teams are numbered in order,
   * each gets its prelim entry, and the bracket waits for the prelim (lockTop32).
   */
  const saveProLineup = (pairs: ([string, string] | null)[]) => {
    const byId = new Map([...newbieDancers, ...proDancers].map((d) => [d.id, d]));
    const filled = pairs.filter((p): p is [string, string] => p !== null);
    if (filled.some(([a, b]) => !byId.has(a) || !byId.has(b) || a === b)) return;
    if (!PAIR_DRAW && filled.length !== pairs.length) return;
    const pairPrelim = FORMAT.prelimMode === 'pair';
    const slots = pairPrelim ? filled : pairs;
    const newTeams: Team2v2[] = slots.flatMap((pair, i) => {
      if (!pair) return [];
      const [a, b] = pair;
      const old = teamsBase.find((t) => t.teamNumber === i + 1);
      const same = old && old.dancer1.id === a && old.dancer2.id === b;
      return {
        id: `team-${i + 1}`,
        teamNumber: i + 1,
        name: `ĐỘI ${String(i + 1).padStart(2, '0')}`,
        dancer1: byId.get(a)!,
        dancer2: byId.get(b)!,
        ...(same && old.teamPhotoUrl ? { teamPhotoUrl: old.teamPhotoUrl } : {}),
      };
    });
    setProTeams(newTeams);
    if (pairPrelim) {
      const now = Date.now();
      setProDancers((prev) => pairEntries(newTeams, prev, now));
      replaceCategoryMatches(FORMAT.teamDraw.bracket, []);
      return;
    }
    const newMatches = battle.seedTeamBracket(
      FORMAT,
      slots.map((_, i) => newTeams.find((t) => t.teamNumber === i + 1))
    );
    replaceCategoryMatches(FORMAT.teamDraw.bracket, newMatches);
    setActiveMatchId(newMatches.find((m) => m.status !== 'finished')?.id || newMatches[0]?.id || '');
  };

  /**
   * Re-pairs a category's first knockout stage (by hand or drawn at random) from its locked qualifiers: dancer ids,
   * red then blue, in match order. Refused once a battle of that stage has started, or with a dancer missing,
   * repeated or not a qualifier.
   */
  const pairFirstStage = (category: CategoryType, pairs: [string, string][]): boolean => {
    const qualified = (category === 'newbie_1v1' ? newbieDancers : proDancers).filter((d) => d.isQualifiedTop32);
    const byId = new Map(qualified.map((d) => [d.id, d]));
    const ids = pairs.flat();
    if (!battle.firstStageOpen(FORMAT, matchesBase, category)) return false;
    if (ids.some((id) => !byId.has(id)) || new Set(ids).size !== ids.length) return false;
    const newMatches = battle.seedPairs(FORMAT, category, pairs.map(([r, b]) => [byId.get(r)!, byId.get(b)!]));
    replaceCategoryMatches(category, newMatches);
    if (newMatches[0]) setActiveMatchId(newMatches[0].id);
    return true;
  };

  const replaceMatchSide = (matchId: string, color: Side, candidateId: string) => {
    const m = matchesBase.find((x) => x.id === matchId);
    if (!m) return;
    const team = bracketOf(FORMAT, m.category)?.teams ? proTeams.find((t) => t.id === candidateId) : undefined;
    const dancer = !team ? [...newbieDancers, ...proDancers].find((d) => d.id === candidateId && d.category === m.category) : undefined;
    const side = team ? battle.teamSide(team) : dancer && battle.dancerSide(dancer);
    if (side) updateMatch(matchId, (x) => battle.replaceSide(x, color, side));
  };

  const forfeitMatch = (matchId: string, side: Side) => {
    updateMatch(matchId, (x) => battle.forfeitMatch(x, side));
    clearVotes([matchId]).catch((err: Error) => setActionError(`Không xoá được phiếu: ${err.message}`));
  };

  const updateTieBreakScore = (category: CategoryType, dancerId: string, judgeId: string, score: number) => {
    const validScore = Math.min(100, Math.max(0, Math.round(score)));
    return writeTieBreakScore(category, dancerId, judgeId, validScore).then(
      () => {
        recordOwnBallot((b) => ({ ...b, tieBreak: { ...b.tieBreak, [dancerId]: validScore } }));
        return true;
      },
      (err: Error) => {
        setActionError(`Không lưu được điểm tie-break: ${err.message}`);
        return false;
      }
    );
  };

  const openTieBreak = (category: CategoryType, dancerIds: string[]) => {
    const flag = (list: Dancer[]) => list.map((d) => (dancerIds.includes(d.id) ? { ...d, tieBreak: true } : d));
    if (category === 'newbie_1v1') setNewbieDancers(flag);
    else setProDancers(flag);
  };

  /** Tie-break level again: the judges' pick among the still-tied dancers (`groupIds`), entered by an admin. */
  const setJudgesPick = (category: CategoryType, groupIds: string[], pickedIds: string[]) => {
    const mark = (list: Dancer[]) =>
      list.map((d) => (groupIds.includes(d.id) ? { ...d, judgesPick: pickedIds.includes(d.id) } : d));
    if (category === 'newbie_1v1') setNewbieDancers(mark);
    else setProDancers(mark);
  };

  /** Bỏ cuộc after the prelim: the dancer keeps their score but leaves the ranking; the next one moves up. */
  const setWithdrawn = (category: CategoryType, dancerId: string, withdrawn: boolean) => {
    const mark = (list: Dancer[]) => list.map((d) => (d.id === dancerId ? { ...d, withdrawn } : d));
    if (category === 'newbie_1v1') setNewbieDancers(mark);
    else setProDancers(mark);
  };

  /**
   * Locks a category's prelim. Its bracket seeded from the prelim gets its first stage (1 vs N); otherwise (Xứ Trà
   * Pro) the qualifiers are shuffled into teams for the team bracket. Jungle's mixed team draw waits for the
   * Top 16 battles (TeamDrawView).
   */
  const lockTop32 = (category: CategoryType) => {
    const list = category === 'newbie_1v1' ? newbieDancers : proDancers;
    if (category === 'newbie_1v1') setIsNewbieTop32Locked(true);
    else setIsProTop32Locked(true);
    if (bracketOf(FORMAT, category)?.source === 'prelim') {
      const qualified = list.filter((d) => d.isQualifiedTop32).slice(0, qualifyOf(FORMAT, category));
      replaceCategoryMatches(category, battle.seedFromPrelim(FORMAT, category, qualified));
    } else if (FORMAT.teamDraw.bracket === category) {
      shuffleProTeams();
    } else if (FORMAT.prelimMode === 'pair' && category === PAIR_ENTRIES) {
      // Chợ Thái pair prelim: the Top N teams, seeded 1 vs N (byes to the top seeds when fewer teams entered)
      const ranked = teamsOfEntries(list.filter((d) => d.isQualifiedTop32), proTeams);
      const newMatches = battle.seedRankedTeams(FORMAT, ranked, FORMAT.teamDraw.teams);
      replaceCategoryMatches(FORMAT.teamDraw.bracket, newMatches);
      setActiveMatchId(newMatches.find((m) => m.status !== 'finished')?.id || '');
    }
    cues.top32Locked();
  };

  /**
   * "Công bố Prelim": only once every checked-in dancer has all 4 scores. A tie across the Top 32 cut-off then goes
   * to the tie-break (the tied dancers of both panels, scored by all 8 judges, who see it from now on); with no
   * undecided tie the Top 32 is locked and published.
   */
  const publishPrelim = (category: CategoryType): PublishPrelimResult => {
    const list = category === 'newbie_1v1' ? newbieDancers : proDancers;
    const pending = list.filter((d) => prelimJudgeIdsFor(d, prelimPanels).length > 0 && !isPrelimComplete(d, prelimPanels));
    if (pending.length) return 'incomplete';
    const qualify = qualifyOf(FORMAT, category);
    if (!isCutoffUndecided(list, qualify)) {
      lockTop32(category);
      return 'locked';
    }
    const toOpen = cutoffTie(list, qualify).filter((d) => !d.tieBreak);
    if (!toOpen.length) return 'tie-pending';
    openTieBreak(category, toOpen.map((d) => d.id));
    return 'tie-opened';
  };

  // Teams and matches store dancer ids and are hydrated from the dancer lists, so photos only change here.
  // A dancer in both categories has one photo: it goes on both records (see twinOf).
  const listOf = (category: CategoryType) => (category === 'newbie_1v1' ? newbieBase : proBase);
  const twinIdOf = (category: CategoryType, dancerId: string) => {
    const dancer = listOf(category).find((d) => d.id === dancerId);
    return dancer && twinOf(dancer, listOf(otherCategory(category)))?.id;
  };

  const updateDancerMedia = (category: CategoryType, dancerId: string, photos: DancerMediaUpdate) => {
    const twinId = twinIdOf(category, dancerId);
    applyDancerMedia(category, dancerId, photos);
    if (twinId) applyDancerMedia(otherCategory(category), twinId, photos);
  };

  const applyDancerMedia = (category: CategoryType, dancerId: string, photos: DancerMediaUpdate) => {
    const update = (prev: Dancer[]) =>
      prev.map((d) =>
        d.id !== dancerId
          ? d
          : {
              ...d,
              ...(photos.avatarUrl !== undefined && { avatarUrl: photos.avatarUrl }),
              ...(photos.halfBodyUrl !== undefined && { halfBodyUrl: photos.halfBodyUrl }),
              ...('avatarCrop' in photos && { avatarCrop: photos.avatarCrop }),
              ...(photos.gender !== undefined && { gender: photos.gender }),
            }
      );
    if (category === 'newbie_1v1') setNewbieDancers(update);
    else setProDancers(update);
    if (photoWriter) {
      writeDancerFields(category, dancerId, {
        ...(photos.avatarUrl !== undefined && { avatarUrl: photos.avatarUrl }),
        ...(photos.halfBodyUrl !== undefined && { halfBodyUrl: photos.halfBodyUrl }),
        ...('avatarCrop' in photos && { avatarCrop: photos.avatarCrop }),
        ...(photos.gender !== undefined && { gender: photos.gender }),
      }).catch((err: Error) => setActionError(`Không lưu được ảnh thí sinh: ${err.message}`));
    }
  };

  const updateDancerGender = (category: CategoryType, dancerId: string, gender: 'male' | 'female') =>
    updateDancerMedia(category, dancerId, { gender });

  /** Admin edits a dancer's details; an empty real name or club removes it. SBD, panel, photos and scores stay. */
  const updateDancerInfo = (category: CategoryType, dancerId: string, info: DancerInfoUpdate) => {
    const twinId = twinIdOf(category, dancerId);
    applyDancerInfo(category, dancerId, info);
    if (twinId) applyDancerInfo(otherCategory(category), twinId, info);
  };

  const applyDancerInfo = (category: CategoryType, dancerId: string, info: DancerInfoUpdate) => {
    const update = (prev: Dancer[]) =>
      prev.map((d) => {
        if (d.id !== dancerId) return d;
        const { realName: _r, crew: _c, ...rest } = d;
        return {
          ...rest,
          name: info.name,
          gender: info.gender,
          ...(info.realName.trim() && { realName: info.realName.trim() }),
          ...(info.crew.trim() && { crew: info.crew.trim() }),
        };
      });
    if (category === 'newbie_1v1') setNewbieDancers(update);
    else setProDancers(update);
    if (editorMode) {
      writeDancerFields(category, dancerId, {
        name: info.name,
        gender: info.gender,
        realName: info.realName.trim() || undefined,
        crew: info.crew.trim() || undefined,
      }).catch((err: Error) => setActionError(`Không lưu được thông tin thí sinh: ${err.message}`));
      return; // battles are the admins'; the bracket reads names from the dancers anyway
    }
    // A 1vs1 battle side carries the dancer's name too.
    setMatches((prev) =>
      prev.map((m) => {
        const rename = (side: BattleSide) =>
          side.dancers.length === 1 && side.dancers[0].id === dancerId
            ? { ...side, name: info.name, dancers: [{ ...side.dancers[0], name: info.name }] }
            : side;
        const [red, blue] = [rename(m.sideRed), rename(m.sideBlue)];
        return red === m.sideRed && blue === m.sideBlue ? m : { ...m, sideRed: red, sideBlue: blue };
      })
    );
  };

  const addOtherCategory = async (category: CategoryType, dancerId: string) => {
    const dancer = listOf(category).find((d) => d.id === dancerId);
    if (!dancer) throw new Error('Không tìm thấy thí sinh');
    const other = otherCategory(category);
    const existing = twinOf(dancer, listOf(other));
    if (existing) return existing.id;
    const id = await registerWalkIn(other, {
      name: dancer.name,
      realName: dancer.realName,
      crew: dancer.crew,
      gender: dancer.gender,
    });
    // The photo follows: written here by a dancer editor or the check-in desk, or by the admin client (fillPhotosFromTwins below).
    const photos = photosOf(dancer);
    if (photoWriter && photos.avatarUrl) await writeDancerFields(other, id, photos);
    return id;
  };

  // Match sides pick the team photo up through hydrateMatch.
  const updateTeamPhoto = (teamId: string, teamPhotoUrl: string) =>
    setProTeams((prev) => prev.map((t) => (t.id === teamId ? { ...t, teamPhotoUrl } : t)));

  const submitJudgeVote = (matchId: string, roundNumber: number, judgeId: string, side: Side | 'draw') => {
    const saved = writeBattleVote(matchId, roundNumber, judgeId, side).then(
      () => {
        recordOwnBallot((b) => ({
          ...b,
          votes: { ...b.votes, [matchId]: { ...b.votes[matchId], [`r${roundNumber}`]: side } },
        }));
        return true;
      },
      (err: Error) => {
        setActionError(`Không gửi được phiếu: ${err.message}`);
        return false;
      }
    );
    return saved;
  };

  const confirmRoundResult = (matchId: string, roundNumber: number, winnerDelay?: number) => {
    const now = Date.now();
    const m = currentMatch(matchId);
    const outcome = m && battle.confirmRound(m, roundNumber, now, FORMAT.drawVotes);
    if (m && !outcome) {
      setActionError('Tie-break đang hoà phiếu: chưa công bố được, chờ giám khảo chấm đủ để có bên hơn phiếu.');
      return;
    }
    updateMatch(matchId, (x) => battle.confirmRound(x, roundNumber, now, FORMAT.drawVotes)?.match ?? x);

    const lit = revealMs(1, judges.length, winnerDelay);
    if (m && outcome?.matchWinner) {
      cues.celebrateMatchWin(matchId, outcome.matchWinner, battle.sideName(m, outcome.matchWinner), lit);
    }
    cues.revealRounds(matchId, [roundNumber]);
  };

  /** One press: every regulation round flips on the LED, row after row; a level score opens the tie-break. */
  const revealAllRounds = (matchId: string, winnerDelay?: number) => {
    const now = Date.now();
    const m = currentMatch(matchId);
    updateMatch(matchId, (x) => battle.revealAllRounds(x, now, FORMAT.drawVotes).match);
    if (!m) return;

    const rounds = battle.regulationRounds(m).map((r) => r.roundNumber);
    const lit = revealMs(rounds.length, judges.length, winnerDelay);
    const outcome = battle.revealAllRounds(m, now, FORMAT.drawVotes);
    if (!outcome.tieBreak && outcome.matchWinner) {
      cues.celebrateMatchWin(matchId, outcome.matchWinner, battle.sideName(m, outcome.matchWinner), lit);
    }
    cues.revealRounds(matchId, rounds);
  };

  const declareMatchWinner = (matchId: string, side: Side) => {
    const now = Date.now();
    const m = currentMatch(matchId);
    updateMatch(matchId, (x) => battle.declareWinner(x, side, now));
    cues.celebrateMatchWin(matchId, side, m ? battle.sideName(m, side) : '');
  };

  /** Replays the winner animation on the LED. */
  const triggerVictoryAnimation = (matchId: string) => {
    const m = currentMatch(matchId);
    if (!m) return;
    const side = battle.leadingSide(m);
    const now = Date.now();
    updateMatch(matchId, (x) => battle.declareWinner(x, side, now));
    cues.celebrateMatchWin(matchId, side, battle.sideName(m, side));
  };

  /** Both sides slide in on the LED. */
  const triggerTeamEntrance = (matchId: string) => {
    const now = Date.now();
    updateMatch(matchId, (m) => ({ ...m, entranceTriggerTimestamp: now }));
    cues.teamEntrance(matchId, now);
  };

  const advanceToNextRound = (matchId: string) => {
    updateMatch(matchId, battle.advanceRound);
    soundFX.click();
  };

  const addTieBreakRound = (matchId: string) => {
    updateMatch(matchId, battle.addTieBreakRound);
    soundFX.click();
  };

  const resetMatch = (matchId: string) => {
    updateMatch(matchId, battle.resetMatch);
    clearVotes([matchId]).catch((err: Error) => setActionError(`Không xoá được phiếu: ${err.message}`));
  };

  const resetAllData = () => {
    legacy.clear();
    setNewbieDancers(demoNewbieDancers());
    setProDancers(demoProDancers());
    setIsNewbieTop32Locked(false);
    setIsProTop32Locked(false);
    setProTeams(demoTeams());
    setJudges(DEFAULT_JUDGES);
    const m = demoMatches();
    setMatches(m);
    setActiveMatchId(m[0]?.id || '');
    clearVotes(Object.keys(votes)).catch((err: Error) => setActionError(`Không xoá được phiếu: ${err.message}`));
  };

  return (
    <TournamentContext.Provider
      value={{
        judges,
        prelimJudges: [...prelimPanels.A, ...prelimPanels.B]
          .map((id) => judges.find((j) => j.id === id))
          .filter((j): j is Judge => Boolean(j)),
        prelimPanels,
        setPrelimPanels,
        selectedJudgeId,
        setSelectedJudgeId,
        activeJudge,
        updateJudgePhotos,
        isJudgeConfigModalOpen,
        setIsJudgeConfigModalOpen,
        activeCategory,
        setActiveCategory,
        activeBracket,
        setActiveBracket,
        newbieDancers,
        proDancers,
        updatePrelimScore,
        updateTieBreakScore,
        openTieBreak,
        isNewbieTop32Locked,
        isProTop32Locked,
        lockTop32,
        publishPrelim,
        setJudgesPick,
        setWithdrawn,
        proTeams,
        shuffleProTeams,
        saveProLineup,
        pairFirstStage,
        replaceMatchSide,
        forfeitMatch,
        matches,
        activeMatchId,
        setActiveMatchId,
        activeMatch,
        submitJudgeVote,
        confirmRoundResult,
        revealAllRounds,
        declareMatchWinner,
        triggerVictoryAnimation,
        triggerTeamEntrance,
        resetMatch,
        advanceToNextRound,
        addTieBreakRound,
        storageConfig,
        setStorageConfig,
        updateDancerMedia,
        updateDancerGender,
        updateDancerInfo,
        addOtherCategory,
        updateTeamPhoto,
        isStorageModalOpen,
        setIsStorageModalOpen,
        ...sheets,
        ...navigation,
        ...auth,
        syncError,
        resetAllData,
      }}
    >
      {children}
    </TournamentContext.Provider>
  );
};

export const useTournament = () => {
  const context = useContext(TournamentContext);
  if (!context) {
    throw new Error('useTournament must be used within TournamentProvider');
  }
  return context;
};
