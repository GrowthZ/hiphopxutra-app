import React, { useEffect, useMemo, useRef, useState } from "react";
import { CreditLine } from "../../shared/CreditLine";
import { Maximize, Moon, Radio, Sun } from "lucide-react";
import { useTournament } from "../../state/TournamentContext";
import { CategoryType, Dancer } from "../../domain/types";
import { VIEW_PATHS } from "../../app/routes";
import { stripBreakerPrefix } from "../../shared/placeholderAssets";
import {
  PRELIM_JUDGES,
  PRELIM_ORDER,
  titleOf,
} from "../../services/tournamentFormat";
import { QrImage } from "../../shared/QrImage";
import { RankEmblem } from "../../shared/RankEmblem";
import {
  Avatar,
  GenderBadge,
  isScored,
  LIVE_LIMIT,
  MIN_SCORED_TO_SHOW,
  qualifyFor,
  rankForDisplay,
} from "./PrelimGuestView";
import { EVENT } from "../../services/branding";
import { EventBackdrop } from "../stage/EventBackdrop";

// Landscape prelim leaderboard for the audience: /ket-qua/trinh-chieu (light, TV / projector) and
// /ket-qua/trinh-chieu-led (dark, LED wall). Laid out on a fixed 1920x1080 stage scaled to the window, so it
// fits any screen without scrolling. Same public rules as the guest page: the provisional Top N while judging
// (LIVE_LIMIT: 10 Xứ Trà, 5 Jungle; the layout follows N), the qualifiers once official. Newbie / Pro tabs
// (?hang-muc=newbie|pro picks the first one). A dancer whose last score lands is
// highlighted and announced in the ticker. Either page can switch between the two looks (remembered per page).

const W = 1920;
const H = 1080;
const FLASH_MS = 10_000;
const CATEGORIES: [CategoryType, string][] = PRELIM_ORDER.map((id) => [
  id,
  titleOf(id),
]);
const LABEL = Object.fromEntries(CATEGORIES) as Record<CategoryType, string>;
const START: CategoryType =
  new URLSearchParams(window.location.search).get("hang-muc") === "pro"
    ? "pro_2v2"
    : "newbie_1v1";

type Theme = "light" | "led";
type Medalist = { card: string; score: string };

/** Everything that differs between the two looks. */
const THEMES: Record<
  Theme,
  {
    page: string;
    backdrop?: React.ReactNode;
    header: string;
    kicker: string;
    title: string;
    tabs: string;
    tabOn: string;
    tabOff: string;
    live: string;
    official: string;
    qr: string;
    row: string;
    rank: string;
    name: string;
    score: string;
    empty: string;
    emptySub: string;
    qualifiedTitle: string;
    ticker: string;
    tickerIdle: string;
    tickerTag: string;
    flash: string;
    medal: Medalist[];
  }
> = {
  light: {
    page: "bg-zinc-50 text-zinc-900",
    header: "border-b border-zinc-200 bg-white",
    kicker: "text-zinc-400",
    title: "text-zinc-900",
    tabs: "bg-zinc-100",
    tabOn: "bg-zinc-900 text-white",
    tabOff: "text-zinc-500",
    live: "bg-red-50 text-red-600",
    official: "bg-emerald-100 text-emerald-700",
    qr: "border border-zinc-200",
    row: "bg-white shadow-sm",
    rank: "text-zinc-400",
    name: "text-zinc-900",
    score: "text-zinc-900",
    empty: "text-zinc-300",
    emptySub: "text-zinc-400",
    qualifiedTitle: "text-emerald-700",
    ticker: "bg-zinc-900 text-white",
    tickerIdle: "text-zinc-400",
    tickerTag: "bg-amber-400 text-zinc-900",
    flash: "ring-8 ring-amber-400 animate-pulse",
    medal: [
      { card: "bg-amber-50 border border-zinc-200", score: "text-zinc-900" },
      { card: "bg-zinc-100 border border-zinc-200", score: "text-zinc-900" },
      { card: "bg-orange-50 border border-zinc-200", score: "text-zinc-900" },
    ],
  },
  led: {
    page: "bg-[#07070b] text-white",
    backdrop: (
      <>
        <div className="absolute -left-60 -top-60 h-[900px] w-[900px] rounded-full bg-red-600/25 blur-[160px]" />
        <div className="absolute -bottom-72 -right-40 h-[900px] w-[1000px] rounded-full bg-amber-500/20 blur-[180px]" />
        <div className="absolute inset-0 opacity-[0.06] [background:repeating-linear-gradient(115deg,#fff_0_2px,transparent_2px_46px)]" />
        <div className="absolute -bottom-24 right-10 select-none font-condensed text-[420px] font-black uppercase leading-none text-transparent [-webkit-text-stroke:2px_rgba(255,255,255,0.05)]">
          Prelim
        </div>
      </>
    ),
    header: "border-b border-white/10 bg-black/40 backdrop-blur",
    kicker: "text-amber-400/80",
    title:
      "bg-gradient-to-r from-white via-amber-200 to-amber-500 bg-clip-text text-transparent",
    tabs: "bg-white/5 ring-1 ring-white/10",
    tabOn:
      "bg-gradient-to-r from-red-600 to-amber-500 text-white shadow-[0_0_30px_rgba(245,158,11,0.55)]",
    tabOff: "text-white/50",
    live: "bg-red-600/20 text-red-400 ring-1 ring-red-500/50 shadow-[0_0_30px_rgba(239,68,68,0.4)]",
    official: "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/50",
    qr: "bg-white/5 ring-1 ring-white/15",
    // Solid, framed rows: they must read clearly over a busy backdrop image (VITE_EVENT_BACKDROP_URL) too.
    row: "bg-zinc-950/85 ring-2 ring-white/30 shadow-[0_8px_30px_rgba(0,0,0,0.6)] backdrop-blur-md",
    rank: "bg-white/15 text-white ring-1 ring-white/30",
    name: "text-white",
    score:
      "bg-gradient-to-b from-white to-white/70 bg-clip-text text-transparent",
    empty: "text-white/20",
    emptySub: "text-white/40",
    qualifiedTitle:
      "bg-gradient-to-r from-emerald-300 to-amber-300 bg-clip-text text-transparent",
    ticker: "bg-gradient-to-r from-red-700 via-red-600 to-amber-500 text-white",
    tickerIdle: "text-white/60",
    tickerTag: "bg-black text-amber-400 ring-2 ring-amber-400",
    flash: "led-flash",
    medal: [
      {
        card: "bg-gradient-to-br from-amber-700/90 via-zinc-950/90 to-zinc-950/90 ring-[3px] ring-amber-400 shadow-[0_0_60px_rgba(251,191,36,0.35)]",

        score:
          "bg-gradient-to-b from-amber-100 to-amber-400 bg-clip-text text-transparent",
      },
      {
        card: "bg-gradient-to-br from-zinc-500/90 via-zinc-950/90 to-zinc-950/90 ring-[3px] ring-zinc-200 shadow-[0_0_50px_rgba(212,212,216,0.25)]",

        score:
          "bg-gradient-to-b from-white to-zinc-400 bg-clip-text text-transparent",
      },
      {
        card: "bg-gradient-to-br from-orange-700/90 via-zinc-950/90 to-zinc-950/90 ring-[3px] ring-orange-400 shadow-[0_0_50px_rgba(251,146,60,0.3)]",

        score:
          "bg-gradient-to-b from-orange-100 to-orange-400 bg-clip-text text-transparent",
      },
    ],
  },
};

function useStageScale() {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const fit = () =>
      setScale(Math.min(window.innerWidth / W, window.innerHeight / H));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  return scale;
}

/** Hides the cursor (and the fullscreen button) after a few idle seconds. */
function useIdle(ms = 3000) {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let timer = setTimeout(() => setIdle(true), ms);
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), ms);
    };
    window.addEventListener("mousemove", wake);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("mousemove", wake);
    };
  }, [ms]);
  return idle;
}

interface Fresh {
  id: string;
  category: CategoryType;
  at: number;
}

const themeKey = (start: Theme) => `hiphop_xu_tra_prelim_screen_theme_${start}`;
function savedTheme(start: Theme): Theme {
  try {
    const saved = localStorage.getItem(themeKey(start));
    return saved === "light" || saved === "led" ? saved : start;
  } catch {
    return start;
  }
}

export const PrelimScreenView: React.FC<{ theme?: Theme }> = ({
  theme: start = "light",
}) => {
  const [theme, setThemeState] = useState<Theme>(() => savedTheme(start));
  const setTheme = (next: Theme) => {
    setThemeState(next);
    try {
      localStorage.setItem(themeKey(start), next);
    } catch {
      // private mode: the choice lasts for this visit only
    }
  };
  const t = THEMES[theme];
  const { newbieDancers, proDancers, isNewbieTop32Locked, isProTop32Locked } =
    useTournament();
  const judgeCount = PRELIM_JUDGES; // the judges of each dancer's panel
  const scale = useStageScale();
  const idle = useIdle();

  const lists = useMemo(
    () => ({
      newbie_1v1: rankForDisplay(newbieDancers, judgeCount),
      pro_2v2: rankForDisplay(proDancers, judgeCount),
    }),
    [newbieDancers, proDancers, judgeCount],
  );

  const [category, setCategory] = useState<CategoryType>(START);
  const [fresh, setFresh] = useState<Fresh | null>(null);
  const [now, setNow] = useState(Date.now());

  // Detect newly published scores (not the ones already there when the page opened).
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    const scored = (["newbie_1v1", "pro_2v2"] as const).flatMap((c) =>
      lists[c]
        .filter((d) => isScored(d, judgeCount))
        .map((d) => ({ id: d.id, category: c })),
    );
    if (!known.current) {
      if (lists.newbie_1v1.length || lists.pro_2v2.length)
        known.current = new Set(scored.map((s) => s.id));
      return;
    }
    const added = scored.filter((s) => !known.current!.has(s.id));
    added.forEach((s) => known.current!.add(s.id));
    const latest = added.at(-1);
    if (latest) setFresh({ ...latest, at: Date.now() });
  }, [lists, judgeCount]);

  useEffect(() => {
    if (!fresh) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [fresh]);
  const flashing = fresh && now - fresh.at < FLASH_MS ? fresh.id : null;

  const locked =
    category === "newbie_1v1" ? isNewbieTop32Locked : isProTop32Locked;
  const ranked = lists[category];
  const QUALIFY = qualifyFor(category);
  const scored = ranked.filter((d) => isScored(d, judgeCount) && !d.withdrawn); // bỏ cuộc: off the board
  // Provisional ranks stay off screen until enough dancers are scored; the official top 32 always shows.
  const waiting = !locked && scored.length < MIN_SCORED_TO_SHOW;
  const shown = waiting ? [] : scored.slice(0, locked ? QUALIFY : LIVE_LIMIT);

  const freshDancer = fresh
    ? lists[fresh.category].find((d) => d.id === fresh.id)
    : undefined;
  const freshRank = freshDancer
    ? lists[fresh!.category].indexOf(freshDancer) + 1
    : 0;
  const freshLocked =
    fresh?.category === "newbie_1v1" ? isNewbieTop32Locked : isProTop32Locked;
  // While judging, a score is only public inside the top 10.
  const freshCategoryScored = fresh
    ? lists[fresh.category].filter((d) => isScored(d, judgeCount)).length
    : 0;
  const freshPublic =
    !freshDancer?.withdrawn &&
    freshRank > 0 &&
    (freshLocked
      ? freshRank <= qualifyFor(fresh!.category)
      : freshRank <= LIVE_LIMIT && freshCategoryScored >= MIN_SCORED_TO_SHOW);

  const guestUrl = `${window.location.origin}${VIEW_PATHS.prelim_guest}`;

  return (
    <div
      className={`fixed inset-0 overflow-hidden ${theme === "led" ? "bg-black" : "bg-zinc-200"} ${idle ? "cursor-none" : ""}`}
    >
      <div
        className={`absolute left-1/2 top-1/2 flex flex-col overflow-hidden ${t.page}`}
        style={{
          width: W,
          height: H,
          transform: `translate(-50%, -50%) scale(${scale})`,
        }}
      >
        {t.backdrop && (
          <div className="pointer-events-none absolute inset-0">
            <EventBackdrop fallback={t.backdrop} />
          </div>
        )}

        {/* Header */}
        <header
          className={`relative flex h-[150px] shrink-0 items-center gap-8 px-14 ${t.header}`}
        >
          <img
            src={EVENT.logoUrl}
            alt={EVENT.title}
            className={`h-[110px] w-auto ${theme === "led" ? "drop-shadow-[0_0_25px_rgba(239,68,68,0.35)]" : ""}`}
          />
          <div className="flex-1">
            <p
              className={`text-2xl font-bold uppercase tracking-[0.3em] ${t.kicker}`}
            >
              Kết quả
            </p>
            <h1
              className={`pb-2 font-condensed text-7xl font-black uppercase leading-[1.05] ${t.title}`}
            >
              Vòng loại
            </h1>
          </div>
          <div
            className={`flex rounded-2xl p-1.5 ${t.tabs}`}
            role="tablist"
            aria-label="Hạng mục"
          >
            {CATEGORIES.map(([id, label]) => (
              <button
                key={id}
                role="tab"
                aria-selected={category === id}
                onClick={() => setCategory(id)}
                className={`rounded-xl px-8 py-3 font-condensed text-4xl font-black uppercase transition-all cursor-pointer ${
                  category === id ? t.tabOn : t.tabOff
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {locked ? (
            <span
              className={`rounded-full px-6 py-3 text-2xl font-black uppercase ${t.official}`}
            >
              Chính thức
            </span>
          ) : (
            <span
              className={`flex items-center gap-3 rounded-full px-6 py-3 text-2xl font-black uppercase ${t.live}`}
            >
              <Radio className="h-7 w-7 animate-pulse" />
              Live · {scored.length}/{ranked.length}
            </span>
          )}
          {/* Top-right corner: QR to the phone page */}
          <div className={`rounded-2xl p-2.5 ${t.qr}`}>
            <QrImage
              value={guestUrl}
              label="Mã QR trang kết quả trên điện thoại"
              className="h-[118px] w-[118px] rounded-lg bg-white"
            />
          </div>
        </header>

        {/* Body (re-mounted per tab so rows animate in again) */}
        <main key={category} className="relative min-h-0 flex-1 px-14 py-10">
          {shown.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              {scored.length === 0 ? (
                <>
                  <p
                    className={`font-condensed text-8xl font-black uppercase ${t.empty}`}
                  >
                    Vòng loại sắp bắt đầu
                  </p>
                  <p className={`mt-4 text-3xl ${t.emptySub}`}>
                    Bảng xếp hạng tạm thời hiện khi đủ {MIN_SCORED_TO_SHOW} thí
                    sinh được {PRELIM_JUDGES} giám khảo chấm xong.
                  </p>
                </>
              ) : (
                <>
                  <p
                    className={`font-condensed text-8xl font-black uppercase ${t.empty}`}
                  >
                    Giám khảo đang chấm
                  </p>
                  <p className={`mt-4 text-3xl ${t.emptySub}`}>
                    Bảng xếp hạng tạm thời hiện khi đủ {MIN_SCORED_TO_SHOW} thí
                    sinh chấm xong.
                  </p>
                  <p className="mt-8 font-condensed text-[160px] font-black leading-none tabular-nums text-amber-500">
                    {scored.length}/{MIN_SCORED_TO_SHOW}
                  </p>
                </>
              )}
            </div>
          ) : locked ? (
            <QualifiedGrid dancers={shown} flashing={flashing} theme={theme} />
          ) : (
            <LiveBoard dancers={shown} flashing={flashing} theme={theme} />
          )}
        </main>

        {/* Ticker: the latest published score */}
        <footer
          className={`relative flex h-[96px] shrink-0 items-center gap-6 px-14 ${t.ticker}`}
        >
          {freshDancer && flashing ? (
            <div
              key={fresh!.at}
              className="led-ticker-in flex w-full items-center gap-6"
            >
              <span
                className={`rounded-lg px-4 py-1.5 text-2xl font-black uppercase ${t.tickerTag}`}
              >
                Vừa công bố
              </span>
              <span className="font-condensed text-5xl font-black uppercase">
                {stripBreakerPrefix(freshDancer.name)}
              </span>
              <span className="text-3xl opacity-70">
                {LABEL[fresh!.category]}
              </span>
              {freshPublic ? (
                <span className="ml-auto font-condensed text-5xl font-black tabular-nums">
                  {freshDancer.prelimScoreTotal} điểm · Hạng {freshRank}
                </span>
              ) : (
                <span className="ml-auto text-3xl opacity-80">
                  đã chấm xong
                </span>
              )}
            </div>
          ) : (
            <span className={`text-3xl ${t.tickerIdle}`}>
              {locked
                ? `Top ${QUALIFY} bước vào vòng Battle · Chúc mừng các bạn!`
                : `Top ${LIVE_LIMIT} tạm thời · Tổng điểm của ${PRELIM_JUDGES} giám khảo, tối đa ${judgeCount * 100}`}
            </span>
          )}
        </footer>
        <CreditLine className="h-[48px] shrink-0 bg-black text-2xl font-semibold text-white/75" />
      </div>

      {/* Operator controls, hidden with the cursor */}
      {!idle && (
        <div className="fixed bottom-5 right-5 flex gap-2">
          <button
            onClick={() => setTheme(theme === "led" ? "light" : "led")}
            className="flex items-center gap-2 rounded-full bg-zinc-900 px-4 py-2 text-sm font-bold text-white shadow-lg ring-1 ring-white/20 cursor-pointer"
          >
            {theme === "led" ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
            {theme === "led" ? "Theme sáng" : "Theme tối"}
          </button>
          {document.fullscreenEnabled && !document.fullscreenElement && (
            <button
              onClick={() =>
                document.documentElement
                  .requestFullscreen()
                  .catch(() => undefined)
              }
              className="flex items-center gap-2 rounded-full bg-zinc-900 px-4 py-2 text-sm font-bold text-white shadow-lg ring-1 ring-white/20 cursor-pointer"
            >
              <Maximize className="h-4 w-4" /> Toàn màn hình
            </button>
          )}
        </div>
      )}
    </div>
  );
};

const rise = (i: number): React.CSSProperties => ({
  animationDelay: `${i * 70}ms`,
});

/** Up to this many leaders, #1 gets the whole left half (Jungle shows 5). */
const SPOTLIGHT_MAX = 5;
const ROWS_PER_COLUMN = 8;

/**
 * While judging, laid out for however many leaders the event shows (LIVE_LIMIT, "Cấu hình giải"):
 * - up to 5: #1 as a hero on the left, #2.. as large rows on the right;
 * - more: the top 3 podium on the left, the others in rows on the right that share the height (wrapping into
 *   columns past 8 rows), so 6 or 30 leaders fill the screen the same way 10 do.
 */
const LiveBoard: React.FC<{
  dancers: Dancer[];
  flashing: string | null;
  theme: Theme;
}> = ({ dancers, flashing, theme }) => {
  if (dancers.length <= SPOTLIGHT_MAX) {
    const [first, ...rest] = dancers;
    return (
      <div
        className={`grid h-full gap-10 ${rest.length ? "grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]" : "grid-cols-1"}`}
      >
        <HeroCard dancer={first} flashing={flashing} theme={theme} />
        {rest.length > 0 && (
          <RankList dancers={rest} from={2} flashing={flashing} theme={theme} />
        )}
      </div>
    );
  }
  const [first, second, third] = dancers;
  return (
    <div className="grid h-full grid-cols-[760px_minmax(0,1fr)] gap-10">
      <div className="flex flex-col gap-6">
        <PodiumCard
          dancer={first}
          rank={1}
          big
          flashing={flashing}
          theme={theme}
        />
        <div className="grid flex-1 grid-cols-2 gap-6">
          <PodiumCard
            dancer={second}
            rank={2}
            flashing={flashing}
            theme={theme}
          />
          <PodiumCard
            dancer={third}
            rank={3}
            flashing={flashing}
            theme={theme}
          />
        </div>
      </div>
      <RankList
        dancers={dancers.slice(3)}
        from={4}
        flashing={flashing}
        theme={theme}
      />
    </div>
  );
};

/** The leader, alone on the left half of a short board. */
const HeroCard: React.FC<{
  dancer: Dancer;
  flashing: string | null;
  theme: Theme;
}> = ({ dancer, flashing, theme }) => {
  const t = THEMES[theme];
  const m = t.medal[0];
  return (
    <div
      style={rise(0)}
      className={`led-rise relative flex h-full flex-col items-center justify-center gap-5 overflow-hidden rounded-3xl px-10 text-center ${m.card} ${
        dancer.id === flashing ? t.flash : ""
      }`}
    >
      {theme === "led" && (
        <span className="led-shine pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/25 to-transparent" />
      )}
      <RankEmblem
        rank={1}
        className="absolute left-8 top-8 h-[170px]"
        glow={theme === "led"}
      />
      <Avatar
        dancer={dancer}
        size="h-[280px] w-[280px] text-[140px]"
        dark={theme === "led"}
      />
      <p
        className={`w-full truncate pb-1 font-condensed text-8xl font-black uppercase leading-none ${t.name}`}
      >
        {stripBreakerPrefix(dancer.name)}
      </p>
      <p
        className={`font-condensed text-[160px] font-black tabular-nums leading-none ${m.score}`}
      >
        {dancer.prelimScoreTotal}
      </p>
    </div>
  );
};

/**
 * Ranked rows that share the height they have (up to 170px each), in columns of up to 8. Each row sizes its content
 * from its own height, so 2 rows or 30 read well. Ranks 2 and 3 keep their medal look.
 */
const RankList: React.FC<{
  dancers: Dancer[];
  from: number;
  flashing: string | null;
  theme: Theme;
}> = ({ dancers, from, flashing, theme }) => {
  const t = THEMES[theme];
  const cols = Math.min(4, Math.ceil(dancers.length / ROWS_PER_COLUMN));
  const rows = Math.max(1, Math.ceil(dancers.length / cols));
  return (
    <ol
      className="grid h-full min-h-0 grid-flow-col content-center gap-x-6 gap-y-4"
      style={{
        gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
        gridTemplateRows: `repeat(${rows}, minmax(0, 170px))`,
      }}
    >
      {dancers.map((d, i) => {
        const rank = from + i;
        const m = rank <= 3 ? t.medal[rank - 1] : null;
        return (
          <li
            key={d.id}
            style={rise(rank - 1)}
            className={`led-rise relative flex items-center gap-5 overflow-hidden rounded-2xl px-6 [container-type:size] ${m ? m.card : t.row} ${
              d.id === flashing ? t.flash : ""
            }`}
          >
            {m ? (
              <RankEmblem
                rank={rank}
                className="h-[80cqh] shrink-0"
                glow={theme === "led"}
              />
            ) : (
              <span
                className={`flex aspect-square h-[58cqh] shrink-0 items-center justify-center rounded-full font-condensed text-[length:min(34cqh,56px)] font-black tabular-nums ${t.rank}`}
              >
                {rank}
              </span>
            )}
            <Avatar
              dancer={d}
              size="h-[70cqh] w-[70cqh] text-[length:34cqh]"
              dark={theme === "led"}
            />
            <span
              className={`min-w-0 flex-1 truncate font-condensed text-[length:min(42cqh,80px)] font-black uppercase leading-none ${t.name}`}
            >
              {stripBreakerPrefix(d.name)}
            </span>
            {cols <= 2 && (
              <span className="origin-right scale-150">
                <GenderBadge dancer={d} />
              </span>
            )}
            <span
              className={`pl-2 text-right font-condensed text-[length:min(56cqh,96px)] font-black tabular-nums leading-none ${m ? m.score : t.score}`}
            >
              {d.prelimScoreTotal}
            </span>
          </li>
        );
      })}
    </ol>
  );
};

const PodiumCard: React.FC<{
  dancer: Dancer;
  rank: number;
  big?: boolean;
  flashing: string | null;
  theme: Theme;
}> = ({ dancer, rank, big, flashing, theme }) => {
  const t = THEMES[theme];
  const m = t.medal[rank - 1];
  return (
    <div
      style={rise(rank - 1)}
      className={`led-rise relative flex items-center gap-6 overflow-hidden rounded-3xl px-8 ${m.card} ${
        big ? "h-[330px]" : "flex-col justify-center text-center"
      } ${dancer.id === flashing ? t.flash : ""}`}
    >
      {theme === "led" && (
        <span className="led-shine pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/25 to-transparent" />
      )}
      <RankEmblem
        rank={rank}
        className={big ? "h-[170px]" : "h-[110px]"}
        glow={theme === "led"}
      />
      <Avatar
        dancer={dancer}
        size={big ? "h-44 w-44 text-7xl" : "h-28 w-28 text-5xl"}
        dark={theme === "led"}
      />
      <div className={`min-w-0 ${big ? "flex-1" : "w-full"}`}>
        <p
          className={`truncate font-condensed font-black uppercase leading-none ${t.name} ${big ? "text-7xl" : "text-5xl"}`}
        >
          {stripBreakerPrefix(dancer.name)}
        </p>
        <p
          className={`font-condensed font-black tabular-nums leading-none ${m.score} ${big ? "mt-3 text-[120px]" : "mt-2 text-7xl"}`}
        >
          {dancer.prelimScoreTotal}
        </p>
      </div>
    </div>
  );
};

/**
 * Columns for the official list, so any cut-off fills the screen: up to 4 in one column, 16 in 2 (8 rows), 24 in 3,
 * 32 in 4. Rows share the height evenly, and each row sizes its text from its own height.
 */
export const qualifiedColumns = (n: number) =>
  n <= 4 ? 1 : Math.min(4, Math.ceil(n / 8));

/** Official: the qualifiers in column-major order, filling the whole body whatever the cut-off (Top 16, Top 32...). */
const QualifiedGrid: React.FC<{
  dancers: Dancer[];
  flashing: string | null;
  theme: Theme;
}> = ({ dancers, flashing, theme }) => {
  const t = THEMES[theme];
  const cols = qualifiedColumns(dancers.length);
  const rows = Math.max(1, Math.ceil(dancers.length / cols));
  return (
    <div className="flex h-full flex-col">
      <p
        className={`mb-6 shrink-0 font-condensed text-4xl font-black uppercase ${t.qualifiedTitle}`}
      >
        Top {dancers.length} vào vòng Battle
      </p>
      <ol
        className="grid min-h-0 flex-1 grid-flow-col gap-x-6 gap-y-3"
        style={{
          gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
        }}
      >
        {dancers.map((d, i) => {
          const m = i < 3 ? t.medal[i] : null;
          return (
            <li
              key={d.id}
              style={rise(i)}
              className={`led-rise relative flex max-h-[180px] items-center gap-5 overflow-hidden rounded-xl px-5 [container-type:size] ${m ? m.card : t.row} ${
                d.id === flashing ? t.flash : ""
              }`}
            >
              {m ? (
                <RankEmblem
                  rank={i + 1}
                  className={i === 0 ? "h-[95cqh]" : "h-[80cqh]"}
                  glow={theme === "led"}
                />
              ) : (
                <span
                  className={`flex aspect-square h-[58cqh] shrink-0 items-center justify-center rounded-full font-condensed text-[length:min(34cqh,56px)] font-black tabular-nums ${t.rank}`}
                >
                  {i + 1}
                </span>
              )}
              <span
                className={`min-w-0 flex-1 truncate font-condensed text-[length:min(44cqh,72px)] font-black uppercase leading-none ${t.name}`}
              >
                {stripBreakerPrefix(d.name)}
              </span>
              <span
                className={`font-condensed text-[length:min(54cqh,88px)] font-black tabular-nums leading-none ${m ? m.score : t.score}`}
              >
                {d.prelimScoreTotal}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
};
