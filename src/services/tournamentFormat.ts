import { categoryTitle, formatById, genderLabel } from '../domain/format';
import type { CategoryType } from '../domain/types';

/** The tournament format this deployment runs: VITE_TOURNAMENT_FORMAT (`xu-tra` by default, `jungle`). */
export const FORMAT = formatById(import.meta.env.VITE_TOURNAMENT_FORMAT);

/** Prelim categories in running order: Pro then Newbie (Xứ Trà), Newbie then Pro (Jungle). */
/** "BBoy" / "BGirl" at a breaking event, "Nam" / "Nữ" at an all-style one. */
export const genderOf = (gender: 'male' | 'female' | undefined) => genderLabel(FORMAT, gender);

export const PRELIM_ORDER: CategoryType[] = FORMAT.categories.map((c) => c.id);

/** A category's name on prelim tabs, screens and menus: 'Pro 2vs2' (Xứ Trà), 'Pro' (Jungle). */
export const titleOf = (c: CategoryType) => categoryTitle(FORMAT, c);

/** Prelim qualifiers per category (both categories share it in every preset): 32 Xứ Trà, 16 Jungle. */
export const QUALIFY = Math.max(...FORMAT.categories.map((c) => c.qualify));

/** Judges who score one dancer in the prelim: 4 (Xứ Trà, panels of 4), 5 (Jungle, one floor). */
export const PRELIM_JUDGES = FORMAT.panels.A.length;

/** Every prelim judge, who all score a cut-off tie-break: 8 (Xứ Trà), 5 (Jungle). */
export const PRELIM_ALL_JUDGES = FORMAT.panels.A.length + FORMAT.panels.B.length;
