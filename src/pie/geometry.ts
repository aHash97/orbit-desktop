export const OUTER_R = 160;
export const INNER_R = 62;
export const ICON_R = 108;
export const GAP = (Math.PI / 180) * 3;

const RING_BAND = 80;
const RING_GAP = 4;
const MIN_ARC_SPACING = 66;

export type Wedge = {
  index: number;
  ring: number;
  r0: number;
  r1: number;
  iconR: number;
  a0: number;
  a1: number;
  mid: number;
  iconX: number;
  iconY: number;
};

export type SafeArc = {
  start: number;
  span: number;
  isFull: boolean;
};

export function polar(cx: number, cy: number, r: number, a: number): [number, number] {
  return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
}

export function computeSafeArc(
  cx: number,
  cy: number,
  width: number,
  height: number,
  radius = OUTER_R + 18,
  margin = 8,
  dockSide?: "top" | "bottom" | "left" | "right" | null,
): SafeArc {
  const N = 360;
  const step = (Math.PI * 2) / N;
  const safe = new Array<boolean>(N);
  let safeCount = 0;

  for (let i = 0; i < N; i++) {
    const a = i * step;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const x = cx + cos * radius;
    const y = cy + sin * radius;
    let ok = x >= margin && x <= width - margin && y >= margin && y <= height - margin;
    if (ok && dockSide === "top" && sin < 0.28) ok = false;
    if (ok && dockSide === "bottom" && sin > -0.28) ok = false;
    if (ok && dockSide === "left" && cos < 0.28) ok = false;
    if (ok && dockSide === "right" && cos > -0.28) ok = false;
    safe[i] = ok;
    if (ok) safeCount++;
  }

  if (safeCount === N) {
    return { start: -Math.PI / 2, span: Math.PI * 2, isFull: true };
  }

  let bestLen = 0;
  let bestStart = 0;
  let curLen = 0;
  let curStart = 0;

  for (let i = 0; i < N * 2; i++) {
    if (safe[i % N]) {
      if (curLen === 0) curStart = i;
      curLen++;
      if (curLen > bestLen && curLen <= N) {
        bestLen = curLen;
        bestStart = curStart;
      }
    } else {
      curLen = 0;
    }
  }

  if (bestLen === 0) {
    const openAngle = Math.atan2(height / 2 - cy, width / 2 - cx);
    const span = Math.PI * 0.6;
    return { start: openAngle - span / 2, span, isFull: false };
  }

  let start = (bestStart % N) * step;
  let span = bestLen * step;
  if (span < Math.PI * 0.55) {
    const mid = start + span / 2;
    span = Math.PI * 0.55;
    start = mid - span / 2;
  }
  return { start, span, isFull: false };
}

export function wedgePath(
  cx: number,
  cy: number,
  r0: number,
  r1: number,
  a0: number,
  a1: number,
): string {
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = polar(cx, cy, r1, a0);
  const [x1, y1] = polar(cx, cy, r1, a1);
  const [x2, y2] = polar(cx, cy, r0, a1);
  const [x3, y3] = polar(cx, cy, r0, a0);
  return `M ${x0} ${y0} A ${r1} ${r1} 0 ${large} 1 ${x1} ${y1} L ${x2} ${y2} A ${r0} ${r0} 0 ${large} 0 ${x3} ${y3} Z`;
}

export function fanBackdropPath(
  cx: number,
  cy: number,
  rOuter: number,
  arc: SafeArc,
): string {
  const pad = Math.min(0.05, (Math.PI * 2 - arc.span) / 4);
  const a0 = arc.start - pad;
  const a1 = arc.start + arc.span + pad;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = polar(cx, cy, rOuter, a0);
  const [x1, y1] = polar(cx, cy, rOuter, a1);
  return `M ${cx} ${cy} L ${x0} ${y0} A ${rOuter} ${rOuter} 0 ${large} 1 ${x1} ${y1} Z`;
}

export function layoutWedges(count: number, arc?: SafeArc): Wedge[] {
  const n = Math.max(count, 1);
  const isFull = !arc || arc.isFull;
  const span = isFull ? Math.PI * 2 : arc.span;

  // Single ring when full circle or when all items fit comfortably in one ring.
  const singleCap = isFull ? 12 : Math.max(1, Math.floor((112 * span) / MIN_ARC_SPACING));
  if (n <= singleCap) {
    const sweep = span / n;
    const gap = n === 1 ? (isFull ? 0.04 : 0) : Math.min(GAP, sweep * 0.16);
    const origin = isFull ? -Math.PI / 2 - sweep / 2 : arc.start;
    const iconR = n <= 4 && isFull ? 110 : n <= 8 && isFull ? 112 : 114;

    return Array.from({ length: n }, (_, i) => {
      const start = origin + i * sweep;
      const a0 = start + gap / 2;
      const a1 = start + sweep - gap / 2;
      const mid = (a0 + a1) / 2;
      const [iconX, iconY] = polar(0, 0, iconR, mid);
      return {
        index: i,
        ring: 0,
        r0: INNER_R,
        r1: OUTER_R,
        iconR,
        a0,
        a1,
        mid,
        iconX,
        iconY,
      };
    });
  }

  // Multi-ring concentric fan for dense edge/corner layouts (supports up to 12+ items).
  const wedges: Wedge[] = [];
  let ringCounts: number[];
  if (span < Math.PI * 0.9) {
    if (n <= 7) {
      const inner = Math.min(3, Math.floor(n / 2));
      ringCounts = [inner, n - inner];
    } else if (n <= 9) {
      ringCounts = [3, n - 3];
    } else {
      ringCounts = [3, 4, n - 7];
    }
  } else {
    ringCounts = [];
    let remaining = n;
    let r = 0;
    while (remaining > 0) {
      const iconR = INNER_R + r * (RING_BAND + RING_GAP) + RING_BAND / 2;
      const cap = Math.max(2, Math.floor((iconR * span) / MIN_ARC_SPACING));
      const take = r >= 2 ? remaining : Math.min(remaining, cap);
      ringCounts.push(take);
      remaining -= take;
      r++;
    }
  }

  let itemIdx = 0;
  for (let ring = 0; ring < ringCounts.length; ring++) {
    const take = ringCounts[ring];
    const r0 = INNER_R + ring * (RING_BAND + RING_GAP);
    const r1 = r0 + RING_BAND;
    const iconR = (r0 + r1) / 2;
    const sweep = span / take;
    const gap = take === 1 ? 0 : Math.min(GAP, sweep * 0.16);

    for (let j = 0; j < take; j++) {
      const start = (arc?.start ?? -Math.PI / 2) + j * sweep;
      const a0 = start + gap / 2;
      const a1 = start + sweep - gap / 2;
      const mid = (a0 + a1) / 2;
      const [iconX, iconY] = polar(0, 0, iconR, mid);
      wedges.push({
        index: itemIdx++,
        ring,
        r0,
        r1,
        iconR,
        a0,
        a1,
        mid,
        iconX,
        iconY,
      });
    }
  }

  return wedges;
}

export function maxRingOuterR(wedges: Wedge[]): number {
  let maxR = OUTER_R;
  for (const w of wedges) {
    if (w.r1 > maxR) maxR = w.r1;
  }
  return maxR;
}

export function hitWedge(
  x: number,
  y: number,
  cx: number,
  cy: number,
  wedges: Wedge[],
): number | null {
  const dx = x - cx;
  const dy = y - cy;
  const dist = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  for (const w of wedges) {
    if (dist < w.r0 || dist > w.r1 + 12) continue;
    let a0 = w.a0;
    let a1 = w.a1;
    let a = angle;
    while (a < a0) a += Math.PI * 2;
    while (a0 > a1) a1 += Math.PI * 2;
    if (a >= a0 && a <= a1) return w.index;
  }
  return null;
}

export function hitCenter(x: number, y: number, cx: number, cy: number): boolean {
  return Math.hypot(x - cx, y - cy) <= INNER_R - 4;
}
