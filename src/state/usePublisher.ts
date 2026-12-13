import { useEffect, useState } from 'react';
import { onSnapshot, serverTimestamp, setDoc, Timestamp } from 'firebase/firestore';
import { eventDoc } from '../services/firestore';
import { publisherStatus, PublisherStatus } from '../domain/presence';

// Only an open admin tab turns judges' raw scores and votes into the copies that the MC, the LED, guests and
// judges read (see TournamentContext). Each such tab beats presence/publisher: `lastSeen` always, `visibleSeen` only
// while it is on screen. A hidden tab (minimised, behind another tab, screen asleep) is throttled by the browser and
// may publish 1-2 minutes late, so other screens warn about that too, not only about no publisher at all.
const HEARTBEAT_MS = 15_000;
const publisherDoc = () => eventDoc('presence', 'publisher');

/** Admin tab that publishes: heartbeat, and keep the screen awake so the machine doesn't sleep mid-event. */
export function usePublisherHeartbeat(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const beat = () =>
      setDoc(
        publisherDoc(),
        { lastSeen: serverTimestamp(), ...(document.visibilityState === 'visible' && { visibleSeen: serverTimestamp() }) },
        { merge: true }
      ).catch(() => {});
    beat();
    const timer = setInterval(beat, HEARTBEAT_MS);

    // Screen Wake Lock: released whenever the tab is hidden, so ask again when it comes back.
    let lock: WakeLockSentinel | null = null;
    const keepAwake = () => {
      if (document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return;
      navigator.wakeLock
        .request('screen')
        .then((l) => (lock = l))
        .catch(() => {});
    };
    const onVisible = () => {
      keepAwake();
      if (document.visibilityState === 'visible') beat();
    };
    keepAwake();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      lock?.release().catch(() => {});
    };
  }, [active]);
}

/** See publisherStatus; null while the first answer is on its way (show nothing yet). */
export function usePublisherStatus(): PublisherStatus | null {
  const [seen, setSeen] = useState<{ last: number | null; visible: number | null } | undefined>(undefined);
  const [now, setNow] = useState(() => Date.now());

  useEffect(
    () =>
      onSnapshot(
        publisherDoc(),
        (snap) => {
          const data = snap.data({ serverTimestamps: 'estimate' });
          const ms = (t: unknown) => (t instanceof Timestamp ? t.toMillis() : null);
          // An older publisher (before visibleSeen existed) counts as on screen.
          setSeen({ last: ms(data?.lastSeen), visible: data && 'visibleSeen' in data ? ms(data.visibleSeen) : ms(data?.lastSeen) });
        },
        () => setSeen({ last: null, visible: null })
      ),
    []
  );
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, []);

  return seen === undefined ? null : publisherStatus(seen.last, seen.visible, now);
}
