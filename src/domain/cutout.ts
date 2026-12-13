// Turning a person-segmentation mask into the alpha channel of a cut-out photo. Pure: no DOM, no model.

/**
 * Alpha (0-255) for one pixel from the model's background confidence (0-1). A soft ramp between `low` and `high`
 * person confidence keeps a little feathering at the edges (hair, fingers) instead of a hard, jagged outline.
 */
export function alphaOf(background: number, low = 0.3, high = 0.7): number {
  const person = 1 - background;
  if (person <= low) return 0;
  if (person >= high) return 255;
  const t = (person - low) / (high - low);
  return Math.round(t * t * (3 - 2 * t) * 255); // smoothstep
}

/** Writes the alpha from `background` (one confidence per pixel, same size) into RGBA `pixels`, in place. */
export function applyMask(pixels: Uint8ClampedArray, background: ArrayLike<number>): void {
  for (let i = 0; i < background.length; i++) pixels[i * 4 + 3] = Math.min(pixels[i * 4 + 3], alphaOf(background[i]));
}

/** True when any pixel is see-through (alpha < 250): the photo is a cut-out already. */
export function hasTransparentPixel(pixels: Uint8ClampedArray): boolean {
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 250) return true;
  return false;
}

// ---------- Framing a cut-out half-body photo ----------
// A phone photo has its own aspect ratio and some empty space above the head. On the battle LED the photo hangs from
// the top of a fixed 3:4 box, so without framing every dancer would stand at a different height and size. A cut-out
// is therefore re-framed: cropped to the person, scaled so the person fills the frame's height below a fixed headroom
// (narrower if the person is very wide), centred, on a transparent 3:4 canvas.

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Share of the frame's height left above the head. */
export const HEADROOM = 0.04;
/** A row or column needs this many opaque pixels (or 0.5% of its length) to count: stray specks don't. */
const MIN_RUN = 3;

/**
 * The person's bounding box in an RGBA cut-out: rows and columns with enough pixels at least half opaque.
 * null when there is no person (a fully transparent image).
 */
export function subjectBounds(pixels: Uint8ClampedArray, width: number, height: number): Box | null {
  const rows = new Uint32Array(height);
  const cols = new Uint32Array(width);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (pixels[(y * width + x) * 4 + 3] >= 128) {
        rows[y]++;
        cols[x]++;
      }
    }
  }
  const rowMin = Math.max(MIN_RUN, Math.round(width * 0.005));
  const colMin = Math.max(MIN_RUN, Math.round(height * 0.005));
  const first = (a: Uint32Array, min: number) => a.findIndex((n) => n >= min);
  const last = (a: Uint32Array, min: number) => a.length - 1 - [...a].reverse().findIndex((n) => n >= min);
  const top = first(rows, rowMin);
  const left = first(cols, colMin);
  if (top < 0 || left < 0) return null;
  const bottom = last(rows, rowMin);
  const right = last(cols, colMin);
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/**
 * Where to draw the person (`bounds` of the source) on a `frame`-sized canvas: the head `headroom` below the top,
 * filling the rest of the height, or the frame's width (96%) for a very wide pose; centred across.
 */
export function frameHalfBody(bounds: Box, frame: { width: number; height: number }, headroom = HEADROOM): Box {
  const scale = Math.min((frame.height * (1 - headroom)) / bounds.height, (frame.width * 0.96) / bounds.width);
  const width = bounds.width * scale;
  const height = bounds.height * scale;
  return { x: (frame.width - width) / 2, y: frame.height * headroom, width, height };
}

/**
 * A crop given in % of the source photo (the avatar circle), moved onto the re-framed photo: same part of the person,
 * in % of `frame`. `source` is the size `bounds` and `to` were measured in.
 */
export function moveCrop(
  crop: Box,
  source: { width: number; height: number },
  bounds: Box,
  to: Box,
  frame: { width: number; height: number }
): Box {
  const k = to.width / bounds.width;
  const x = ((crop.x / 100) * source.width - bounds.x) * k + to.x;
  const y = ((crop.y / 100) * source.height - bounds.y) * k + to.y;
  return {
    x: (x / frame.width) * 100,
    y: (y / frame.height) * 100,
    width: (((crop.width / 100) * source.width * k) / frame.width) * 100,
    height: (((crop.height / 100) * source.height * k) / frame.height) * 100,
  };
}
