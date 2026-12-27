import type { BracketId, CategoryType, RoundStage } from "./types";
import type { PrelimPanels } from "./model";

// The tournament format of an event: categories, judges, prelim floors and cut-off, knockout brackets, rounds per
// stage, draw votes, team draw. One preset per event; the deployment picks one with VITE_TOURNAMENT_FORMAT
// (src/services/tournamentFormat.ts). Pure data: no React, Firebase or env here.

export interface StageFormat {
  stage: RoundStage;
  name: string; // 'Top 16', 'Bán kết (Top 4)', ...
  rounds: number; // regulation rounds; a level score adds one tie-break round
}

export interface BracketFormat {
  id: BracketId;
  label: string; // tab / screen label: 'Newbie', 'Pro 2vs2', ...
  titlePrefix: string; // start of a match title: 'KID NEWBIE • 1vs1'
  screenLabel: string; // LED, TV and public pages: 'Kid Newbie 1vs1'
  victoryLabel: string; // tag under the winner on the LED victory display: '1VS1 NEWBIE U16'
  teams: boolean; // sides are 2vs2 teams
  source: "prelim" | "draw"; // first stage seeded from the prelim ranking (1 vs N) or from the team draw
  stages: StageFormat[]; // in playing order; winners of one stage meet in the next
}

/** A prelim category. `TournamentFormat.categories` lists them in prelim running order. */
export interface CategoryFormat {
  id: CategoryType;
  label: string; // short: 'Newbie', 'Pro'
  title: string; // tabs, prelim screens, judge and MC menus: 'Pro 2vs2' (Xứ Trà), 'Pro' (Jungle)
  qualify: number; // prelim qualifiers (Top N)
  /**
   * Mixed team draw only: the Top N goes straight into the draw, with no 1vs1 round and no bracket of its own
   * (Jungle Pro: Top 8, one per team). N then always equals the number of teams.
   */
  direct?: boolean;
  /** Each entry is a 2vs2 team: one record per team, made by the pair draw (Chợ Thái pair prelim). */
  pairs?: boolean;
}

/**
 * Chợ Thái: how the drawn 2vs2 teams reach the bracket (event settings).
 * - none: no prelim; the checked-in dancers are drawn into teams and the bracket starts at once;
 * - pair: teams are drawn first, each team performs and is scored as one, its Top N teams play;
 * - single: every dancer performs alone, the Top N are then drawn into teams.
 */
export type PrelimMode = "none" | "pair" | "single";
export const PRELIM_MODES: PrelimMode[] = ["none", "pair", "single"];

export interface TeamDrawFormat {
  bracket: BracketId; // the bracket the drawn teams start
  /**
   * true: each team is one dancer of each category, drawn from the winners of the last stage of the 'prelim'
   * brackets; the draw starts empty. false: pairs of the bracket's own category's prelim qualifiers.
   */
  mixed: boolean;
  teams: number;
}

export interface TournamentFormat {
  id: "xu-tra" | "jungle" | "cho-thai";
  judgeCount: number; // judges gk-1 .. gk-N
  panels: PrelimPanels; // default prelim floors (B empty: one floor, every dancer scored by A)
  /** Prelim categories in running order; empty when the event has no prelim. */
  categories: CategoryFormat[];
  /** Who registers and checks in (check-in desk, dancer list). Default: the prelim categories. */
  entries?: CategoryType[];
  /** Chợ Thái only: teams drawn from one list of dancers, with or without a prelim (see PrelimMode). */
  prelimMode?: PrelimMode;
  brackets: BracketFormat[];
  teamDraw: TeamDrawFormat;
  /** Judges may vote Draw; a round with as many Red as Blue votes is drawn. Never in a tie-break round. */
  drawVotes: boolean;
  /** A breaking event: stage names start with BBOY / BGIRL and the gender reads Bboy / Bgirl. An all-style event
   *  has plain stage names and the gender reads Nam / Nữ. */
  breaking: boolean;
  /** A dancer may enter only one category (Jungle): no dancer is in both lists. */
  singleEntry: boolean;
  /** Provisional prelim ranking (LED, TV, guest page) shows this many leaders unless the event settings say otherwise. */
  liveLimit: number;
  /** ...and only once this many dancers of the category are fully scored (event settings may override it). */
  minScoredToShow: number;
}

/** How the gender reads in this event: "BBoy" / "BGirl" (breaking) or "Nam" / "Nữ" (all-style). */
export const genderLabel = (
  format: TournamentFormat,
  gender: "male" | "female" | undefined,
) =>
  format.breaking
    ? gender === "female"
      ? "BGirl"
      : "BBoy"
    : gender === "female"
      ? "Nữ"
      : "Nam";

const judgeIds = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `gk-${from + i}`);

/** HipHop Xứ Trà: Newbie 1vs1 from Top 32, Pro 2vs2 teams drawn from the Pro Top 32, 9 judges, panels A/B of 4. */
export const XU_TRA: TournamentFormat = {
  id: "xu-tra",
  breaking: true,
  singleEntry: false,
  liveLimit: 10,
  minScoredToShow: 10,
  judgeCount: 9,
  panels: { A: judgeIds(1, 4), B: judgeIds(5, 8), aIsOdd: true },
  categories: [
    // Prelim runs Pro first, then Newbie
    { id: "pro_2v2", label: "Pro", title: "Pro 2vs2", qualify: 32 },
    { id: "newbie_1v1", label: "Newbie", title: "Newbie 1vs1", qualify: 32 },
  ],
  brackets: [
    {
      id: "newbie_1v1",
      label: "Newbie 1vs1",
      titlePrefix: "KID NEWBIE • 1vs1",
      screenLabel: "Kid Newbie 1vs1",
      victoryLabel: "1VS1 NEWBIE U16",
      teams: false,
      source: "prelim",
      stages: [
        { stage: "top32", name: "Top 32", rounds: 1 },
        { stage: "top16", name: "Top 16", rounds: 1 },
        { stage: "top8", name: "Tứ kết (Top 8)", rounds: 1 },
        { stage: "top4", name: "Bán kết (Top 4)", rounds: 2 },
        { stage: "final", name: "Chung kết", rounds: 2 },
      ],
    },
    {
      id: "pro_2v2",
      label: "Pro 2vs2",
      titlePrefix: "KID PRO • 2vs2",
      screenLabel: "Kid Pro 2vs2",
      victoryLabel: "PRO 2VS2 BREAKING",
      teams: true,
      source: "draw",
      stages: [
        { stage: "top16", name: "Top 16", rounds: 2 },
        { stage: "top8", name: "Tứ kết (Top 8)", rounds: 2 },
        { stage: "top4", name: "Bán kết (Top 4)", rounds: 4 },
        { stage: "final", name: "Chung kết", rounds: 4 },
      ],
    },
  ],
  teamDraw: { bracket: "pro_2v2", mixed: false, teams: 16 },
  drawVotes: false,
};

/**
 * Jungle: 5 judges, one prelim floor, Top 16 per category; Top 16 1vs1 inside each category; the 8 + 8 winners
 * drawn into 8 teams of one Newbie and one Pro; 2vs2 from Top 8. Judges may vote Draw (not in a tie-break).
 */
export const JUNGLE: TournamentFormat = {
  id: "jungle",
  breaking: false, // all-style, Hà Nội
  singleEntry: true, // Pro or Newbie, not both
  liveLimit: 5, // only the top 5 while judging
  minScoredToShow: 5, // shown once 5 dancers are fully scored
  judgeCount: 5,
  panels: { A: judgeIds(1, 5), B: [], aIsOdd: true },
  categories: [
    // Prelim runs Newbie first, then Pro
    { id: "newbie_1v1", label: "Newbie", title: "Newbie", qualify: 16 },
    // Pro: the Top 8 skip the 1vs1 and go straight into the draw, one per team
    { id: "pro_2v2", label: "Pro", title: "Pro", qualify: 8, direct: true },
  ],
  brackets: [
    {
      id: "newbie_1v1",
      label: "Newbie 1vs1",
      titlePrefix: "NEWBIE • 1vs1",
      screenLabel: "Newbie 1vs1",
      victoryLabel: "NEWBIE 1VS1",
      teams: false,
      source: "prelim",
      stages: [{ stage: "top16", name: "Top 16", rounds: 1 }],
    },
    {
      id: "mixed_2v2",
      label: "2vs2",
      titlePrefix: "2vs2",
      screenLabel: "2vs2 Newbie + Pro",
      victoryLabel: "2VS2 BREAKING",
      teams: true,
      source: "draw",
      stages: [
        { stage: "top8", name: "Top 8", rounds: 2 },
        { stage: "top4", name: "Bán kết", rounds: 2 },
        { stage: "final", name: "Chung kết", rounds: 3 },
      ],
    },
  ],
  teamDraw: { bracket: "mixed_2v2", mixed: true, teams: 8 },
  drawVotes: true,
};

/**
 * HipHop Chợ Thái kids: one list of dancers, drawn (at random or by hand) into 2vs2 teams for one knockout bracket;
 * byes fill the slots the teams don't. The prelim is an event setting (PrelimMode): none, by team, or alone.
 * 3 judges who may vote Draw. Before the settings apply both prelim categories are listed: `newbie_1v1` holds the
 * dancers, `pro_2v2` the team entries of a pair prelim (applyFormatSettings keeps the one the mode plays).
 */
export const CHO_THAI: TournamentFormat = {
  id: "cho-thai",
  breaking: false,
  singleEntry: true,
  liveLimit: 5,
  minScoredToShow: 5,
  judgeCount: 3,
  panels: { A: judgeIds(1, 3), B: [], aIsOdd: true },
  prelimMode: "none",
  entries: ["newbie_1v1"],
  categories: [
    { id: "newbie_1v1", label: "Thí sinh", title: "Đơn", qualify: 32 },
    { id: "pro_2v2", label: "Đội", title: "Đội 2vs2", qualify: 16, pairs: true },
  ],
  brackets: [
    {
      id: "mixed_2v2",
      label: "2vs2",
      titlePrefix: "2vs2",
      screenLabel: "2vs2",
      victoryLabel: "2VS2 HIPHOP",
      teams: true,
      source: "draw",
      stages: [
        { stage: "top16", name: "Top 16", rounds: 2 },
        { stage: "top8", name: "Tứ kết", rounds: 2 },
        { stage: "top4", name: "Bán kết", rounds: 2 },
        { stage: "final", name: "Chung kết", rounds: 3 },
      ],
    },
  ],
  teamDraw: { bracket: "mixed_2v2", mixed: false, teams: 16 },
  drawVotes: true,
};

const FORMATS: Record<TournamentFormat["id"], TournamentFormat> = {
  "xu-tra": XU_TRA,
  jungle: JUNGLE,
  "cho-thai": CHO_THAI,
};

/** Categories that register and check in. */
export const entriesOf = (f: TournamentFormat): CategoryType[] =>
  f.entries ?? f.categories.map((c) => c.id);

/** Teams are drawn from one list of dancers (Chợ Thái), whatever the prelim. */
export const isPairDraw = (f: TournamentFormat) => f.prelimMode !== undefined;

/** The list the pair draw takes its dancers from. */
export const DRAW_DANCERS: CategoryType = "newbie_1v1";
/** The list holding one entry per team in a pair prelim. */
export const PAIR_ENTRIES: CategoryType = "pro_2v2";

/** The preset with this id; empty or unknown gives Xứ Trà (the product's first event). */
export const formatById = (id: string | undefined): TournamentFormat =>
  FORMATS[(id ?? "").trim() as TournamentFormat["id"]] ?? XU_TRA;

export const bracketOf = (f: TournamentFormat, id: BracketId) =>
  f.brackets.find((b) => b.id === id);

export const stageOf = (
  f: TournamentFormat,
  id: BracketId,
  stage: RoundStage,
) => bracketOf(f, id)?.stages.find((s) => s.stage === stage);

export const qualifyOf = (f: TournamentFormat, c: CategoryType) =>
  f.categories.find((x) => x.id === c)?.qualify ?? 32;

export const categoryLabel = (f: TournamentFormat, c: CategoryType) =>
  f.categories.find((x) => x.id === c)?.label ?? c;

export const categoryTitle = (f: TournamentFormat, c: CategoryType) =>
  f.categories.find((x) => x.id === c)?.title ?? c;

export const bracketLabel = (f: TournamentFormat, id: BracketId) =>
  bracketOf(f, id)?.label ?? id;

export const screenLabel = (f: TournamentFormat, id: BracketId) =>
  bracketOf(f, id)?.screenLabel ?? id;
