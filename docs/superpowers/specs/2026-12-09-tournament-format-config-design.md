# Tournament format as configuration: design

Date: 2026-12-09. Branch: work lands on `codebase-v1` (product), the Jungle preset is selected on `event/jungle`.

## Intent

CTBattle's tournament format is hard-coded for its first event (HipHop Xứ Trà): Newbie 1vs1 from Top 32, Pro 2vs2
teams drawn among Pro dancers from Top 16, 9 judges, prelim panels A/B of 4, Red/Blue votes only. About 34 files
depend on it. The next event, **Jungle**, has a different format. The product rule is that nothing about a particular
event lives in the code (`agent.md`), so the format becomes data: a typed preset per event, chosen per deployment.
Xứ Trà must behave exactly as today with its preset. Jungle gets a preset and a setup section in
`docs/jungle-setup.md`.

## The Jungle format (decided with the organiser)

- Two categories, **Newbie** and **Pro**. A dancer registers in one only.
- **Judges: 5** (GK 01 to GK 05).
- **Prelim:** one floor, no A/B panels. All 5 judges score every dancer, 0-100 each, total /500. Each category keeps
  its **Top 16**. A tie across the cut-off uses the existing cut-off tie-break (all prelim judges score one more
  round, then judges' pick), with 16 in place of 32.
- **Top 16, 1vs1 inside each category, 1 round.** Seeding by prelim rank: 1 vs 16, 2 vs 15, ...
- **Team draw:** the 8 winners of Newbie and the 8 of Pro are paired at random, **one Newbie + one Pro per team**,
  giving 8 teams. The existing team draw screen is reused with this pairing rule. **The draw starts empty**: the
  admin drags dancers into the slots by hand or uses the random-pairing button (fills the empty slots, one Newbie
  and one Pro per team). A withdrawal before the draw is not handled by the app: the organiser decides on the spot
  and the admin edits the slots or uses the existing replace-side incident.
- **From Top 8: 2vs2 knockout.** Top 8: 2 rounds, semi-final: 2 rounds, final: 3 rounds. Teams paired in draw order
  (team 1 vs 2, 3 vs 4, ...), winners advance as today.
- **Votes:** each judge votes **Red, Blue or Draw**. Draw is shown in **yellow**.
  - A round: the side with more votes wins; Draw votes count for no one; equal Red and Blue votes make the round a
    **draw**. Example: 4 Red, 3 Blue, 2 Draw → Red.
  - A match: more round wins wins; a drawn round counts for no one (Red wins one round, the other is drawn → Red).
    Equal round wins after the regulation rounds → **one tie-break round**.
  - The tie-break round has **no Draw button**: Red or Blue only. 5 judges, so it always has a winner.

## Goals

- One `TournamentFormat` type describes a whole format; presets `xuTra` and `jungle` exist in code.
- The deployment picks a preset with `VITE_TOURNAMENT_FORMAT` (default `xu-tra`), like the `VITE_EVENT_*` branding.
- Every place that hard-codes 32, 16, 9 judges, panels, rounds per stage, category list, or Red/Blue-only votes reads
  the active format instead.
- `docs/jungle-setup.md` gets a section: how the format is set, what the Jungle preset says, how to check it before
  the event (rehearsal on dev data).

## Non-goals

- No admin screen to edit the format (possible later, storing the same shape in Firestore).
- No formats beyond knockout brackets (no group stage, no round robin).
- No change to branding, media, Firebase setup.

## Anti-goals

- Xứ Trà (`main`) changing behaviour in any way, or its stored Firestore data needing migration.
- The format changing mid-event (it is fixed per build).
- A draw vote being possible in a tie-break round.

## Constraints

- `domain/` stays pure (no React/Firebase); the format type and presets live there; reading the env var lives in
  `services/` (like `branding.ts`).
- Stored data stays compatible: category ids `newbie_1v1` / `pro_2v2`, match ids (`pro-top16-01`), vote docs.
- `firestore.rules` cannot read Vite env vars: judge-id patterns, prelim panel defaults and allowed vote values are
  hard-coded there. Rules must accept `'draw'` for regulation rounds, and the per-dancer prelim judge check must work
  for a single floor. Rules may differ per branch (Jungle commits its own), but prefer rules that accept both formats.
- Tests: unit tests for domain logic (`bun run test`), `bash scripts/check.sh` must pass, e2e on emulators stay green
  for the Xứ Trà preset.

## Approaches considered

1. **Typed presets in code, chosen by env var (picked).** Type-checked, unit-tested, can't be changed by mistake
   during an event; Xứ Trà keeps working by default. Cost: changing a format means a code change and redeploy.
2. Format stored in Firestore with an admin editor. Most flexible, but needs a screen, rules, validation, and risks
   a mid-event change breaking the bracket. Can be layered on 1 later using the same type.
3. A general tournament engine (any stage graph). Far more than two knockout formats need.

The organiser chose 1.

## Shape of the format (decided)

A format states, at least:

- `judges`: how many (ids `gk-1`..`gk-N`).
- `categories`: id, label, short SBD prefix (`N`, `P`), whether they compete.
- `prelim`: floors/panels (Xứ Trà: A/B of 4 by SBD parity; Jungle: one floor of all 5), score scale (100),
  qualifiers per category (32 / 16).
- `stages`: ordered list per bracket; each with stage id (`top32`..`final`), display name, `1v1` or `2v2`,
  regulation rounds. Draw votes are allowed or not for the whole format (Jungle: every stage).
- Where 2vs2 teams come from: Xứ Trà: drawn among a category's prelim qualifiers (Pro Top 16 teams of 2 Pro);
  Jungle: after the 1vs1 Top 16 of both categories, a cross-category draw of one Newbie + one Pro.
- Round/match rules: round winner = more votes, equal = draw (Jungle) vs. even split goes to red (Xứ Trà, 9 judges,
  never level). Keep Xứ Trà's exact results.

## Calls made in review (designer's calls, open to the organiser)

- **Level tie-break** (a judge missing, so e.g. 2-2): a tie-break round cannot be confirmed while Red and Blue
  votes are level; the operator screen says so and waits. Xứ Trà keeps "even split goes to red" (9 judges).
- **Draw in a tie-break** is prevented in the judge portal (no button) and in the domain (a `'draw'` vote in a
  tie-break round counts for no one, so it cannot settle it). Firestore rules reject it too: they already read the
  match on every vote, so they check the round's `isTieBreak`.
- **Rules:** `codebase-v1` and `event/jungle` rules accept `'draw'` votes; `main` (Xứ Trà live) is not touched.
  The prelim judge check reads the floors from `meta/current` as today, with a one-floor shape for Jungle.
- **Category ids** stay `newbie_1v1` / `pro_2v2` (labels come from the format). Nothing may infer 1vs1 or 2vs2 from
  the id: the stage config says it. The builder audits every place that does (`seedProTop16`, team-only views).

## Left to the builder

- Exact type names, file layout (e.g. `src/domain/format/` with `types.ts`, `xu-tra.ts`, `jungle.ts`), and how the
  active format reaches components (context vs. module import).
- The merged Jungle 2vs2 bracket is a third bracket id `mixed_2v2` next to the two categories (decided while
  planning); dancer categories stay two.
- How bracket/LED views lay out a Top 16 1vs1 per category followed by an 8-team bracket.
- Sample data (`sampleData.ts`, `bun run db seed`) generating Jungle-shaped data when the Jungle preset is active,
  so the rehearsal works.
- Vote type: add `'draw'` to the vote values; `BattleRound.winner` may be `'draw'`; LED/judge/guest UIs show it in
  yellow; the judge portal hides the Draw button in tie-break rounds and when the stage disallows draws.
- Wording of the new `docs/jungle-setup.md` section (Vietnamese, like the rest of that file).
