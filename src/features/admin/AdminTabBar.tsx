import React from 'react';
import { FileSpreadsheet, GitFork, Shuffle, Swords, Tv, Users } from 'lucide-react';
import { useTournament } from '../../state/TournamentContext';
import { HAS_PRELIM } from '../../services/tournamentFormat';
import type { ActiveViewType } from '../../domain/types';

// Event-day jobs in running order; everything else stays in the drawer (AdminSidebar).
const TABS: { view: ActiveViewType; label: string; icon: typeof Users }[] = [
  HAS_PRELIM ? { view: 'prelim', label: 'Prelim', icon: FileSpreadsheet } : { view: 'dancers', label: 'Thí sinh', icon: Users },
  { view: 'teams', label: 'Ghép đội', icon: Shuffle },
  { view: 'bracket', label: 'Nhánh', icon: GitFork },
  { view: 'battle', label: 'Battle', icon: Swords },
  { view: 'stage_control', label: 'LED', icon: Tv },
];

/** Bottom tabs of the admin pages below `lg` (phones and the installed "Điều hành" app): h-14 plus the safe area. */
export const AdminTabBar: React.FC = () => {
  const { activeView, setActiveView } = useTournament();
  return (
    <nav
      aria-label="Điều hành nhanh"
      className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-zinc-200 bg-white pb-[env(safe-area-inset-bottom)] select-none lg:hidden"
    >
      {TABS.map(({ view, label, icon: Icon }) => {
        const active = activeView === view;
        return (
          <button
            key={view}
            onClick={() => setActiveView(view)}
            aria-current={active ? 'page' : undefined}
            className={`flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-amber-500 ${
              active ? 'text-amber-700' : 'text-zinc-500'
            }`}
          >
            <Icon className="h-5 w-5" />
            {label}
          </button>
        );
      })}
    </nav>
  );
};
