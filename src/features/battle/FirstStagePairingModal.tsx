import React, { useMemo, useState } from 'react';
import { ListOrdered, Save, Shuffle, Trash2, X } from 'lucide-react';
import { useTournament } from '../../state/TournamentContext';
import { randomPairs, rankedPairs } from '../../domain/battle';
import { bracketOf } from '../../domain/format';
import { stripBreakerPrefix } from '../../shared/placeholderAssets';
import { FORMAT, titleOf } from '../../services/tournamentFormat';
import type { CategoryType } from '../../domain/types';

type Slot = string; // dancer id, '' = empty
type Pair = [Slot, Slot];

/**
 * After the prelim: how a category's qualifiers meet in the first knockout stage. By ranking (1 vs N, as seeded
 * when Top N is locked), drawn at random, or chosen by hand, slot by slot. Nothing changes until "Lưu ghép cặp".
 */
export const FirstStagePairingModal: React.FC<{ category: CategoryType; onClose: () => void }> = ({ category, onClose }) => {
  const { newbieDancers, proDancers, matches, pairFirstStage } = useTournament();
  const stage = bracketOf(FORMAT, category)?.stages[0];
  const qualified = useMemo(
    () => (category === 'newbie_1v1' ? newbieDancers : proDancers).filter((d) => d.isQualifiedTop32),
    [category, newbieDancers, proDancers]
  );
  const rankOf = useMemo(() => new Map(qualified.map((d, i) => [d.id, i + 1])), [qualified]);
  const current = useMemo<Pair[]>(
    () =>
      matches
        .filter((m) => m.category === category && m.stage === stage?.stage)
        .sort((a, b) => a.matchNumber - b.matchNumber)
        .map((m) => [m.sideRed.dancers[0]?.id ?? '', m.sideBlue.dancers[0]?.id ?? '']),
    [matches, category, stage]
  );
  const count = Math.floor(qualified.length / 2);
  const [pairs, setPairs] = useState<Pair[]>(() =>
    current.length === count ? current : Array.from({ length: count }, (): Pair => ['', ''])
  );
  const [error, setError] = useState<string | null>(null);

  const used = new Set(pairs.flat().filter(Boolean));
  const complete = pairs.every(([r, b]) => r && b);
  const changed = JSON.stringify(pairs) !== JSON.stringify(current);
  const ids = (list: [{ id: string }, { id: string }][]) => list.map(([r, b]): Pair => [r.id, b.id]);

  const setSlot = (m: number, side: 0 | 1, id: string) =>
    setPairs((ps) => ps.map((p, k) => (k === m ? ((side === 0 ? [id, p[1]] : [p[0], id]) as Pair) : p)));

  const save = () => {
    if (!complete) return;
    if (!window.confirm(`Lưu ghép cặp ${stage?.name ?? ''} ${titleOf(category)}? Nhánh đấu, LED và trang khách cập nhật theo.`)) return;
    if (pairFirstStage(category, pairs as [string, string][])) onClose();
    else setError('Không lưu được: đã có trận của vòng này bắt đầu, hoặc danh sách thí sinh vừa thay đổi. Mở lại để ghép.');
  };

  const label = (id: string) => {
    const d = qualified.find((x) => x.id === id);
    return d ? `#${rankOf.get(id)} · ${d.sbd} · ${stripBreakerPrefix(d.name)}` : '';
  };

  const select = (m: number, side: 0 | 1) => {
    const value = pairs[m][side];
    return (
      <select
        aria-label={`Trận ${m + 1} ${side === 0 ? 'Đỏ' : 'Xanh'}`}
        value={value}
        onChange={(e) => setSlot(m, side, e.target.value)}
        className={`w-full min-w-0 rounded border bg-white px-2 py-1.5 text-sm font-bold focus-visible:outline-2 focus-visible:outline-amber-500 ${
          side === 0 ? 'border-red-300' : 'border-blue-300'
        } ${value ? 'text-zinc-900' : 'text-zinc-400'}`}
      >
        <option value="">Chọn thí sinh…</option>
        {qualified.map((d) => (
          <option key={d.id} value={d.id} disabled={used.has(d.id) && d.id !== value}>
            {label(d.id)}
          </option>
        ))}
      </select>
    );
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-3" role="dialog" aria-modal="true" aria-label="Ghép cặp vòng đầu">
      <div className="flex max-h-full w-full max-w-3xl flex-col rounded-lg bg-white shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-zinc-200 p-4">
          <div>
            <h2 className="font-condensed text-2xl font-black uppercase">
              Ghép cặp {stage?.name} · {titleOf(category)}
            </h2>
            <p className="text-xs text-zinc-500">
              {qualified.length} thí sinh vào battle, {count} trận. Chọn cách ghép rồi chỉnh tay từng ô nếu cần; chỉ thay đổi khi bấm Lưu.
            </p>
          </div>
          <button onClick={onClose} aria-label="Đóng" className="rounded p-1 text-zinc-500 hover:bg-zinc-100 cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-wrap gap-2 border-b border-zinc-100 px-4 py-3">
          <button
            onClick={() => setPairs(ids(rankedPairs(qualified)))}
            className="flex items-center gap-1.5 rounded border border-zinc-300 bg-white px-3 py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
          >
            <ListOrdered className="h-4 w-4" /> Theo hạng (1 gặp {qualified.length})
          </button>
          <button
            onClick={() => setPairs(ids(randomPairs(qualified)))}
            className="flex items-center gap-1.5 rounded bg-zinc-900 px-3 py-2 text-xs font-bold text-white hover:bg-zinc-800 cursor-pointer"
          >
            <Shuffle className="h-4 w-4" /> Bốc thăm ngẫu nhiên
          </button>
          <button
            onClick={() => setPairs(pairs.map((): Pair => ['', '']))}
            className="flex items-center gap-1.5 rounded border border-zinc-300 bg-white px-3 py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
          >
            <Trash2 className="h-4 w-4" /> Xoá hết, ghép tay
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
          {pairs.map((_, m) => (
            <div key={m} className="grid grid-cols-[auto_1fr_auto_1fr] items-center gap-2">
              <span className="w-16 text-xs font-black uppercase text-zinc-500">Trận {m + 1}</span>
              {select(m, 0)}
              <span className="text-xs font-black text-zinc-400">VS</span>
              {select(m, 1)}
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-2 border-t border-zinc-200 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p role={error ? 'alert' : undefined} className={`text-xs font-bold ${error ? 'text-red-700' : 'text-zinc-500'}`}>
            {error ?? (complete ? `Đã đủ ${count} trận.` : `Còn ${count * 2 - used.size} ô trống.`)}
          </p>
          <button
            onClick={save}
            disabled={!complete || !changed}
            className="flex items-center justify-center gap-2 rounded bg-amber-500 px-5 py-2.5 text-xs font-black uppercase text-zinc-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
          >
            <Save className="h-4 w-4" /> Lưu ghép cặp
          </button>
        </div>
      </div>
    </div>
  );
};
