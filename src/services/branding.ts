// What the screens and pages say about the event this deployment runs: its name, edition, tagline, hashtag and
// logo. Set per event in .env (see .env.example); nothing about a particular event lives in the code.
// No imports: vite.config.ts reads it too, for the page title and link previews.

type Env = Record<string, unknown>;

const read = (env: Env, key: string) => {
  const value = env[key];
  return typeof value === 'string' ? value.trim() : '';
};

/** Text safe to put inside an SVG/XML element or attribute. */
export const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const GLYPH = 0.78; // average width of an Arial Black capital, in em

/** Stand-in logo when the event has none: its name (and edition) as a white sticker-style wordmark. */
function wordmark(name: string, edition: string): string {
  const upper = name.toLocaleUpperCase('vi');
  // A long name goes on two lines, split at the space nearest the middle.
  const middle = upper.length / 2;
  const cut = upper.length > 16 ? [...upper].reduce((best, ch, i) => (ch === ' ' && Math.abs(i - middle) < Math.abs(best - middle) ? i : best), -1) : -1;
  const lines = cut > 0 ? [upper.slice(0, cut), upper.slice(cut + 1)] : [upper];
  const width = 640;
  const room = width - 40;
  const longest = Math.max(...lines.map((l) => l.length));
  const size = Math.round(Math.max(48, Math.min(96, room / (longest * GLYPH)))); // shrink first, squeeze only past 48
  const lineHeight = size * 1.2;
  const text = lines
    .map((line, i) => {
      const fit = line.length * GLYPH * size > room ? ` textLength="${room}" lengthAdjust="spacingAndGlyphs"` : '';
      return `<text x="${width / 2}" y="${Math.round(size * 1.15 + i * lineHeight)}" font-size="${size}" fill="#ffffff" stroke-width="${Math.round(size / 7)}"${fit}>${escapeXml(line)}</text>`;
    })
    .join('');
  const nameBottom = size * 1.15 + (lines.length - 1) * lineHeight;
  const height = Math.round(nameBottom + (edition ? 90 : 30));
  const editionLine = edition
    ? `<text x="${width / 2}" y="${Math.round(nameBottom + 70)}" font-size="56" fill="#f59e0b" stroke-width="10" letter-spacing="8">${escapeXml(edition)}</text>`
    : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">
<g font-family="'Arial Black','Segoe UI Black',Impact,sans-serif" font-weight="900" text-anchor="middle" stroke="#09090b" stroke-linejoin="round" paint-order="stroke">
${text}${editionLine}
</g></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function eventBranding(env: Env = {}) {
  const name = read(env, 'VITE_EVENT_NAME') || 'Giải đấu Hiphop';
  const edition = read(env, 'VITE_EVENT_EDITION'); // e.g. '2026'
  const tagline = read(env, 'VITE_EVENT_TAGLINE'); // e.g. 'Breaking U16'
  const title = [name, edition].filter(Boolean).join(' ');
  return {
    name,
    edition,
    tagline,
    hashtag: read(env, 'VITE_EVENT_HASHTAG'), // e.g. '#GiaiDauHiphop2026'; hidden when empty
    /** Name and edition: 'Giải đấu Hiphop 2026'. */
    title,
    /** Title and tagline: 'Giải đấu Hiphop 2026 · Breaking U16'. */
    byline: [title, tagline].filter(Boolean).join(' · '),
    /** Small badge next to the name: 'Breaking U16 · 2026'. */
    badge: [tagline, edition].filter(Boolean).join(' · '),
    logoUrl: read(env, 'VITE_EVENT_LOGO_URL') || wordmark(name, edition),
    /** Image behind the dark LED screens (battle, prelim, bracket); empty: the built-in gradient. */
    backdropUrl: read(env, 'VITE_EVENT_BACKDROP_URL'),
  };
}

export const EVENT = eventBranding(import.meta.env);
