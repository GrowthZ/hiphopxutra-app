import { PRELIM_MODES, type BracketFormat, type PrelimMode, type StageFormat, type TournamentFormat } from "./format";
import type { BracketId, RoundStage } from "./types";

// Event settings an admin changes from "Cấu hình giải" (stored in config/app, per event tree), laid over the
// deployment's format preset. Pure: no React or Firebase.

export const QUALIFY_OPTIONS = [8, 16, 32] as const;
export type QualifyOption = (typeof QUALIFY_OPTIONS)[number];

export interface FormatSettings {
  /** Prelim qualifiers per category; the brackets are sized from it. */
  qualify?: QualifyOption;
  /** Chợ Thái: no prelim, a prelim of the drawn teams, or of every dancer alone before the draw. */
  prelimMode?: PrelimMode;
  /** Provisional ranking shown before the results are announced (LED, TV, guest page). */
  liveLimit?: number;
  /** The provisional ranking shows once this many dancers of the category are fully scored. */
  minScoredToShow?: number;
  /** Judges may vote Draw (never in a tie-break round). */
  drawVotes?: boolean;
  /** The 16:9 battle LED shows the judges × rounds table in the centre, in place of VS and the round (a DJ booth in
   *  front of the screen hides its bottom). */
  judgeTableCenter?: boolean;
  /** Regulation rounds per bracket and stage. */
  rounds?: Partial<Record<BracketId, Partial<Record<RoundStage, number>>>>;
  /** The credit line at the bottom of the guest pages, TV and LED screens. */
  footerEnabled?: boolean;
  footerText?: string;
  /** The credit line scrolls (marquee) instead of standing still. */
  footerMarquee?: boolean;
}

export const DEFAULT_FOOTER_TEXT =
  "CTBattle by Hiphop Chợ Thái - Phần mềm giải đấu hiphop chuyên nghiệp";
export const FOOTER_MAX = 200;

/** The credit line to show, or null when it is turned off or empty. */
export function creditOf(
  s: FormatSettings,
): { text: string; marquee: boolean } | null {
  const text = (s.footerText ?? DEFAULT_FOOTER_TEXT).trim();
  return s.footerEnabled === false || !text
    ? null
    : { text, marquee: Boolean(s.footerMarquee) };
}

export const LIMITS = {
  liveLimit: [1, 50],
  minScoredToShow: [0, 100],
  rounds: [1, 5],
} as const;

const SIZE: Record<RoundStage, number> = {
  top32: 32,
  top16: 16,
  top8: 8,
  top4: 4,
  final: 2,
};
const STAGE_OF_SIZE: Record<number, RoundStage> = {
  32: "top32",
  16: "top16",
  8: "top8",
  4: "top4",
  2: "final",
};
const FALLBACK_NAME: Record<RoundStage, string> = {
  top32: "Top 32",
  top16: "Top 16",
  top8: "Top 8",
  top4: "Bán kết",
  final: "Chung kết",
};

const clampInt = (v: unknown, [min, max]: readonly [number, number]) =>
  typeof v === "number" && Number.isFinite(v)
    ? Math.min(max, Math.max(min, Math.round(v)))
    : undefined;

/** Keeps only valid values (anything else falls back to the preset), so a bad document can't break the app. */
export function sanitizeSettings(raw: unknown): FormatSettings {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  const out: FormatSettings = {};
  if (QUALIFY_OPTIONS.includes(r.qualify as QualifyOption))
    out.qualify = r.qualify as QualifyOption;
  if (PRELIM_MODES.includes(r.prelimMode as PrelimMode))
    out.prelimMode = r.prelimMode as PrelimMode;
  const live = clampInt(r.liveLimit, LIMITS.liveLimit);
  if (live !== undefined) out.liveLimit = live;
  const min = clampInt(r.minScoredToShow, LIMITS.minScoredToShow);
  if (min !== undefined) out.minScoredToShow = min;
  if (typeof r.drawVotes === "boolean") out.drawVotes = r.drawVotes;
  if (typeof r.judgeTableCenter === "boolean")
    out.judgeTableCenter = r.judgeTableCenter;
  if (typeof r.footerEnabled === "boolean") out.footerEnabled = r.footerEnabled;
  if (typeof r.footerMarquee === "boolean") out.footerMarquee = r.footerMarquee;
  if (typeof r.footerText === "string")
    out.footerText = r.footerText.slice(0, FOOTER_MAX);
  if (r.rounds && typeof r.rounds === "object") {
    const rounds: FormatSettings["rounds"] = {};
    for (const [bracket, stages] of Object.entries(
      r.rounds as Record<string, unknown>,
    )) {
      if (!stages || typeof stages !== "object") continue;
      const kept: Partial<Record<RoundStage, number>> = {};
      for (const [stage, n] of Object.entries(
        stages as Record<string, unknown>,
      )) {
        const v = clampInt(n, LIMITS.rounds);
        if (stage in SIZE && v !== undefined) kept[stage as RoundStage] = v;
      }
      if (Object.keys(kept).length) rounds[bracket as BracketId] = kept;
    }
    if (Object.keys(rounds).length) out.rounds = rounds;
  }
  return out;
}

/** The preset's prelim qualifiers: the biggest Top N (Jungle Pro takes only one per team, see `direct`). */
export const presetQualify = (f: TournamentFormat) =>
  Math.max(...f.categories.map((c) => c.qualify));

/**
 * A bracket's stages from `size` players (or teams) down to the final. Names and rounds come from the preset's own
 * stage when it has it; a stage the preset never plays borrows the rounds of the preset's first stage.
 */
function stagesFrom(
  base: BracketFormat,
  size: number,
  rounds: Partial<Record<RoundStage, number>> = {},
  only?: number,
): StageFormat[] {
  const out: StageFormat[] = [];
  for (
    let s = size;
    s >= 2 && (only === undefined || out.length < only);
    s /= 2
  ) {
    const stage = STAGE_OF_SIZE[s];
    if (!stage) continue;
    const own = base.stages.find((x) => x.stage === stage);
    out.push({
      stage,
      name: own?.name ?? FALLBACK_NAME[stage],
      rounds: rounds[stage] ?? own?.rounds ?? base.stages[0]?.rounds ?? 1,
    });
  }
  return out;
}

/**
 * The format with the settings applied. Top N resizes every bracket the way the preset is built:
 * - Xứ Trà: Newbie 1vs1 from Top N to the final; Pro pairs its Top N into N/2 teams, 2vs2 from there.
 * - Jungle (mixed draw): Newbie plays one 1vs1 round (Top N), Pro's Top N/2 go straight in; N/2 + N/2 dancers drawn
 *   into N/2 teams, 2vs2 on.
 */
export function applyFormatSettings(
  base: TournamentFormat,
  settings: FormatSettings = {},
): TournamentFormat {
  const q = settings.qualify ?? presetQualify(base);
  const teams = q / 2;
  const mixed = base.teamDraw.mixed;
  const mode = base.prelimMode && (settings.prelimMode ?? base.prelimMode);
  // Chợ Thái: the prelim the mode plays, if any (dancers Top N, or teams Top N/2); Top N dancers make N/2 teams.
  const categories = !mode
    ? base.categories.map((c) => ({ ...c, qualify: c.direct ? teams : q }))
    : base.categories
        .filter((c) => (mode === "pair" ? c.pairs : mode === "single" ? !c.pairs : false))
        .map((c) => ({ ...c, qualify: c.pairs ? teams : q }));
  const brackets = base.brackets.map((b): BracketFormat => {
    const rounds = settings.rounds?.[b.id];
    if (b.source === "draw")
      return { ...b, stages: stagesFrom(b, teams, rounds) };
    return { ...b, stages: stagesFrom(b, q, rounds, mixed ? 1 : undefined) };
  });
  return {
    ...base,
    // A category that goes straight into the draw (Jungle Pro) gives one dancer per team.
    categories,
    ...(mode && { prelimMode: mode }),
    brackets,
    teamDraw: { ...base.teamDraw, teams },
    drawVotes: settings.drawVotes ?? base.drawVotes,
  };
}
