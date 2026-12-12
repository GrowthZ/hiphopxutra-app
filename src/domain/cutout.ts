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
