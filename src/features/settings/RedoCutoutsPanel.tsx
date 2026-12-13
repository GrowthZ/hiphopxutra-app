import React, { useMemo, useRef, useState } from 'react';
import { CheckCircle2, Loader2, Scissors, Square } from 'lucide-react';
import { useTournament } from '../../state/TournamentContext';
import { MEDIA_URL } from '../../services/media';
import { redoDancerPhoto } from '../../services/backgroundRemoval';
import { Dancer } from '../../domain/types';

/**
 * Re-does the photos already uploaded: background removed (if it wasn't) and re-framed, so every dancer stands the
 * same on the battle LED (see frameHalfBody). Runs in this browser, one photo after the other; the avatar keeps the
 * same part of the face. A dancer in both categories has one photo: done once, saved on both records.
 */
export const RedoCutoutsPanel: React.FC = () => {
  const { newbieDancers, proDancers, updateDancerMedia } = useTournament();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const stop = useRef(false);

  const dancers = useMemo(() => {
    const seen = new Set<string>();
    const list: Dancer[] = [];
    for (const d of [...newbieDancers, ...proDancers]) {
      const url = d.halfBodyUrl;
      if (!url || !MEDIA_URL || !url.startsWith(MEDIA_URL) || seen.has(url)) continue;
      seen.add(url);
      list.push(d);
    }
    return list;
  }, [newbieDancers, proDancers]);

  const running = progress !== null && progress.done < progress.total;

  const run = async () => {
    const snapshot = dancers;
    stop.current = false;
    setErrors([]);
    setProgress({ done: 0, total: snapshot.length });
    for (const [i, d] of snapshot.entries()) {
      if (stop.current) {
        setProgress({ done: i, total: i });
        return;
      }
      try {
        const photos = await redoDancerPhoto(d.halfBodyUrl!, d.id, d.avatarCrop);
        updateDancerMedia(d.category, d.id, photos);
      } catch (err) {
        setErrors((prev) => [...prev, `${d.sbd ? `${d.sbd} · ` : ''}${d.name}: ${err instanceof Error ? err.message : String(err)}`]);
      }
      setProgress({ done: i + 1, total: snapshot.length });
    }
  };

  return (
    <div className="space-y-2 rounded border border-zinc-200 bg-zinc-50 p-3">
      <div className="font-bold uppercase tracking-wide text-zinc-800">Tách nền & căn khung lại ảnh đã tải</div>
      <p className="leading-relaxed text-zinc-500">
        Xoá nền (nếu ảnh chưa xoá) và căn lại khung cho ảnh thí sinh đã tải lên trước đây: đầu sát mép trên, cùng cỡ, để
        không bị lệch trên màn battle. Avatar giữ đúng phần mặt đã cắt. Chạy ngay trên máy này, giữ trang mở đến khi xong
        (lần đầu tải bộ xoá nền khoảng 16MB). Ảnh xoá nền chưa đẹp thì sửa lại từng người ở trang Thí sinh.
      </p>
      {dancers.length === 0 && !progress ? (
        <p className="flex items-center gap-1.5 text-emerald-700">
          <CheckCircle2 className="h-4 w-4" /> Chưa có ảnh thí sinh nào trên R2.
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={run}
            disabled={running || dancers.length === 0}
            className="flex items-center gap-1.5 rounded bg-amber-500 px-3 py-2 font-bold text-zinc-950 transition-colors hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
          >
            {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Scissors className="h-4 w-4" />}
            {running ? `Đang xử lý ${progress.done}/${progress.total}…` : `Tách nền & căn khung ${dancers.length} ảnh`}
          </button>
          {running && (
            <button
              onClick={() => (stop.current = true)}
              className="flex items-center gap-1.5 rounded border border-zinc-300 bg-white px-3 py-2 font-bold text-zinc-700 hover:bg-zinc-100 cursor-pointer"
            >
              <Square className="h-3.5 w-3.5" /> Dừng sau ảnh này
            </button>
          )}
        </div>
      )}
      {progress && !running && (
        <p className="text-zinc-700">
          Xong {progress.done - errors.length}/{progress.done} ảnh.
        </p>
      )}
      {errors.length > 0 && (
        <ul className="max-h-32 list-disc space-y-0.5 overflow-y-auto pl-4 text-red-700">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
    </div>
  );
};
