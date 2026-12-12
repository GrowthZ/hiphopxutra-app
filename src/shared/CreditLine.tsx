import React from 'react';
import { CREDIT } from '../services/tournamentFormat';

/**
 * The credit line from the event settings ("Cấu hình thông số giải"), still or scrolling, in a strip the caller
 * sizes and colours. Renders nothing when it is turned off. Still text is cut short on one line, or with `wrap`
 * (narrow phones) goes onto a second one.
 */
export const CreditLine: React.FC<{ className?: string; style?: React.CSSProperties; wrap?: boolean }> = ({
  className = '',
  style,
  wrap = false,
}) => {
  if (!CREDIT) return null;
  return (
    <div className={`flex items-center overflow-hidden ${CREDIT.marquee ? '' : 'justify-center'} ${className}`} style={style} aria-label={CREDIT.text}>
      {CREDIT.marquee ? (
        <span className="credit-marquee" aria-hidden="true">
          {CREDIT.text}
        </span>
      ) : (
        <span className={`px-4 ${wrap ? 'text-center leading-snug' : 'truncate'}`}>{CREDIT.text}</span>
      )}
    </div>
  );
};

/** On the guest pages (phones): a thin bar fixed at the bottom, with a spacer so it never hides the page's end. */
export const GuestCreditBar: React.FC = () =>
  CREDIT ? (
    <>
      <div className="h-12" aria-hidden="true" />
      <CreditLine wrap className="fixed inset-x-0 bottom-0 z-40 min-h-8 bg-zinc-900 py-1.5 text-xs font-semibold text-white/85" />
    </>
  ) : null;
