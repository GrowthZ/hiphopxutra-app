# Tournament Format Config Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The tournament format (categories, judges, prelim floors and cut-off, brackets, rounds, draw votes, team draw) becomes a typed preset chosen by `VITE_TOURNAMENT_FORMAT`; presets `xu-tra` (today's behaviour) and `jungle`.

**Architecture:** `src/domain/format.ts` holds the `TournamentFormat` type and both presets (pure). `src/services/tournamentFormat.ts` reads the env var and exports `FORMAT`. Domain functions take the format (or the piece they need) as a parameter; state and views import `FORMAT`. Jungle's merged 2vs2 bracket is a third bracket id `mixed_2v2`; dancer categories stay `newbie_1v1` / `pro_2v2`.

**Tech Stack:** React 19, TypeScript, Vite 8, Firebase/Firestore, bun test.

**Spec:** `docs/superpowers/specs/2026-12-09-tournament-format-config-design.md`

## Global Constraints

- Without `VITE_TOURNAMENT_FORMAT` (or `xu-tra`), behaviour and stored data are exactly as today; all existing unit tests pass unchanged.
- `domain/` imports nothing from React, Firebase or `import.meta.env`.
- Stored ids unchanged: `newbie_1v1`, `pro_2v2`, `match-<bracket>-<stage>-<n>`, vote docs `r1..r5`.
- Jungle: 5 judges; one prelim floor of all 5 (/500); Top 16 per category; Top 16 1vs1 1 round; mixed team draw (1 Newbie + 1 Pro, 8 teams, starts empty); Top 8 2 rounds, semi 2, final 3; votes Red/Blue/Draw (Draw yellow); round = more votes, equal = draw; match = more round wins, equal = one tie-break; tie-break has no Draw and cannot be confirmed while level.
- Repo text in English; UI copy in Vietnamese.

## Review Focus

1. A Draw vote arriving on a tie-break round (stale client): counts for no one; rules reject it.
2. A Jungle tie-break with Red = Blue (judge missing): `confirmRound` returns `null`, reveal keeps the match ongoing.
3. Xứ Trà even split (only possible with a missing judge) still goes to Red.
4. Mixed team draw saved with an empty slot: save is refused, no matches seeded.
5. Jungle single floor: a dancer with an even SBD still gets the 5 judges (rules fallback and `panelOf`).

---

### Task 1: Format type and presets

**Files:** Create `src/domain/format.ts`, `src/domain/format.test.ts`, `src/services/tournamentFormat.ts`; modify `src/domain/types.ts`, `.env.example`, `src/vite-env.d.ts`.

**Produces:**
- `types.ts`: `export type BracketId = CategoryType | 'mixed_2v2'`; `BattleMatch.category: BracketId`; `StageState.category: BracketId`; vote value `'draw'`; `BattleRound.winner?: 'red' | 'blue' | 'draw' | null`; `BattleRound.drawVotesCount?: number`.
- `format.ts`:
  ```ts
  interface StageFormat { stage: RoundStage; name: string; rounds: number }
  interface BracketFormat { id: BracketId; label: string; titlePrefix: string; teams: boolean; source: 'prelim' | 'draw'; stages: StageFormat[] }
  interface CategoryFormat { id: CategoryType; label: string; sbdPrefix: 'N' | 'P'; qualify: number }
  interface TeamDrawFormat { bracket: BracketId; mixed: boolean; teams: number } // mixed: one dancer of each category, from the 'prelim' brackets' last-stage winners; else pairs of the bracket's own category qualifiers
  interface TournamentFormat { id: 'xu-tra' | 'jungle'; judgeCount: number; panels: PrelimPanels; categories: CategoryFormat[]; brackets: BracketFormat[]; teamDraw: TeamDrawFormat; drawVotes: boolean }
  export const XU_TRA: TournamentFormat; export const JUNGLE: TournamentFormat;
  export const formatById(id: string | undefined): TournamentFormat // unknown/empty -> XU_TRA
  export const bracketOf(f, id: BracketId): BracketFormat | undefined
  export const stageOf(f, id: BracketId, stage: RoundStage): StageFormat | undefined
  export const qualifyOf(f, c: CategoryType): number
  export const isSingleFloor = (p: PrelimPanels) => p.B.length === 0
  ```
  XU_TRA values copied from today's `ROUNDS_BY_STAGE`, titles (`KID NEWBIE • 1vs1`, `KID PRO • 2vs2`), stage names, `DEFAULT_PANELS`, 9 judges, qualify 32, teamDraw `{bracket:'pro_2v2', mixed:false, teams:16}`, drawVotes false.
  JUNGLE: 5 judges; panels `{A:['gk-1'..'gk-5'], B:[], aIsOdd:true}`; categories qualify 16; brackets newbie_1v1 (`NEWBIE • 1vs1`, prelim, [top16 'Top 16' 1]), pro_2v2 (`PRO • 1vs1`, prelim, [top16 1]), mixed_2v2 (`2vs2`, teams, draw, [top8 'Top 8' 2, top4 'Bán kết' 2, final 'Chung kết' 3]); teamDraw `{bracket:'mixed_2v2', mixed:true, teams:8}`; drawVotes true.
- `services/tournamentFormat.ts`: `export const FORMAT = formatById(import.meta.env.VITE_TOURNAMENT_FORMAT)`.

- [ ] Test `format.test.ts`: `formatById(undefined) === XU_TRA`, `formatById('jungle') === JUNGLE`; XU_TRA rounds per stage equal `[1,1,1,2,2]` newbie and `[2,2,4,4]` pro; JUNGLE mixed rounds `[2,2,3]`, `qualifyOf(JUNGLE,'pro_2v2') === 16`, `isSingleFloor(JUNGLE.panels)`.
- [ ] Implement, `bun run test` passes, `bun run lint` passes (type widening may surface errors to fix in later tasks: fix only types here).
- [ ] Commit `feat(format): tournament format presets`.

### Task 2: Draw votes in battle rules

**Files:** `src/domain/battle.ts`, `src/domain/model.ts` (`applyVotes`, `Votes`, `JudgeBallot`, `toJudgeBallot`), `src/domain/battle.test.ts`.

**Produces:** `type RoundResult = Side | 'draw'`; `confirmRound(m, roundNumber, now, drawVotes = false)`; `revealAllRounds(m, now, drawVotes = false)`; `RoundOutcome.roundWinner: RoundResult`.

Round result: `drawVotes` false → today (`red >= blue ? red : blue`). `drawVotes` true → regulation: more votes wins, equal → `'draw'`; tie-break: more votes wins, equal → `confirmRound` returns `null`, `revealAllRounds` leaves that tie-break unconfirmed and the match ongoing. Draw votes never count for a side. A drawn round adds to neither `roundWins*`. `applyVotes` also sets `drawVotesCount`.

- [ ] Tests (all `drawVotes = true` unless stated): `4 red 3 blue 2 draw -> red`; `2 red 2 blue 1 draw -> round draw`; `red wins r1, r2 draw -> red wins match`; `r1 draw, r2 draw -> tie-break`; `tie-break 2-2 (1 missing) -> confirmRound null`; `draw vote in tie-break counts for no one`; `revealAllRounds with level tie-break keeps match ongoing`; existing Xứ Trà tests untouched and passing.
- [ ] Implement; `bun run test` passes.
- [ ] Commit `feat(battle): draw votes and drawn rounds`.

### Task 3: Brackets driven by the format

**Files:** `src/domain/seed.ts` (`createInitialMatch`), `src/domain/battle.ts` (`advanceBracket`, seeding), `src/domain/model.ts` (`STAGE_ORDER`, `sortMatches`, `matchSlug`), tests in `battle.test.ts`.

**Produces:**
- `createInitialMatch(category: BracketId, stage, matchNumber, red, blue, format = XU_TRA)`: rounds and names from `stageOf`, title `${titlePrefix} • ${stage name} • Trận NN`.
- `seedFromPrelim(format, category: CategoryType, ranked: Dancer[]): BattleMatch[]` – first stage of the category's bracket, N = qualify, 1 vs N, 2 vs N-1, … (replaces `seedNewbieTop32`, which stays as a thin wrapper for its tests).
- `seedTeamBracket(format, teams: Team2v2[]): BattleMatch[]` – first stage of `teamDraw.bracket`, team 1 vs 2, 3 vs 4 (replaces `seedProTop16`, kept as wrapper).
- `advanceBracket(matches, format = XU_TRA)`: walks each bracket's `stages` in order instead of `NEXT_STAGE`/`CATEGORIES`.
- `mixedDrawPools(format, matches): { newbie: Dancer[]; pro: Dancer[] } | null` – winners of the last stage of each `prelim` bracket; null until all those matches are finished.
- `isTeamMatch(m)` = `m.sideRed.dancers.length > 1 || m.sideBlue.dancers.length > 1`.
- `matchSlug`: `newbie_1v1 -> newbie`, `pro_2v2 -> pro`, `mixed_2v2 -> doi`.

- [ ] Tests: Xứ Trà seeding/advance tests unchanged; Jungle: `seedFromPrelim` gives 8 matches of 1 round, 1 vs 16; finished Jungle newbie top16 does **not** create a top8; mixed top8 finished → 2 top4 matches of 2 rounds → final of 3 rounds; `mixedDrawPools` null until 16 top16 matches finished, then 8 + 8 winners.
- [ ] Implement; tests pass.
- [ ] Commit `feat(bracket): stages and seeding from the format`.

### Task 4: Prelim from the format

**Files:** `src/domain/model.ts` (`panelOf`, `recalculateDancers`, cut-off functions, `PANEL_SIZE`), `src/domain/prelim.test.ts`, `firestore.rules` (panel fallback, draw vote).

**Produces:** `panelOf` returns `'A'` when `isSingleFloor(panels)`; `recalculateDancers(list, panels, qualify = 32)` – max = `panel size * 100`, `isQualifiedTop32 = idx < qualify`; `PANEL_SIZE` removed in favour of the dancer's panel length. Cut-off functions already take `qualify`; callers pass `qualifyOf(FORMAT, c)`.

Rules: panel fallback `panels.B.size() == 0 ? 'A' : parity`; vote value `in ['red','blue']`, or `'draw'` when `round.get('isTieBreak', false) == false`.

- [ ] Tests: single floor: even SBD → panel A, 5 judges, total of five 100s = 500; `recalculateDancers(..., 16)` qualifies 16.
- [ ] Implement; tests pass.
- [ ] Commit `feat(prelim): single floor and qualify count from the format`.

### Task 5: Wire state and views

**Files:** `src/state/TournamentContext.tsx`, `src/state/useStage.ts`, `src/domain/seed.ts` (judges), and every view in the grep audit (`'newbie_1v1'|'pro_2v2'`, `32`, `9 GK`).

- Judges: `DEFAULT_JUDGES.slice(0, FORMAT.judgeCount)`; default panels `FORMAT.panels`.
- `lockTop32(c)`: bracket `source === 'prelim'` → `seedFromPrelim`; else (Xứ Trà pro) → team shuffle as today. Calls pass `drawVotes: FORMAT.drawVotes` to confirm/reveal and `FORMAT` to `advanceBracket`.
- `saveProLineup` → `saveTeamLineup(pairs)` seeding `seedTeamBracket` into `teamDraw.bracket`; dancer lookup over both lists; refuses a pair with an empty slot.
- `replaceMatchSide`: team vs dancer by `isTeamMatch`.
- Category tabs (bracket, LED control, guest bracket, MC) map over `FORMAT.brackets`; every `m.category === 'pro_2v2'` meaning "team" → `isTeamMatch(m)`.
- Copy with fixed numbers (`Top 32`, `9 GK`, `4 giám khảo`, format line in BracketView) uses `FORMAT` values.
- Vote cells (operator, LED 16:9 + arch, guest, judge portal): `'draw'` = yellow (`bg-yellow-400 text-black`), label `Hoà`; round result line shows `Hoà`.
- Judge portal: a third `Hoà` button when `FORMAT.drawVotes` and the round is not a tie-break.
- TeamDrawView, mixed format: slots start empty; each team row = one Newbie select + one Pro select from `mixedDrawPools`; "Ghép ngẫu nhiên" fills only empty slots; save disabled until all 8 teams are full.
- [ ] `bun run lint`, `bun run test`, `bun run build` pass.
- [ ] Manual check: `VITE_TOURNAMENT_FORMAT=jungle bun run dev` on emulator sample data: prelim, lock, top16, draw, mixed bracket, judge Draw button.
- [ ] Commit `feat: views follow the tournament format`.

### Task 6: Jungle sample data, env, docs

**Files:** `src/domain/sampleData.ts` (counts and seeding through the format), `.env.production` (`VITE_TOURNAMENT_FORMAT=jungle`, on `event/jungle` only), `docs/jungle-setup.md` (new section "Thể thức Jungle"), `agent.md` glossary line.

- [ ] Sample data uses `FORMAT` (judges, panels, qualify, seeding) so `bun run db seed` rehearses Jungle.
- [ ] `bash scripts/check.sh` passes.
- [ ] Commit (product parts on `codebase-v1`, merged into `event/jungle`; env + Jungle doc on `event/jungle`), push both.
