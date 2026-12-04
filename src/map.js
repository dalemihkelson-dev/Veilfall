// Circular world split into four equal realms (top, right, bottom, left).
// The realms are separated by "the Veil": the two diagonals plus the central
// Heartland. Terrain is generated for one realm and rotated so every civ gets
// an identical start.
export const N = 31;
export const C = 15;

// terrain codes: . plains, f forest, h hills, d desert, ^ mountains, ~ water, * ruins (Heartland)
export const YIELD = {
  '.': [2, 1, 0], f: [1, 2, 0], h: [0, 2, 1], d: [0, 1, 1],
  '*': [1, 1, 3], '~': [1, 0, 1], '^': [0, 1, 0],
};
export const TERRAIN_NAME = { '.': 'plains', f: 'forest', h: 'hills', d: 'desert', '^': 'mountains', '~': 'water', '*': 'ruins' };
export const passable = (t) => t === '.' || t === 'f' || t === 'h' || t === 'd' || t === '*';
export const idx = (x, y) => y * N + x;
export const inBounds = (x, y) => x >= 0 && y >= 0 && x < N && y < N;
export const dist = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

// 0 top, 1 right, 2 bottom, 3 left, -1 veil / heartland
export function sectorOf(x, y) {
  const dx = x - C, dy = y - C;
  if (Math.hypot(dx, dy) <= 2.5) return -1;
  const d = Math.abs(dx) - Math.abs(dy);
  if (Math.abs(d) <= 1) return -1;
  if (d <= -2) return dy < 0 ? 0 : 2;
  return dx > 0 ? 1 : 3;
}

// Map any tile to its equivalent in the canonical (top) wedge.
function canonical(x, y) {
  let dx = x - C, dy = y - C;
  for (let k = 0; k < 4; k++) {
    if (dy < 0 && dx > dy && dx <= -dy) return [C + dx, C + dy];
    [dx, dy] = [dy, -dx];
  }
  return [C, C];
}

function smooth(a, passes) {
  let cur = a;
  for (let p = 0; p < passes; p++) {
    const nxt = new Array(N * N).fill(0);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let s = 0, n = 0;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (inBounds(x + ox, y + oy)) { s += cur[idx(x + ox, y + oy)]; n++; }
      }
      nxt[idx(x, y)] = s / n;
    }
    cur = nxt;
  }
  // normalise to 0..1
  const mn = Math.min(...cur), mx = Math.max(...cur);
  return cur.map((v) => (v - mn) / (mx - mn || 1));
}

export function generateMap(rng) {
  const elev = smooth(Array.from({ length: N * N }, rng), 3);
  const moist = smooth(Array.from({ length: N * N }, rng), 3);
  const coast = Array.from({ length: N * N }, rng);
  const base = new Array(N * N).fill('~');
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = idx(x, y);
    const r = Math.hypot(x - C, y - C);
    if (r <= 2.5) { base[i] = '*'; continue; }
    if (r > 13.2 + coast[i] * 1.6) { base[i] = '~'; continue; }
    const e = elev[i], m = moist[i];
    let t = '.';
    if (e < 0.12) t = '~';
    else if (e > 0.86) t = '^';
    else if (e > 0.68) t = 'h';
    else if (m > 0.6) t = 'f';
    else if (m < 0.22) t = 'd';
    base[i] = t;
  }
  // Capital of the top realm, plus a guaranteed road to the Heartland.
  const cap = [C, C - 9];
  for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
    const i = idx(cap[0] + ox, cap[1] + oy);
    if (!passable(base[i])) base[i] = ox === 0 && oy === 0 ? '.' : 'f';
  }
  base[idx(cap[0], cap[1])] = '.';
  for (let y = cap[1]; y <= C; y++) if (!passable(base[idx(C, y)])) base[idx(C, y)] = '.';
  // Also make sure the top realm can reach both neighbouring diagonals.
  for (let k = 1; k <= 6; k++) {
    for (const s of [-1, 1]) {
      const x = C + s * (k + 2), y = C - (k + 3);
      if (inBounds(x, y) && base[idx(x, y)] === '^') base[idx(x, y)] = 'h';
    }
  }

  const terrain = new Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const [cx, cy] = canonical(x, y);
    terrain[idx(x, y)] = base[idx(cx, cy)];
  }
  terrain[idx(C, C)] = '*';
  const capitals = [[C, C - 9], [C + 9, C], [C, C + 9], [C - 9, C]];
  return { n: N, terrain, capitals };
}
