/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';
import { alphaOf, applyMask, hasTransparentPixel } from './cutout';

describe('cut-out alpha from the segmentation mask', () => {
  test('sure background is see-through, sure person is opaque, a soft ramp between', () => {
    expect(alphaOf(1)).toBe(0);
    expect(alphaOf(0.8)).toBe(0);
    expect(alphaOf(0)).toBe(255);
    expect(alphaOf(0.2)).toBe(255);
    expect(alphaOf(0.5)).toBe(128);
    expect(alphaOf(0.4)).toBeGreaterThan(alphaOf(0.6));
  });

  test('applies to the alpha channel only, never making a see-through pixel opaque', () => {
    const pixels = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 100]);
    applyMask(pixels, [1, 0, 0]);
    expect([...pixels]).toEqual([10, 20, 30, 0, 40, 50, 60, 255, 70, 80, 90, 100]);
  });

  test('an already transparent photo is detected (no second pass)', () => {
    expect(hasTransparentPixel(new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255]))).toBe(false);
    expect(hasTransparentPixel(new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 0]))).toBe(true);
  });
});
