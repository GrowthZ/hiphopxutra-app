import { formatById } from '../domain/format';

/** The tournament format this deployment runs: VITE_TOURNAMENT_FORMAT (`xu-tra` by default, `jungle`). */
export const FORMAT = formatById(import.meta.env.VITE_TOURNAMENT_FORMAT);

/** Prelim qualifiers per category (both categories share it in every preset): 32 Xứ Trà, 16 Jungle. */
export const QUALIFY = Math.max(...FORMAT.categories.map((c) => c.qualify));

/** Judges who score one dancer in the prelim: 4 (Xứ Trà, panels of 4), 5 (Jungle, one floor). */
export const PRELIM_JUDGES = FORMAT.panels.A.length;

/** Every prelim judge, who all score a cut-off tie-break: 8 (Xứ Trà), 5 (Jungle). */
export const PRELIM_ALL_JUDGES = FORMAT.panels.A.length + FORMAT.panels.B.length;
