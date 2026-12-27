import React, { useEffect, useMemo, useState } from 'react';
import { useTournament } from '../../state/TournamentContext';
import { CategoryType, Dancer, Team2v2 } from '../../domain/types';
import { Camera, Download, Eraser, ExternalLink, GitFork, RotateCcw, Save, Shuffle, Upload } from 'lucide-react';
import { exportToCSV, downloadCSV } from '../../services/googleSheets';
import { TeamPhotoUploadModal } from './TeamPhotoUploadModal';
import { getTeamPhotoUrl } from '../../shared/placeholderAssets';
import { TeamThumb } from '../../shared/TeamPhoto';
import { openInNewTab } from '../../app/routes';
import { FORMAT, PAIR_DRAW } from '../../services/tournamentFormat';
import { bracketOf, categoryLabel } from '../../domain/format';
import { byeSpreadOrder, isByeMatch, mixedDrawPools } from '../../domain/battle';

const TEAMS = FORMAT.teamDraw.teams;
// Jungle: each team is one Newbie (first slot) and one Pro (second): the Newbie Top 16 winners and the Pro Top 8, who
// go straight into the draw; it starts empty.
const MIXED = FORMAT.teamDraw.mixed;
const SLOT_CATEGORY = ['newbie_1v1', 'pro_2v2'] as const;
/** Where a category's dancers in the draw come from: 'Top 8' (straight from the prelim) or 'Thắng Top 16'. */
const poolLabel = (c: CategoryType) => {
  const cat = FORMAT.categories.find((x) => x.id === c);
  return cat?.direct ? `Top ${cat.qualify}` : `Thắng ${bracketOf(FORMAT, c)?.stages.at(-1)?.name ?? 'vòng 1vs1'}`;
};
const TEAM_BRACKET = bracketOf(FORMAT, FORMAT.teamDraw.bracket);
const FIRST_STAGE = TEAM_BRACKET?.stages[0];
// Chợ Thái: teams drawn from the one list of dancers. Pair prelim: as many teams as the dancers make, scored before
// the bracket. Otherwise the bracket's slots, an empty team being a bye.
const PAIR_PRELIM = FORMAT.prelimMode === 'pair';
const SINGLE_PRELIM = FORMAT.prelimMode === 'single';
const pad = (n: number) => String(n).padStart(2, '0');
const lineupOf = (teams: Team2v2[], count: number) =>
  Array.from({ length: count * 2 }, (_, i) => {
    const t = teams.find((x) => x.teamNumber === Math.floor(i / 2) + 1);
    return (i % 2 === 0 ? t?.dancer1?.id : t?.dancer2?.id) ?? '';
  });
const padTo = (ids: string[], length: number) => Array.from({ length }, (_, i) => ids[i] ?? '');

/**
 * /admin/boc-tham: the 2vs2 teams are drawn live on stage, then entered here, two dancers per team (picked from a list
 * or dragged in from the pools). Saving draws the team bracket's first stage in team order: team 1 vs team 2, 3 vs 4, …
 * (and the public bracket follows). Xứ Trà: Pro qualifiers, 16 teams. Jungle: one Newbie winner of the Top 16 and one
 * of the Pro Top 8 per team, 8 teams; "Ghép ngẫu nhiên" fills only the empty slots.
 */
export const TeamDrawView: React.FC = () => {
  const { newbieDancers, proDancers, proTeams, matches, isNewbieTop32Locked, isProTop32Locked, saveProLineup, setActiveView, syncWithGoogleSheet, sheetConfig, storageConfig } =
    useTournament();
  const pools = useMemo(
    () =>
      MIXED
        ? mixedDrawPools(FORMAT, matches, {
            ...(isNewbieTop32Locked && { newbie_1v1: newbieDancers.filter((d) => d.isQualifiedTop32) }),
            ...(isProTop32Locked && { pro_2v2: proDancers.filter((d) => d.isQualifiedTop32) }),
          })
        : null,
    [matches, newbieDancers, proDancers, isNewbieTop32Locked, isProTop32Locked]
  );
  const [dragId, setDragId] = useState<string | null>(null);
  const [selectedTeamForPhoto, setSelectedTeamForPhoto] = useState<Team2v2 | null>(null);

  // Chợ Thái: the dancers in the draw. No prelim / pair prelim: everyone checked in. Single prelim: its Top N, once
  // locked. The others stay listed as replacements.
  const drawPool = useMemo(
    () =>
      !PAIR_DRAW
        ? []
        : SINGLE_PRELIM
          ? isNewbieTop32Locked
            ? newbieDancers.filter((d) => d.isQualifiedTop32)
            : []
          : newbieDancers.filter((d) => d.checkedInAt),
    [newbieDancers, isNewbieTop32Locked]
  );
  // Pair prelim: a team per two dancers (and never fewer than already saved). Otherwise the bracket's slots.
  const teamCount = PAIR_PRELIM ? Math.max(proTeams.length, Math.ceil(drawPool.length / 2), 2) : TEAMS;
  const length = teamCount * 2;
  const pairEntriesScored = PAIR_PRELIM && proDancers.some((d) => Object.keys(d.prelimScores ?? {}).length > 0);
  const drawClosed = PAIR_PRELIM && isProTop32Locked; // the pair prelim is locked: the teams are final

  const saved = useMemo(() => lineupOf(proTeams, teamCount), [proTeams, teamCount]);
  const [draftRaw, setDraft] = useState<string[]>(saved);
  const draft = padTo(draftRaw, length);
  const dirty = draft.some((id, i) => id !== saved[i]);
  useEffect(() => {
    if (!dirty) setDraft(saved);
    // Only follow the saved lineup while nothing is being edited.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved]);

  // Xứ Trà: the Pro Top 32 first (in prelim order), then the others for a replacement.
  // Jungle: per slot, its category's dancers in the draw first (Newbie Top 16 winners, Pro Top 8), then the others.
  const qualified = (d: Dancer, i: number) => (isProTop32Locked ? Boolean(d.isQualifiedTop32) : i < TEAMS * 2);
  const listOf = (slot: number) =>
    PAIR_DRAW ? newbieDancers : !MIXED ? proDancers : SLOT_CATEGORY[slot % 2] === 'newbie_1v1' ? newbieDancers : proDancers;
  const topOf = (slot: number): Dancer[] =>
    PAIR_DRAW ? drawPool : !MIXED ? proDancers.filter(qualified) : (pools?.[SLOT_CATEGORY[slot % 2]] ?? []);
  const othersOf = (slot: number) => {
    const top = new Set(topOf(slot).map((d) => d.id));
    return MIXED || PAIR_DRAW ? listOf(slot).filter((d) => !top.has(d.id)) : proDancers.filter((d, i) => !qualified(d, i));
  };
  const top = topOf(0);
  const topLabel = (slot: number) =>
    MIXED ? poolLabel(SLOT_CATEGORY[slot % 2]) : PAIR_DRAW ? (SINGLE_PRELIM ? `Top ${FORMAT.categories[0]?.qualify ?? ''}` : 'Đã check-in') : `Top ${TEAMS * 2}`;
  const slotOf = new Map(draft.map((id, i) => [id, i] as const).filter(([id]) => id));
  const filled = draft.filter(Boolean).length;
  const duplicates = draft.filter((id, i) => id && draft.indexOf(id) !== i).length;
  // Chợ Thái: a team is both slots or none (an empty team is a bye, or no team in a pair prelim)
  const teamSlots = Array.from({ length: teamCount }, (_, t) => [draft[2 * t], draft[2 * t + 1]] as const);
  const halfTeams = teamSlots.filter(([a, b]) => Boolean(a) !== Boolean(b)).length;
  const fullTeams = teamSlots.filter(([a, b]) => a && b).length;
  const unplaced = PAIR_DRAW ? drawPool.filter((d) => !slotOf.has(d.id)) : [];
  const started = matches.some(
    (m) =>
      m.category === FORMAT.teamDraw.bracket &&
      !isByeMatch(m) &&
      (m.status !== 'upcoming' || m.rounds.some((r) => r.isConfirmed || Object.values(r.votes).some(Boolean)))
  );

  const setSlot = (slot: number, id: string) => setDraft((d) => padTo(d, length).map((x, i) => (i === slot ? id : x)));
  const shuffled = (ids: string[]) => [...ids].sort(() => Math.random() - 0.5);
  const randomFill = () => {
    if (PAIR_DRAW) {
      // Only the empty slots: first a partner for a half-made team, then whole teams. In a bracket, teams take the
      // red corners first, so the byes are spread one per battle.
      setDraft((raw) => {
        const d = padTo(raw, length);
        const left = shuffled(drawPool.map((x) => x.id).filter((id) => !d.includes(id)));
        const order = PAIR_PRELIM ? Array.from({ length: teamCount }, (_, t) => t) : byeSpreadOrder(teamCount);
        const half = order.filter((t) => Boolean(d[2 * t]) !== Boolean(d[2 * t + 1]));
        const empty = order.filter((t) => !d[2 * t] && !d[2 * t + 1]);
        for (const t of [...half, ...empty]) {
          if (left.length < (d[2 * t] || d[2 * t + 1] ? 1 : 2)) break;
          if (!d[2 * t]) d[2 * t] = left.shift()!;
          if (!d[2 * t + 1]) d[2 * t + 1] = left.shift()!;
        }
        return d;
      });
      return;
    }
    if (!MIXED) {
      const pool = shuffled(top.slice(0, TEAMS * 2).map((d) => d.id));
      setDraft(Array.from({ length: TEAMS * 2 }, (_, i) => pool[i] ?? ''));
      return;
    }
    // Only the empty slots, each from its category's winners not placed yet.
    setDraft((d) => {
      const left = SLOT_CATEGORY.map((_, k) => shuffled(topOf(k).map((x) => x.id).filter((id) => !d.includes(id))));
      return d.map((id, i) => id || (left[i % 2].shift() ?? ''));
    });
  };
  const canRandom = PAIR_DRAW
    ? !drawClosed && unplaced.length >= 2 && draft.some((id) => !id)
    : MIXED
      ? Boolean(pools) && draft.some((id) => !id)
      : top.length >= TEAMS * 2;
  const dropOn = (slot: number) => {
    if (!dragId) return;
    if (MIXED && !listOf(slot).some((d) => d.id === dragId)) return; // a Newbie goes in a Newbie slot, a Pro in a Pro slot
    setDraft((d) => padTo(d, length).map((x, i) => (i === slot ? dragId : x === dragId ? '' : x)));
    setDragId(null);
  };
  const canSave = PAIR_DRAW
    ? dirty && !drawClosed && duplicates === 0 && halfTeams === 0 && fullTeams >= 2
    : dirty && filled >= TEAMS * 2 && duplicates === 0;
  const save = () => {
    if (PAIR_PRELIM) {
      if (pairEntriesScored && !window.confirm('Prelim đội đã có điểm. Đội nào đổi thành viên sẽ mất điểm prelim. Tiếp tục?')) return;
      saveProLineup(teamSlots.map(([a, b]) => (a && b ? [a, b] : null)));
      return;
    }
    if (started && !window.confirm(`Nhánh ${TEAM_BRACKET?.label} đã có trận đấu hoặc phiếu chấm. Lưu sẽ tạo lại nhánh ${FIRST_STAGE?.name} và xoá các kết quả đó. Tiếp tục?`)) return;
    saveProLineup(teamSlots.map(([a, b]) => (PAIR_DRAW && !a && !b ? null : ([a, b] as [string, string]))));
  };

  const handleExportTeamsCSV = () => {
    const header = ['Số Đội', 'Tên Đội', 'Ảnh Team URL', 'SBD Dancer 1', 'Tên Dancer 1', 'CLB 1', 'SBD Dancer 2', 'Tên Dancer 2', 'CLB 2'];
    const rows = proTeams.map((t) => [
      t.teamNumber,
      t.name,
      t.teamPhotoUrl || '',
      t.dancer1.sbd,
      t.dancer1.name,
      t.dancer1.crew || '',
      t.dancer2.sbd,
      t.dancer2.name,
      t.dancer2.crew || '',
    ]);
    downloadCSV(`danh_sach_${PAIR_DRAW ? proTeams.length : TEAMS}_doi_2vs2.csv`, exportToCSV([header, ...rows]));
  };

  const option = (d: Dancer) => {
    const at = slotOf.get(d.id);
    return (
      <option key={d.id} value={d.id}>
        {d.sbd} · {d.name}
        {at !== undefined ? ` · Đội ${pad(Math.floor(at / 2) + 1)}` : ''}
      </option>
    );
  };
  const dancerSelect = (slot: number) => {
    const id = draft[slot];
    const clash = id && draft.indexOf(id) !== slot;
    return (
      <select
        value={id}
        onChange={(e) => setSlot(slot, e.target.value)}
        onDragOver={(e) => dragId && e.preventDefault()}
        onDrop={() => dropOn(slot)}
        aria-label={`Đội ${pad(Math.floor(slot / 2) + 1)} · ${MIXED ? categoryLabel(FORMAT, SLOT_CATEGORY[slot % 2]) : `thí sinh ${(slot % 2) + 1}`}`}
        className={`w-full min-w-0 rounded border bg-white px-2 py-2 sm:py-1.5 text-base sm:text-xs font-bold text-zinc-900 cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500 ${
          clash ? 'border-red-500 bg-red-50' : id !== saved[slot] ? 'border-amber-400 bg-amber-50' : 'border-zinc-300'
        }`}
      >
        <option value="">{MIXED ? `— ${categoryLabel(FORMAT, SLOT_CATEGORY[slot % 2])} —` : '— Chọn thí sinh —'}</option>
        <optgroup label={topLabel(slot)}>{topOf(slot).map(option)}</optgroup>
        {othersOf(slot).length > 0 && <optgroup label={`Ngoài ${topLabel(slot)} (thay thế)`}>{othersOf(slot).map(option)}</optgroup>}
      </select>
    );
  };

  const teamRow = (t: number, accent: string) => {
    const team = proTeams.find((x) => x.teamNumber === t + 1);
    const bye = PAIR_DRAW && !PAIR_PRELIM && !draft[2 * t] && !draft[2 * t + 1];
    return (
      <div key={t} className={`flex items-center gap-2 px-3 py-2 ${accent}`}>
        <span className="w-14 shrink-0 font-condensed text-lg font-black uppercase text-zinc-900">
          Đội {pad(t + 1)}
          {bye && <span className="block text-[10px] font-mono font-bold text-zinc-400">BYE</span>}
        </span>
        <div className="grid min-w-0 flex-1 grid-cols-1 sm:grid-cols-2 gap-1.5">
          {dancerSelect(2 * t)}
          {dancerSelect(2 * t + 1)}
        </div>
        <button
          onClick={() => team && setSelectedTeamForPhoto(team)}
          disabled={!team || dirty}
          title={dirty ? 'Lưu đội trước khi tải ảnh' : team?.teamPhotoUrl ? 'Đổi ảnh đội' : 'Tải ảnh đội'}
          aria-label={`Ảnh Đội ${pad(t + 1)}`}
          className="relative shrink-0 rounded cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
        >
          {team ? (
            <TeamThumb
              photoUrl={team.teamPhotoUrl}
              dancers={[team.dancer1, team.dancer2]}
              placeholder={getTeamPhotoUrl(undefined, storageConfig.placeholders)}
              alt=""
              className="h-9 w-9 rounded object-cover border border-zinc-300"
              overlapClassName="-ml-4"
            />
          ) : (
            <span className="flex h-9 w-9 items-center justify-center rounded border border-dashed border-zinc-300 text-zinc-400">
              <Camera className="h-4 w-4" />
            </span>
          )}
        </button>
      </div>
    );
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5 pb-28">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-zinc-200 pb-4">
        <div>
          <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-800 bg-zinc-100 px-2 py-0.5 rounded border border-zinc-200">
            {TEAM_BRACKET?.screenLabel}
          </span>
          <h1 className="font-condensed font-black text-2xl sm:text-3xl text-zinc-900 tracking-tight mt-1 uppercase">Ghép đội & nhánh đấu</h1>
          {PAIR_PRELIM ? (
            <p className="text-xs text-zinc-500 mt-0.5">
              Ghép tay (chọn<span className="hidden lg:inline"> hoặc kéo thả</span>) hay bấm <b>Ghép ngẫu nhiên</b> cho các ô còn trống, mỗi đội 2 thí sinh. Lưu xong, mỗi đội
              có SBD Đ01, Đ02… để chấm <b>Prelim đội</b>; Top {FORMAT.categories[0]?.qualify} đội vào nhánh {FIRST_STAGE?.name}.
            </p>
          ) : (
            <p className="text-xs text-zinc-500 mt-0.5">
              {PAIR_DRAW ? (
                <>
                  Ghép tay (chọn<span className="hidden lg:inline"> hoặc kéo thả</span>) hay bấm <b>Ghép ngẫu nhiên</b> cho các ô còn trống. Đội để trống là <b>BYE</b>: đội gặp
                  ô đó được đi thẳng vào vòng sau.
                </>
              ) : (
                <>Nhập kết quả bốc thăm trực tiếp: mỗi đội 2 thí sinh{MIXED ? ' (1 Newbie + 1 Pro)' : ''}.</>
              )}{' '}
              Nhánh {FIRST_STAGE?.name} theo số đội: <b>Đội 01 vs Đội 02</b>, Đội 03 vs Đội 04 … Đội {pad(TEAMS - 1)} vs Đội {pad(TEAMS)}.
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => openInNewTab('bracket_screen')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-white border border-zinc-300 text-zinc-700 hover:bg-zinc-50 text-xs font-semibold cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5 text-zinc-500" /> Sơ đồ công khai
          </button>
          <button
            onClick={() => setActiveView('bracket')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-white border border-zinc-300 text-zinc-700 hover:bg-zinc-50 text-xs font-semibold cursor-pointer"
          >
            <GitFork className="w-3.5 h-3.5 text-zinc-500" /> Nhánh đấu & sự cố
          </button>
          <button
            onClick={handleExportTeamsCSV}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-white border border-zinc-300 text-zinc-700 hover:bg-zinc-50 text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-zinc-500" /> CSV {PAIR_DRAW ? proTeams.length : TEAMS} đội
          </button>
          <button
            onClick={() => syncWithGoogleSheet()}
            disabled={sheetConfig.isSyncing}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-white border border-zinc-300 text-zinc-700 hover:bg-zinc-50 text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5 text-zinc-500" /> Google Sheets
          </button>
        </div>
      </div>

      {/* Jungle: the Newbie Top 16 winners and the Pro Top 8, to drag into the slots */}
      {MIXED && (
        <section className="rounded-lg border border-zinc-200 bg-white p-3 space-y-2" aria-label="Thí sinh vào bốc thăm">
          {!pools ? (
            <p className="text-xs font-bold text-zinc-500">
              Bốc thăm mở khi đã có đủ:{' '}
              {SLOT_CATEGORY.map((c) => `${categoryLabel(FORMAT, c)} ${poolLabel(c)}`).join(' và ')}.
            </p>
          ) : (
            SLOT_CATEGORY.map((c) => (
              <div key={c} className="flex flex-wrap items-center gap-1.5">
                <span className="w-28 shrink-0 text-[11px] font-black uppercase text-zinc-500">
                  {categoryLabel(FORMAT, c)} · {poolLabel(c)}
                </span>
                {pools[c].map((d) => {
                  const placed = draft.includes(d.id);
                  return (
                    <span
                      key={d.id}
                      draggable
                      onDragStart={() => setDragId(d.id)}
                      onDragEnd={() => setDragId(null)}
                      title="Kéo vào một ô của đội"
                      className={`rounded border px-2 py-1 text-xs font-bold cursor-grab ${
                        placed ? 'border-zinc-200 bg-zinc-50 text-zinc-400 line-through' : 'border-amber-300 bg-amber-50 text-zinc-900'
                      }`}
                    >
                      {d.sbd} · {d.name}
                    </span>
                  );
                })}
              </div>
            ))
          )}
        </section>
      )}

      {/* Chợ Thái: the dancers in the draw not in a team yet, to drag into the slots */}
      {PAIR_DRAW && (
        <section className="rounded-lg border border-zinc-200 bg-white p-3 space-y-2" aria-label="Thí sinh chưa có đội">
          {drawClosed ? (
            <p className="text-xs font-bold text-zinc-500">Prelim đội đã chốt: không đổi đội được nữa.</p>
          ) : SINGLE_PRELIM && !isNewbieTop32Locked ? (
            <p className="text-xs font-bold text-zinc-500">Ghép đội mở khi Prelim đơn đã công bố Top {FORMAT.categories[0]?.qualify}.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="w-28 shrink-0 text-[11px] font-black uppercase text-zinc-500">
                Chưa có đội · {unplaced.length}
              </span>
              {unplaced.length === 0 && <span className="text-xs text-zinc-400">Mọi thí sinh đã có đội.</span>}
              {unplaced.map((d) => (
                <span
                  key={d.id}
                  draggable
                  onDragStart={() => setDragId(d.id)}
                  onDragEnd={() => setDragId(null)}
                  title="Kéo vào một ô của đội"
                  className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-bold text-zinc-900 cursor-grab"
                >
                  {d.sbd} · {d.name}
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {PAIR_PRELIM ? (
        /* Pair prelim: the teams, scored before the bracket */
        <section aria-label="Các đội" className="grid grid-cols-1 lg:grid-cols-2 gap-x-3 rounded-lg border border-zinc-200 bg-white">
          {Array.from({ length: teamCount }, (_, t) => teamRow(t, 'border-l-4 border-zinc-300'))}
        </section>
      ) : (
        /* The team bracket's first-stage battles, two teams each */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {Array.from({ length: TEAMS / 2 }, (_, m) => (
            <section key={m} aria-label={`Trận ${m + 1}`} className="rounded-lg border border-zinc-200 bg-white">
              <h2 className="flex items-center justify-between border-b border-zinc-100 px-3 py-1.5 text-[11px] font-black uppercase tracking-wider text-zinc-500">
                <span>{FIRST_STAGE?.name} · Trận {pad(m + 1)}</span>
                <span className="font-mono text-zinc-400">
                  Đội {pad(2 * m + 1)} vs Đội {pad(2 * m + 2)}
                </span>
              </h2>
              {[2 * m, 2 * m + 1].map((t) => teamRow(t, t % 2 === 0 ? 'border-l-4 border-red-500' : 'border-l-4 border-blue-500'))}
            </section>
          ))}
        </div>
      )}

      {/* Save bar */}
      <div className="fixed bottom-[calc(3.5rem+env(safe-area-inset-bottom))] lg:bottom-0 right-0 left-0 lg:left-60 z-30 border-t border-zinc-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-2 sm:gap-3 px-4 sm:px-6 py-2 sm:py-3">
          <p className="w-full sm:w-auto min-w-0 sm:flex-1 text-xs font-bold text-zinc-600" aria-live="polite">
            {PAIR_DRAW ? (
              <>
                <span className="tabular-nums text-zinc-900">{fullTeams}</span> đội
                {!PAIR_PRELIM && fullTeams < TEAMS && <span> · {TEAMS - fullTeams} BYE</span>}
                {unplaced.length > 0 && <span className="text-amber-700"> · {unplaced.length} thí sinh chưa có đội</span>}
                {halfTeams > 0 && <span className="text-red-600"> · {halfTeams} đội mới có 1 thí sinh</span>}
              </>
            ) : (
              <>
                Đã chọn <span className="tabular-nums text-zinc-900">{filled}/{TEAMS * 2}</span> thí sinh
              </>
            )}
            {duplicates > 0 && <span className="text-red-600"> · {duplicates} thí sinh bị chọn trùng</span>}
            {dirty ? <span className="text-amber-700"> · Có thay đổi chưa lưu</span> : <span className="text-emerald-700"> · Đã lưu</span>}
          </p>
          <button
            onClick={randomFill}
            disabled={!canRandom}
            className="flex h-11 sm:h-auto items-center gap-1.5 rounded border border-zinc-300 px-3 sm:py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-100 cursor-pointer disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-amber-500"
            title={
              PAIR_DRAW
                ? 'Ghép ngẫu nhiên các thí sinh chưa có đội vào các ô còn trống (đội đã ghép tay giữ nguyên)'
                : MIXED
                  ? 'Ghép ngẫu nhiên vào các ô còn trống: 1 Newbie + 1 Pro mỗi đội'
                  : 'Điền ngẫu nhiên từ Top 32, để tập dượt'
            }
          >
            <Shuffle className="hidden h-3.5 w-3.5 sm:block" /> {MIXED || PAIR_DRAW ? 'Ghép ngẫu nhiên' : 'Điền ngẫu nhiên'}
          </button>
          {PAIR_DRAW && (
            <button
              onClick={() => setDraft(Array.from({ length }, () => ''))}
              disabled={drawClosed || filled === 0}
              className="flex h-11 sm:h-auto items-center gap-1.5 rounded border border-zinc-300 px-3 sm:py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-100 cursor-pointer disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-amber-500"
            >
              <Eraser className="h-3.5 w-3.5" /> <span className="sr-only sm:not-sr-only">Xoá hết</span>
            </button>
          )}
          <button
            onClick={() => setDraft(saved)}
            disabled={!dirty}
            className="flex h-11 sm:h-auto items-center gap-1.5 rounded border border-zinc-300 px-3 sm:py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-100 cursor-pointer disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-amber-500"
          >
            <RotateCcw className="h-3.5 w-3.5" /> <span className="sr-only sm:not-sr-only">Hoàn tác</span>
          </button>
          <button
            onClick={save}
            disabled={!canSave}
            className="flex h-11 sm:h-auto flex-1 sm:flex-none items-center justify-center gap-1.5 rounded bg-amber-500 px-3 sm:px-5 sm:py-2 text-sm font-black uppercase text-zinc-950 hover:bg-amber-400 cursor-pointer disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-zinc-900"
          >
            <Save className="h-4 w-4" /> <span>Lưu đội<span className="hidden sm:inline">{PAIR_PRELIM ? ' (vào Prelim đội)' : ' & tạo nhánh đấu'}</span></span>
          </button>
        </div>
      </div>

      <TeamPhotoUploadModal team={selectedTeamForPhoto} isOpen={Boolean(selectedTeamForPhoto)} onClose={() => setSelectedTeamForPhoto(null)} />
    </div>
  );
};
