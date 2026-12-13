/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';
import { alphaOf, applyMask, Box, frameHalfBody, hasTransparentPixel, HEADROOM, moveCrop, subjectBounds } from './cutout';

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

describe('framing a cut-out half-body photo', () => {
  /** A w×h RGBA image, transparent except the given opaque rectangle (plus optional stray pixels). */
  const image = (w: number, h: number, box: Box, specks: [number, number][] = []) => {
    const px = new Uint8ClampedArray(w * h * 4);
    for (let y = box.y; y < box.y + box.height; y++) for (let x = box.x; x < box.x + box.width; x++) px[(y * w + x) * 4 + 3] = 255;
    for (const [x, y] of specks) px[(y * w + x) * 4 + 3] = 255;
    return px;
  };

  test('finds the person and ignores stray specks', () => {
    const px = image(100, 200, { x: 30, y: 60, width: 40, height: 140 }, [[2, 2], [97, 5]]);
    expect(subjectBounds(px, 100, 200)).toEqual({ x: 30, y: 60, width: 40, height: 140 });
    expect(subjectBounds(new Uint8ClampedArray(10 * 10 * 4), 10, 10)).toBeNull();
  });

  test('the head lands at the same place whatever the headroom of the photo', () => {
    const frame = { width: 1080, height: 1440 };
    // Same person, one with a lot of empty space above the head, one tightly framed, different photo sizes.
    const roomy = frameHalfBody({ x: 300, y: 900, width: 600, height: 1100 }, frame);
    const tight = frameHalfBody({ x: 50, y: 10, width: 300, height: 550 }, frame);
    for (const f of [roomy, tight]) {
      expect(f.y).toBeCloseTo(1440 * HEADROOM);
      expect(f.y + f.height).toBeCloseTo(1440); // fills down to the bottom (the waist)
      expect(f.x + f.width / 2).toBeCloseTo(540); // centred
    }
    expect(roomy.width).toBeCloseTo(tight.width, 0);
  });

  test('a very wide pose is fitted to the width instead, head still at the top', () => {
    const f = frameHalfBody({ x: 0, y: 0, width: 2000, height: 1000 }, { width: 1080, height: 1440 });
    expect(f.width).toBeCloseTo(1080 * 0.96);
    expect(f.y).toBeCloseTo(1440 * HEADROOM);
    expect(f.y + f.height).toBeLessThan(1440);
  });
});

describe('moving the avatar crop onto the re-framed photo', () => {
  test('the same part of the person, still square', () => {
    const source = { width: 1200, height: 2400 };
    const frame = { width: 1080, height: 1440 };
    const bounds = { x: 300, y: 1300, width: 600, height: 1100 };
    const to = frameHalfBody(bounds, frame);
    // The face: a 300px square at the top of the person, in % of the source.
    const crop = { x: (450 / 1200) * 100, y: (1300 / 2400) * 100, width: (300 / 1200) * 100, height: (300 / 2400) * 100 };
    const moved = moveCrop(crop, source, bounds, to, frame);
    const k = to.width / bounds.width;
    expect((moved.y / 100) * 1440).toBeCloseTo(to.y); // top of the head
    expect((moved.x / 100) * 1080 + ((moved.width / 100) * 1080) / 2).toBeCloseTo(540); // centred like the person
    expect((moved.width / 100) * 1080).toBeCloseTo(300 * k);
    expect((moved.width / 100) * 1080).toBeCloseTo((moved.height / 100) * 1440); // square in pixels
  });
});
