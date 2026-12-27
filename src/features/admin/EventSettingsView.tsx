import React, { useMemo, useState } from "react";
import { Loader2, RotateCcw, Save, SlidersHorizontal } from "lucide-react";
import { useTournament } from "../../state/TournamentContext";
import {
  EVENT_ID,
  REHEARSAL_EVENT_ID,
  saveEventSettings,
} from "../../services/firestore";
import { BASE_FORMAT, SETTINGS } from "../../services/tournamentFormat";
import {
  applyFormatSettings,
  DEFAULT_FOOTER_TEXT,
  FOOTER_MAX,
  FormatSettings,
  LIMITS,
  presetQualify,
  QUALIFY_OPTIONS,
  sanitizeSettings,
} from "../../domain/formatSettings";
import type { RoundStage } from "../../domain/types";
import { PRELIM_MODES, type PrelimMode } from "../../domain/format";

const PRELIM_MODE_LABEL: Record<PrelimMode, string> = {
  none: "Không prelim",
  pair: "Prelim đội",
  single: "Prelim đơn",
};
const PRELIM_MODE_HINT: Record<PrelimMode, string> = {
  none: "Thí sinh check-in xong được ghép đội 2vs2 rồi vào thẳng nhánh đấu.",
  pair: "Ghép đội trước, mỗi đội diễn prelim chung và được chấm 1 điểm; Top đội vào nhánh đấu.",
  single: "Từng thí sinh diễn prelim riêng; Top thí sinh mới được ghép đội 2vs2 vào nhánh đấu.",
};

/**
 * /admin/cai-dat/thong-so-giai: the event's settings (Top N, provisional ranking, rounds, Draw votes), laid over the
 * deployment's format preset. Saved for the tree in use (real event or rehearsal); every device then reloads.
 */
export const EventSettingsView: React.FC = () => {
  const { isNewbieTop32Locked, isProTop32Locked, matches, proTeams } =
    useTournament();
  const [draft, setDraft] = useState<FormatSettings>(SETTINGS);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const preview = useMemo(
    () => applyFormatSettings(BASE_FORMAT, draft),
    [draft],
  );
  const qualify = draft.qualify ?? presetQualify(BASE_FORMAT);
  const mode: PrelimMode = draft.prelimMode ?? BASE_FORMAT.prelimMode ?? "none";
  // Chợ Thái: the teams and their prelim entries depend on the mode.
  const modeLocked =
    proTeams.length > 0 ||
    isNewbieTop32Locked ||
    isProTop32Locked ||
    matches.length > 0;
  // The brackets are built from Top N: it stays as it is once a category is locked or a battle has a result.
  const bracketsStarted =
    isNewbieTop32Locked ||
    isProTop32Locked ||
    matches.some((m) => m.status === "finished");
  const changed =
    JSON.stringify(sanitizeSettings(draft)) !== JSON.stringify(SETTINGS);
  const rehearsal = EVENT_ID === REHEARSAL_EVENT_ID;

  const set = (patch: Partial<FormatSettings>) =>
    setDraft((d) => ({ ...d, ...patch }));
  const setRounds = (bracket: string, stage: RoundStage, n: number) =>
    setDraft((d) => ({
      ...d,
      rounds: {
        ...d.rounds,
        [bracket]: {
          ...d.rounds?.[bracket as keyof typeof d.rounds],
          [stage]: n,
        },
      },
    }));

  const save = async () => {
    if (
      !window.confirm(
        "Lưu cấu hình? Mọi máy (giám khảo, MC, LED, trang khách) sẽ tự tải lại để dùng thông số mới.",
      )
    )
      return;
    setBusy(true);
    setMessage(null);
    try {
      await saveEventSettings(sanitizeSettings(draft));
      setMessage({ kind: "ok", text: "Đã lưu, đang tải lại…" });
    } catch (e) {
      setMessage({
        kind: "error",
        text: `Không lưu được: ${e instanceof Error ? e.message : String(e)}`,
      });
    } finally {
      setBusy(false);
    }
  };

  const number = (
    value: number,
    onChange: (n: number) => void,
    [min, max]: readonly [number, number],
    label: string,
  ) => (
    <input
      type="number"
      min={min}
      max={max}
      inputMode="numeric"
      aria-label={label}
      value={value}
      disabled={busy}
      onChange={(e) =>
        onChange(
          Math.min(
            max,
            Math.max(min, Math.floor(Number(e.target.value) || min)),
          ),
        )
      }
      className="w-24 rounded border border-zinc-300 bg-white px-3 py-2 text-sm font-bold tabular-nums disabled:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-amber-500"
    />
  );

  const row = (title: string, hint: string, control: React.ReactNode) => (
    <div className="flex flex-col gap-2 border-t border-zinc-100 py-3 first:border-t-0 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="text-sm font-bold text-zinc-900">{title}</p>
        <p className="text-[11px] text-zinc-500">{hint}</p>
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-5">
      <div className="border-b border-zinc-200 pb-4">
        <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-800 bg-zinc-100 px-2 py-0.5 rounded border border-zinc-200">
          Cài đặt
        </span>
        <h1 className="mt-1 flex items-center gap-2 font-condensed text-2xl font-black uppercase tracking-tight text-zinc-900 sm:text-3xl">
          <SlidersHorizontal className="h-6 w-6" /> Cấu hình thông số giải
        </h1>
        <p className="mt-1 text-xs text-zinc-500">
          Áp dụng cho{" "}
          {rehearsal ? (
            <b className="text-fuchsia-700">bản tổng duyệt</b>
          ) : (
            <b>giải thật</b>
          )}
          . Lưu xong, mọi máy tự tải lại để dùng thông số mới.
        </p>
      </div>

      {message && (
        <p
          role={message.kind === "error" ? "alert" : "status"}
          className={`rounded border px-3 py-2 text-xs font-bold ${
            message.kind === "error"
              ? "border-red-300 bg-red-50 text-red-700"
              : "border-emerald-300 bg-emerald-50 text-emerald-800"
          }`}
        >
          {message.text}
        </p>
      )}

      <section className="rounded-lg border border-zinc-200 bg-white p-4">
        <h2 className="mb-1 font-condensed text-xl font-black uppercase">
          Prelim
        </h2>
        {BASE_FORMAT.prelimMode &&
          row(
            "Thể thức prelim",
            modeLocked
              ? "Đã ghép đội hoặc đã có nhánh đấu: không đổi được nữa."
              : PRELIM_MODE_HINT[mode],
            <div
              role="radiogroup"
              aria-label="Thể thức prelim"
              className="flex flex-wrap gap-1"
            >
              {PRELIM_MODES.map((m) => (
                <button
                  key={m}
                  role="radio"
                  aria-checked={mode === m}
                  disabled={busy || modeLocked}
                  onClick={() => set({ prelimMode: m })}
                  className={`rounded border px-3 py-2 text-sm font-black disabled:opacity-50 cursor-pointer ${
                    mode === m
                      ? "border-zinc-900 bg-zinc-900 text-white"
                      : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50"
                  }`}
                >
                  {PRELIM_MODE_LABEL[m]}
                </button>
              ))}
            </div>,
          )}
        {row(
          "Số thí sinh vào battle (mỗi bảng)",
          bracketsStarted
            ? "Đã chốt Top hoặc đã có trận battle xong: không đổi được nữa."
            : `Nhánh đấu dựng theo số này: ${preview.brackets.map((b) => `${b.label} từ ${b.stages[0]?.name ?? "?"}`).join(" · ")}${preview.categories
                .filter((c) => c.direct)
                .map((c) => ` · ${c.label} Top ${c.qualify} vào thẳng bốc thăm`)
                .join("")}${
                BASE_FORMAT.prelimMode
                  ? ` (${qualify / 2} đội${mode === "pair" ? `: Top ${qualify / 2} đội prelim` : mode === "single" ? `, ghép từ Top ${qualify} prelim đơn` : ", thiếu đội thì BYE"})`
                  : ""
              }.`,
          <div
            role="radiogroup"
            aria-label="Số thí sinh vào battle"
            className="flex gap-1"
          >
            {QUALIFY_OPTIONS.map((n) => (
              <button
                key={n}
                role="radio"
                aria-checked={qualify === n}
                disabled={busy || bracketsStarted}
                onClick={() => set({ qualify: n })}
                className={`rounded border px-3 py-2 text-sm font-black tabular-nums disabled:opacity-50 cursor-pointer ${
                  qualify === n
                    ? "border-zinc-900 bg-zinc-900 text-white"
                    : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50"
                }`}
              >
                Top {n}
              </button>
            ))}
          </div>,
        )}
        {row(
          "Bảng xếp hạng tạm thời: hiện Top mấy",
          "Trước khi công bố kết quả, LED, TV và trang khách chỉ hiện ngần này người dẫn đầu.",
          number(
            draft.liveLimit ?? BASE_FORMAT.liveLimit,
            (n) => set({ liveLimit: n }),
            LIMITS.liveLimit,
            "Top tạm thời",
          ),
        )}
        {row(
          "Hiện bảng tạm thời khi đã chấm xong",
          "Số thí sinh của bảng đã được chấm đủ điểm thì mới bắt đầu hiện bảng tạm thời (0 = hiện ngay).",
          number(
            draft.minScoredToShow ?? BASE_FORMAT.minScoredToShow,
            (n) => set({ minScoredToShow: n }),
            LIMITS.minScoredToShow,
            "Số thí sinh chấm xong tối thiểu",
          ),
        )}
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white p-4">
        <h2 className="mb-1 font-condensed text-xl font-black uppercase">
          Battle
        </h2>
        {row(
          "Cho phép giám khảo bấm Hoà",
          "Hiệp có số phiếu Đỏ bằng Xanh thì hoà. Hiệp phụ (tie-break) luôn phải chọn một bên.",
          <label className="flex cursor-pointer items-center gap-2 text-sm font-bold">
            <input
              type="checkbox"
              checked={draft.drawVotes ?? BASE_FORMAT.drawVotes}
              disabled={busy}
              onChange={(e) => set({ drawVotes: e.target.checked })}
              className="h-4 w-4 accent-zinc-900"
            />
            {(draft.drawVotes ?? BASE_FORMAT.drawVotes) ? "Có" : "Không"}
          </label>,
        )}
        {row(
          "Bảng phiếu giám khảo ở giữa màn LED",
          "Đưa bảng phiếu lên giữa màn hình, thay chỗ chữ VS và round, khi DJ hoặc bàn đứng trên sân khấu che mất phần dưới màn LED (màn 16:9).",
          <label className="flex cursor-pointer items-center gap-2 text-sm font-bold">
            <input
              type="checkbox"
              checked={Boolean(draft.judgeTableCenter)}
              disabled={busy}
              onChange={(e) => set({ judgeTableCenter: e.target.checked })}
              className="h-4 w-4 accent-zinc-900"
            />
            {draft.judgeTableCenter ? "Ở giữa" : "Ở dưới"}
          </label>,
        )}
        <p className="mt-3 text-sm font-bold text-zinc-900">Số hiệp mỗi vòng</p>
        <p className="mb-2 text-[11px] text-zinc-500">
          Hiệp chính thức; hoà điểm thì thêm 1 hiệp phụ. Chỉ áp dụng cho trận
          được tạo sau khi lưu: trận đã có trên nhánh giữ số hiệp cũ.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {preview.brackets.map((b) => (
            <div key={b.id} className="rounded border border-zinc-200 p-3">
              <p className="mb-2 text-xs font-black uppercase text-zinc-700">
                {b.label}
              </p>
              <div className="space-y-1.5">
                {b.stages.map((s) => (
                  <label
                    key={s.stage}
                    className="flex items-center justify-between gap-3 text-sm"
                  >
                    <span>{s.name}</span>
                    {number(
                      s.rounds,
                      (n) => setRounds(b.id, s.stage, n),
                      LIMITS.rounds,
                      `${b.label} ${s.name}: số hiệp`,
                    )}
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white p-4">
        <h2 className="mb-1 font-condensed text-xl font-black uppercase">
          Dòng chữ chân trang
        </h2>
        {row(
          "Hiện dòng chữ",
          "Dưới cùng trang khách (điện thoại), màn chiếu TV / LED 16:9, sơ đồ knockout và LED sân khấu.",
          <label className="flex cursor-pointer items-center gap-2 text-sm font-bold">
            <input
              type="checkbox"
              checked={draft.footerEnabled ?? true}
              disabled={busy}
              onChange={(e) => set({ footerEnabled: e.target.checked })}
              className="h-4 w-4 accent-zinc-900"
            />
            {(draft.footerEnabled ?? true) ? "Có" : "Không"}
          </label>,
        )}
        {row(
          "Chữ chạy",
          "Chạy từ phải sang trái liên tục; bỏ chọn để chữ đứng yên ở giữa.",
          <label className="flex cursor-pointer items-center gap-2 text-sm font-bold">
            <input
              type="checkbox"
              checked={draft.footerMarquee ?? false}
              disabled={busy || draft.footerEnabled === false}
              onChange={(e) => set({ footerMarquee: e.target.checked })}
              className="h-4 w-4 accent-zinc-900"
            />
            {(draft.footerMarquee ?? false) ? "Chạy" : "Đứng yên"}
          </label>,
        )}
        <label className="block space-y-1 border-t border-zinc-100 pt-3">
          <span className="text-sm font-bold text-zinc-900">Nội dung</span>
          <input
            type="text"
            maxLength={FOOTER_MAX}
            value={draft.footerText ?? DEFAULT_FOOTER_TEXT}
            disabled={busy || draft.footerEnabled === false}
            onChange={(e) => set({ footerText: e.target.value })}
            className="w-full rounded border border-zinc-300 bg-white px-3 py-2 text-sm disabled:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-amber-500"
          />
        </label>
      </section>

      <div className="flex flex-col gap-2 sm:flex-row sm:justify-between">
        <button
          onClick={() =>
            setDraft({
              ...(bracketsStarted && { qualify: draft.qualify }),
              ...(modeLocked && { prelimMode: draft.prelimMode }),
            })
          }
          disabled={busy}
          className="flex items-center justify-center gap-2 rounded border border-zinc-300 bg-white px-4 py-2.5 text-xs font-bold text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 cursor-pointer"
        >
          <RotateCcw className="h-4 w-4" /> Về mặc định của thể thức
        </button>
        <button
          onClick={save}
          disabled={busy || !changed}
          className="flex items-center justify-center gap-2 rounded bg-amber-500 px-5 py-2.5 text-xs font-black uppercase text-zinc-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
        >
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          Lưu cấu hình
        </button>
      </div>
    </div>
  );
};
