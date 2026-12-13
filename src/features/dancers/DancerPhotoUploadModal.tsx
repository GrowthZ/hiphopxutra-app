import React, { useEffect, useMemo, useRef, useState } from 'react';
import Cropper, { Area, Point } from 'react-easy-crop';
import { Dancer, CategoryType } from '../../domain/types';
import { useTournament } from '../../state/TournamentContext';
import { CheckCircle2, Image as ImageIcon, Loader2, Trash2, Upload, X, ZoomIn } from 'lucide-react';
import { CropArea, isInlineImage, loadImage, MEDIA_URL, SIZES, uploadDancerPhotos } from '../../services/media';
import { getDancerAvatarUrl } from '../../shared/placeholderAssets';
import { FORMAT } from '../../services/tournamentFormat';
import { removeBackground } from '../../services/backgroundRemoval';

// Checkerboard behind a cut-out preview, so the removed background reads as see-through.
const CHECKER = {
  backgroundColor: '#fff',
  backgroundImage:
    'linear-gradient(45deg,#e4e4e7 25%,transparent 25%),linear-gradient(-45deg,#e4e4e7 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#e4e4e7 75%),linear-gradient(-45deg,transparent 75%,#e4e4e7 75%)',
  backgroundSize: '20px 20px',
  backgroundPosition: '0 0,0 10px,10px -10px,-10px 0',
};

interface DancerPhotoUploadModalProps {
  dancer: Dancer | null;
  category: CategoryType;
  isOpen: boolean;
  onClose: () => void;
}

// One upload per dancer: the half-body photo. The avatar is cropped from it here (drag / zoom the circle),
// and both are resized to WebP in the browser and stored in R2. Firestore keeps only the URLs and the crop.
export const DancerPhotoUploadModal: React.FC<DancerPhotoUploadModalProps> = ({ dancer, category, isOpen, onClose }) => {
  const { updateDancerMedia, storageConfig } = useTournament();

  const [gender, setGender] = useState<'male' | 'female'>('male');
  const [file, setFile] = useState<File | null>(null);
  const [cleared, setCleared] = useState(false);
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [area, setArea] = useState<CropArea | null>(null);
  const [cropTouched, setCropTouched] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // Pixel size of the picked file, to warn when it is below the recommended half-body size.
  const [pickedSize, setPickedSize] = useState<{ width: number; height: number } | null>(null);
  // "Xoá nền": the picked photo (original) is cut out in the browser; `file` is what gets uploaded.
  const [removeBg, setRemoveBg] = useState(true);
  const [original, setOriginal] = useState<File | null>(null);
  const [cutting, setCutting] = useState(false);
  const [bgNote, setBgNote] = useState<string | null>(null);
  const cutRun = useRef(0); // ignores a cut-out that finishes after another photo or a change of mind

  useEffect(() => {
    if (!dancer) return;
    setGender(dancer.gender || 'male');
    setFile(null);
    setCleared(false);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setArea(null);
    setCropTouched(false);
    setPickedSize(null);
    setErrorMessage(null);
    setOriginal(null);
    setCutting(false);
    setBgNote(null);
    cutRun.current++;
  }, [dancer]);

  const fileUrl = useMemo(() => (file ? URL.createObjectURL(file) : ''), [file]);
  useEffect(() => () => {
    if (fileUrl) URL.revokeObjectURL(fileUrl);
  }, [fileUrl]);

  if (!isOpen || !dancer) return null;

  const existingHalfBody = cleared ? '' : dancer.halfBodyUrl || '';
  const source = fileUrl || existingHalfBody;

  const { width: halfW, height: halfH } = SIZES.halfBody;
  // Smaller than the half-body box on the side that limits it: the LED would show it upscaled.
  const tooSmall = file && pickedSize && Math.min(halfW / pickedSize.width, halfH / pickedSize.height) > 1;

  /** Uses `picked` as it is, or (removeBg) its cut-out once ready; the original stays if removal fails. */
  const prepare = (picked: File, cut: boolean) => {
    const run = ++cutRun.current;
    setBgNote(null);
    if (!cut) {
      setCutting(false);
      setFile(picked);
      return;
    }
    setCutting(true);
    setFile(picked);
    removeBackground(picked).then(
      (r) => {
        if (run !== cutRun.current) return;
        setFile(r.file);
        setBgNote(r.alreadyCut ? 'Ảnh đã tách nền sẵn: chỉ căn lại khung (đầu sát mép trên, cùng cỡ với các thí sinh khác).' : 'Đã xoá nền và căn khung cùng cỡ. Kiểm tra viền tóc, tay; nếu chưa ổn, bỏ tích để dùng ảnh gốc.');
      },
      (err: Error) => {
        if (run !== cutRun.current) return;
        setErrorMessage(`Chưa xoá được nền: ${err.message}`);
      }
    ).finally(() => {
      if (run === cutRun.current) setCutting(false);
    });
  };

  const toggleRemoveBg = (on: boolean) => {
    setRemoveBg(on);
    setErrorMessage(null);
    if (original) prepare(original, on);
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    if (!picked.type.startsWith('image/')) return setErrorMessage('Vui lòng chọn file ảnh (JPG, PNG, WEBP, HEIC…).');
    setErrorMessage(null);
    setOriginal(picked);
    prepare(picked, removeBg);
    setPickedSize(null);
    loadImage(picked).then(
      (img) => setPickedSize({ width: img.naturalWidth, height: img.naturalHeight }),
      () => {} // unreadable here (e.g. HEIC on some browsers): the upload reports it
    );
    setCleared(false);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setCropTouched(true);
  };

  const handleSave = async () => {
    setErrorMessage(null);
    if (cleared) {
      updateDancerMedia(category, dancer.id, { avatarUrl: '', halfBodyUrl: '', avatarCrop: undefined, gender });
      return onClose();
    }
    if (!source || !area || !cropTouched) {
      updateDancerMedia(category, dancer.id, { gender });
      return onClose();
    }

    setIsSaving(true);
    try {
      // A new file, or an old photo still embedded in Firestore, uploads the half-body too; else only the avatar.
      const withHalfBody = Boolean(file) || isInlineImage(source);
      const urls = await uploadDancerPhotos(file ?? source, dancer.id, area, withHalfBody);
      updateDancerMedia(category, dancer.id, {
        avatarUrl: urls.avatarUrl,
        ...(urls.halfBodyUrl && { halfBodyUrl: urls.halfBodyUrl }),
        avatarCrop: area,
        gender,
      });
      onClose();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSaving(false);
    }
  };

  const genderButton = (value: 'male' | 'female', label: string) => (
    <button
      type="button"
      onClick={() => setGender(value)}
      className={`flex-1 rounded border px-3 py-2 text-xs font-bold transition-colors cursor-pointer ${
        gender === value
          ? 'border-amber-500 bg-amber-50 text-amber-600'
          : 'border-zinc-200 bg-white text-zinc-500 hover:text-zinc-700'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/40 p-4 select-none">
      <div className="max-h-[92vh] w-full max-w-xl space-y-4 overflow-y-auto rounded border border-zinc-200 bg-white p-5 text-zinc-900 shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-zinc-200 pb-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {dancer.sbd && (
                <span className="rounded border border-zinc-300 bg-zinc-100 px-2 py-0.5 font-mono text-xs font-bold text-zinc-700">
                  SBD {dancer.sbd}
                </span>
              )}
              <h2 className="truncate font-condensed text-xl font-black uppercase tracking-tight">{dancer.name}</h2>
            </div>
            <p className="mt-0.5 text-xs text-zinc-500">
              Tải 1 ảnh nửa người, rồi kéo / phóng to vòng tròn để chọn khuôn mặt làm avatar.
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Đóng"
            className="rounded bg-zinc-50 p-1 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-2">
          {genderButton('male', FORMAT.breaking ? '♂ Nam (BBOY)' : '♂ Nam')}
          {genderButton('female', FORMAT.breaking ? '♀ Nữ (BGIRL)' : '♀ Nữ')}
        </div>

        {!MEDIA_URL && (
          <div className="rounded border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-700">
            Chưa cấu hình kho ảnh R2 (biến <code>VITE_MEDIA_URL</code>), nên chưa tải ảnh lên được. Xem HUONG-DAN-CHAY.md.
          </div>
        )}
        {errorMessage && (
          <div className="rounded border border-red-200 bg-red-50 p-2.5 text-xs font-semibold text-red-700">{errorMessage}</div>
        )}

        {source ? (
          <div className="space-y-2">
            <div className="relative h-80 overflow-hidden rounded border border-zinc-200 bg-zinc-50 sm:h-96" style={file ? CHECKER : undefined}>
              <Cropper
                image={source}
                crop={crop}
                zoom={zoom}
                aspect={1}
                cropShape="round"
                showGrid={false}
                initialCroppedAreaPercentages={!file && dancer.avatarCrop ? dancer.avatarCrop : undefined}
                onCropChange={setCrop}
                onZoomChange={setZoom}
                onInteractionStart={() => setCropTouched(true)}
                onCropComplete={(percent: Area) => setArea(percent)}
              />
              {cutting && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-white/70 text-sm font-bold text-zinc-700">
                  <Loader2 className="h-6 w-6 animate-spin" />
                  Đang xoá nền… (lần đầu cần tải bộ xoá nền)
                </div>
              )}
            </div>
            <label className="flex items-center gap-2 text-xs text-zinc-500">
              <ZoomIn className="h-4 w-4 shrink-0" />
              <input
                type="range"
                min={1}
                max={4}
                step={0.05}
                value={zoom}
                onChange={(e) => {
                  setZoom(Number(e.target.value));
                  setCropTouched(true);
                }}
                className="w-full accent-amber-500"
                aria-label="Phóng to avatar"
              />
            </label>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 rounded border border-dashed border-zinc-300 bg-zinc-50 p-6 text-center">
            <img
              src={getDancerAvatarUrl(cleared ? { gender } : { gender, avatarUrl: dancer.avatarUrl }, storageConfig.placeholders)}
              alt=""
              className="h-20 w-20 rounded-full border-2 border-zinc-300 object-cover"
            />
            <span className="text-xs text-zinc-500">
              {cleared ? 'Sẽ dùng ảnh mẫu theo giới tính' : 'Chưa có ảnh nửa người'}
            </span>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <label
            className={`flex flex-1 items-center justify-center gap-1.5 rounded border border-zinc-300 bg-zinc-100 px-3 py-2 text-xs font-bold uppercase transition-colors hover:bg-zinc-200 cursor-pointer ${
              MEDIA_URL ? '' : 'pointer-events-none opacity-50'
            }`}
          >
            <Upload className="h-4 w-4" />
            {source ? 'Đổi ảnh nửa người' : 'Chọn ảnh nửa người'}
            <input type="file" accept="image/*" onChange={handleFile} className="hidden" />
          </label>
          {(source || dancer.avatarUrl) && !cleared && (
            <button
              onClick={() => {
                cutRun.current++;
                setCutting(false);
                setOriginal(null);
                setBgNote(null);
                setFile(null);
                setCleared(true);
              }}
              className="flex items-center gap-1.5 rounded border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-bold text-zinc-500 transition-colors hover:text-red-400 cursor-pointer"
            >
              <Trash2 className="h-4 w-4" />
              Xoá ảnh
            </button>
          )}
        </div>

        <label className="flex cursor-pointer items-start gap-2 rounded border border-zinc-200 px-3 py-2 text-xs">
          <input
            type="checkbox"
            checked={removeBg}
            disabled={isSaving}
            onChange={(e) => toggleRemoveBg(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 accent-amber-500"
          />
          <span>
            <span className="font-bold text-zinc-800">Xoá nền ảnh</span>
            <span className="block text-zinc-500">
              {bgNote ?? 'Tự tách người khỏi nền ngay trên máy này (ảnh không gửi đi đâu). Bỏ tích nếu ảnh đã là PNG tách nền đẹp.'}
            </span>
          </span>
        </label>

        <div className="flex items-start gap-2 rounded border border-zinc-200 bg-zinc-50 p-2.5 text-xs leading-relaxed text-zinc-600">
          <ImageIcon className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
          <div>
            <p className="font-bold text-zinc-800">
              Ảnh chuẩn: dọc 3:4, tối thiểu {halfW}×{halfH} px, nền đã tách (hoặc tích Xoá nền)
            </p>
            <p>Bán thân, đứng giữa khung, phần thân chạm mép dưới. Avatar {SIZES.avatar.width}×{SIZES.avatar.height} cắt từ chính ảnh này.</p>
            {file && pickedSize && (
              <p className={`mt-1 font-semibold tabular-nums ${tooSmall ? 'text-amber-700' : 'text-emerald-700'}`}>
                Ảnh đã chọn: {pickedSize.width}×{pickedSize.height} px
                {tooSmall ? ' · nhỏ hơn khuyến nghị, có thể bị mờ trên màn LED' : ' · đủ nét'}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-200 pt-3">
          <button
            onClick={onClose}
            className="rounded border border-zinc-300 bg-zinc-50 px-4 py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-100 cursor-pointer"
          >
            Huỷ
          </button>
          <button
            onClick={handleSave}
            disabled={isSaving || cutting}
            className="flex items-center gap-1.5 rounded bg-emerald-600 px-5 py-2 text-xs font-bold uppercase tracking-wider text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
          >
            <CheckCircle2 className="h-4 w-4" />
            {isSaving ? 'Đang tải lên…' : 'Lưu'}
          </button>
        </div>
      </div>
    </div>
  );
};
