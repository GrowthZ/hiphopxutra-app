import React from 'react';
import { EyeOff, MonitorOff } from 'lucide-react';
import { usePublisherStatus } from '../state/usePublisher';

/**
 * Shown on the MC screen and the admin pages when no admin tab is publishing scores to the public copies, or when
 * the only ones are hidden (the browser slows them down: results reach the screens 1-2 minutes late).
 */
export const PublisherOfflineBanner: React.FC<{ className?: string }> = ({ className = '' }) => {
  const status = usePublisherStatus();
  if (status === 'offline') {
    return (
      <div
        role="alert"
        className={`flex items-center justify-center gap-2 bg-red-600 px-4 py-2 text-center text-xs font-black text-white ${className}`}
      >
        <MonitorOff className="h-4 w-4 shrink-0" />
        <span>Không có máy admin nào đang mở: điểm mới chưa lên MC, LED và trang kết quả. Mở trang admin trên máy công bố.</span>
      </div>
    );
  }
  if (status === 'hidden') {
    return (
      <div
        role="alert"
        className={`flex items-center justify-center gap-2 bg-amber-400 px-4 py-2 text-center text-xs font-black text-zinc-950 ${className}`}
      >
        <EyeOff className="h-4 w-4 shrink-0" />
        <span>
          Trang admin trên máy công bố đang bị ẩn (thu nhỏ, nằm sau tab khác hoặc tắt màn hình): điểm lên MC, LED và trang
          kết quả có thể chậm 1–2 phút. Mở tab admin đó lên trước màn hình.
        </span>
      </div>
    );
  }
  return null;
};
