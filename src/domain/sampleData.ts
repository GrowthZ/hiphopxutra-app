// Sample data for the rehearsal event, built with the app's own domain functions so documents look exactly like
// the ones the admin client writes. Used by the admin page "Tổng duyệt" and by `bun run db seed <stage> --dev`.
// All names are made up (rules.md: no real dancer data in the repo). The same fixed random seed is used for every
// stage, so the same dancers move from one stage to the next: registration → check-in → prelim → Top 32 → battle.

import { matchToDoc, dancerToDoc, teamToDoc, panelOf, PrelimPanels, recalculateDancers, cutoffTie, toPublicDancer, applyVotes, matchVotesToDoc, sortMatches, toPublicVotes, Votes } from './model';
import { advanceBracket, byeSpreadOrder, confirmRound, mixedDrawPools, seedFromPrelim, seedRankedTeams, seedTeamBracket } from './battle';
import { pairEntries, teamsOfEntries } from './pairDraw';
import { DEFAULT_JUDGES } from './seed';
import { TournamentFormat, XU_TRA, qualifyOf } from './format';
import type { BattleMatch, CategoryType, Dancer, Judge, RoundStage, Team2v2 } from './types';

// 'chot-top32' is the prelim cut-off stage whatever the Top N; 'boc-tham' (Jungle only) is the Top 16 played, the
// mixed team draw still to do.
export const SEED_STAGES = ['dang-ky', 'check-in', 'prelim', 'chot-top32', 'battle', 'boc-tham', 'tu-ket', 'ban-ket', 'chung-ket'] as const;
export type SeedStage = (typeof SEED_STAGES)[number];

const STAGE_ORDER: RoundStage[] = ['top32', 'top16', 'top8', 'top4', 'final'];

/** The stages offered for this format, in order. */
export const seedStagesOf = (format: TournamentFormat): SeedStage[] => {
  if (format.prelimMode) {
    // Chợ Thái: no 'boc-tham' stage (the draw is part of 'battle', or of 'prelim' for a pair prelim)
    return SEED_STAGES.filter((s) => s !== 'boc-tham' && (format.prelimMode !== 'none' || (s !== 'prelim' && s !== 'chot-top32')));
  }
  const teamStages = format.brackets.find((b) => b.id === format.teamDraw.bracket)?.stages.length ?? 0;
  return SEED_STAGES.filter(
    (s) => (s !== 'boc-tham' || format.teamDraw.mixed) && (s !== 'ban-ket' || !format.teamDraw.mixed || teamStages >= 3)
  );
};

/** What each stage means for this format (the admin page "Tổng duyệt"). */
export function seedStageLabels(format: TournamentFormat): Record<SeedStage, string> {
  if (format.prelimMode) return choThaiStageLabels(format);
  const q = Math.max(...format.categories.map((c) => c.qualify));
  const common = {
    'dang-ky': 'Đăng ký (chưa ai check-in)',
    'check-in': 'Check-in xong, chưa chấm',
    prelim: 'Prelim đang chấm (khoảng 70%)',
    'chot-top32': `Prelim chấm xong, có đồng điểm ở ngưỡng Top ${q}`,
  };
  if (format.teamDraw.mixed) {
    const team = format.brackets.find((b) => b.id === format.teamDraw.bracket)?.stages ?? [];
    const name = (i: number) => team[i]?.name ?? '?';
    return {
      ...common,
      battle: `Battle vòng đầu: đã chốt Top ${q}, Top ${q} 1vs1 Newbie và Pro chưa đấu`,
      'boc-tham': `Đã đấu xong Top ${q} 1vs1: sắp bốc thăm ghép đội (1 Newbie + 1 Pro)`,
      'tu-ket': `Đã bốc thăm ${format.teamDraw.teams} đội: sắp vào ${name(0)} 2vs2`,
      'ban-ket': `Đã đấu xong ${name(0)} 2vs2: sắp vào ${name(1)}`,
      'chung-ket': `Đã đấu xong ${name(team.length - 2)}: sắp vào ${name(team.length - 1)} 2vs2`,
    };
  }
  return {
    ...common,
    battle: `Battle vòng đầu: đã chốt Top ${q}, nhánh Newbie Top 32 và Pro Top 16 chưa đấu`,
    'boc-tham': 'Đã đấu xong vòng đầu',
    'tu-ket': 'Đã đấu xong tới Top 16: sắp vào Tứ kết (Top 8)',
    'ban-ket': 'Đã đấu xong Tứ kết: sắp vào Bán kết (Top 4)',
    'chung-ket': 'Đã đấu xong Bán kết: sắp vào Chung kết',
  };
}

export type Docs = Record<string, Record<string, unknown>>; // id -> document

/** How many sample dancers: Newbie only, Pro only, and in both (one entry in each list, same name / club). */
export interface SampleCounts {
  newbie: number;
  pro: number;
  both: number;
}
export const DEFAULT_COUNTS: SampleCounts = { newbie: 45, pro: 45, both: 15 };

/** Default sample sizes: Jungle has a Top 16 per category and nobody in both. */
export const defaultCountsOf = (format: TournamentFormat): SampleCounts =>
  format.prelimMode ? { newbie: 30, pro: 0, both: 0 } : format.singleEntry ? { newbie: qualifyOf(format, 'newbie_1v1') + 14, pro: qualifyOf(format, 'pro_2v2') + 10, both: 0 } : DEFAULT_COUNTS;

const PREFIX: Record<CategoryType, { prefix: string; idPrefix: string; noShow: number }> = {
  newbie_1v1: { prefix: 'N', idPrefix: 'newbie', noShow: 4 },
  pro_2v2: { prefix: 'P', idPrefix: 'pro', noShow: 2 },
};
/** Registered dancers needed before a few of them may miss check-in (40 for a Top 32, 24 for a Top 16). */
export const noShowFrom = (qualify: number) => qualify + 8;
// A few registered dancers never show up at the desk, once the field is big enough to spare them.
const noShowsOf = (cat: CategoryType, count: number, qualify: number) => (count >= noShowFrom(qualify) ? PREFIX[cat].noShow : 0);

const NICKNAMES = [
  'SÓC NÂU', 'MÈO MUN', 'TÔM HÙM', 'GIÓ LỐC', 'BÃO CÁT', 'SAO BĂNG', 'CHÂU CHẤU', 'BẮP RANG', 'ỚT CAY', 'BẠC HÀ',
  'KIWI', 'MANGO', 'PEPPER', 'ROCKET', 'PIXEL', 'TURBO-K', 'NINJA-T', 'ZIGZAG', 'BOUNCE', 'LOOP',
  'ECHO', 'GLITCH', 'NOVA-X', 'ORBIT', 'COMET', 'HELIX', 'RADAR', 'SPIN-Z', 'TWIST', 'BLINK',
  'CRUSH', 'DRIFT', 'FLINT', 'GECKO', 'HAWK', 'IGLOO', 'JOLT', 'KOALA', 'LYNX', 'MOCHI',
  'NACHO', 'OTTER', 'PANDA-B', 'QUARTZ', 'RAVEN', 'SALSA', 'TOFU', 'UMBRA', 'VOLT', 'WASABI',
  'YETI', 'ZEN', 'ACORN', 'BISCUIT', 'CACTUS', 'DOMINO', 'EMBER', 'FALCON', 'GINGER', 'HONEY',
  'INDIGO', 'JUNO', 'KARMA', 'LEMON', 'MAPLE', 'NIMBUS', 'OLIVE', 'PRISM', 'QUILL', 'RIPPLE',
  'SPROUT', 'TANGO', 'UNO', 'VIVID', 'WAFFLE', 'XENON', 'YOYO', 'ZESTY', 'ATLAS', 'BOLT', 'CINDER', 'DUSK',
  'CÀ PHÊ', 'BÁNH BAO', 'XOÀI XANH', 'CHÈ KHÚC', 'SẤM SÉT', 'MƯA RÀO', 'HẠT TIÊU', 'ĐOM ĐÓM', 'BỌ NGỰA', 'CÁ CHÉP',
  'AMBER-K', 'BREEZE', 'COCOA', 'DYNAMO', 'ESPRESSO', 'FIZZ', 'GROOVE', 'HUSTLE', 'JAZZ', 'KOMBU',
  'LOTUS', 'MAMBO', 'NOODLE', 'OREO', 'POPCORN', 'RUMBA', 'SWIRL', 'TIDAL', 'VELVET', 'WHIZ',
];
const FAMILY = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Vũ', 'Đặng', 'Bùi', 'Đỗ', 'Ngô', 'Dương', 'Lý'];
const MIDDLE_M = ['Văn', 'Minh', 'Đức', 'Gia', 'Quang', 'Hữu'];
const MIDDLE_F = ['Thị', 'Ngọc', 'Thu', 'Khánh', 'Bảo', 'Diệu'];
const GIVEN_M = ['An', 'Bình', 'Khôi', 'Long', 'Nam', 'Phúc', 'Quân', 'Sơn', 'Tùng', 'Vinh', 'Huy', 'Đạt'];
const GIVEN_F = ['Anh', 'Chi', 'Hà', 'Linh', 'Mai', 'Ngân', 'Thảo', 'Trang', 'Vy', 'Yến'];
// Made-up crews, Vietnamese and international, of every style
const CREWS = [
  'Phố Cổ Crew', 'Long Biên Movers', 'Tây Hồ Groovers', 'Hà Đông Steppers', 'Cầu Giấy Kids', 'Hoàn Kiếm Soul',
  'Sài Gòn Fresh', 'Đà Nẵng Waves', 'Hải Phòng Hype', 'Huế Underground', 'Cần Thơ Flow', 'Thái Nguyên Breakers',
  'Urban Jungle', 'Funky Monkeys', 'Night Owls', 'Soul Kitchen', 'Groove Republic', 'Concrete Kids',
  'Seoul Motion (KR)', 'Bangkok Bounce (TH)', 'Tokyo Footwork (JP)', 'Manila Groove (PH)', 'KL Rhythm (MY)',
  'Lion City Vibe (SG)', 'Paris Funk (FR)', 'Popping Family HN', 'Waacking Queens', 'Krump Fam', 'House Nation',
  'Locking Lab', 'Hip Hop Academy', 'Animation Club',
];

/** Small deterministic PRNG (mulberry32): same data on every run. */
function prng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const plain = (v: unknown) => JSON.parse(JSON.stringify(v)) as Record<string, unknown>;
const pad3 = (n: number) => String(n).padStart(3, '0');

function shuffle<T>(list: T[], rnd: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const STAGE_INDEX = (s: SeedStage) => SEED_STAGES.indexOf(s);

type Person = Pick<Dancer, 'name' | 'realName' | 'crew' | 'gender'>;

/** A dancer of the real event, copied into the rehearsal with their photo ("Dùng danh sách thí sinh thật"). */
export type RealDancer = Person & Pick<Dancer, 'avatarUrl' | 'halfBodyUrl' | 'avatarCrop'>;

function person(nick: string, rnd: () => number, breaking: boolean): Person {
  const female = rnd() < 0.3;
  const pick = <T,>(l: T[]) => l[Math.floor(rnd() * l.length)];
  return {
    name: breaking ? `${female ? 'BGIRL' : 'BBOY'} ${nick}` : nick, // an all-style event has no BBOY / BGIRL
    realName: `${pick(FAMILY)} ${pick(female ? MIDDLE_F : MIDDLE_M)} ${pick(female ? GIVEN_F : GIVEN_M)}`,
    crew: rnd() < 0.9 ? pick(CREWS) : undefined, // a few without a club: the app hides the field
    gender: female ? 'female' : 'male',
  };
}

/** One category through the stages. Returns the dancers (scored as far as the stage goes) and the SBD counter. */
function category(cat: CategoryType, stage: SeedStage, rnd: () => number, people: Person[], panels: PrelimPanels, qualify: number) {
  const { prefix, idPrefix } = PREFIX[cat];
  const count = people.length;
  const noShow = noShowsOf(cat, count, qualify);
  const at = STAGE_INDEX(stage);

  let dancers: Dancer[] = people.slice(0, count).map((p, i) => ({
    ...p,
    id: `${idPrefix}-${pad3(i + 1)}`,
    sbd: '',
    category: cat,
    prelimScores: {},
    prelimScoreTotal: 0,
    prelimScoreAvg: 0,
  }));

  // Check-in: everyone but the no-shows, in a random arrival order, from 07:30 on the day.
  const arrivals = shuffle(dancers, rnd).slice(0, count - noShow);
  const skill = new Map(dancers.map((d) => [d.id, 62 + rnd() * 30]));
  if (at >= STAGE_INDEX('check-in')) {
    const start = new Date('2026-11-01T07:30:00+07:00').getTime();
    arrivals.forEach((a, k) => {
      const sbd = `${prefix}${pad3(k + 1)}`;
      Object.assign(a, { sbd, panel: panelOf(sbd, panels) ?? undefined, checkedInAt: start + k * 75_000 });
    });
  }

  // Prelim, called in SBD order. 'prelim' = still running: 70% fully scored, 4 half scored, the rest waiting.
  if (at >= STAGE_INDEX('prelim')) {
    const order = [...arrivals].sort((x, y) => x.sbd.localeCompare(y.sbd));
    const done = at >= STAGE_INDEX('chot-top32') ? order.length : Math.floor(order.length * 0.7);
    order.forEach((d, k) => {
      const judges = d.panel ? panels[d.panel] : [];
      const scored = k < done ? judges : k < done + 4 ? judges.slice(0, 2) : [];
      d.prelimScores = Object.fromEntries(
        scored.map((j) => [j, Math.min(99, Math.max(50, Math.round(skill.get(d.id)! + (rnd() - 0.5) * 8)))])
      );
    });
  }

  // Full prelim: a 3-way tie across the cut-off (ranks N to N+2) so the tie-break can be rehearsed.
  if (at >= STAGE_INDEX('chot-top32')) {
    const ranked = recalculateDancers(dancers, panels, qualify);
    const target = Object.values(ranked[qualify - 1].prelimScores);
    for (const d of [ranked[qualify], ranked[qualify + 1]]) {
      const judges = panels[d.panel!];
      d.prelimScores = Object.fromEntries(judges.map((j, i) => [j, target[i]]));
    }
    dancers = dancers.map((d) => ranked.find((r) => r.id === d.id) ?? d);
  }

  // Battle: the tie-break has been scored by every prelim judge and the category is locked.
  if (at >= STAGE_INDEX('battle')) {
    const tied = cutoffTie(recalculateDancers(dancers, panels, qualify), qualify);
    const all8 = [...panels.A, ...panels.B];
    tied.forEach((t, i) => {
      const d = dancers.find((x) => x.id === t.id)!;
      d.tieBreak = true;
      d.tieBreakScores = Object.fromEntries(all8.map((j, k) => [j, 70 + i * 3 + (k % 3)])); // distinct totals
    });
  }

  return { dancers: recalculateDancers(dancers, panels, qualify), issued: at >= STAGE_INDEX('check-in') ? arrivals.length : 0 };
}

/** A local sample photo (scripts/sample-photos.ts): half-body cut-out + avatar, BBOY or BGIRL. */
export type SamplePhoto = Pick<Dancer, 'halfBodyUrl' | 'avatarUrl'> & { gender: Dancer['gender'] };

/**
 * Gives every dancer a photo of their gender, in turn, so neighbours in the list (and the two members of a team,
 * handed out back to back) get different ones. A dancer entered in both categories keeps the same photo.
 */
function givePhotos(dancers: Dancer[], photos: SamplePhoto[], byName: Map<string, SamplePhoto>, turn: Record<string, number>) {
  for (const d of dancers) {
    let photo = byName.get(d.name);
    if (!photo) {
      const pool = photos.some((p) => p.gender === d.gender) ? photos.filter((p) => p.gender === d.gender) : photos;
      photo = pool[(turn[d.gender] = (turn[d.gender] ?? -1) + 1) % pool.length];
      byName.set(d.name, photo);
    }
    Object.assign(d, { halfBodyUrl: photo.halfBodyUrl, avatarUrl: photo.avatarUrl });
  }
}

/**
 * A drawn portrait for a sample dancer: DiceBear "Notionists" (CC0, no attribution needed), seeded by the name so a
 * dancer in both categories keeps the same face. The avatar gets a soft background; the half-body one (LED, cards)
 * stays transparent like the real cut-out photos.
 */
const PORTRAIT = 'https://api.dicebear.com/9.x/notionists/svg';
const drawnPortrait = (name: string) => {
  const seed = encodeURIComponent(name);
  return {
    avatarUrl: `${PORTRAIT}?seed=${seed}&backgroundColor=b6e3f4,c0aede,d1d4f9,ffd5dc,ffdfbf`,
    halfBodyUrl: `${PORTRAIT}?seed=${seed}`,
  };
};

const PLAYED_AT = new Date('2026-11-01T14:00:00+07:00').getTime(); // long past: no LED replays a win from it

/**
 * Plays a battle out: every judge votes each round (one side is the favourite; with draw votes, now and then a Draw),
 * rounds are announced in turn, and a level score goes to the tie-break, exactly as the operator's "Công bố" does.
 * The votes land in `votes`.
 */
function playMatch(m: BattleMatch, judgeIds: string[], rnd: () => number, votes: Record<string, Votes>, drawVotes = false): BattleMatch {
  const redShare = rnd() < 0.5 ? 0.68 : 0.32;
  const cast: Votes = {};
  let match = m;
  while (match.status !== 'finished') {
    const round = match.currentRound;
    const tieBreak = Boolean(match.rounds.find((r) => r.roundNumber === round)?.isTieBreak);
    const ballot = () => (drawVotes && !tieBreak && rnd() < 0.12 ? 'draw' : rnd() < redShare ? 'red' : 'blue');
    cast[`r${round}`] = Object.fromEntries(judgeIds.map((j) => [j, ballot()]));
    let outcome = confirmRound(applyVotes(match, cast), round, PLAYED_AT, drawVotes);
    if (!outcome && tieBreak) {
      // A level tie-break (odd judges never are, but just in case): the first judge goes red.
      cast[`r${round}`] = { ...cast[`r${round}`], [judgeIds[0]]: 'red' };
      outcome = confirmRound(applyVotes(match, cast), round, PLAYED_AT, drawVotes);
    }
    if (!outcome) break;
    match = outcome.match;
  }
  votes[m.id] = cast;
  return match;
}

/** Why these counts can't make that stage (a Vietnamese message for the admin page), or null when they can. */
export function sampleCountsProblem(stage: SeedStage, { newbie, pro, both }: SampleCounts, format: TournamentFormat = XU_TRA): string | null {
  if ([newbie, pro, both].some((n) => !Number.isInteger(n) || n < 0)) return 'Số thí sinh phải là số nguyên không âm.';
  if (format.prelimMode) return choThaiCountsProblem(stage, newbie + pro + both, format);
  if (format.singleEntry && both > 0) return 'Giải này mỗi thí sinh chỉ thi 1 bảng (Newbie hoặc Pro).';
  if (newbie + pro + both > NICKNAMES.length) return `Tối đa ${NICKNAMES.length} thí sinh mẫu (tổng các ô).`;
  // Each category needs its Top N bracket; from the cut-off on, ranks N to N+2 for the tie.
  for (const [label, count, cat] of [
    ['Newbie', newbie + both, 'newbie_1v1'],
    ['Pro', pro + both, 'pro_2v2'],
  ] as const) {
    const qualify = qualifyOf(format, cat);
    const needed = presentNeeded(stage, qualify);
    const present = count - noShowsOf(cat, count, qualify);
    if (present < needed) return `${label} cần ít nhất ${needed} thí sinh có mặt (hiện ${present}): nhánh đấu theo thể thức Top ${qualify}.`;
  }
  return null;
}

/** The event's own judges (names, photos) and prelim panels, so the rehearsal looks like the real day. */
/** Present dancers a stage needs: the Top N bracket, and ranks N to N+2 for the cut-off tie. */
const presentNeeded = (stage: SeedStage, qualify = 32) => (STAGE_INDEX(stage) >= STAGE_INDEX('chot-top32') ? qualify + 2 : qualify);

export interface SampleSetup {
  counts?: SampleCounts;
  /** The real event's dancers instead of sample ones, topped up with sample dancers when a stage needs more. */
  real?: { newbie: RealDancer[]; pro: RealDancer[] };
  judges?: Judge[];
  panels?: PrelimPanels;
  /** The tournament format to rehearse (default Xứ Trà). */
  format?: TournamentFormat;
}

export function buildSeed(
  stage: SeedStage,
  photos: SamplePhoto[] = [],
  { format = XU_TRA, counts = defaultCountsOf(format), judges = DEFAULT_JUDGES.slice(0, format.judgeCount), panels = format.panels, real }: SampleSetup = {}
): Record<string, Docs> {
  if (format.prelimMode) return buildChoThaiSeed(stage, photos, { format, counts, judges, panels, real });
  const problem = real ? null : sampleCountsProblem(stage, counts, format);
  const qNewbie = qualifyOf(format, 'newbie_1v1');
  const qPro = qualifyOf(format, 'pro_2v2');
  if (problem) throw new Error(problem);
  const rnd = prng(2026);
  const nicks = shuffle(NICKNAMES, rnd);
  let newbiePeople: Person[];
  let proPeople: Person[];
  const samples = new Set<string>(); // names of made-up dancers (they get drawn portraits)
  if (real) {
    // The real lists as they are (a dancer in both keeps one name and photo), topped up with sample dancers
    // when there are too few for the stage's bracket.
    const taken = new Set([...real.newbie, ...real.pro].map((p) => p.name));
    const spare = nicks.filter((n) => !taken.has(n) && !taken.has(`BBOY ${n}`) && !taken.has(`BGIRL ${n}`));
    const topUp = (list: Person[], cat: CategoryType) => {
      const out = [...list];
      while (out.length - noShowsOf(cat, out.length, qualifyOf(format, cat)) < presentNeeded(stage, qualifyOf(format, cat))) {
        const p = person(spare.shift()!, rnd, format.breaking);
        samples.add(p.name);
        out.push(p);
      }
      return out;
    };
    newbiePeople = topUp(real.newbie, 'newbie_1v1');
    proPeople = topUp(real.pro, 'pro_2v2');
  } else {
    newbiePeople = nicks.slice(0, counts.newbie + counts.both).map((n) => person(n, rnd, format.breaking));
    const proOnly = nicks.slice(counts.newbie + counts.both, counts.newbie + counts.both + counts.pro);
    // Those who entered both, mixed in among the Pro-only dancers.
    proPeople = shuffle([...shuffle(newbiePeople, rnd).slice(0, counts.both), ...proOnly.map((n) => person(n, rnd, format.breaking))], rnd);
    newbiePeople.concat(proPeople).forEach((p) => samples.add(p.name));
  }
  const newbie = category('newbie_1v1', stage, rnd, newbiePeople, panels, qNewbie);
  const pro = category('pro_2v2', stage, rnd, proPeople, panels, qPro);
  const locked = STAGE_INDEX(stage) >= STAGE_INDEX('battle');

  // Before the lock the bracket is only a placeholder (replaced by "Chốt Top N"), but the collections must not
  // be empty: an admin client would then push its built-in demo bracket, whose dancers don't exist here.
  const judgeIds = judges.map((j) => j.id);
  const votes: Record<string, Votes> = {};
  const play = (all: BattleMatch[], stageId: string) =>
    advanceBracket(all.map((m) => (m.stage === stageId && m.status !== 'finished' ? playMatch(m, judgeIds, rnd, votes, format.drawVotes) : m)), format);
  const team = (i: number, d1: Dancer, d2: Dancer): Team2v2 => ({
    id: `team-${i + 1}`,
    teamNumber: i + 1,
    name: `ĐỘI ${String(i + 1).padStart(2, '0')}`,
    dancer1: d1,
    dancer2: d2,
  });
  // Stages played before each seed stage: Xứ Trà 'tu-ket' = Top 32 + Top 16 played, ...; Jungle 'boc-tham' = Top 16
  // played (draw to do), 'tu-ket' = drawn, then the 2vs2 Top 8 and the semi-final played.
  const playedCount = { 'boc-tham': 1, 'tu-ket': 2, 'ban-ket': 3, 'chung-ket': 4 }[stage as string] ?? 0;
  let teams: Team2v2[] = [];
  let matches: BattleMatch[];

  // The format's stages, biggest first (the event settings may resize the brackets), without the final.
  const stagesOf = (ids: string[]) => {
    const all = format.brackets.filter((b) => ids.includes(b.id)).flatMap((b) => b.stages.map((s) => s.stage));
    return STAGE_ORDER.filter((s) => s !== 'final' && all.includes(s));
  };
  if (!format.teamDraw.mixed) {
    const top = (list: Dancer[]) => list.slice(0, qPro);
    const proPool = locked ? shuffle(top(pro.dancers), rnd) : top(pro.dancers);
    teams = Array.from({ length: format.teamDraw.teams }, (_, i) => team(i, proPool[i * 2], proPool[i * 2 + 1]));
    matches = [...seedTeamBracket(format, teams), ...seedFromPrelim(format, 'newbie_1v1', newbie.dancers.slice(0, qNewbie))];
    // Past the first round: those stages are played out (a tie-break when level) and winners move on.
    for (const roundStage of stagesOf(format.brackets.map((b) => b.id)).slice(0, playedCount)) matches = play(matches, roundStage);
  } else {
    // Jungle: one 1vs1 round for each category with a bracket (Newbie Top N); once played, its winners and the Top N of
    // a category going straight into the draw (Pro) are drawn into teams of one Newbie + one Pro.
    const cats = { newbie_1v1: newbie.dancers.slice(0, qNewbie), pro_2v2: pro.dancers.slice(0, qPro) };
    const withBracket = format.categories.filter((c) => !c.direct).map((c) => c.id);
    matches = withBracket.flatMap((c) => seedFromPrelim(format, c, cats[c]));
    if (playedCount >= 1) for (const s of stagesOf(withBracket)) matches = play(matches, s);
    if (playedCount >= 2) {
      const pools = mixedDrawPools(format, matches, cats)!;
      const [n, p] = [shuffle(pools.newbie_1v1, rnd), shuffle(pools.pro_2v2, rnd)];
      teams = n.map((d, i) => team(i, d, p[i]));
      matches = [...matches, ...seedTeamBracket(format, teams)];
      for (const roundStage of stagesOf([format.teamDraw.bracket]).slice(0, playedCount - 2)) matches = play(matches, roundStage);
    }
  }
  matches = sortMatches(matches);

  // Photos in first-round order (red, then blue; a team's two members back to back), so the two sides of a battle
  // and the members of a team look different on the LED; then everyone else.
  if (photos.length) {
    const all = new Map([...newbie.dancers, ...pro.dancers].map((d) => [d.id, d]));
    const inBattle = matches
      .flatMap((m) => [m.sideRed, m.sideBlue].flatMap((s) => s.dancers.map((d) => all.get(d?.id))))
      .filter((d): d is Dancer => Boolean(d));
    givePhotos([...new Set([...inBattle, ...newbie.dancers, ...pro.dancers])], photos, new Map(), {});
  } else {
    // No local photos (the admin page on production): drawn avatars, one per name, so nobody real is shown.
    // Real dancers keep their own photo (or none, as on the real day).
    for (const d of [...newbie.dancers, ...pro.dancers]) if (samples.has(d.name)) Object.assign(d, drawnPortrait(d.name));
  }

  const byId = <T extends { id: string }>(list: T[], toDoc: (x: T) => object) =>
    Object.fromEntries(list.map((x) => [x.id, plain(toDoc(x))]));

  return {
    newbieDancers: byId(newbie.dancers, dancerToDoc),
    proDancers: byId(pro.dancers, dancerToDoc),
    // The published copies guests and the LED read: there from the start, without waiting for an admin to open /admin.
    publicDancers: {
      ...byId(newbie.dancers, (d) => toPublicDancer(d, locked, panels)),
      ...byId(pro.dancers, (d) => toPublicDancer(d, locked, panels)),
    },
    teams: byId(teams, teamToDoc),
    matches: byId(matches, matchToDoc),
    // Judges' votes of the battles already played, and their published copy (announced rounds are open).
    ...(Object.keys(votes).length
      ? {
          votes: byId(Object.entries(votes).map(([id, rounds]) => ({ id, rounds })), matchVotesToDoc),
          publicVotes: byId(
            matches.filter((m) => votes[m.id]).map((m) => toPublicVotes(m, votes[m.id])),
            matchVotesToDoc
          ),
        }
      : {}),
    judges: byId(judges, (j) => j),
    meta: {
      current: plain({
        id: 'current',
        // The next battle to run (the first one not played yet).
        activeMatchId: (matches.find((m) => m.status !== 'finished') ?? matches[0]).id,
        isNewbieTop32Locked: locked,
        isProTop32Locked: locked,
        prelimPanels: panels,
      }),
    },
    ...(newbie.issued || pro.issued ? { counters: { sbd: { N: newbie.issued, P: pro.issued } } } : {}),
  };
}

// ---------- Chợ Thái: one list of kids drawn into 2vs2 teams ----------

const CHO_THAI_TARGET: Partial<Record<SeedStage, RoundStage>> = { 'tu-ket': 'top8', 'ban-ket': 'top4', 'chung-ket': 'final' };

function choThaiStageLabels(format: TournamentFormat): Record<SeedStage, string> {
  const mode = format.prelimMode;
  const teams = format.teamDraw.teams;
  const q = format.categories[0]?.qualify ?? teams * 2;
  const unit = mode === 'pair' ? 'đội' : 'thí sinh';
  return {
    'dang-ky': 'Đăng ký (chưa ai check-in)',
    'check-in': mode === 'pair' ? 'Check-in xong, chưa ghép đội' : 'Check-in xong',
    prelim: mode === 'pair' ? 'Đã ghép đội, Prelim đội đang chấm (khoảng 70%)' : 'Prelim đơn đang chấm (khoảng 70%)',
    'chot-top32': `Prelim chấm xong${mode === 'single' ? `, có đồng điểm ở ngưỡng Top ${q}` : ''}: sắp công bố Top ${q} ${unit}`,
    battle:
      mode === 'none'
        ? `Đã ghép đội vào nhánh ${teams} đội (thiếu đội thì BYE), chưa đấu`
        : mode === 'pair'
          ? `Đã chốt Top ${q} đội vào nhánh, chưa đấu`
          : `Đã chốt Top ${q} và ghép ${teams} đội, chưa đấu`,
    'boc-tham': '',
    'tu-ket': 'Đã đấu xong tới trước Tứ kết',
    'ban-ket': 'Đã đấu xong tới trước Bán kết',
    'chung-ket': 'Đã đấu xong Bán kết: sắp vào Chung kết',
  };
}

function choThaiCountsProblem(stage: SeedStage, kids: number, format: TournamentFormat): string | null {
  if (kids > NICKNAMES.length) return `Tối đa ${NICKNAMES.length} thí sinh mẫu.`;
  const q = format.categories[0]?.qualify ?? 0;
  const at = STAGE_INDEX(stage);
  if (format.prelimMode === 'single' && at >= STAGE_INDEX('prelim')) {
    const needed = presentNeeded(stage, q);
    if (kids < needed) return `Prelim đơn Top ${q} cần ít nhất ${needed} thí sinh (hiện ${kids}).`;
  }
  if (kids < 4) return 'Cần ít nhất 4 thí sinh (2 đội).';
  if (format.prelimMode === 'none' && kids < format.teamDraw.teams) {
    return `Nhánh ${format.teamDraw.teams} đội cần ít nhất ${format.teamDraw.teams} thí sinh để mỗi trận có 1 đội (hiện ${kids}).`;
  }
  return null;
}

/**
 * Chợ Thái sample day. No prelim: check-in, then the kids drawn into the bracket's slots (red corners first, the
 * empty ones are byes). Pair prelim: teams drawn after check-in, their entries scored (distinct totals, no tie), the
 * Top N teams seeded 1 vs N. Single prelim: the kids scored like any prelim (tie at the cut-off, tie-break), the Top N
 * drawn into teams. Then the bracket is played up to the stage.
 */
function buildChoThaiSeed(
  stage: SeedStage,
  photos: SamplePhoto[],
  { format, counts, judges, panels, real }: Required<Pick<SampleSetup, 'format' | 'counts' | 'judges' | 'panels'>> & Pick<SampleSetup, 'real'>
): Record<string, Docs> {
  const mode = format.prelimMode!;
  const problem = real ? null : sampleCountsProblem(stage, counts, format);
  if (problem) throw new Error(problem);
  const rnd = prng(2026);
  const at = STAGE_INDEX(stage);
  const slots = format.teamDraw.teams;
  const q = format.categories[0]?.qualify ?? slots * 2;
  const kidsCount = counts.newbie + counts.pro + counts.both;
  const nicks = shuffle(NICKNAMES, rnd);
  const people: Person[] = real
    ? [...real.newbie, ...nicks.filter((n) => !real.newbie.some((p) => p.name === n)).slice(0, Math.max(0, 4 - real.newbie.length)).map((n) => person(n, rnd, false))]
    : nicks.slice(0, kidsCount).map((n) => person(n, rnd, false));
  const samples = new Set(real ? [] : people.map((p) => p.name));

  // The kids: through the prelim only in a single prelim, else checked in at most.
  const kidStage = mode === 'single' ? stage : SEED_STAGES[Math.min(at, STAGE_INDEX('check-in'))];
  const kids = category('newbie_1v1', kidStage, rnd, people, panels, mode === 'single' ? q : 32);
  const present = kids.dancers.filter((d) => d.checkedInAt);

  const team = (n: number, d1: Dancer, d2: Dancer): Team2v2 => ({
    id: `team-${n}`,
    teamNumber: n,
    name: `ĐỘI ${String(n).padStart(2, '0')}`,
    dancer1: d1,
    dancer2: d2,
  });
  let teams: Team2v2[] = [];
  let entries: Dancer[] = [];
  let matches: BattleMatch[] = [];
  const singleLocked = mode === 'single' && at >= STAGE_INDEX('battle');
  const pairLocked = mode === 'pair' && at >= STAGE_INDEX('battle');

  if (mode === 'none' && at >= STAGE_INDEX('battle')) {
    // As "Ghép ngẫu nhiên" does: whole teams in the red corners first, so the byes spread one per battle.
    const pool = shuffle(present, rnd);
    const order = byeSpreadOrder(slots).slice(0, Math.min(slots, Math.floor(pool.length / 2)));
    const bySlot: (Team2v2 | undefined)[] = Array.from({ length: slots }, () => undefined);
    order.forEach((slot, k) => (bySlot[slot] = team(slot + 1, pool[2 * k], pool[2 * k + 1])));
    teams = bySlot.filter((t): t is Team2v2 => Boolean(t));
    matches = seedTeamBracket(format, bySlot);
  }
  if (mode === 'pair' && at >= STAGE_INDEX('prelim')) {
    const pool = shuffle(present, rnd);
    teams = Array.from({ length: Math.floor(pool.length / 2) }, (_, i) => team(i + 1, pool[2 * i], pool[2 * i + 1]));
    entries = pairEntries(teams, [], new Date('2026-11-01T08:30:00+07:00').getTime());
    // Scored in SBD order; 'prelim' = 70% done. Each team its own level, so the totals never tie.
    const levels = shuffle(entries.map((_, i) => 60 + i * 2), rnd);
    const done = at >= STAGE_INDEX('chot-top32') ? entries.length : Math.floor(entries.length * 0.7);
    entries.forEach((e, k) => {
      e.prelimScores = k < done ? Object.fromEntries(panels.A.map((j, i) => [j, levels[k] + (i === 1 ? 1 : 0)])) : {};
    });
    entries = recalculateDancers(entries, panels, q);
    if (pairLocked) matches = seedRankedTeams(format, teamsOfEntries(entries.filter((e) => e.isQualifiedTop32), teams), slots);
  }
  if (singleLocked) {
    const pool = shuffle(kids.dancers.filter((d) => d.isQualifiedTop32).slice(0, q), rnd);
    teams = Array.from({ length: Math.floor(pool.length / 2) }, (_, i) => team(i + 1, pool[2 * i], pool[2 * i + 1]));
    matches = seedTeamBracket(format, teams);
  }

  // The bracket played up to the stage (battles against a bye are already settled).
  const judgeIds = judges.map((j) => j.id);
  const votes: Record<string, Votes> = {};
  const bracketStages = format.brackets.find((b) => b.id === format.teamDraw.bracket)?.stages.map((s) => s.stage) ?? [];
  const target = CHO_THAI_TARGET[stage];
  const upTo = target ? STAGE_ORDER.indexOf(target) : -1;
  for (const s of bracketStages.filter((s) => STAGE_ORDER.indexOf(s) < upTo)) {
    matches = advanceBracket(
      matches.map((m) => (m.stage === s && m.status !== 'finished' ? playMatch(m, judgeIds, rnd, votes, format.drawVotes) : m)),
      format
    );
  }
  matches = sortMatches(matches);

  if (photos.length) givePhotos([...teams.flatMap((t) => [t.dancer1, t.dancer2]), ...kids.dancers], photos, new Map(), {});
  else for (const d of kids.dancers) if (samples.has(d.name)) Object.assign(d, drawnPortrait(d.name));

  const byId = <T extends { id: string }>(list: T[], toDoc: (x: T) => object) =>
    Object.fromEntries(list.map((x) => [x.id, plain(toDoc(x))]));
  return {
    newbieDancers: byId(kids.dancers, dancerToDoc),
    proDancers: byId(entries, dancerToDoc),
    publicDancers: {
      ...byId(kids.dancers, (d) => toPublicDancer(d, singleLocked, panels)),
      ...byId(entries, (d) => toPublicDancer(d, pairLocked, panels)),
    },
    teams: byId(teams, teamToDoc),
    matches: byId(matches, matchToDoc),
    ...(Object.keys(votes).length
      ? {
          votes: byId(Object.entries(votes).map(([id, rounds]) => ({ id, rounds })), matchVotesToDoc),
          publicVotes: byId(
            matches.filter((m) => votes[m.id]).map((m) => toPublicVotes(m, votes[m.id])),
            matchVotesToDoc
          ),
        }
      : {}),
    judges: byId(judges, (j) => j),
    meta: {
      current: plain({
        id: 'current',
        activeMatchId: (matches.find((m) => m.status !== 'finished') ?? matches[0])?.id ?? '',
        isNewbieTop32Locked: singleLocked,
        isProTop32Locked: pairLocked,
        prelimPanels: panels,
      }),
    },
    ...(kids.issued ? { counters: { sbd: { N: kids.issued, P: 0 } } } : {}),
  };
}
