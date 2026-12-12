import type { ImageSegmenter } from '@mediapipe/tasks-vision';
import { applyMask, hasTransparentPixel } from '../domain/cutout';
import { loadImage } from './media';

// "Xoá nền" when a dancer's photo is uploaded: MediaPipe's person segmentation (Apache 2.0) runs in the browser,
// so the photo never leaves the device. The library (and its ~16MB model) loads only the first time it is used.

const VERSION = '1.4.0'; // keep in step with package.json: the WASM files must match the library
const WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`;
// Multiclass selfie model: background, hair, body skin, face skin, clothes, accessories. Category 0 = background.
const MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite';
const MAX_SIDE = 1600; // enough for the 1080×1440 half-body photo, and quick on a phone

let segmenter: Promise<ImageSegmenter> | null = null;

function getSegmenter(): Promise<ImageSegmenter> {
  segmenter ??= (async () => {
    const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision');
    const files = await FilesetResolver.forVisionTasks(WASM);
    const make = (delegate: 'GPU' | 'CPU') =>
      ImageSegmenter.createFromOptions(files, {
        baseOptions: { modelAssetPath: MODEL, delegate },
        runningMode: 'IMAGE',
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      });
    return make('GPU').catch(() => make('CPU')); // no WebGL (some phones, old PCs): slower but works
  })();
  segmenter.catch(() => (segmenter = null)); // a failed download can be retried
  return segmenter;
}

export interface CutoutResult {
  file: File;
  /** The photo was already see-through: returned as it is. */
  alreadyCut: boolean;
}

/** The photo with its background made transparent, as a PNG the size of the photo (at most 1600px a side). */
export async function removeBackground(source: File): Promise<CutoutResult> {
  const img = await loadImage(source);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Trình duyệt không hỗ trợ canvas.');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const photo = ctx.getImageData(0, 0, canvas.width, canvas.height);
  if (hasTransparentPixel(photo.data)) return { file: source, alreadyCut: true };

  let model: ImageSegmenter;
  try {
    model = await getSegmenter();
  } catch {
    throw new Error('Không tải được bộ xoá nền (cần mạng internet). Bỏ tích "Xoá nền" để tải ảnh gốc.');
  }
  const result = model.segment(canvas);
  try {
    const mask = result.confidenceMasks?.[0];
    if (!mask) throw new Error('Không nhận ra người trong ảnh.');
    const background = mask.getAsFloat32Array();
    if (mask.width === canvas.width && mask.height === canvas.height) applyMask(photo.data, background);
    else applyMask(photo.data, resample(background, mask.width, mask.height, canvas.width, canvas.height));
  } finally {
    result.close();
  }
  ctx.putImageData(photo, 0, 0);

  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Không tạo được ảnh đã xoá nền.'))), 'image/png')
  );
  const name = source.name.replace(/\.[^.]+$/, '') + '-xoa-nen.png';
  return { file: new File([blob], name, { type: 'image/png' }), alreadyCut: false };
}

/** Bilinear resize of a mask to the photo's size (when the model hands back a smaller one). */
function resample(src: Float32Array, sw: number, sh: number, dw: number, dh: number): Float32Array {
  const out = new Float32Array(dw * dh);
  for (let y = 0; y < dh; y++) {
    const fy = Math.max(0, Math.min(sh - 1, ((y + 0.5) * sh) / dh - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(sh - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < dw; x++) {
      const fx = Math.max(0, Math.min(sw - 1, ((x + 0.5) * sw) / dw - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(sw - 1, x0 + 1);
      const tx = fx - x0;
      const top = src[y0 * sw + x0] * (1 - tx) + src[y0 * sw + x1] * tx;
      const bottom = src[y1 * sw + x0] * (1 - tx) + src[y1 * sw + x1] * tx;
      out[y * dw + x] = top * (1 - ty) + bottom * ty;
    }
  }
  return out;
}
