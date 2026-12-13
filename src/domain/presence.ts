// Is an admin tab publishing the public copies, and is it on screen? Pure: no React or Firebase.

export type PublisherStatus = 'live' | 'hidden' | 'offline';

/** A heartbeat older than this means the tab is gone (or so throttled it might as well be). */
export const OFFLINE_AFTER_MS = 45_000;

/**
 * From the publisher's last heartbeat and last heartbeat while visible (ms, null = never):
 * 'live' = a tab on screen, 'hidden' = only hidden tabs (results may lag 1-2 minutes), 'offline' = none.
 */
export function publisherStatus(lastSeen: number | null, visibleSeen: number | null, now: number): PublisherStatus {
  const fresh = (t: number | null) => t !== null && now - t < OFFLINE_AFTER_MS;
  return fresh(visibleSeen) ? 'live' : fresh(lastSeen) ? 'hidden' : 'offline';
}
