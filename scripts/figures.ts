/**
 * Renders the README banner and figures from the generated sample history, so they always match the engine.
 * Run with `npm run figures`. Output: docs/figures/*.svg and *.png.
 */
import { Resvg } from '@resvg/resvg-js';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildTimeline, changesOn, compareSprints, dayKey, finishedAt, projectOnDay, sprintReport, sprintStory, whatIf, whatIfSummary } from '../src/engine';
import { buildSample } from '../src/engine/sample';
import { packTimeline } from '../src/engine/pack';
import { illustratedBanner } from './banner';

const OUT = join(__dirname, '..', 'docs', 'figures');
const FONT = "Inter, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";
const C = {
  ink: '#172B4D',
  muted: '#5E6C84',
  faint: '#8993A4',
  grid: '#DFE1E6',
  band: '#F4F5F7',
  bandAlt: '#EBECF0',
  blue: '#0C66E4',
  purple: '#6E5DC6',
  purpleSoft: '#DFD8FD',
  green: '#1F845A',
  bar: '#44546F',
};

const sample = buildSample('TMDEMO');
const t = buildTimeline(sample.issues, sample.events, sample.fields);
const now = Date.parse('2026-12-20T20:00:00Z');
const DAY0 = Date.parse('2026-11-02T16:00:00Z');
const day = (d: number) => DAY0 + Math.round(d * 86_400_000);
const scenario = whatIf(t, { issue: 'TMDEMO-12', at: day(17) }, sample.sprints);

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const fmtDay = (ms: number) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' });

function days(): string[] {
  const out: string[] = [];
  for (let ms = Date.parse(`${dayKey(t.start)}T00:00:00Z`); ms <= now; ms += 86_400_000) out.push(new Date(ms).toISOString().slice(0, 10));
  return out;
}

function save(name: string, svg: string, width: number) {
  writeFileSync(join(OUT, `${name}.svg`), svg);
  const png = new Resvg(svg, {
    fitTo: { mode: 'width', value: width * 2 },
    font: { loadSystemFonts: true, defaultFontFamily: 'Inter' },
  }).render().asPng();
  writeFileSync(join(OUT, `${name}.png`), png);
  console.log(`wrote ${name}.svg and ${name}.png`);
}

/* ---------- Banner: the real daily activity of the sample project, scrubbed to the blocker. ---------- */
function banner() {
  const W = 1280, H = 360;
  const ds = days();
  const counts = ds.map((d) => changesOn(t, d).length);
  const max = Math.max(...counts);
  const x0 = 72, x1 = W - 72, base = 300, top = 196;
  const step = (x1 - x0) / ds.length;
  const play = ds.indexOf(dayKey(day(20)));
  const bars = counts
    .map((c, i) => {
      const h = c ? Math.max(4, (c / max) * (base - top)) : 2;
      const past = i <= play;
      return `<rect x="${(x0 + i * step + step * 0.18).toFixed(1)}" y="${(base - h).toFixed(1)}" width="${(step * 0.64).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${past ? '#A9C4F5' : '#4A6697'}"/>`;
    })
    .join('');
  const bands = sample.sprints
    .map((s, n) => {
      const a = ds.indexOf(dayKey(s.startAt));
      const b = ds.indexOf(dayKey(Math.min(s.completeAt ?? s.endAt, now)));
      const end = b < 0 ? ds.length - 1 : b;
      return `<rect x="${(x0 + a * step).toFixed(1)}" y="${top - 26}" width="${((end - a + 1) * step).toFixed(1)}" height="${base - top + 34}" rx="6" fill="#FFFFFF" fill-opacity="${n % 2 ? 0.05 : 0.09}"/>
      <text x="${(x0 + a * step + 8).toFixed(1)}" y="${top - 10}" font-size="13" font-weight="600" fill="#C9D6EE">${esc(s.name)}</text>`;
    })
    .join('');
  const px = x0 + play * step + step / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">
  <rect width="${W}" height="${H}" fill="#14294F"/>
  <text x="${x0}" y="92" font-size="54" font-weight="700" fill="#F5F8FF" letter-spacing="-1">Jira Time Machine</text>
  <text x="${x0}" y="130" font-size="22" fill="#C9D6EE">Replay any Jira project day by day. Then ask what if.</text>
  ${bands}
  ${bars}
  <line x1="${px.toFixed(1)}" x2="${px.toFixed(1)}" y1="${top - 34}" y2="${base + 12}" stroke="#B9A8FF" stroke-width="4" stroke-linecap="round"/>
  <circle cx="${px.toFixed(1)}" cy="${base + 12}" r="7" fill="#B9A8FF"/>
  <text x="${(px + 14).toFixed(1)}" y="${base + 40}" font-size="14" fill="#E4DDFF">${fmtDay(day(20))}: three issues wait on one blocker</text>
  <text x="${W - 72}" y="${base + 40}" font-size="13" fill="#8FA3C7" text-anchor="end">Forge app for Jira · Codegeist 2026</text>
</svg>`;
}

/* ---------- Figure 1: what the scrubber shows. ---------- */
function activity() {
  const W = 960, H = 270;
  const ds = days();
  const counts = ds.map((d) => changesOn(t, d).length);
  const max = Math.max(...counts);
  const x0 = 56, x1 = W - 24, base = 210, top = 96;
  const step = (x1 - x0) / ds.length;
  const bars = counts
    .map((c, i) => (c ? `<rect x="${(x0 + i * step + step * 0.15).toFixed(1)}" y="${(base - (c / max) * (base - top)).toFixed(1)}" width="${(step * 0.7).toFixed(1)}" height="${((c / max) * (base - top)).toFixed(1)}" fill="${C.bar}"/>` : ''))
    .join('');
  const bands = sample.sprints
    .map((s, n) => {
      const a = ds.indexOf(dayKey(s.startAt));
      const b = ds.indexOf(dayKey(Math.min(s.completeAt ?? s.endAt, now)));
      const end = b < 0 ? ds.length - 1 : b;
      return `<rect x="${(x0 + a * step).toFixed(1)}" y="${top - 30}" width="${((end - a + 1) * step).toFixed(1)}" height="${base - top + 30}" fill="${n % 2 ? C.bandAlt : C.band}"/>
      <text x="${(x0 + a * step + 6).toFixed(1)}" y="${top - 14}" font-size="12" font-weight="600" fill="${C.muted}">${esc(s.name)}</text>`;
    })
    .join('');
  const ticks = ds
    .map((d, i) => (d.endsWith('-01') || d.endsWith('-15') ? `<text x="${(x0 + (i + 0.5) * step).toFixed(1)}" y="${base + 20}" font-size="12" fill="${C.faint}" text-anchor="middle">${fmtDay(Date.parse(`${d}T20:00:00Z`))}</text>` : ''))
    .join('');
  const busiest = counts.indexOf(max);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">
  <rect width="${W}" height="${H}" fill="#FFFFFF"/>
  <text x="24" y="30" font-size="17" font-weight="600" fill="${C.ink}">${t.changes.length} tracked changes across four sprints, one bar per day</text>
  <text x="24" y="50" font-size="13" fill="${C.muted}">Sample project. The busiest day, ${fmtDay(Date.parse(`${ds[busiest]}T20:00:00Z`))}, had ${max} changes. Drag across these bars in the app to replay the board.</text>
  ${bands}${bars}
  <line x1="${x0}" x2="${x1}" y1="${base}" y2="${base}" stroke="${C.grid}"/>
  ${ticks}
  <text x="${x0 - 8}" y="${top + 4}" font-size="11" fill="${C.faint}" text-anchor="end">${max}</text>
  <text x="${x0 - 8}" y="${base + 4}" font-size="11" fill="${C.faint}" text-anchor="end">0</text>
</svg>`;
}

/* ---------- Figure 2: the what-if on sprint 2's burndown. ---------- */
function burndown() {
  const W = 960, H = 380;
  const s2 = sample.sprints[1];
  const real = sprintReport(t, s2, now);
  const alt = sprintReport(scenario.timeline, s2, now);
  const pts = real.burndown;
  const t0 = pts[0].at, t1 = pts[pts.length - 1].at;
  const top = Math.max(...pts.map((p) => p.scope), ...alt.burndown.map((p) => p.scope));
  const x0 = 64, x1 = W - 200, y0 = 84, yb = H - 56;
  const X = (ms: number) => x0 + ((ms - t0) / (t1 - t0)) * (x1 - x0);
  const Y = (v: number) => y0 + (1 - v / top) * (yb - y0);
  const path = (series: typeof pts, key: 'remaining' | 'scope') => series.map((p, i) => `${i ? 'L' : 'M'}${X(p.at).toFixed(1)} ${Y(p[key]).toFixed(1)}`).join('');
  const lastReal = pts[pts.length - 1].remaining;
  const lastAlt = alt.burndown[alt.burndown.length - 1].remaining;
  const blockerReal = finishedAt(t, 'TMDEMO-12')!;
  const yTicks = [0, 10, 20, 30, 40, 50].filter((v) => v <= top);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">
  <rect width="${W}" height="${H}" fill="#FFFFFF"/>
  <text x="24" y="30" font-size="17" font-weight="600" fill="${C.ink}">If the token blocker had closed on ${fmtDay(day(17))}, Sprint 2 would end with ${lastAlt} points open, not ${lastReal}</text>
  <text x="24" y="52" font-size="13" fill="${C.muted}">Sprint 2 burndown, story points. The blocker really closed on ${fmtDay(blockerReal)}; two issues waiting on it move earlier by the same gap.</text>
  ${yTicks.map((v) => `<line x1="${x0}" x2="${x1}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="${C.grid}"/><text x="${x0 - 8}" y="${(Y(v) + 4).toFixed(1)}" font-size="11" fill="${C.faint}" text-anchor="end">${v}</text>`).join('')}
  <path d="${path(pts, 'scope')}" fill="none" stroke="${C.faint}" stroke-width="1.5"/>
  <line x1="${X(t0)}" y1="${Y(real.committed)}" x2="${X(t1)}" y2="${Y(0)}" stroke="${C.faint}" stroke-dasharray="4 4"/>
  <path d="${path(pts, 'remaining')}" fill="none" stroke="${C.blue}" stroke-width="2.5"/>
  <path d="${path(alt.burndown, 'remaining')}" fill="none" stroke="${C.purple}" stroke-width="2.5" stroke-dasharray="6 4"/>
  <line x1="${X(day(17)).toFixed(1)}" x2="${X(day(17)).toFixed(1)}" y1="${y0}" y2="${yb}" stroke="${C.purple}" stroke-opacity="0.35"/>
  <line x1="${X(day(18.3)).toFixed(1)}" x2="${X(day(18.3)).toFixed(1)}" y1="${y0}" y2="${yb}" stroke="${C.faint}" stroke-opacity="0.5"/>
  <text x="${(X(day(19.4)) + 6).toFixed(1)}" y="${(Y(top) + 22).toFixed(1)}" font-size="12" fill="${C.muted}">14 points added mid-sprint</text>
  <text x="${(X(day(17)) - 6).toFixed(1)}" y="${(Y(top) + 22).toFixed(1)}" font-size="12" fill="${C.purple}" text-anchor="end">what-if: blocker done</text>
  ${[t0, (t0 + t1) / 2, t1].map((ms) => `<text x="${X(ms).toFixed(1)}" y="${yb + 20}" font-size="12" fill="${C.faint}" text-anchor="middle">${fmtDay(ms)}</text>`).join('')}
  <g font-size="13">
    <line x1="${x1 + 24}" x2="${x1 + 52}" y1="${y0 + 8}" y2="${y0 + 8}" stroke="${C.blue}" stroke-width="2.5"/><text x="${x1 + 60}" y="${y0 + 12}" fill="${C.ink}">What happened</text>
    <line x1="${x1 + 24}" x2="${x1 + 52}" y1="${y0 + 32}" y2="${y0 + 32}" stroke="${C.purple}" stroke-width="2.5" stroke-dasharray="6 4"/><text x="${x1 + 60}" y="${y0 + 36}" fill="${C.ink}">What if</text>
    <line x1="${x1 + 24}" x2="${x1 + 52}" y1="${y0 + 56}" y2="${y0 + 56}" stroke="${C.faint}" stroke-width="1.5"/><text x="${x1 + 60}" y="${y0 + 60}" fill="${C.ink}">Sprint scope</text>
    <line x1="${x1 + 24}" x2="${x1 + 52}" y1="${y0 + 80}" y2="${y0 + 80}" stroke="${C.faint}" stroke-dasharray="4 4"/><text x="${x1 + 60}" y="${y0 + 84}" fill="${C.ink}">Ideal line</text>
  </g>
</svg>`;
}

/* ---------- Figure 3: committed vs completed per sprint, real and what-if. ---------- */
function sprints() {
  const W = 960, H = 330;
  const diffs = compareSprints(t, scenario.timeline, sample.sprints, now);
  const max = Math.max(...diffs.map((d) => Math.max(d.before.committed + d.before.added, d.after.completed)));
  const x0 = 64, yb = H - 60, y0 = 80, group = (W - x0 - 220) / diffs.length, bw = 30;
  const Y = (v: number) => yb - (v / max) * (yb - y0);
  const bar = (x: number, v: number, fill: string, dash = false) =>
    `<rect x="${x.toFixed(1)}" y="${Y(v).toFixed(1)}" width="${bw}" height="${(yb - Y(v)).toFixed(1)}" fill="${dash ? '#FFFFFF' : fill}" ${dash ? `stroke="${fill}" stroke-width="2" stroke-dasharray="5 3"` : ''}/><text x="${(x + bw / 2).toFixed(1)}" y="${(Y(v) - 6).toFixed(1)}" font-size="12" fill="${C.ink}" text-anchor="middle">${v}</text>`;
  const groups = diffs
    .map((d, i) => {
      const gx = x0 + i * group + 16;
      return `${bar(gx, d.before.committed + d.before.added, C.faint)}${bar(gx + bw + 6, d.before.completed, C.blue)}${bar(gx + 2 * (bw + 6), d.after.completed, C.purple, true)}
      <text x="${(gx + 1.5 * bw + 6).toFixed(1)}" y="${yb + 22}" font-size="13" font-weight="600" fill="${C.ink}" text-anchor="middle">${esc(d.name)}</text>`;
    })
    .join('');
  const s2 = diffs[1];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">
  <rect width="${W}" height="${H}" fill="#FFFFFF"/>
  <text x="24" y="30" font-size="17" font-weight="600" fill="${C.ink}">Sprint 2 completes ${s2.after.completed} points in the what-if, up from ${s2.before.completed}</text>
  <text x="24" y="52" font-size="13" fill="${C.muted}">Story points per sprint in the sample project. The what-if closes the token blocker five days earlier.</text>
  <line x1="${x0}" x2="${W - 220}" y1="${yb}" y2="${yb}" stroke="${C.grid}"/>
  ${groups}
  <g font-size="13">
    <rect x="${W - 196}" y="${y0}" width="14" height="14" fill="${C.faint}"/><text x="${W - 174}" y="${y0 + 12}" fill="${C.ink}">Total scope</text>
    <rect x="${W - 196}" y="${y0 + 24}" width="14" height="14" fill="${C.blue}"/><text x="${W - 174}" y="${y0 + 36}" fill="${C.ink}">Completed</text>
    <rect x="${W - 196}" y="${y0 + 48}" width="14" height="14" fill="#FFFFFF" stroke="${C.purple}" stroke-width="2" stroke-dasharray="5 3"/><text x="${W - 174}" y="${y0 + 60}" fill="${C.ink}">Completed, what-if</text>
  </g>
</svg>`;
}

/* ---------- Figure 4: what the Rovo agent's actions return for the sample project. ---------- */
function agent() {
  const W = 960;
  const story = sprintStory(t, sample.sprints[1], now);
  const w = whatIfSummary(t, sample.sprints, 'TMDEMO-12', '2026-11-19', now);
  const day = projectOnDay(t, sample.sprints, '2026-11-20');
  const s2 = w.sprints.find((x) => x.sprint === 'Sprint 2')!;
  const md = (d: string) => new Date(`${d}T20:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const qa: Array<[string, string, string[]]> = [
    ['When did Sprint 2 go off track, and why?', 'explain-sprint', [
      `It went off track on ${md(story.offTrackOn!)}. ${story.reasons.map((r) => r[0].toUpperCase() + r.slice(1)).join('. ')}.`.split('. ').slice(0, 1)[0] + '.',
      ...story.reasons.map((r) => `${r[0].toUpperCase()}${r.slice(1)}.`),
      `It committed ${story.committed} points, added ${story.addedMidSprint} mid-sprint, finished ${story.completed} and carried ${story.carriedOver} over.`,
    ]],
    ['What was blocked on Nov 20?', 'state-on-date', [
      `${day.blocked.length} issues were waiting on ${day.blocked[0].waitsOn.join(', ')}: ${day.blocked.map((b) => b.issue).join(', ')}.`,
    ]],
    ['What if TMDEMO-12 had been done on Nov 19?', 'run-what-if', [
      `${w.moved.filter((m) => m.issue !== w.issue).map((m) => `${m.issue} would finish ${md(m.after!)} instead of ${md(m.before!)}`).join('; ')}.`,
      `Sprint 2 would complete ${s2.completedAfter} points instead of ${s2.completedBefore}, and ${w.noLongerCarried.join(', ')} would no longer carry over.`,
    ]],
  ];
  let y = 72;
  const blocks = qa.map(([q, action, lines]) => {
    const h = 50 + lines.length * 22;
    const out = `<g>
      <rect x="24" y="${y}" width="${W - 48}" height="${h}" rx="10" fill="#FFFFFF" stroke="${C.grid}"/>
      <text x="44" y="${y + 28}" font-size="15" font-weight="600" fill="${C.ink}">${esc(q)}</text>
      <rect x="${W - 64 - action.length * 8}" y="${y + 13}" width="${action.length * 8 + 20}" height="22" rx="11" fill="${C.purpleSoft}"/>
      <text x="${W - 54 - action.length * 4}" y="${y + 29}" font-size="12" fill="${C.purple}" text-anchor="middle" font-weight="600">${action}</text>
      ${lines.map((l, i) => `<text x="44" y="${y + 56 + i * 22}" font-size="14" fill="${C.muted}">${esc(l)}</text>`).join('')}
    </g>`;
    y += h + 14;
    return out;
  });
  const H = y + 10;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">
  <rect width="${W}" height="${H}" fill="#F7F8F9"/>
  <text x="24" y="34" font-size="17" font-weight="600" fill="${C.ink}">The Time Machine agent answers from replayed history, not guesses</text>
  <text x="24" y="56" font-size="13" fill="${C.muted}">Questions and the facts its three Rovo actions return for the sample project. Rovo words the final reply.</text>
  ${blocks.join('')}
</svg>`;
}

/* ---------- Figure 5: the page's download size against Forge's 5 MB front-end limit. ---------- */
function payload() {
  const W = 960, H = 340;
  const copies = [1, 8, 16, 32, 48, 64, 96, 128];
  const rows = copies.map((n) => {
    const issues = [], events = [];
    for (let i = 0; i < n; i++) {
      const s = buildSample(`P${i}X`);
      issues.push(...s.issues);
      events.push(...s.events);
    }
    const tl = buildTimeline(issues, events, sample.fields);
    return { n, changes: tl.changes.length, plain: JSON.stringify(tl).length / 1e6, packed: JSON.stringify(packTimeline(tl)).length / 1e6 };
  });
  const maxX = rows.at(-1)!.changes, maxY = Math.max(6, ...rows.map((r) => r.plain));
  const x0 = 70, x1 = W - 200, y0 = 80, yb = H - 56;
  const X = (v: number) => x0 + (v / maxX) * (x1 - x0);
  const Y = (v: number) => yb - (v / maxY) * (yb - y0);
  const line = (k: 'plain' | 'packed') => rows.map((r, i) => `${i ? 'L' : 'M'}${X(r.changes).toFixed(1)} ${Y(r[k]).toFixed(1)}`).join('');
  const limitAt = (k: 'plain' | 'packed') => {
    for (let i = 1; i < rows.length; i++) if (rows[i][k] > 5) {
      const a = rows[i - 1], b = rows[i];
      return Math.round(a.changes + ((5 - a[k]) / (b[k] - a[k])) * (b.changes - a.changes));
    }
    return null;
  };
  const plainLimit = limitAt('plain');
  const packedLimit = limitAt('packed');
  const per = rows.at(-1)!;
  const xt = [0, 5000, 10000, 15000, 20000, 25000].filter((v) => v <= maxX);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">
  <rect width="${W}" height="${H}" fill="#FFFFFF"/>
  <text x="24" y="30" font-size="17" font-weight="600" fill="${C.ink}">The packed timeline carries about ${(per.plain / per.packed).toFixed(1)} times as many changes under Forge's 5 MB limit</text>
  <text x="24" y="52" font-size="13" fill="${C.muted}">Download size of the replay timeline by number of changes, measured on copies of the sample project.${plainLimit ? ` Unpacked hits 5 MB near ${plainLimit.toLocaleString()} changes.` : ''}</text>
  ${[0, 1, 2, 3, 4, 5, 6].filter((v) => v <= maxY).map((v) => `<line x1="${x0}" x2="${x1}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="${C.grid}"/><text x="${x0 - 8}" y="${(Y(v) + 4).toFixed(1)}" font-size="11" fill="${C.faint}" text-anchor="end">${v} MB</text>`).join('')}
  <line x1="${x0}" x2="${x1}" y1="${Y(5).toFixed(1)}" y2="${Y(5).toFixed(1)}" stroke="#C9372C" stroke-dasharray="5 4"/>
  <text x="${x0 + 6}" y="${(Y(5) - 6).toFixed(1)}" font-size="12" fill="#C9372C">Forge front-end response limit</text>
  ${xt.map((v) => `<text x="${X(v).toFixed(1)}" y="${yb + 20}" font-size="12" fill="${C.faint}" text-anchor="middle">${v.toLocaleString()}</text>`).join('')}
  <text x="${(x0 + x1) / 2}" y="${yb + 40}" font-size="12" fill="${C.muted}" text-anchor="middle">changes in the project's history</text>
  <path d="${line('plain')}" fill="none" stroke="${C.faint}" stroke-width="2.5"/>
  <path d="${line('packed')}" fill="none" stroke="${C.blue}" stroke-width="2.5"/>
  <g font-size="13">
    <line x1="${x1 + 24}" x2="${x1 + 52}" y1="${y0 + 8}" y2="${y0 + 8}" stroke="${C.faint}" stroke-width="2.5"/><text x="${x1 + 60}" y="${y0 + 12}" fill="${C.ink}">Plain JSON</text>
    <line x1="${x1 + 24}" x2="${x1 + 52}" y1="${y0 + 32}" y2="${y0 + 32}" stroke="${C.blue}" stroke-width="2.5"/><text x="${x1 + 60}" y="${y0 + 36}" fill="${C.ink}">Packed${packedLimit ? '' : ', under 5 MB'}</text>
  </g>
</svg>`;
}

save('banner', illustratedBanner(), 1280);
save('banner-activity', banner(), 1280);
save('payload-size', payload(), 960);
save('agent-answers', agent(), 960);
save('activity', activity(), 960);
save('burndown-what-if', burndown(), 960);
save('sprints-what-if', sprints(), 960);
