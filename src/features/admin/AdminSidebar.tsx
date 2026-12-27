import React from 'react';
import { useTournament } from '../../state/TournamentContext';
import {
  Users,
  FileSpreadsheet,
  Trophy,
  Shuffle,
  GitFork,
  Swords,
  Tv,
  Smartphone,
  ShieldCheck,
  UserCheck,
  Cloud,
  Camera,
  Eye,
  KeyRound,
  UserCog,
  MonitorPlay,
  ExternalLink,
  Mic,
  FlaskConical,
  SlidersHorizontal,
  Network,
  LogOut,
  X,
} from 'lucide-react';
import { openInNewTab, SCREEN_VIEWS } from '../../app/routes';
import { InstallAppButton } from '../judge/InstallAppButton';
import { FORMAT, HAS_PRELIM, PAIR_DRAW, PRELIM_ALL_JUDGES, PRELIM_ORDER, titleOf } from '../../services/tournamentFormat';
import type { BracketFormat } from '../../domain/format';
import type { ActiveViewType, BracketId, CategoryType } from '../../domain/types';

interface MenuItem {
  key: string;
  view: ActiveViewType;
  label: string;
  icon: typeof Users;
  category?: CategoryType; // opens the view on this prelim category
  bracket?: BracketId; // opens the view on this bracket
}

/** The admin menu: a column on wide screens; below `lg` a drawer opened from the navbar's hamburger. */
export const AdminSidebar: React.FC<{ mobileOpen?: boolean; onClose?: () => void }> = ({ mobileOpen = false, onClose }) => {
  const {
    activeView,
    setActiveView,
    activeCategory,
    setActiveCategory,
    activeBracket,
    setActiveBracket,
    googleUser,
    authUser,
    handleGoogleLogout,
    activeJudge,
    setIsJudgeConfigModalOpen,
  } = useTournament();

  // The menu follows the day: prelim of each category in running order, then each knockout bracket in playing order,
  // with the team draw just before the bracket it seeds. Category / bracket entries open their view on that tab.
  const stagesOf = (b: BracketFormat) =>
    b.stages.length > 1 ? `${b.stages[0].name} → ${b.stages.at(-1)!.name}` : b.stages[0]?.name ?? '';
  // Chợ Thái pair prelim: the teams are drawn before the prelim, so the draw is part of the preparation.
  const drawFirst = FORMAT.prelimMode === 'pair';
  const drawItem = (b: BracketFormat): MenuItem => ({
    key: 'teams',
    view: 'teams',
    label: FORMAT.teamDraw.mixed
      ? `Bốc thăm đội ${b.label} (1 Newbie + 1 Pro)`
      : PAIR_DRAW
        ? `Ghép đội ${b.label}`
        : `Bốc thăm đội ${b.label}`,
    icon: Shuffle,
  });
  const teamBracket = FORMAT.brackets.find((b) => b.source === 'draw');
  const battleItems: MenuItem[] = FORMAT.brackets.flatMap((b): MenuItem[] => [
    ...(b.source === 'draw' && !drawFirst ? [drawItem(b)] : []),
    { key: `bracket-${b.id}`, view: 'bracket', label: `Nhánh ${b.label} · ${stagesOf(b)}`, icon: GitFork, bracket: b.id },
  ]);
  const sections: { title: string; items: MenuItem[] }[] = [
    {
      title: 'Chuẩn bị',
      items: [
        { key: 'checkin', view: 'checkin', label: 'Check-in thí sinh', icon: UserCheck },
        { key: 'dancers', view: 'dancers', label: 'Danh sách Thí sinh', icon: Users },
        ...(drawFirst && teamBracket ? [drawItem(teamBracket)] : []),
      ],
    },
    {
      title: `Prelim (${PRELIM_ALL_JUDGES} GK chấm)`,
      items: [
        ...PRELIM_ORDER.map(
          (c, i): MenuItem => ({ key: `prelim-${c}`, view: 'prelim', label: `${i + 1}. Chấm Prelim ${titleOf(c)}`, icon: FileSpreadsheet, category: c })
        ),
        { key: 'prelim_results', view: 'prelim_results', label: 'Bảng Kết quả Prelim (LED)', icon: Trophy },
        { key: 'prelim_guest', view: 'prelim_guest', label: 'Khách xem Prelim (Mobile)', icon: Eye },
        { key: 'prelim_screen', view: 'prelim_screen', label: 'Màn chiếu TV', icon: MonitorPlay },
        { key: 'prelim_screen_led', view: 'prelim_screen_led', label: 'Màn chiếu LED', icon: MonitorPlay },
      ],
    },
    {
      title: `Battle (${FORMAT.judgeCount} GK chấm)`,
      items: [
        ...battleItems,
        { key: 'battle', view: 'battle', label: 'Điều hành Battle', icon: Swords },
        { key: 'stage_control', view: 'stage_control', label: 'Điều khiển màn LED', icon: Tv },
        { key: 'bracket_screen', view: 'bracket_screen', label: 'Sơ đồ knockout (công khai)', icon: Network },
      ],
    },
    {
      title: 'Giám khảo, MC & hệ thống',
      items: [
        { key: 'judge', view: 'judge', label: 'Cổng Giám khảo', icon: Smartphone },
        { key: 'mc', view: 'mc', label: 'Màn MC', icon: Mic },
        { key: 'judge_accounts', view: 'judge_accounts', label: 'Tài khoản GK & MC', icon: KeyRound },
        { key: 'staff_accounts', view: 'staff_accounts', label: 'Người dùng BTC', icon: UserCog },
        { key: 'event_settings', view: 'event_settings', label: 'Cấu hình thông số giải', icon: SlidersHorizontal },
        { key: 'rehearsal', view: 'rehearsal', label: 'Tổng duyệt (dữ liệu mẫu)', icon: FlaskConical },
        { key: 'storage', view: 'storage', label: 'Lưu trữ & Ảnh mẫu', icon: Cloud },
        { key: 'sheets', view: 'sheets', label: 'Google Sheets DB', icon: ShieldCheck },
      ],
    },
  ];

  const isActive = (item: MenuItem) =>
    activeView === item.view &&
    (!item.category || item.category === activeCategory) &&
    (!item.bracket || item.bracket === activeBracket);

  // Escape closes the drawer.
  React.useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen, onClose]);

  const go = (item: MenuItem) => {
    if (item.category) setActiveCategory(item.category);
    if (item.bracket) setActiveBracket(item.bracket);
    if ((SCREEN_VIEWS as readonly string[]).includes(item.view)) openInNewTab(item.view as (typeof SCREEN_VIEWS)[number]);
    else setActiveView(item.view);
    onClose?.();
  };

  const body = (
    <>
      <div className="p-3 min-h-0 flex-1 overflow-y-auto">
        {/* Navigation list */}
        {sections.filter((s) => HAS_PRELIM || !s.title.startsWith('Prelim')).map((section) => (
          <div key={section.title} className="mb-2">
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 px-3 py-1.5">{section.title}</div>
            <nav className="space-y-0.5">
              {section.items.map((item) => {
                const Icon = item.icon;
                const active = isActive(item);
                const newTab = (SCREEN_VIEWS as readonly string[]).includes(item.view);
                return (
                  <button
                    key={item.key}
                    onClick={() => go(item)}
                    title={newTab ? 'Mở ở tab mới' : undefined}
                    aria-current={active ? 'page' : undefined}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 lg:py-2 rounded text-sm lg:text-xs font-semibold transition-colors text-left cursor-pointer ${
                      active ? 'bg-zinc-900 text-white font-bold' : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-zinc-400'}`} />
                    <span className="truncate flex-1">{item.label}</span>
                    {newTab && <ExternalLink className="w-3.5 h-3.5 shrink-0 text-zinc-400" />}
                  </button>
                );
              })}
            </nav>
          </div>
        ))}

        {/* Quick Button for Judge 2-Photos Config */}
        <div className="mt-3 pt-3 border-t border-zinc-100">
          <button
            onClick={() => {
              setIsJudgeConfigModalOpen(true);
              onClose?.();
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-bold transition-colors text-left cursor-pointer shadow-xs"
          >
            <Camera className="w-4 h-4 text-amber-700 shrink-0" />
            <span className="truncate">Cấu hình 2 ảnh ({FORMAT.judgeCount} GK)</span>
          </button>
        </div>
      </div>

      {/* Organizer Info Box */}
      <div className="p-3 border-t border-zinc-200 bg-zinc-50">
        <div className="flex items-center gap-2.5 p-2 rounded bg-white border border-zinc-200 text-xs">
          <div className="w-7 h-7 rounded bg-zinc-900 text-white flex items-center justify-center font-bold text-xs shrink-0">
            <UserCheck className="w-3.5 h-3.5" />
          </div>
          <div className="truncate flex-1">
            <div className="font-bold text-zinc-900 text-[11px] uppercase tracking-wider">
              BAN TỔ CHỨC
            </div>
            <div className="text-[10px] text-zinc-500 font-mono truncate">
              {googleUser?.email || authUser?.email || activeJudge.name.split('•')[0]?.trim()}
            </div>
          </div>
          <button
            onClick={() => window.confirm('Đăng xuất? Nếu không còn máy admin nào khác, điểm mới sẽ không lên LED, MC và trang kết quả.') && handleGoogleLogout()}
            aria-label="Đăng xuất"
            title="Đăng xuất"
            className="-my-1 shrink-0 rounded p-2.5 text-zinc-500 hover:bg-zinc-100 hover:text-red-600 cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </>
  );

  return (
    <>
      <aside className="hidden lg:flex w-60 bg-white border-r border-zinc-200 flex-col justify-between shrink-0 h-[calc(100vh-3.5rem)] sticky top-14 select-none">
        {body}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-[60] lg:hidden" role="dialog" aria-modal="true" aria-label="Menu điều hành">
          <div className="absolute inset-0 bg-zinc-900/40" onClick={onClose} />
          <aside className="absolute inset-y-0 left-0 flex w-[min(20rem,85vw)] flex-col justify-between bg-white shadow-xl select-none pb-[env(safe-area-inset-bottom)]">
            <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
              <span className="font-condensed text-lg font-black uppercase text-zinc-900">Menu</span>
              <button
                onClick={onClose}
                aria-label="Đóng menu"
                className="-m-1 rounded-full p-2 text-zinc-500 hover:bg-zinc-100 cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="px-4 pt-3 empty:hidden">
              <InstallAppButton appName="Điều hành" purpose="để điều hành giải" />
            </div>
            {body}
          </aside>
        </div>
      )}
    </>
  );
};
