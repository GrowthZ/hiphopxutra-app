import type { ReactNode } from 'react';
import { EVENT } from '../../services/branding';

/**
 * Backdrop of the dark LED screens: the event's image (VITE_EVENT_BACKDROP_URL), stretched to cover the screen, or the
 * built-in gradient / glow given as `fallback` when the event has none.
 */
export function EventBackdrop({ fallback }: { fallback: ReactNode }) {
  if (!EVENT.backdropUrl) return <>{fallback}</>;
  return <img src={EVENT.backdropUrl} alt="" className="pointer-events-none absolute inset-0 h-full w-full object-cover" />;
}
