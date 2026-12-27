import type { Dancer, Team2v2 } from './types';
import { PAIR_ENTRIES } from './format';

// Chợ Thái pair prelim: each drawn team performs and is scored as one. The prelim, its ranking, tie-break and
// screens all work on dancer records, so each team gets one entry record in the PAIR_ENTRIES list (teamId links
// it back), made when the draw is saved. Pure: no React or Firebase.

const pad = (n: number) => String(n).padStart(2, '0');

export const entryIdOf = (team: Pick<Team2v2, 'id'>) => `entry-${team.id}`;

/**
 * One prelim entry per team: SBD Đ01, Đ02… (the team number), the team's name, its dancers' names as the club line.
 * An entry whose team still has the same two dancers keeps its scores, tie-break and flags; any other starts afresh.
 */
export function pairEntries(teams: Team2v2[], previous: Dancer[], now: number): Dancer[] {
  return teams.map((t): Dancer => {
    const id = entryIdOf(t);
    const members = [t.dancer1.id, t.dancer2.id].join('+');
    const old = previous.find((d) => d.id === id);
    const kept = old && old.memberIds?.join('+') === members ? old : undefined;
    return {
      ...(kept ?? { prelimScores: {}, prelimScoreTotal: 0, prelimScoreAvg: 0 }),
      id,
      teamId: t.id,
      memberIds: [t.dancer1.id, t.dancer2.id],
      sbd: `Đ${pad(t.teamNumber)}`,
      checkedInAt: kept?.checkedInAt ?? now,
      name: t.name,
      crew: `${t.dancer1.name} & ${t.dancer2.name}`,
      gender: t.dancer1.gender,
      category: PAIR_ENTRIES,
    };
  });
}

/** The teams of these entries, in the entries' order (a ranking), skipping any whose team is gone. */
export const teamsOfEntries = (entries: Dancer[], teams: Team2v2[]): Team2v2[] =>
  entries.flatMap((e) => teams.find((t) => t.id === e.teamId) ?? []);

/** The entry shows its team's photo and dancers' photos (prelim screens read dancer photos). */
export function withTeamPhoto(entry: Dancer, teams: Team2v2[]): Dancer {
  const team = entry.teamId ? teams.find((t) => t.id === entry.teamId) : undefined;
  if (!team) return entry;
  const members = [team.dancer1, team.dancer2].map(({ name, avatarUrl }) => ({ name, avatarUrl }));
  const photo = team.teamPhotoUrl || team.dancer1.avatarUrl || team.dancer2.avatarUrl;
  return photo ? { ...entry, members, avatarUrl: photo, halfBodyUrl: team.teamPhotoUrl || entry.halfBodyUrl } : { ...entry, members };
}
