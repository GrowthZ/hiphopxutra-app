import type { ImageSegmenter } from '@mediapipe/tasks-vision';
import { applyMask, frameHalfBody, hasTransparentPixel, moveCrop, subjectBounds } from '../domain/cutout';
import { CropArea, loadImage, SIZES, uploadDancerPhotos } from './media';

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
  /** The photo was already see-through: only re-framed, not cut again. */
  alreadyCut: boolean;
  /** A crop in % of the source photo (the avatar circle), moved onto the re-framed photo. */
  moveCrop: (crop: CropArea) => CropArea;
}

/**
 * The photo with its background made transparent, re-framed as a 1080×1440 PNG: cropped to the person, head a fixed
 * distance from the top, filling the height (see frameHalfBody). Every dancer then stands the same on the battle LED,
 * whatever the headroom or shape of the original photo.
 */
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
  const name = source.name.replace(/\.[^.]+$/, '') + '-xoa-nen.png';
  if (hasTransparentPixel(photo.data)) return { ...(await framed(photo, name)), alreadyCut: true };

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
  return { ...(await framed(photo, name)), alreadyCut: false };
}

/** The cut-out person on a transparent half-body frame (SIZES.halfBody), as a PNG file. */
async function framed(photo: ImageData, name: string): Promise<Pick<CutoutResult, 'file' | 'moveCrop'>> {
  const bounds = subjectBounds(photo.data, photo.width, photo.height);
  if (!bounds) throw new Error('Không nhận ra người trong ảnh.');
  const cut = document.createElement('canvas');
  cut.width = photo.width;
  cut.height = photo.height;
  cut.getContext('2d')!.putImageData(photo, 0, 0);

  const frame = document.createElement('canvas');
  frame.width = SIZES.halfBody.width;
  frame.height = SIZES.halfBody.height;
  const ctx = frame.getContext('2d');
  if (!ctx) throw new Error('Trình duyệt không hỗ trợ canvas.');
  ctx.imageSmoothingQuality = 'high';
  const to = frameHalfBody(bounds, frame);
  ctx.drawImage(cut, bounds.x, bounds.y, bounds.width, bounds.height, to.x, to.y, to.width, to.height);

  const blob = await new Promise<Blob>((resolve, reject) =>
    frame.toBlob((b) => (b ? resolve(b) : reject(new Error('Không tạo được ảnh đã xoá nền.'))), 'image/png')
  );
  return {
    file: new File([blob], name, { type: 'image/png' }),
    moveCrop: (crop) => moveCrop(crop, photo, bounds, to, frame),
  };
}

/** Avatar circle for a photo with no crop saved: the head, at the top centre of a re-framed photo. */
const DEFAULT_CROP: CropArea = { x: 30, y: 1, width: 40, height: 30 };

/**
 * An already uploaded dancer photo, cut out and re-framed again (see removeBackground), with a new avatar from the
 * same part of the person. Returns what to save on the dancer.
 */
export async function redoDancerPhoto(halfBodyUrl: string, name: string, avatarCrop?: CropArea) {
  const res = await fetch(halfBodyUrl);
  if (!res.ok) throw new Error(`Không tải được ảnh cũ (mã ${res.status}).`);
  const blob = await res.blob();
  const cut = await removeBackground(new File([blob], `${name}.${blob.type.split('/')[1] || 'png'}`, { type: blob.type }));
  const crop = avatarCrop ? cut.moveCrop(avatarCrop) : DEFAULT_CROP;
  const urls = await uploadDancerPhotos(cut.file, name, crop, true);
  return { halfBodyUrl: urls.halfBodyUrl!, avatarUrl: urls.avatarUrl, avatarCrop: crop };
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
