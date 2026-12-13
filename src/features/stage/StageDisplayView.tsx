import React, { useState, useEffect, useRef } from "react";
import { Check } from "lucide-react";
import { TeamPhoto } from "../../shared/TeamPhoto";
import { useTournament } from "../../state/TournamentContext";
import {
  getDancerHalfBodyUrl,
  getTeamPhotoUrl,
  stripBreakerPrefix,
} from "../../shared/placeholderAssets";
import { BattleMatch, BattleSide } from "../../domain/types";
import { isRoundOpen } from "../../domain/model";
import { regulationRounds } from "../../domain/battle";
import { AutomatedVictoryDisplay } from "./AutomatedVictoryDisplay";
import { ChampionPopup } from "./ChampionPopup";
import {
  DEFAULT_WINNER_DELAY,
  FLIP_MS,
  FLIP_STEP_MS,
  roundOffset,
  rowFlipMs,
} from "../../domain/reveal";
import { BattleTheme, battlePalette } from "./battleTheme";
import { EVENT } from "../../services/branding";
import { isTeamMatch } from "../../domain/battle";
import {
  CREDIT,
  FORMAT,
  JUDGE_TABLE_CENTER,
} from "../../services/tournamentFormat";
import { screenLabel } from "../../domain/format";
import { EventBackdrop } from "./EventBackdrop";

// Main battle on the 16:9 LED (/led). Drawn on a fixed 1920×1080 canvas and scaled to the window, so the HDMI
// output is pixel-exact and the /admin/led preview is the same picture, smaller.
//   top            category · event logo · stage and match
//   middle         the two corners: photo on the outside, name bar from the screen edge, score at its inner end
//   name bar → end dark fade under the judge table, so the red / blue votes stand out over the photos
const W = 1920;
const H = 1080;
// The dancers stand tall (photos from just under the header) and the name bars / scores sit low, so the bars cover
// as little of them as possible; the judge table fits below even with 5 rows (4 rounds + tie-break).
const BAR_TOP = 555; // name bars; the fade starts here
const GRID_TOP = 690; // judge names, then one row per round
// "Bảng phiếu giám khảo ở giữa" (event settings): the table moves between the photos, in place of VS and the round,
// above the score boxes (top 445), for a stage where a DJ booth hides the bottom of the screen.
const CENTER_GRID = { top: 156, left: 560, right: 560 };
// 2vs2 photos beside a centred judge table: two 400x533 cut-outs, the second 160px over the first, in a 640px box
// from 30px past the screen edge (the cut-outs have empty sides), so the second ends before x 560.
const CENTER_TEAM = { height: 533, inset: -30, overlap: "-ml-[160px]" };
const PHOTO_TOP = 115; // 2vs2: just under the category / stage labels
const SOLO_PHOTO_TOP = 85; // 1vs1: a little higher (the cut-outs have headroom above the hair)

interface JudgeBallotCardProps {
  judgeCode: string;
  judgeIndex: number;
  vote?: "red" | "blue" | "draw" | "hidden" | null;
  isRevealed: boolean;
  revealStartTime?: number;
}

/** One judge's pill in a round row: white while waiting, green once voted, flips to red / blue on reveal. */
export const JudgeBallotCard: React.FC<JudgeBallotCardProps> = ({
  judgeCode,
  judgeIndex,
  vote,
  isRevealed,
  revealStartTime,
}) => {
  const [hasFlipped, setHasFlipped] = useState<boolean>(() => {
    if (!isRevealed) return false;
    if (!revealStartTime) return true;
    return Date.now() - revealStartTime > judgeIndex * FLIP_STEP_MS + FLIP_MS;
  });
  const [isFlipping, setIsFlipping] = useState<boolean>(false);
  const flipTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (!isRevealed) {
      setHasFlipped(false);
      setIsFlipping(false);
      return;
    }

    if (revealStartTime) {
      const elapsed = Date.now() - revealStartTime;
      const targetDelay = judgeIndex * FLIP_STEP_MS; // one judge after the other

      if (elapsed < targetDelay) {
        setHasFlipped(false);
        setIsFlipping(false);
        flipTimerRef.current = setTimeout(() => {
          setIsFlipping(true);
          setHasFlipped(true);
          setTimeout(() => setIsFlipping(false), FLIP_MS);
        }, targetDelay - elapsed);
      } else {
        setHasFlipped(true);
        setIsFlipping(false);
      }
    } else {
      setHasFlipped(true);
      setIsFlipping(false);
    }

    return () => {
      if (flipTimerRef.current) clearTimeout(flipTimerRef.current);
    };
  }, [isRevealed, revealStartTime, judgeIndex, vote]);

  const base = `flex h-full w-full items-center justify-center rounded-xl font-condensed font-black uppercase leading-none transition-colors ${
    isFlipping ? "animate-judge-flip" : ""
  }`;

  if (isRevealed && hasFlipped) {
    return (
      <div
        role="img"
        aria-label={`${judgeCode}: ${vote === "red" ? "Đỏ" : vote === "blue" ? "Xanh" : vote === "draw" ? "Hoà" : "không có phiếu"}`}
        className={`${base} text-[30px] tracking-wider text-white ${
          vote === "red"
            ? "bg-gradient-to-b from-red-500 to-red-700 shadow-[0_0_24px_rgba(239,68,68,0.85)] ring-2 ring-red-300/70"
            : vote === "blue"
              ? "bg-gradient-to-b from-blue-500 to-blue-700 shadow-[0_0_24px_rgba(59,130,246,0.85)] ring-2 ring-blue-300/70"
              : vote === "draw"
                ? "bg-gradient-to-b from-yellow-300 to-yellow-500 text-black shadow-[0_0_24px_rgba(250,204,21,0.85)] ring-2 ring-yellow-200/70"
                : "bg-white/10 text-white/40"
        }`}
      >
        {vote === "red"
          ? "Đỏ"
          : vote === "blue"
            ? "Xanh"
            : vote === "draw"
              ? "Hoà"
              : "—"}
      </div>
    );
  }

  if (vote != null) {
    return (
      <div
        role="img"
        aria-label={`${judgeCode}: đã chấm`}
        className={`${base} bg-gradient-to-b from-emerald-500 to-emerald-700 shadow-[0_0_20px_rgba(16,185,129,0.8)] ring-2 ring-emerald-300/70`}
      >
        <Check className="h-9 w-9 text-white" strokeWidth={4} />
      </div>
    );
  }

  return (
    <div
      role="img"
      aria-label={`${judgeCode}: chờ phiếu`}
      className={`${base} bg-gradient-to-b from-white to-zinc-200 text-[20px] text-zinc-400 shadow-[inset_0_-3px_0_rgba(0,0,0,0.12)]`}
    >
      {judgeCode.replace("GK ", "")}
    </div>
  );
};

/**
 * When each round's pills start flipping (round number -> ms), so its JudgeBallotCards turn one by one. Rounds revealed
 * together flip one after the other, in round order. Rounds already open when the match first shows up stay still
 * (a reload or a new screen mid-battle).
 */
export function useRevealStartTimes(
  match?: BattleMatch,
  judges = 9,
): Record<number, number> {
  const [revealStartTimes, setRevealStartTimes] = useState<
    Record<number, number>
  >({});
  const seen = useRef<{ matchId?: string; open: Set<number> }>({
    open: new Set(),
  });

  // Same window as the operator console: start right on the click, before the database round trip.
  useEffect(() => {
    const handleRoundRevealCustom = (e: Event) => {
      const customEvent = e as CustomEvent<{
        matchId: string;
        roundNumbers: number[];
        timestamp: number;
      }>;
      if (customEvent.detail && customEvent.detail.matchId === match?.id) {
        const now = customEvent.detail.timestamp || Date.now();
        setRevealStartTimes((prev) => {
          const updated = { ...prev };
          [...customEvent.detail.roundNumbers]
            .sort((a, b) => a - b)
            .forEach((rNum, i) => {
              updated[rNum] = now + roundOffset(i, judges);
            });
          return updated;
        });
      }
    };

    window.addEventListener(
      "ROUND_REVEAL_DISPLAY_TRIGGER",
      handleRoundRevealCustom,
    );
    return () => {
      window.removeEventListener(
        "ROUND_REVEAL_DISPLAY_TRIGGER",
        handleRoundRevealCustom,
      );
    };
  }, [match?.id, judges]);

  useEffect(() => {
    if (!match) return;
    const open = new Set(
      match.rounds.filter(isRoundOpen).map((r) => r.roundNumber),
    );
    const firstLook = seen.current.matchId !== match.id;
    const opened = firstLook
      ? []
      : [...open].filter((n) => !seen.current.open.has(n));
    seen.current = { matchId: match.id, open };

    if (firstLook) {
      setRevealStartTimes({}); // round numbers repeat from match to match
    } else if (opened.length > 0) {
      const now = Date.now();
      setRevealStartTimes((prev) => {
        const updated = { ...prev };
        opened
          .sort((a, b) => a - b)
          .forEach((rNum, i) => {
            // Keep the operator's click time if it just came in; otherwise (also a re-reveal after an undo) start now.
            if (!updated[rNum] || now - updated[rNum] > 3000)
              updated[rNum] = now + roundOffset(i, judges);
          });
        return updated;
      });
    }
  }, [match?.id, match?.rounds, judges]);

  return revealStartTimes;
}

/**
 * What the LED may show of the result yet. A revealed row keeps its outcome back until its last pill has turned plus
 * the operator's winner delay; the winner and the scores wait for every row (`pending`). The tie-break row only waits
 * for the regulation rows (`regulationPending`): it must be on screen while its own pills turn.
 */
export function useRevealedResult(
  match: BattleMatch | undefined,
  revealStartTimes: Record<number, number>,
  judges: number,
  winnerDelay = DEFAULT_WINNER_DELAY,
) {
  const [now, setNow] = useState(() => Date.now());
  const settleAt = (roundNumber: number) => {
    const start = revealStartTimes[roundNumber];
    return start ? start + rowFlipMs(judges) + winnerDelay * 1000 : 0;
  };
  const openRounds = match ? match.rounds.filter(isRoundOpen) : [];
  const ends = openRounds.map((r) => settleAt(r.roundNumber));
  const holdUntil = Math.max(0, ...ends);
  const regulationHoldUntil = Math.max(
    0,
    ...openRounds
      .filter((r) => !r.isTieBreak)
      .map((r) => settleAt(r.roundNumber)),
  );
  const nextEnd = Math.min(Infinity, ...ends.filter((t) => t > now));

  // Re-render as each row settles.
  useEffect(() => {
    if (!Number.isFinite(nextEnd)) return;
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.max(0, nextEnd - Date.now()) + 20,
    );
    return () => clearTimeout(timer);
  }, [nextEnd]);
  useEffect(() => setNow(Date.now()), [revealStartTimes]);

  const settled = (roundNumber: number) => settleAt(roundNumber) <= now;
  const pending = holdUntil > now;
  const wins = (side: "red" | "blue") =>
    !match
      ? 0
      : pending
        ? openRounds.filter((r) => r.winner === side && settled(r.roundNumber))
            .length
        : side === "red"
          ? match.roundWinsRed
          : match.roundWinsBlue;
  const regulationPending = regulationHoldUntil > now;
  return { settled, pending, regulationPending, holdUntil, wins };
}

/**
 * Both corners slide in (with the swoosh) on a new match or on "Ra sân" from /admin/led or the battle console
 * (match.entranceTriggerTimestamp, or the same-machine TEAM_ENTRANCE_DISPLAY_TRIGGER cue). Shared by both LED layouts.
 */
export function useTeamEntrance(match?: BattleMatch) {
  const [entranceKey, setEntranceKey] = useState<number>(() => Date.now());
  const [isEntranceActive, setIsEntranceActive] = useState<boolean>(true);
  const lastMatchIdRef = useRef<string>(match?.id || "");
  const lastEntranceTimestampRef = useRef<number | undefined>(
    match?.entranceTriggerTimestamp,
  );
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  const trigger = () => {
    setEntranceKey(Date.now());
    setIsEntranceActive(true);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setIsEntranceActive(false), 1200);
  };

  useEffect(() => () => clearTimeout(timerRef.current), []);

  useEffect(() => {
    if (!match) return;
    if (match.id !== lastMatchIdRef.current) {
      lastMatchIdRef.current = match.id;
      lastEntranceTimestampRef.current = match.entranceTriggerTimestamp;
      trigger();
    } else if (
      match.entranceTriggerTimestamp &&
      match.entranceTriggerTimestamp !== lastEntranceTimestampRef.current
    ) {
      lastEntranceTimestampRef.current = match.entranceTriggerTimestamp;
      trigger();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match?.id, match?.entranceTriggerTimestamp]);

  useEffect(() => {
    const onCue = (e: Event) => {
      const detail = (e as CustomEvent<{ matchId: string; timestamp: number }>)
        .detail;
      if (detail && detail.matchId === match?.id) {
        lastEntranceTimestampRef.current = detail.timestamp;
        trigger();
      }
    };
    window.addEventListener("TEAM_ENTRANCE_DISPLAY_TRIGGER", onCue);
    return () =>
      window.removeEventListener("TEAM_ENTRANCE_DISPLAY_TRIGGER", onCue);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match?.id]);

  return { entranceKey, isEntranceActive };
}

interface StageDisplayViewProps {
  /** Set by /admin/led. */
  theme?: BattleTheme;
  /** Seconds between the last pill turning and the result lighting up (set on the battle console). */
  winnerDelay?: number;
  /** After the final: seconds from the result lighting up to the champion popup (set on the battle console). */
  championDelay?: number;
}

const breakerName = (side?: BattleSide) =>
  !side
    ? "Chờ xác định"
    : side.dancers?.length
      ? side.dancers.map((d) => stripBreakerPrefix(d.name)).join(" & ")
      : stripBreakerPrefix(side.name);

/** SBD and crew (team name too for 2vs2), shown under the name. */
const sideSub = (match: BattleMatch, side: BattleSide) => {
  const sbd = side.sbdText
    ? side.sbdText.replace(/^SBD\s*/i, "").trim()
    : side.dancers
        .map((d) => d.sbd)
        .filter(Boolean)
        .join(" / ");
  const crews = [
    ...new Set(side.dancers.map((d) => d.crew).filter(Boolean)),
  ].join(" · ");
  const team = isTeamMatch(match)
    ? [side.name, crews].filter(Boolean).join(" · ")
    : crews;
  return [sbd && `SBD ${sbd}`, team].filter(Boolean).join("  ·  ");
};

// One line whatever the length.
const nameSize = (name: string) =>
  name.length > 20
    ? "text-[42px]"
    : name.length > 14
      ? "text-[52px]"
      : name.length > 8
        ? "text-[66px]"
        : "text-[82px]";

// Short judge name for the column header ("GK 01 • Bboy Neo (HN)" -> "Neo").
const judgeShortName = (name: string, code: string) => {
  const clean = name
    ?.split("•")[1]
    ?.split("(")[0]
    .trim()
    .replace(/^BBOY\s+|^BGIRL\s+/i, "");
  return clean || code;
};

export const StageDisplayView: React.FC<StageDisplayViewProps> = ({
  theme = "daylight",
  winnerDelay,
  championDelay,
}) => {
  const { matches, activeMatchId, judges, storageConfig } = useTournament();
  const p = battlePalette(theme);
  const match = matches.find((m) => m.id === activeMatchId) || matches[0];

  // Fixed 1920×1080 picture, scaled to fit and centred (letterboxed on other aspect ratios).
  const [fit, setFit] = useState({ scale: 1, left: 0, top: 0 });
  useEffect(() => {
    const resize = () => {
      const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
      setFit({
        scale,
        left: (window.innerWidth - W * scale) / 2,
        top: (window.innerHeight - H * scale) / 2,
      });
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  // 1. Both corners slide in from the sides (new match, or "Ra sân" from the operator)
  const { entranceKey, isEntranceActive } = useTeamEntrance(match);

  // 2. Judge pills flip one by one when a round is revealed; the result lights up once they have all turned
  const revealStartTimes = useRevealStartTimes(match, judges.length);
  const revealed = useRevealedResult(
    match,
    revealStartTimes,
    judges.length,
    winnerDelay,
  );

  if (!match) return <div className="fixed inset-0 bg-black" />;

  // Announced result: the match winner once it's over, else the last revealed round until the next round's votes
  // start coming in. Shown in place, no pop-up: the winning corner lights up (photo, name bar, score), the other
  // greys out, and the centre says who won.
  // A level score after the regulation rounds: no winner yet, the tie-break row is lit instead.
  const tieRound = match.rounds.find((r) => r.isTieBreak);
  const tiePending =
    !revealed.pending && Boolean(tieRound && !isRoundOpen(tieRound));
  const announcedWinner: "red" | "blue" | null = (() => {
    if (revealed.pending || tiePending) return null;
    if (match.status === "finished" && match.winnerSide)
      return match.winnerSide;
    const current = match.rounds.find(
      (r) => r.roundNumber === match.currentRound,
    );
    if (
      current &&
      !isRoundOpen(current) &&
      Object.values(current.votes).some(Boolean)
    )
      return null;
    const lastOpen = [...match.rounds].reverse().find(isRoundOpen);
    return lastOpen?.winner === "draw" ? null : (lastOpen?.winner ?? null); // a drawn round lights neither corner
  })();
  const announcedRound = [...match.rounds].reverse().find(isRoundOpen);
  const lost = (side: "red" | "blue") =>
    announcedWinner !== null && announcedWinner !== side;
  const won = (side: "red" | "blue") => announcedWinner === side;
  const dim = (side: "red" | "blue") =>
    lost(side)
      ? "grayscale opacity-30"
      : won(side)
        ? "scale-105 brightness-110"
        : "";

  // One row per regulation round of this stage (1, 2 or 4), then the tie-break row: dim until a level score opens
  // it, then lit while the regulation rows dim (docs/main-battle.md 2.5).
  const regularRounds = regulationRounds(match).length;
  const isTieBreakRound = (r: BattleMatch["rounds"][number]) =>
    Boolean(r.isTieBreak);
  const hasTieBreakRound =
    match.rounds.some((r) => r.isTieBreak) && !revealed.regulationPending;
  // A tie-break opened by this very reveal stays a dim placeholder until the regulation rows have turned.
  const roundRows: (BattleMatch["rounds"][number] | null)[] = [
    ...regulationRounds(match),
    (hasTieBreakRound && match.rounds.find(isTieBreakRound)) || null,
  ];
  const isMatchTied =
    match.roundWinsRed === match.roundWinsBlue &&
    match.rounds.length > 0 &&
    match.rounds
      .filter((r) => !r.isTieBreak)
      .every((r) => r.isConfirmed || r.isRevealed);
  const currentRound = match.rounds.find(
    (r) => r.roundNumber === match.currentRound,
  );
  const roundLabel = (r?: BattleMatch["rounds"][number]) =>
    !r ? "" : isTieBreakRound(r) ? "Tie-break" : `Round ${r.roundNumber}`;

  // Ballot rows at half their former height; a little lower still for the 5 rows of a 4-round battle. In the centre
  // the table is narrower and must end above the score boxes.
  const center = JUDGE_TABLE_CENTER;
  const rowH = center
    ? roundRows.length > 4
      ? 30
      : roundRows.length > 3
        ? 36
        : 44
    : roundRows.length > 3
      ? 40
      : 48;
  const cols = `${center ? 150 : 220}px repeat(${Math.max(judges.length, 1)}, minmax(0, 1fr))`;
  const gapX = center ? "gap-x-2" : "gap-x-3";

  // 1vs1: a 3:4 half-body 465x620, centred in its corner, so head to arms sit above the name bar (555) and only the
  // waist goes behind the bar and the judge table.
  // 2vs2 with the judge table in the centre (it starts at x 560): the pair stands closer, smaller, pushed to the
  // outer edge and standing on the name bar, so the second member never goes behind the table.
  const team = isTeamMatch(match);
  const teamCenter = team && center;
  const photoTop = teamCenter
    ? 1080 - 275 - CENTER_TEAM.height
    : team
      ? PHOTO_TOP
      : SOLO_PHOTO_TOP;
  const photoBox = teamCenter
    ? "h-[533px] w-[640px]"
    : team
      ? "bottom-[275px] w-[860px]"
      : "h-[620px] w-[600px]";
  const photoInset = teamCenter ? CENTER_TEAM.inset : 20;

  const photo = (side: BattleSide, color: "red" | "blue") => {
    const shadow = `${p.photoShadow} ${
      color === "red"
        ? "drop-shadow-[0_0_40px_rgba(239,68,68,0.35)]"
        : "drop-shadow-[0_0_40px_rgba(59,130,246,0.35)]"
    }`;
    return isTeamMatch(match) ? (
      <TeamPhoto
        photoUrl={side.teamPhotoUrl}
        dancers={side.dancers}
        placeholder={getTeamPhotoUrl(undefined, storageConfig.placeholders)}
        alt={breakerName(side)}
        className={`h-full w-full object-contain object-top ${shadow}`}
        boxClassName="h-full w-full"
        anchor="top"
        cutoutClassName={shadow}
        {...(teamCenter && {
          overlapClassName: CENTER_TEAM.overlap,
          cutoutSizeClassName: "max-w-none",
        })}
      />
    ) : (
      <img
        src={getDancerHalfBodyUrl(
          side.dancers?.[0],
          storageConfig.placeholders,
        )}
        alt={breakerName(side)}
        className={`h-full w-full object-contain object-top ${shadow}`}
      />
    );
  };

  const statusText = revealed.pending
    ? "Đang công bố kết quả…"
    : match.status === "finished"
      ? `Chung cuộc ${match.roundWinsRed} - ${match.roundWinsBlue}${hasTieBreakRound ? " · thắng tie-break" : ""}`
      : hasTieBreakRound || isMatchTied
        ? `Hòa ${match.roundWinsRed} - ${match.roundWinsBlue} · tie-break phân định thắng thua`
        : `${regularRounds} round · hòa thì đấu tie-break`;

  return (
    <div className="fixed inset-0 overflow-hidden bg-black">
      <div
        className="absolute origin-top-left overflow-hidden text-white select-none"
        style={{
          width: W,
          height: H,
          left: fit.left,
          top: fit.top,
          transform: `scale(${fit.scale})`,
        }}
      >
        {/* Backdrop */}
        <EventBackdrop
          fallback={
            <>
              <div
                className={`absolute inset-0 bg-gradient-to-b ${p.backdrop}`}
              />
              <div
                className={`absolute -left-[12%] top-[8%] h-[80%] w-[55%] rounded-full blur-[140px] ${p.glow[0]}`}
              />
              <div
                className={`absolute -right-[12%] top-[8%] h-[80%] w-[55%] rounded-full blur-[140px] ${p.glow[1]}`}
              />
              <div
                className={`absolute inset-0 [background:repeating-linear-gradient(115deg,currentColor_0_2px,transparent_2px_64px)] ${p.stripes}`}
              />
            </>
          }
        />

        {/* Top: category · logo · stage */}
        <div className="absolute inset-x-[40px] top-[22px] flex h-[130px] items-center gap-6">
          <div className="flex flex-1 items-center gap-4">
            <span className="rounded-lg bg-gradient-to-b from-amber-200 to-amber-400 px-5 py-2 font-condensed text-[32px] font-black uppercase leading-none text-zinc-950 shadow-lg">
              {screenLabel(FORMAT, match.category)}
            </span>
            <span className="h-[3px] flex-1 rounded-full bg-gradient-to-r from-amber-300 to-amber-300/0" />
          </div>
          <img
            src={EVENT.logoUrl}
            alt={EVENT.title}
            className="h-[130px] w-auto shrink-0 drop-shadow-[0_0_30px_rgba(239,68,68,0.45)]"
          />
          <div className="flex flex-1 items-center gap-4">
            <span className="h-[3px] flex-1 rounded-full bg-gradient-to-l from-amber-300 to-amber-300/0" />
            <span className="rounded-lg bg-gradient-to-b from-amber-200 to-amber-400 px-5 py-2 font-condensed text-[32px] font-black uppercase leading-none text-zinc-950 shadow-lg">
              {match.stageName} · Trận{" "}
              {String(match.matchNumber).padStart(2, "0")}
            </span>
          </div>
        </div>

        {/* The winning corner lights up: a glow in its colour behind the photo */}
        {announcedWinner && (
          <div
            key={`glow-${announcedWinner}`}
            className={`led-pop absolute top-[140px] h-[560px] w-[900px] rounded-full blur-[120px] ${
              announcedWinner === "red"
                ? "left-[-60px] bg-red-500/45"
                : "right-[-60px] bg-blue-500/45"
            }`}
          />
        )}

        {/* Corner photos (behind everything else). A 1vs1 half-body is sized so only the waist goes behind the bars; a 2vs2 photo is
            usually landscape, so it gets a wider box that ends a little under the name bar, keeping the team in view.
            Both hang from the top of their box, so the heads sit just under the labels whatever the photo's shape */}
        <div
          key={`rp-${entranceKey}`}
          style={{ top: photoTop, left: photoInset }}
          className={`absolute ${photoBox} transition-all duration-700 ${dim("red")} ${isEntranceActive ? "animate-entrance-left" : ""}`}
        >
          {photo(match.sideRed, "red")}
        </div>
        <div
          key={`bp-${entranceKey}`}
          style={{ top: photoTop, right: photoInset }}
          className={`absolute ${photoBox} transition-all duration-700 ${dim("blue")} ${isEntranceActive ? "animate-entrance-right" : ""}`}
        >
          {photo(match.sideBlue, "blue")}
        </div>

        {/* From the name bars down: fade to dark so the vote colours read clearly over the photos */}
        <div
          className={`absolute inset-x-0 bottom-0 bg-gradient-to-b from-transparent ${p.fade}`}
          style={{ top: BAR_TOP }}
        />

        {/* Centre: VS and the round being danced; after a result, who won it (the scores below tell by how much) */}
        {!center && (
          <div className="absolute left-[660px] right-[660px] top-[170px] flex h-[180px] flex-col items-center justify-center gap-3">
            {announcedWinner ? (
              <>
                <span
                  className={`font-condensed text-[44px] font-black uppercase leading-none tracking-[0.2em] ${p.caption}`}
                >
                  {match.status === "finished"
                    ? "Chung cuộc"
                    : roundLabel(announcedRound)}
                </span>
                <span
                  key={`win-${announcedWinner}-${announcedRound?.roundNumber}-${match.status}`}
                  className={`led-pop whitespace-nowrap rounded-full px-8 py-2.5 font-condensed text-[52px] font-black uppercase leading-none text-white ${
                    announcedWinner === "red"
                      ? "bg-red-600 shadow-[0_0_50px_rgba(239,68,68,0.9)]"
                      : "bg-blue-600 shadow-[0_0_50px_rgba(59,130,246,0.9)]"
                  }`}
                >
                  {announcedWinner === "red" ? "Đỏ" : "Xanh"} thắng
                </span>
              </>
            ) : tiePending ? (
              <>
                <span
                  className={`font-condensed text-[44px] font-black uppercase leading-none tracking-[0.2em] ${p.caption}`}
                >
                  Hòa {match.roundWinsRed}–{match.roundWinsBlue}
                </span>
                <span className="led-pop whitespace-nowrap rounded-full bg-amber-400 px-8 py-2.5 font-condensed text-[52px] font-black uppercase leading-none text-zinc-950 shadow-[0_0_50px_rgba(251,191,36,0.9)]">
                  Tie-break
                </span>
              </>
            ) : (
              <>
                <span
                  className={`font-condensed text-[120px] font-black italic leading-none ${p.vs}`}
                >
                  VS
                </span>
                {(revealed.pending || currentRound) && (
                  <span className="whitespace-nowrap rounded-full bg-amber-400 px-5 py-1.5 font-condensed text-[34px] font-black uppercase leading-none text-zinc-950">
                    {revealed.pending
                      ? "Công bố kết quả"
                      : roundLabel(currentRound)}
                  </span>
                )}
              </>
            )}
          </div>
        )}

        {/* Name bars from the screen edges, score at the inner end */}
        <div
          key={`rn-${entranceKey}`}
          className={`absolute inset-0 transition-all duration-700 ${lost("red") ? "grayscale opacity-30" : ""} ${isEntranceActive ? "animate-entrance-left" : ""}`}
        >
          <NameBar
            color="red"
            name={breakerName(match.sideRed)}
            sub={sideSub(match, match.sideRed)}
            won={won("red")}
          />
          <ScoreBox color="red" value={revealed.wins("red")} won={won("red")} />
        </div>
        <div
          key={`bn-${entranceKey}`}
          className={`absolute inset-0 transition-all duration-700 ${lost("blue") ? "grayscale opacity-30" : ""} ${isEntranceActive ? "animate-entrance-right" : ""}`}
        >
          <NameBar
            color="blue"
            name={breakerName(match.sideBlue)}
            sub={sideSub(match, match.sideBlue)}
            won={won("blue")}
          />
          <ScoreBox
            color="blue"
            value={revealed.wins("blue")}
            won={won("blue")}
          />
        </div>

        {/* Judges × rounds: along the bottom, or in the centre with the round / result on top (event settings) */}
        <div
          className={`absolute ${center ? "rounded-2xl bg-black/45 p-3 ring-1 ring-white/10 backdrop-blur-sm" : "inset-x-[50px]"}`}
          style={center ? CENTER_GRID : { top: GRID_TOP }}
        >
          {center && (
            <div className="mb-2 flex h-[34px] items-center justify-center">
              <CenterCaption
                key={`cap-${announcedWinner}-${announcedRound?.roundNumber}-${match.status}-${tiePending}`}
                text={
                  announcedWinner
                    ? `${match.status === "finished" ? "Chung cuộc" : roundLabel(announcedRound)} · ${announcedWinner === "red" ? "Đỏ" : "Xanh"} thắng`
                    : tiePending
                      ? `Hòa ${match.roundWinsRed}–${match.roundWinsBlue} · Tie-break`
                      : revealed.pending
                        ? "Công bố kết quả"
                        : roundLabel(currentRound)
                }
                tone={announcedWinner ?? "amber"}
              />
            </div>
          )}
          <div className={`grid ${gapX}`} style={{ gridTemplateColumns: cols }}>
            <span />
            {judges.map((j) => (
              <span
                key={j.id}
                className={`truncate rounded-md bg-black/55 px-2 py-1.5 text-center font-condensed font-black uppercase leading-none text-white ring-1 ring-white/10 ${
                  center ? "text-[20px]" : "text-[26px]"
                }`}
              >
                {j.judgeName || judgeShortName(j.name, j.code)}
              </span>
            ))}
          </div>

          <div className={center ? "mt-2 space-y-2" : "mt-3 space-y-3"}>
            {roundRows.map((round) => {
              if (!round) {
                return (
                  <div
                    key="tie-break"
                    className={`grid opacity-30 ${gapX}`}
                    style={{ gridTemplateColumns: cols, height: rowH }}
                  >
                    <div className="flex items-center rounded-xl bg-black/55 px-4 ring-1 ring-white/10">
                      <span className="whitespace-nowrap font-condensed text-[28px] font-black uppercase leading-none text-amber-300">
                        Tie-break
                      </span>
                    </div>
                    {judges.map((j) => (
                      <span key={j.id} className="rounded-xl bg-white/10" />
                    ))}
                  </div>
                );
              }
              const isTieBreak = isTieBreakRound(round);
              const isCurrent =
                round.roundNumber === match.currentRound &&
                match.status !== "finished";
              const isRevealed = isRoundOpen(round);
              const revealAt = revealStartTimes[round.roundNumber];
              const flipping =
                isRevealed && !revealed.settled(round.roundNumber);
              const votes = Object.values(round.votes).filter(Boolean).length;
              return (
                <div
                  key={round.roundNumber}
                  className={`grid transition-opacity duration-700 ${gapX} ${hasTieBreakRound && !isTieBreak ? "opacity-40" : ""}`}
                  style={{ gridTemplateColumns: cols, height: rowH }}
                >
                  <div
                    className={`flex items-center justify-between gap-2 rounded-xl px-3 ${
                      isTieBreak
                        ? "bg-amber-500/25 ring-2 ring-amber-400"
                        : isCurrent
                          ? "bg-black/60 ring-2 ring-amber-400/80"
                          : "bg-black/55 ring-1 ring-white/10"
                    }`}
                  >
                    <span
                      className={`whitespace-nowrap font-condensed font-black uppercase leading-none ${
                        isTieBreak
                          ? `${center ? "text-[20px]" : "text-[24px]"} text-amber-300`
                          : `${center ? "text-[22px]" : "text-[28px]"} text-white`
                      }`}
                    >
                      {roundLabel(round)}
                    </span>
                    <span
                      className={`whitespace-nowrap text-[13px] font-black uppercase leading-none ${
                        isRevealed && !flipping
                          ? round.winner === "draw"
                            ? "text-yellow-300"
                            : round.winner === "red"
                              ? "text-red-400"
                              : "text-blue-400"
                          : "text-emerald-300"
                      }`}
                    >
                      {isRevealed
                        ? flipping
                          ? "Đang lật phiếu…"
                          : round.winner === "draw"
                            ? "Hoà"
                            : round.winner === "red"
                              ? "Đỏ thắng"
                              : "Xanh thắng"
                        : `${votes}/${judges.length}`}
                    </span>
                  </div>
                  {judges.map((j, idx) => (
                    <JudgeBallotCard
                      key={j.id}
                      judgeCode={j.code}
                      judgeIndex={idx}
                      vote={round.votes[j.id]}
                      isRevealed={isRevealed}
                      revealStartTime={revealAt}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        </div>

        {/* Format / result tag */}
        <div
          className={`absolute inset-x-0 flex justify-center ${CREDIT ? "bottom-[60px]" : "bottom-[16px]"}`}
        >
          <span
            className={`rounded-lg px-5 py-1.5 font-condensed text-[26px] font-black uppercase leading-none tracking-wider ${
              revealed.pending
                ? "bg-black/60 text-white/85 ring-1 ring-white/15"
                : match.status === "finished"
                  ? "bg-emerald-500 text-zinc-950"
                  : hasTieBreakRound || isMatchTied
                    ? "bg-amber-400 text-zinc-950"
                    : "bg-black/60 text-white/85 ring-1 ring-white/15"
            }`}
          >
            {statusText}
          </span>
        </div>

        {/* Fanfare and confetti for the match winner; the result itself is shown in place above */}
        <AutomatedVictoryDisplay
          match={match}
          overlay={false}
          holdUntil={revealed.holdUntil}
        />

        {/* After the final: the champion, full screen */}
        <ChampionPopup
          match={match}
          holdUntil={revealed.holdUntil}
          delay={championDelay}
          layout="wide"
        />
      </div>
    </div>
  );
};

/** The round / result line on top of the centred judge table, in place of VS. */
const CenterCaption: React.FC<{
  text: string;
  tone: "red" | "blue" | "amber";
}> = ({ text, tone }) =>
  text ? (
    <span
      className={`led-pop whitespace-nowrap rounded-full px-6 py-1 font-condensed text-[30px] font-black uppercase leading-none ${
        tone === "red"
          ? "bg-red-600 text-white shadow-[0_0_40px_rgba(239,68,68,0.9)]"
          : tone === "blue"
            ? "bg-blue-600 text-white shadow-[0_0_40px_rgba(59,130,246,0.9)]"
            : "bg-amber-400 text-zinc-950"
      }`}
    >
      {text}
    </span>
  ) : null;

/** Name bar from the screen edge to near the centre; the score box sits on its inner end. */
const NameBar: React.FC<{
  color: "red" | "blue";
  name: string;
  sub: string;
  won: boolean;
}> = ({ color, name, sub, won }) => (
  <div
    className={`absolute flex h-[118px] flex-col justify-center gap-1.5 ${
      color === "red"
        ? "left-0 w-[880px] items-start rounded-r-2xl bg-gradient-to-r from-red-700/95 via-red-600/95 to-red-500/90 pl-[60px] pr-[190px] shadow-[0_10px_50px_rgba(239,68,68,0.45)]"
        : "right-0 w-[880px] items-end rounded-l-2xl bg-gradient-to-l from-blue-700/95 via-blue-600/95 to-blue-500/90 pl-[190px] pr-[60px] text-right shadow-[0_10px_50px_rgba(59,130,246,0.45)]"
    } ${won ? (color === "red" ? "brightness-125 shadow-[0_0_90px_rgba(239,68,68,0.9)]" : "brightness-125 shadow-[0_0_90px_rgba(59,130,246,0.9)]") : ""}`}
    style={{ top: BAR_TOP }}
  >
    <span
      className={`max-w-full truncate font-condensed font-black uppercase leading-[0.9] drop-shadow-[0_3px_6px_rgba(0,0,0,0.6)] ${nameSize(name)}`}
    >
      {name}
    </span>
    {sub && (
      <span className="max-w-full truncate text-[22px] font-bold uppercase leading-none text-white/85">
        {sub}
      </span>
    )}
  </div>
);

/** Rounds won, overlapping the top of the name bar's inner end (as on the WDSF broadcast). */
const ScoreBox: React.FC<{
  color: "red" | "blue";
  value: number;
  won: boolean;
}> = ({ color, value, won }) => (
  <div
    className={`absolute flex h-[160px] w-[160px] items-center justify-center rounded-2xl font-condensed text-[130px] font-black leading-none tabular-nums transition-transform duration-700 ${
      won ? "z-10 scale-110 ring-8 ring-white/90" : ""
    } ${
      color === "red"
        ? "left-[730px] bg-gradient-to-b from-red-500 to-red-700 shadow-[0_0_50px_rgba(239,68,68,0.65)] ring-4 ring-red-300/60"
        : "right-[730px] bg-gradient-to-b from-blue-500 to-blue-700 shadow-[0_0_50px_rgba(59,130,246,0.65)] ring-4 ring-blue-300/60"
    }`}
    style={{ top: BAR_TOP - 110 }}
  >
    {value}
  </div>
);
