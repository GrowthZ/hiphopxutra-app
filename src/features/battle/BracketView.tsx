import React, { useState } from 'react';
import { TeamThumb } from '../../shared/TeamPhoto';
import { useTournament } from '../../state/TournamentContext';
import {
  Swords,
  Tv,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Shuffle,
} from 'lucide-react';
import { BattleMatch } from '../../domain/types';
import { openInNewTab } from '../../app/routes';
import { MatchIncidentModal } from './MatchIncidentModal';
import {
  getTeamPhotoUrl,
  getDancerAvatarUrl,
  stripBreakerPrefix,
} from '../../shared/placeholderAssets';
import { firstStageOpen, isBye, isTeamMatch } from '../../domain/battle';
import { FirstStagePairingModal } from './FirstStagePairingModal';
import type { CategoryType } from '../../domain/types';
import { FORMAT } from '../../services/tournamentFormat';
import { bracketOf } from '../../domain/format';

export const BracketView: React.FC = () => {
  const {
    matches,
    activeMatchId,
    setActiveMatchId,
    activeBracket,
    setActiveBracket,
    setActiveView,
    storageConfig,
    isNewbieTop32Locked,
    isProTop32Locked,
  } = useTournament();

  const [selectedStage, setSelectedStage] = useState<string>('all');
  const [incidentId, setIncidentId] = useState<string | null>(null);
  const incident: BattleMatch | null = matches.find((m) => m.id === incidentId) ?? null;
  const [pairing, setPairing] = useState(false);

  // The first stage of a bracket seeded from the prelim can be re-paired (by hand or at random) once its category is
  // locked and until one of its battles starts.
  const pairCategory: CategoryType | null =
    bracketOf(FORMAT, activeBracket)?.source === 'prelim' && activeBracket !== 'mixed_2v2' ? activeBracket : null;
  const canPair =
    pairCategory !== null &&
    (pairCategory === 'newbie_1v1' ? isNewbieTop32Locked : isProTop32Locked) &&
    firstStageOpen(FORMAT, matches, pairCategory);

  const categoryMatches = matches.filter((m) => m.category === activeBracket);
  const stagesOfBracket = bracketOf(FORMAT, activeBracket)?.stages ?? [];

  const stagesList = [
    { id: 'all', label: 'Tất cả vòng' },
    ...stagesOfBracket.map((st) => ({ id: st.stage, label: `${st.name} (${st.rounds} Round)` })),
  ];

  const filteredMatches =
    selectedStage === 'all'
      ? categoryMatches
      : categoryMatches.filter((m) => m.stage === selectedStage);

  const handleSelectMatchForBattle = (matchId: string) => {
    setActiveMatchId(matchId);
    setActiveView('battle');
  };

  const handleSelectMatchForStage = (matchId: string) => {
    setActiveMatchId(matchId);
    setActiveView('stage_control');
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-200 pb-4">
        <div>
          <h1 className="font-condensed font-black text-2xl sm:text-3xl text-zinc-900 tracking-tight uppercase">
            Nhánh đấu đối kháng (Battle Bracket)
          </h1>
          <p className="text-xs text-zinc-500 font-medium mt-0.5">
            Thể thức:{' '}
            {FORMAT.brackets.map((b) => `${b.label} ${b.stages.map((s) => s.rounds).join('/')} Round`).join(' · ')} · {FORMAT.judgeCount} Giám khảo chấm
            {FORMAT.drawVotes ? ' · có phiếu Hoà' : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
        {canPair && (
          <button
            onClick={() => setPairing(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded bg-amber-500 text-zinc-950 hover:bg-amber-400 text-xs font-black uppercase cursor-pointer"
            title="Ghép cặp vòng đầu: theo hạng, bốc thăm ngẫu nhiên hoặc ghép tay"
          >
            <Shuffle className="w-3.5 h-3.5" /> Ghép cặp {stagesOfBracket[0]?.name}
          </button>
        )}
        <button
          onClick={() => openInNewTab('bracket_screen')}
          className="flex items-center gap-1.5 px-3 py-2 rounded bg-white border border-zinc-300 text-zinc-700 hover:bg-zinc-50 text-xs font-bold cursor-pointer"
        >
          <ExternalLink className="w-3.5 h-3.5" /> Sơ đồ công khai
        </button>
        {/* Category Switcher */}
        <div className="flex items-center gap-1 bg-zinc-200 p-1 rounded text-xs font-bold">
          {FORMAT.brackets.map((br) => (
            <button
              key={br.id}
              onClick={() => {
                setActiveBracket(br.id);
                setSelectedStage('all');
              }}
              className={`px-4 py-1.5 rounded transition-colors cursor-pointer ${
                activeBracket === br.id ? 'bg-zinc-900 text-white shadow-xs' : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {br.label}
            </button>
          ))}
        </div>
        </div>
      </div>

      {/* Stage Selector Pills (Flat, crisp) */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs font-bold">
        {stagesList.map((s) => (
          <button
            key={s.id}
            onClick={() => setSelectedStage(s.id)}
            className={`px-3 py-1.5 rounded whitespace-nowrap transition-colors cursor-pointer ${
              selectedStage === s.id
                ? 'bg-zinc-900 text-white font-bold'
                : 'bg-white border border-zinc-300 text-zinc-600 hover:bg-zinc-50'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* Matches Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {filteredMatches.map((m) => {
          const isActive = m.id === activeMatchId;

          return (
            <div
              key={m.id}
              className={`bg-white rounded border transition-all p-3.5 shadow-xs flex flex-col justify-between space-y-3 ${
                isActive
                  ? 'border-zinc-900 ring-1 ring-zinc-900'
                  : 'border-zinc-200 hover:border-zinc-400'
              }`}
            >
              {/* Match Header */}
              <div className="flex items-center justify-between text-xs pb-2 border-b border-zinc-100">
                <span className="font-bold text-zinc-900 uppercase tracking-tight">
                  {m.stageName} · Trận {m.matchNumber}
                </span>

                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono text-zinc-500">
                    {m.totalRoundsRequired} Round
                  </span>
                  {m.status === 'finished' ? (
                    <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      Xong
                    </span>
                  ) : m.status === 'ongoing' ? (
                    <span className="text-[11px] font-bold text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                      Đang đấu
                    </span>
                  ) : (
                    <span className="text-[11px] font-medium text-zinc-500 bg-zinc-100 px-1.5 py-0.5 rounded">
                      Chờ
                    </span>
                  )}
                </div>
              </div>

              {/* Match Opponents */}
              <div className="space-y-1.5">
                {/* Red Side */}
                <div
                  className={`p-2 rounded border flex items-center justify-between transition-colors ${
                    m.winnerSide === 'red'
                      ? 'bg-red-50 border-red-300 font-bold'
                      : 'bg-zinc-50 border-zinc-200 text-zinc-700'
                  }`}
                >
                  <div className="flex items-center gap-2 truncate">
                    <TeamThumb
                      photoUrl={isTeamMatch(m) ? m.sideRed.teamPhotoUrl : getDancerAvatarUrl(m.sideRed.dancers[0], storageConfig.placeholders)}
                      dancers={isTeamMatch(m) ? m.sideRed.dancers : []}
                      placeholder={getTeamPhotoUrl(undefined, storageConfig.placeholders)}
                      alt={m.sideRed.name}
                      className="w-7 h-7 rounded-full object-cover border border-red-500 shrink-0"
                      overlapClassName="-ml-3"
                    />
                    <div className="truncate">
                      <div className="font-condensed font-black text-sm text-zinc-900 truncate uppercase">
                        {m.sideRed.dancers.map((d) => stripBreakerPrefix(d.name)).join(' & ') || stripBreakerPrefix(m.sideRed.name)}
                      </div>
                      <div className="text-[10px] text-zinc-500 font-mono truncate">
                        {isTeamMatch(m)
                          ? `${m.sideRed.name} · ${m.sideRed.sbdText}`
                          : [m.sideRed.dancers[0]?.crew, m.sideRed.sbdText].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                  </div>
                  {m.forfeitSide === 'red' ? (
                    <span className="text-[10px] font-black uppercase text-zinc-500 bg-zinc-200 px-1.5 py-0.5 rounded">{isBye(m.sideRed) ? 'Miễn đấu' : 'Bỏ cuộc'}</span>
                  ) : (
                    <div className="font-condensed font-black text-lg px-2 py-0.5 rounded bg-white border border-zinc-200 tabular-nums">
                      {m.roundWinsRed}
                    </div>
                  )}
                </div>

                {/* Blue Side */}
                <div
                  className={`p-2 rounded border flex items-center justify-between transition-colors ${
                    m.winnerSide === 'blue'
                      ? 'bg-blue-50 border-blue-300 font-bold'
                      : 'bg-zinc-50 border-zinc-200 text-zinc-700'
                  }`}
                >
                  <div className="flex items-center gap-2 truncate">
                    <TeamThumb
                      photoUrl={isTeamMatch(m) ? m.sideBlue.teamPhotoUrl : getDancerAvatarUrl(m.sideBlue.dancers[0], storageConfig.placeholders)}
                      dancers={isTeamMatch(m) ? m.sideBlue.dancers : []}
                      placeholder={getTeamPhotoUrl(undefined, storageConfig.placeholders)}
                      alt={m.sideBlue.name}
                      className="w-7 h-7 rounded-full object-cover border border-blue-500 shrink-0"
                      overlapClassName="-ml-3"
                    />
                    <div className="truncate">
                      <div className="font-condensed font-black text-sm text-zinc-900 truncate uppercase">
                        {m.sideBlue.dancers.map((d) => stripBreakerPrefix(d.name)).join(' & ') || stripBreakerPrefix(m.sideBlue.name)}
                      </div>
                      <div className="text-[10px] text-zinc-500 font-mono truncate">
                        {isTeamMatch(m)
                          ? `${m.sideBlue.name} · ${m.sideBlue.sbdText}`
                          : [m.sideBlue.dancers[0]?.crew, m.sideBlue.sbdText].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                  </div>
                  {m.forfeitSide === 'blue' ? (
                    <span className="text-[10px] font-black uppercase text-zinc-500 bg-zinc-200 px-1.5 py-0.5 rounded">{isBye(m.sideBlue) ? 'Miễn đấu' : 'Bỏ cuộc'}</span>
                  ) : (
                    <div className="font-condensed font-black text-lg px-2 py-0.5 rounded bg-white border border-zinc-200 tabular-nums">
                      {m.roundWinsBlue}
                    </div>
                  )}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 border-t border-zinc-100 flex items-center gap-2">
                <button
                  onClick={() => handleSelectMatchForBattle(m.id)}
                  className="flex-1 py-1.5 px-2 rounded bg-zinc-900 hover:bg-zinc-800 text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Swords className="w-3.5 h-3.5" />
                  <span>Điều Hành Trận</span>
                </button>

                <button
                  onClick={() => setIncidentId(m.id)}
                  className="flex items-center gap-1 px-2 py-1.5 rounded border border-zinc-300 text-zinc-700 hover:bg-zinc-50 text-xs font-bold transition-colors cursor-pointer"
                  title="Đổi đội / thí sinh, bỏ cuộc, đặt lại trận"
                >
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> Sự cố
                </button>

                <button
                  onClick={() => handleSelectMatchForStage(m.id)}
                  className="p-1.5 rounded border border-zinc-300 text-zinc-700 hover:bg-zinc-50 transition-colors cursor-pointer"
                  title="Hiện lên Màn LED Sân Khấu"
                >
                  <Tv className="w-3.5 h-3.5 text-red-600" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <MatchIncidentModal match={incident} onClose={() => setIncidentId(null)} />
      {pairing && pairCategory && <FirstStagePairingModal category={pairCategory} onClose={() => setPairing(false)} />}
    </div>
  );
};
