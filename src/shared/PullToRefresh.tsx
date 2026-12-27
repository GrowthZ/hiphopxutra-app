import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';

const THRESHOLD = 140; // finger travel in px: long enough that a tap or a small scroll never reloads the page

/** Pulls that must not count: a page not at its top, typing, a dialog (fixed overlay), dragging a card, the keypad. */
function canPull(target: EventTarget | null) {
  if (!(target instanceof Element) || window.scrollY > 0) return false;
  if (target.closest('input, textarea, select, [draggable="true"], [data-no-pull]')) return false;
  for (let el: Element | null = target; el && el !== document.body; el = el.parentElement) {
    if (el.scrollTop > 0 || getComputedStyle(el).position === 'fixed') return false;
  }
  return true;
}

/**
 * Pull down from the top of a page to reload it. The browser's own gesture is off (index.css) and an installed app has
 * no reload button, so this is how a phone gets a fresh page.
 */
export const PullToRefresh: React.FC = () => {
  const [pull, setPull] = useState(0);
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    let start: { x: number; y: number } | null = null;
    let distance = 0;
    const set = (d: number) => {
      distance = d;
      setPull(d);
    };
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      start = e.touches.length === 1 && canPull(e.target) ? { x: t.clientX, y: t.clientY } : null;
      set(0);
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const dx = e.touches[0].clientX - start.x;
      const dy = e.touches[0].clientY - start.y;
      // Pinch, sideways swipe or an upward scroll: not a pull
      if (e.touches.length > 1 || (distance === 0 && (dy < -5 || Math.abs(dx) > Math.max(10, dy)))) {
        start = null;
        return set(0);
      }
      set(dy > 10 ? dy : 0);
    };
    const onEnd = () => {
      if (start && distance >= THRESHOLD) {
        setReloading(true);
        window.location.reload();
      }
      start = null;
      set(0);
    };
    const onCancel = () => {
      start = null;
      set(0);
    };
    const passive = { passive: true };
    window.addEventListener('touchstart', onStart, passive);
    window.addEventListener('touchmove', onMove, passive);
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onCancel);
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onCancel);
    };
  }, []);

  if (!pull && !reloading) return null;
  const progress = reloading ? 1 : Math.min(1, pull / THRESHOLD);
  return (
    <div
      role="status"
      className="pointer-events-none fixed left-1/2 top-[env(safe-area-inset-top)] z-[110] flex items-center gap-2 rounded-full bg-zinc-900 px-3 py-2 text-xs font-bold text-white shadow-lg"
      style={{ transform: `translate(-50%, ${progress * 56 - 40}px)`, opacity: progress }}
    >
      <RefreshCw className={`h-4 w-4 ${reloading ? 'animate-spin' : ''}`} style={reloading ? undefined : { transform: `rotate(${progress * 270}deg)` }} />
      {reloading ? 'Đang tải lại…' : progress === 1 ? 'Thả tay để tải lại' : 'Kéo xuống để tải lại'}
    </div>
  );
};
