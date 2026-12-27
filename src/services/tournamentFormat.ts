import {
  bracketOf,
  categoryTitle,
  entriesOf,
  formatById,
  isPairDraw,
  genderLabel,
  qualifyOf,
} from "../domain/format";
import {
  applyFormatSettings,
  creditOf,
  sanitizeSettings,
} from "../domain/formatSettings";
import { isSingleFloor, type PrelimPanels } from "../domain/model";
import type { BracketId, CategoryType } from "../domain/types";
import { BOOT_SETTINGS } from "./firestore";

/** The preset this deployment runs: VITE_TOURNAMENT_FORMAT (`xu-tra` by default, `jungle`). */
export const BASE_FORMAT = formatById(import.meta.env.VITE_TOURNAMENT_FORMAT);

/**
 * The admin's "Cấu hình giải" for this event tree, read before this module loads (main.tsx imports the app only
 * after chooseEventTree()). A change reloads every device.
 */
export const SETTINGS = sanitizeSettings(BOOT_SETTINGS);

/** The tournament format in use: the preset with the event settings laid over it. */
export const FORMAT = applyFormatSettings(BASE_FORMAT, SETTINGS);

/** Provisional prelim ranking before the announcement: how many are shown, and from how many fully scored. */
export const LIVE_LIMIT = SETTINGS.liveLimit ?? BASE_FORMAT.liveLimit;
export const MIN_SCORED_TO_SHOW =
  SETTINGS.minScoredToShow ?? BASE_FORMAT.minScoredToShow;

/** Prelim categories in running order: Pro then Newbie (Xứ Trà), Newbie then Pro (Jungle). */
/** "BBoy" / "BGirl" at a breaking event, "Nam" / "Nữ" at an all-style one. */
export const genderOf = (gender: "male" | "female" | undefined) =>
  genderLabel(FORMAT, gender);

/** Prelim categories in running order: Pro then Newbie (Xứ Trà), Newbie then Pro (Jungle); none (Chợ Thái, no prelim). */
export const PRELIM_ORDER: CategoryType[] = FORMAT.categories.map((c) => c.id);

/** Categories that register and check in: the prelim ones, or (Chợ Thái) the dancers' list whatever the prelim. */
export const ENTRY_ORDER: CategoryType[] = entriesOf(FORMAT);

/** Chợ Thái: the teams are drawn from one list of dancers (with no prelim, a pair prelim or a single prelim). */
export const PAIR_DRAW = isPairDraw(FORMAT);
/** The event has a prelim to score. */
export const HAS_PRELIM = PRELIM_ORDER.length > 0;

/** A category's name on prelim tabs, screens and menus: 'Pro 2vs2' (Xứ Trà), 'Pro' (Jungle). A category the
 *  settings left out of the prelim (Chợ Thái dancers with no prelim) keeps the preset's name. */
export const titleOf = (c: CategoryType) =>
  FORMAT.categories.some((x) => x.id === c) ? categoryTitle(FORMAT, c) : categoryTitle(BASE_FORMAT, c);

/** A category's prelim qualifiers (Top N): 32 Xứ Trà; Jungle Newbie 16, Pro 8 (straight into the team draw). */
export const qualifyFor = (c: CategoryType) => qualifyOf(FORMAT, c);

/** Judges who score one dancer in the prelim: 4 (Xứ Trà, panels of 4), 5 (Jungle, one floor). */
export const PRELIM_JUDGES = FORMAT.panels.A.length;

/** Every prelim judge, who all score a cut-off tie-break: 8 (Xứ Trà), 5 (Jungle). */
export const PRELIM_ALL_JUDGES =
  FORMAT.panels.A.length + FORMAT.panels.B.length;

/** A bracket's stages for the knockout tree; one that stops before a final (Jungle 1vs1) leads into the team draw. */
export const bracketShape = (id: BracketId) => ({
  stages: bracketOf(FORMAT, id)?.stages ?? [],
  advanceLabel: FORMAT.teamDraw.mixed
    ? `Vào vòng ${bracketOf(FORMAT, FORMAT.teamDraw.bracket)?.label ?? "2vs2"}`
    : "Đi tiếp",
});

/** A bracket the event plays: Jungle Pro has none (its Top 8 go straight into the draw), so show the team bracket. */
export const playedBracket = (id: BracketId): BracketId =>
  bracketOf(FORMAT, id) ? id : FORMAT.teamDraw.bracket;

/**
 * One prelim floor (Jungle: B empty): every dancer is scored by the same judges, never split into panels. Panels
 * stored in Firestore (meta/current, an older check-in's `panel`) are ignored then.
 */
export const SINGLE_FLOOR = isSingleFloor(FORMAT.panels);

/** The panels to use: the stored ones on a two-floor event, always the format's own on a one-floor event. */
export const effectivePanels = (stored: PrelimPanels | undefined): PrelimPanels =>
  SINGLE_FLOOR || !stored?.A || !stored?.B ? FORMAT.panels : stored;

/** The battle LED (16:9) shows the judges' votes in the centre instead of at the bottom (event settings). */
export const JUDGE_TABLE_CENTER = Boolean(SETTINGS.judgeTableCenter);

/** The credit line at the bottom of the audience screens (event settings), or null when turned off. */
export const CREDIT = creditOf(SETTINGS);
