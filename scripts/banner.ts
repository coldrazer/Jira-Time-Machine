/**
 * The README banner: an original illustration of the idea. A time dial rewinds while a sprint's cards
 * run along a track from past to present, and a dashed what-if branch forks off the track.
 * Run with `npm run figures` (scripts/figures.ts calls this).
 */
const FONT = "Inter, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";

export function illustratedBanner(): string {
  const W = 1280, H = 420;
  const cx = 1040, cy = 168, R = 128;

  // Dial ticks: 60 minor, 12 major.
  const ticks = Array.from({ length: 60 }, (_, i) => {
    const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const major = i % 5 === 0;
    const r1 = R - (major ? 20 : 10), r2 = R - 4;
    return `<line x1="${(cx + r1 * Math.cos(a)).toFixed(1)}" y1="${(cy + r1 * Math.sin(a)).toFixed(1)}" x2="${(cx + r2 * Math.cos(a)).toFixed(1)}" y2="${(cy + r2 * Math.sin(a)).toFixed(1)}" stroke="#9FB6E6" stroke-opacity="${major ? 0.9 : 0.4}" stroke-width="${major ? 3 : 1.5}" stroke-linecap="round"/>`;
  }).join('');

  // Rewind arc: from 1 o'clock back to 9 o'clock, counter-clockwise, with an arrowhead.
  const arcR = R - 34;
  const a0 = -Math.PI / 2 + Math.PI / 6; // 1 o'clock
  const a1 = Math.PI; // 9 o'clock
  const p = (a: number, r = arcR) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  const [sx, sy] = p(a0);
  const [ex, ey] = p(a1);
  const rewind = `<path d="M${sx.toFixed(1)} ${sy.toFixed(1)} A ${arcR} ${arcR} 0 0 0 ${ex.toFixed(1)} ${ey.toFixed(1)}" fill="none" stroke="url(#violet)" stroke-width="10" stroke-linecap="round"/>
    <path d="M${(ex - 16).toFixed(1)} ${(ey - 14).toFixed(1)} L${ex.toFixed(1)} ${(ey + 8).toFixed(1)} L${(ex + 18).toFixed(1)} ${(ey - 12).toFixed(1)}" fill="none" stroke="#C7B8FF" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`;

  // Hands: pointing at about 10:10, like a watch at rest.
  const hand = (a: number, len: number, w: number, color: string) => {
    const [hx, hy] = p(a, len);
    return `<line x1="${cx}" y1="${cy}" x2="${hx.toFixed(1)}" y2="${hy.toFixed(1)}" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>`;
  };
  const hands = hand(-Math.PI / 2 - (2 / 12) * Math.PI * 2, 56, 7, '#F2F6FF') + hand(-Math.PI / 2 + (2 / 12) * Math.PI * 2, 80, 4, '#F2F6FF');

  // The track: cards from past (left, faint) to the present (under the dial).
  const trackY = 378;
  const cardW = 74, cardH = 46;
  const cards = [
    { x: 560, state: 'done' }, { x: 650, state: 'done' }, { x: 740, state: 'done' },
    { x: 830, state: 'progress' }, { x: 920, state: 'progress' }, { x: 1010, state: 'todo' },
    { x: 1100, state: 'todo' }, { x: 1190, state: 'todo' },
  ];
  const card = (x: number, y: number, state: string, opacity: number, dashed = false) => {
    const stroke = state === 'done' ? '#6FD3A6' : state === 'progress' ? '#7FB0FF' : '#9FB6E6';
    return `<g opacity="${opacity}">
      <rect x="${x - cardW / 2}" y="${y - cardH / 2}" width="${cardW}" height="${cardH}" rx="8" fill="#1C3A78" stroke="${dashed ? '#C7B8FF' : stroke}" stroke-width="2" ${dashed ? 'stroke-dasharray="5 4"' : ''}/>
      <rect x="${x - cardW / 2 + 10}" y="${y - 11}" width="34" height="5" rx="2.5" fill="#D6E2FF" fill-opacity="0.8"/>
      <rect x="${x - cardW / 2 + 10}" y="${y + 1}" width="48" height="4" rx="2" fill="#D6E2FF" fill-opacity="0.35"/>
      ${state === 'done'
        ? `<path d="M${x + 18} ${y + 8} l5 5 l9 -11" fill="none" stroke="#6FD3A6" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`
        : `<circle cx="${x + 24}" cy="${y + 10}" r="5" fill="${stroke}" fill-opacity="0.9"/>`}
    </g>`;
  };
  const track = `<line x1="500" y1="${trackY}" x2="${W - 40}" y2="${trackY}" stroke="#9FB6E6" stroke-opacity="0.35" stroke-width="2"/>
    ${Array.from({ length: 24 }, (_, i) => `<circle cx="${510 + i * 31}" cy="${trackY}" r="2" fill="#9FB6E6" fill-opacity="0.5"/>`).join('')}`;
  const cardRow = cards.map((c, i) => card(c.x, trackY - 34, c.state, 0.45 + (i / cards.length) * 0.55)).join('');

  // The what-if branch: a dashed violet fork leaving the track and finishing earlier.
  const forkY = trackY - 112;
  const forkTop = trackY - 34 - cardH / 2;
  const fork = `<path d="M650 ${forkTop - 4} C 650 ${forkY + 10} 670 ${forkY} 705 ${forkY} L 742 ${forkY}" fill="none" stroke="#C7B8FF" stroke-width="2.5" stroke-dasharray="7 6"/>
    ${card(742 + cardW / 2, forkY, 'done', 0.95, true)}
    <circle cx="650" cy="${forkTop - 4}" r="5" fill="#C7B8FF"/>
    <text x="${742 + cardW + 10}" y="${forkY + 5}" font-size="14" fill="#C7B8FF">what if</text>`;

  // Playhead: the present moment, a violet beam down through the dial to the track.
  const playhead = `<line x1="${cx}" y1="${cy + R + 6}" x2="${cx}" y2="${trackY - 34 - cardH / 2 - 8}" stroke="#C7B8FF" stroke-width="3" stroke-linecap="round" stroke-dasharray="2 7"/>`;

  // Star dust.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const stars = Array.from({ length: 70 }, () => `<circle cx="${(rnd() * W).toFixed(0)}" cy="${(rnd() * H).toFixed(0)}" r="${(rnd() * 1.4 + 0.3).toFixed(1)}" fill="#FFFFFF" fill-opacity="${(rnd() * 0.35 + 0.08).toFixed(2)}"/>`).join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">
  <defs>
    <radialGradient id="bg" cx="78%" cy="40%" r="80%">
      <stop offset="0" stop-color="#24418A"/>
      <stop offset="0.55" stop-color="#152B5E"/>
      <stop offset="1" stop-color="#0E1D44"/>
    </radialGradient>
    <radialGradient id="glow" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#8E7BFF" stop-opacity="0.45"/>
      <stop offset="1" stop-color="#8E7BFF" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="violet" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#E2D9FF"/>
      <stop offset="1" stop-color="#9C86FF"/>
    </linearGradient>
    <linearGradient id="face" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2A4C9A"/>
      <stop offset="1" stop-color="#18336F"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  ${stars}
  <circle cx="${cx}" cy="${cy}" r="${R + 70}" fill="url(#glow)"/>
  ${track}
  ${fork}
  ${cardRow}
  ${playhead}
  <circle cx="${cx}" cy="${cy}" r="${R + 10}" fill="none" stroke="#9FB6E6" stroke-opacity="0.25" stroke-width="2"/>
  <circle cx="${cx}" cy="${cy}" r="${R}" fill="url(#face)" stroke="#BFD0F5" stroke-opacity="0.7" stroke-width="3"/>
  ${ticks}
  ${rewind}
  ${hands}
  <circle cx="${cx}" cy="${cy}" r="11" fill="#C7B8FF"/>
  <circle cx="${cx}" cy="${cy}" r="4" fill="#152B5E"/>

  <text x="72" y="150" font-size="64" font-weight="700" fill="#F5F8FF" letter-spacing="-1.5">Jira Time Machine</text>
  <text x="74" y="198" font-size="24" fill="#C9D6EE">Replay any Jira project day by day.</text>
  <text x="74" y="232" font-size="24" fill="#C9D6EE">Then ask what if.</text>
  <rect x="74" y="266" width="318" height="34" rx="17" fill="#FFFFFF" fill-opacity="0.08" stroke="#C7B8FF" stroke-opacity="0.5"/>
  <text x="233" y="289" font-size="15" fill="#E4DDFF" text-anchor="middle">Forge app for Jira with a Rovo agent</text>
  <text x="74" y="${H - 34}" font-size="14" fill="#8FA3C7">Atlassian Codegeist 2026</text>
</svg>`;
}
