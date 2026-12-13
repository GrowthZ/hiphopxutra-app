import React, { useEffect, useState } from 'react';
import { StageVideo } from '../../domain/types';
import { EVENT } from '../../services/branding';
import { playedBracket } from '../../services/tournamentFormat';
import { useTournament } from '../../state/TournamentContext';
import { useStageState, DEFAULT_SCREEN_ID } from '../../state/useStage';
import { IS_LED_PREVIEW } from '../../app/routes';
import { StageDisplayView } from './StageDisplayView';
import { ArchBattleView } from './ArchBattleView';
import { IS_ARCH_LED } from './archLayout';
import { PrelimResultsView } from '../prelim/PrelimResultsView';
import { BracketScreenView } from '../guest/BracketScreenView';
import { ArchBracketView } from './ArchBracketView';
import { ArchFrame } from './ArchFrame';
import { CreditLine } from '../../shared/CreditLine';

const CURSOR_HIDE_MS = 3000;

// Standby videos, downloaded whole into memory one after the other: playback and looping then never touch the
// venue network, and switching between videos is instant. url -> object URL; kept for the page's lifetime.
const videoCache = new Map<string, Promise<string | null>>();
let downloadQueue: Promise<unknown> = Promise.resolve();

function preloadVideo(url: string) {
  let entry = videoCache.get(url);
  if (!entry) {
    entry = downloadQueue.then(() =>
      fetch(url)
        .then((res) => (res.ok ? res.blob() : null))
        .then((blob) => (blob ? URL.createObjectURL(blob) : null))
        .catch(() => null)
    );
    // A failed download is retried the next time the list changes.
    entry.then((blobUrl) => blobUrl || videoCache.delete(url));
    videoCache.set(url, entry);
    downloadQueue = entry;
  }
  return entry;
}

/** Object URLs of the standby videos downloaded so far (none in the admin preview: it streams instead). */
function usePreloadedVideos(videos: StageVideo[] = []) {
  const [ready, setReady] = useState<Record<string, string>>({});
  const key = videos.map((v) => v.url).join('|');
  useEffect(() => {
    if (IS_LED_PREVIEW) return;
    let live = true;
    for (const { url } of videos) {
      preloadVideo(url).then((blobUrl) => {
        if (live && blobUrl) setReady((r) => (r[url] === blobUrl ? r : { ...r, [url]: blobUrl }));
      });
    }
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return ready;
}

/** Muted, looping, whole on black. Keeps the source it started with, so a download finishing never restarts it. */
const IdleVideo: React.FC<{ src: string }> = ({ src }) => {
  const [startSrc] = useState(src);
  return <video src={startSrc} autoPlay muted loop playsInline className="absolute inset-0 h-full w-full object-contain" />;
};

/**
 * Standby / blackout screen, safe to show at any moment: the video an admin picked, else the picture an admin
 * uploaded (whole, on black; on the arch wall it fills the 2560×1536 picture), else the event name.
 */
const StageIdleScreen: React.FC<{ imageUrl?: string; videoUrl?: string; videoSrc?: string }> = ({ imageUrl, videoUrl, videoSrc }) => {
  const media = videoUrl ? (
    <IdleVideo key={videoUrl} src={videoSrc || videoUrl} />
  ) : imageUrl ? (
    <img src={imageUrl} alt="" className="absolute inset-0 h-full w-full object-contain" />
  ) : null;
  if (media) return IS_ARCH_LED ? <ArchFrame>{media}</ArchFrame> : <div className="fixed inset-0 bg-black">{media}</div>;
  return (
    <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center text-center px-6">
      {EVENT.tagline && (
        <p className="font-condensed font-black uppercase tracking-[0.3em] text-amber-400 text-[3vw]">{EVENT.tagline}</p>
      )}
      <h1 className="font-condensed font-black uppercase text-white leading-none text-[11vw] tracking-wide">
        {EVENT.name}
      </h1>
      {EVENT.edition && (
        <p className="font-condensed font-black text-zinc-500 text-[4vw] tracking-[0.4em]">{EVENT.edition}</p>
      )}
    </div>
  );
};

/**
 * /led: what the venue screen shows, driven entirely by admins from /admin/led.
 * Kiosk mode: no operator controls, no clicks reach the views, cursor hides when idle.
 * /led?khung=vom: the battle scene laid out for the stepped-arch LED wall (see archLayout.ts).
 */
export const LedScreen: React.FC = () => {
  const { setActiveCategory } = useTournament();
  const { state, isOnline } = useStageState(DEFAULT_SCREEN_ID, { heartbeat: !IS_LED_PREVIEW });
  const [cursorHidden, setCursorHidden] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const videoBlobs = usePreloadedVideos(state.idleVideos);

  useEffect(() => {
    if (state.category !== 'mixed_2v2') setActiveCategory(state.category);
  }, [state.category, setActiveCategory]);

  useEffect(() => {
    let timer = setTimeout(() => setCursorHidden(true), CURSOR_HIDE_MS);
    const onMove = () => {
      setCursorHidden(false);
      clearTimeout(timer);
      timer = setTimeout(() => setCursorHidden(true), CURSOR_HIDE_MS);
    };
    const onFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    // One click anywhere enters fullscreen (browsers require a user gesture).
    const onClick = () => {
      if (!IS_LED_PREVIEW && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    };
    window.addEventListener('mousemove', onMove);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('click', onClick);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('mousemove', onMove);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('click', onClick);
    };
  }, []);

  const scene = state.blackout ? 'idle' : state.scene;

  return (
    <div className={`relative min-h-screen bg-black ${cursorHidden ? 'cursor-none' : ''}`}>
      <div className="kiosk">
        {scene === 'idle' && (
          <StageIdleScreen
            imageUrl={state.idleImageUrl}
            videoUrl={state.idleVideoUrl}
            videoSrc={state.idleVideoUrl ? videoBlobs[state.idleVideoUrl] : undefined}
          />
        )}
        {scene === 'battle' &&
          (IS_ARCH_LED ? (
            <ArchBattleView winnerDelay={state.winnerDelay} championDelay={state.championDelay} edge={state.archEdge} theme={state.theme} />
          ) : (
            <StageDisplayView theme={state.theme} winnerDelay={state.winnerDelay} championDelay={state.championDelay} />
          ))}
        {scene === 'prelim_leaderboard' && <PrelimResultsView />}
        {scene === 'bracket' &&
          (IS_ARCH_LED ? (
            <ArchBracketView category={playedBracket(state.category)} theme={state.bracketTheme} />
          ) : (
            <BracketScreenView kiosk category={playedBracket(state.category)} theme={state.bracketTheme ?? 'dark'} />
          ))}
      </div>

      {/* Credit line on the 16:9 screen (the bracket scene draws its own; on the arch it sits in the bottom band) */}
      {!IS_ARCH_LED && scene !== 'bracket' && (
        <CreditLine className="fixed inset-x-0 bottom-0 z-[90] h-[4vh] bg-black/70 text-[2.2vh] font-semibold text-white/80" />
      )}

      {!isOnline && (
        <div
          className="fixed bottom-2 right-2 z-[100] w-3 h-3 rounded-full bg-red-500 animate-pulse"
          title="Mất kết nối, đang giữ cảnh cuối cùng"
        />
      )}

      {!IS_LED_PREVIEW && !isFullscreen && !cursorHidden && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[100] rounded bg-zinc-900/90 px-3 py-1.5 text-xs font-bold text-zinc-200 pointer-events-none">
          Bấm vào màn hình để vào chế độ toàn màn hình
        </div>
      )}
    </div>
  );
};
