/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';
import { OFFLINE_AFTER_MS, publisherStatus } from './presence';

describe('publisher status', () => {
  const now = 1_000_000;
  test('a tab on screen is live', () => {
    expect(publisherStatus(now - 5_000, now - 5_000, now)).toBe('live');
  });
  test('only a hidden tab beating: results may lag', () => {
    expect(publisherStatus(now - 5_000, now - OFFLINE_AFTER_MS - 1, now)).toBe('hidden');
    expect(publisherStatus(now - 5_000, null, now)).toBe('hidden');
  });
  test('no recent heartbeat at all: offline', () => {
    expect(publisherStatus(now - OFFLINE_AFTER_MS - 1, now - OFFLINE_AFTER_MS - 1, now)).toBe('offline');
    expect(publisherStatus(null, null, now)).toBe('offline');
  });
});
