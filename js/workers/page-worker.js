/* ==========================================================================
   Toolkit Pro — page cleaning worker for Image to Text
   Finds the sheet in a photo, flattens its perspective, straightens the lines,
   evens out shadows and brings the letters to the size the reader likes.
   Works on plain arrays so the checks in tests/ can run the same code.
   ========================================================================== */
'use strict';

const TEXT_HEIGHT = 34;           // letter body the recogniser reads best, in pixels

/* ---- Array helpers ---------------------------------------------------------- */
function toGray(rgba) {
  const out = new Uint8ClampedArray(rgba.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 150 + rgba[i * 4 + 2] * 29) >> 8;
  return out;
}

/** Shrinks by a whole number, averaging each block. */
function shrink(src, w, h, f) {
  if (f <= 1) return { data: src, w, h };
  const W = Math.floor(w / f), H = Math.floor(h / f), out = new Uint8ClampedArray(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let j = 0; j < f; j++) for (let i = 0, o = (y * f + j) * w + x * f; i < f; i++) s += src[o + i];
      out[y * W + x] = s / (f * f);
    }
  }
  return { data: out, w: W, h: H };
}

function blur(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  const run = (from, to, n, lines, step, jump) => {
    for (let l = 0; l < lines; l++) {
      const b = l * jump;
      let s = 0, c = 0;
      for (let i = 0; i <= Math.min(r, n - 1); i++) { s += from[b + i * step]; c++; }
      for (let i = 0; i < n; i++) {
        to[b + i * step] = s / c;
        if (i + r + 1 < n) { s += from[b + (i + r + 1) * step]; c++; }
        if (i >= r) { s -= from[b + (i - r) * step]; c--; }
      }
    }
  };
  run(src, tmp, w, h, 1, w);
  run(tmp, out, h, w, w, 1);
  return out;
}

/* ---- The sheet of paper ------------------------------------------------------- */

/** Corners of a page lying on a different surface, or null when the page fills the picture. */
function findSheet(gray, w, h) {
  const f = Math.max(1, Math.round(Math.max(w, h) / 420));
  const s = shrink(gray, w, h, f), W = s.w, H = s.h;
  const g = blur(s.data, W, H, 1);
  const mag = new Float32Array(W * H), dir = new Float32Array(W * H);
  let total = 0;
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const o = y * W + x;
      const gx = g[o - W + 1] + 2 * g[o + 1] + g[o + W + 1] - g[o - W - 1] - 2 * g[o - 1] - g[o + W - 1];
      const gy = g[o + W - 1] + 2 * g[o + W] + g[o + W + 1] - g[o - W - 1] - 2 * g[o - W] - g[o - W + 1];
      mag[o] = Math.hypot(gx, gy); dir[o] = Math.atan2(gy, gx); total += mag[o];
    }
  }
  const limit = Math.max(24, total / (W * H) * 1.6);

  // Lines by voting (Hough); each edge point votes only near its own direction
  const TURNS = 180, reach = Math.ceil(Math.hypot(W, H)), votes = new Float32Array(TURNS * (2 * reach + 1));
  const cos = [], sin = [];
  for (let t = 0; t < TURNS; t++) { cos.push(Math.cos(t * Math.PI / TURNS)); sin.push(Math.sin(t * Math.PI / TURNS)); }
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const o = y * W + x;
      if (mag[o] < limit) continue;
      const t0 = Math.round(dir[o] * TURNS / Math.PI);
      for (let k = -4; k <= 4; k++) {
        const t = ((t0 + k) % TURNS + TURNS) % TURNS;
        votes[t * (2 * reach + 1) + Math.round(x * cos[t] + y * sin[t]) + reach] += Math.min(mag[o], 200);
      }
    }
  }
  const pick = upright => {
    const found = [];
    const copy = [];
    for (let t = 0; t < TURNS; t++) {
      const flat = Math.abs(t - 90) <= 35, vertical = t <= 35 || t >= 145;
      if (upright ? !vertical : !flat) continue;
      for (let r = 0; r <= 2 * reach; r++) { const v = votes[t * (2 * reach + 1) + r]; if (v > 0) copy.push([v, t, r - reach]); }
    }
    copy.sort((a, b) => b[0] - a[0]);
    const middle = ([, t, r]) => (upright ? (r - H / 2 * sin[t]) / cos[t] : (r - W / 2 * cos[t]) / sin[t]);
    for (const c of copy) {
      if (found.length >= 12) break;
      if (found.every(o => { const dt = Math.abs(o[1] - c[1]); return Math.abs(middle(o) - middle(c)) > 7 || Math.min(dt, TURNS - dt) > 6; })) found.push(c);
      if (c[0] < copy[0][0] * 0.12) break;
    }
    return found.map(c => ({ t: c[1], r: c[2], at: middle(c) })).sort((a, b) => a.at - b.at);
  };
  const across = pick(false), upright = pick(true);
  const meet = (a, b) => {
    const d = cos[a.t] * sin[b.t] - sin[a.t] * cos[b.t];
    return [(a.r * sin[b.t] - b.r * sin[a.t]) / d, (b.r * cos[a.t] - a.r * cos[b.t]) / d];
  };
  const value = (x, y) => g[Math.max(0, Math.min(H - 1, Math.round(y))) * W + Math.max(0, Math.min(W - 1, Math.round(x)))];
  /** How much of a side is a real edge, and whether paper is brighter than what surrounds it. */
  const side = (a, b, nx, ny) => {
    let hit = 0, lift = 0, n = 0;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), steps = Math.max(12, Math.round(len / 4));
    for (let i = 1; i < steps; i++) {
      const x = a[0] + (b[0] - a[0]) * i / steps, y = a[1] + (b[1] - a[1]) * i / steps;
      if (x < 2 || y < 2 || x > W - 3 || y > H - 3) continue;
      n++;
      let best = 0;
      for (let k = -2; k <= 2; k++) { const o = Math.round(y + ny * k) * W + Math.round(x + nx * k); if (mag[o] > best) best = mag[o]; }
      if (best >= limit * 0.8) hit++;
      lift += value(x + nx * 6, y + ny * 6) - value(x - nx * 6, y - ny * 6);
    }
    return n < steps * 0.4 ? { hit: 0, lift: 0 } : { hit: hit / n, lift: lift / n };
  };
  let best = null;
  for (let i = 0; i < across.length; i++) for (let j = i + 1; j < across.length; j++) {
    if (across[j].at - across[i].at < H * 0.35) continue;
    for (let k = 0; k < upright.length; k++) for (let l = k + 1; l < upright.length; l++) {
      if (upright[l].at - upright[k].at < W * 0.35) continue;
      const q = [meet(across[i], upright[k]), meet(across[i], upright[l]), meet(across[j], upright[l]), meet(across[j], upright[k])];
      if (q.some(([x, y]) => !(x > -W * 0.06 && x < W * 1.06 && y > -H * 0.06 && y < H * 1.06))) continue;
      let area = 0, square = true;
      for (let c = 0; c < 4; c++) {
        const p = q[c], n = q[(c + 1) % 4], m = q[(c + 3) % 4];
        area += p[0] * n[1] - n[0] * p[1];
        const u = [n[0] - p[0], n[1] - p[1]], v = [m[0] - p[0], m[1] - p[1]];
        const angle = Math.acos((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v)));
        if (!(angle > 0.95 && angle < 2.2)) square = false;
      }
      area /= 2;
      if (!square || area < W * H * 0.25) continue;
      const cx = q.reduce((a, p) => a + p[0], 0) / 4, cy = q.reduce((a, p) => a + p[1], 0) / 4;
      const sides = q.map((p, c) => {
        const n = q[(c + 1) % 4], len = Math.hypot(n[0] - p[0], n[1] - p[1]);
        let nx = -(n[1] - p[1]) / len, ny = (n[0] - p[0]) / len;
        if ((cx - p[0]) * nx + (cy - p[1]) * ny < 0) { nx = -nx; ny = -ny; }
        return side(p, n, nx, ny);
      });
      // Table borders have the same paper on both sides; a real sheet stands out from the desk
      if (sides.some(s2 => s2.hit < 0.45) || sides.filter(s2 => s2.lift > 14).length < 3) continue;
      const score = sides.reduce((a, s2) => a + s2.hit + Math.min(1, Math.max(0, s2.lift) / 60) * 0.5, 0) + area / (W * H);
      if (!best || score > best.score) best = { score, q };
    }
  }
  return best && best.q.map(([x, y]) => ({ x: Math.max(0, Math.min(w - 1, (x + 0.5) * f)), y: Math.max(0, Math.min(h - 1, (y + 0.5) * f)) }));
}

/** Projective map taking the unit square to four corners (Heckbert). */
function squareTo(q) {
  const [a, b, c, d] = q;
  const sx = a.x - b.x + c.x - d.x, sy = a.y - b.y + c.y - d.y;
  const dx1 = b.x - c.x, dx2 = d.x - c.x, dy1 = b.y - c.y, dy2 = d.y - c.y, det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det, i = (dx1 * sy - sx * dy1) / det;
  return [b.x - a.x + g * b.x, d.x - a.x + i * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + i * d.y, a.y, g, i];
}

/** Lays the sheet flat. Works on color pixels. */
function flatten(rgba, w, h, quad) {
  const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), [a, b, c, d] = quad;
  const W = Math.round(Math.max(far(a, b), far(d, c))), H = Math.round(Math.max(far(a, d), far(b, c)));
  const m = squareTo(quad), out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W, z = m[6] * u + m[7] * v + 1;
      sample(rgba, w, h, (m[0] * u + m[1] * v + m[2]) / z, (m[3] * u + m[4] * v + m[5]) / z, out, (y * W + x) * 4);
    }
  }
  return { data: out, w: W, h: H };
}

function sample(rgba, w, h, sx, sy, out, o) {
  const x = Math.max(0, Math.min(w - 1.001, sx - 0.5)), y = Math.max(0, Math.min(h - 1.001, sy - 0.5));
  const x0 = x | 0, y0 = y | 0, tx = x - x0, ty = y - y0, i = (y0 * w + x0) * 4, j = i + (w > 1 ? 4 : 0), k = i + (h > 1 ? w * 4 : 0), l = k + (w > 1 ? 4 : 0);
  for (let c = 0; c < 3; c++) out[o + c] = (rgba[i + c] * (1 - tx) + rgba[j + c] * tx) * (1 - ty) + (rgba[k + c] * (1 - tx) + rgba[l + c] * tx) * ty;
  out[o + 3] = 255;
}

/** Turns the picture by an angle (radians) around its middle; new corners are white. */
function turn(rgba, w, h, angle) {
  const c = Math.cos(angle), s = Math.sin(angle), out = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - w / 2, dy = y + 0.5 - h / 2, sx = dx * c - dy * s + w / 2, sy = dx * s + dy * c + h / 2;
      if (sx >= 0 && sy >= 0 && sx < w && sy < h) sample(rgba, w, h, sx, sy, out, (y * w + x) * 4);
    }
  }
  return out;
}

/** Quarter turns, clockwise. */
function quarter(rgba, w, h, times) {
  let src = new Uint32Array(rgba.buffer, rgba.byteOffset, w * h);
  for (let t = 0; t < ((times % 4) + 4) % 4; t++) {
    const out = new Uint32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[x * h + (h - 1 - y)] = src[y * w + x];
    src = out; [w, h] = [h, w];
  }
  return { data: new Uint8ClampedArray(src.buffer, src.byteOffset, w * h * 4), w, h };
}

/* ---- Light, slant and size ------------------------------------------------------ */

/** Divides by the paper's own brightness, so shadows and yellow light disappear. */
function evenLight(gray, w, h) {
  const f = Math.max(1, Math.round(Math.max(w, h) / 500)), W = Math.ceil(w / f), H = Math.ceil(h / f);
  let paper = new Float32Array(W * H);
  const cell = new Uint8Array(f * f);
  for (let y = 0; y < H; y++) { // a high percentile of each block ignores ink
    for (let x = 0; x < W; x++) {
      let n = 0;
      for (let j = y * f; j < Math.min(h, (y + 1) * f); j++) for (let i = x * f; i < Math.min(w, (x + 1) * f); i++) cell[n++] = gray[j * w + i];
      const part = cell.subarray(0, n).sort();
      paper[y * W + x] = part[Math.floor((n - 1) * 0.85)];
    }
  }
  // Brightest neighbour bridges letters and thick headings, then smooth
  const spread = r => {
    const pass = (from, n, lines, step, jump) => {
      const to = new Float32Array(from.length);
      for (let l = 0; l < lines; l++) for (let i = 0; i < n; i++) {
        let m = 0;
        for (let k = Math.max(0, i - r); k <= Math.min(n - 1, i + r); k++) { const v = from[l * jump + k * step]; if (v > m) m = v; }
        to[l * jump + i * step] = m;
      }
      return to;
    };
    paper = pass(pass(paper, W, H, 1, W), H, W, W, 1);
  };
  spread(7);
  paper = blur(blur(paper, W, H, 7), W, H, 7);
  const out = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, Math.min(H - 1, (y + 0.5) / f - 0.5)), y0 = fy | 0, y1 = Math.min(H - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, Math.min(W - 1, (x + 0.5) / f - 0.5)), x0 = fx | 0, x1 = Math.min(W - 1, x0 + 1), tx = fx - x0;
      const p = (paper[y0 * W + x0] * (1 - tx) + paper[y0 * W + x1] * tx) * (1 - ty) + (paper[y1 * W + x0] * (1 - tx) + paper[y1 * W + x1] * tx) * ty;
      out[y * w + x] = gray[y * w + x] * 255 / Math.max(24, p);
    }
  }
  return out;
}

/** Otsu's threshold. */
function threshold(gray) {
  const hist = new Float64Array(256);
  for (let i = 0; i < gray.length; i += 3) hist[gray[i]]++;
  let n = 0, sum = 0, nb = 0, sb = 0, best = 0, at = 128;
  for (let i = 0; i < 256; i++) { n += hist[i]; sum += i * hist[i]; }
  for (let i = 0; i < 256; i++) {
    nb += hist[i]; sb += i * hist[i];
    if (!nb || nb === n) continue;
    const d = sb / nb - (sum - sb) / (n - nb), v = nb * (n - nb) * d * d;
    if (v > best) { best = v; at = i; }
  }
  return at;
}

/** Slant of the text lines in radians: the angle whose row totals are the most uneven. */
function findSlant(gray, w, h) {
  const f = Math.max(1, Math.floor(Math.max(w, h) / 1100)), s = shrink(gray, w, h, f), cut = threshold(s.data);
  const xs = [], ys = [];
  const mx = Math.floor(s.w * 0.02), my = Math.floor(s.h * 0.02);
  for (let y = my + 1; y < s.h - my; y++) for (let x = mx; x < s.w - mx; x++) if (s.data[y * s.w + x] <= cut && s.data[(y - 1) * s.w + x] > cut) { xs.push(x - s.w / 2); ys.push(y); } // top edges only: headlines of Nepali letters
  if (xs.length < 60) return 0;
  const step = Math.max(1, Math.floor(xs.length / 60000)), rows = new Float32Array(s.h * 2 + s.w);
  const score = deg => {
    const t = Math.tan(deg * Math.PI / 180), base = s.w / 2 | 0;
    rows.fill(0);
    for (let i = 0; i < xs.length; i += step) rows[Math.round(ys[i] - xs[i] * t) + base]++;
    let v = 0;
    for (let i = 1; i < rows.length; i++) v += rows[i] * rows[i];
    return v;
  };
  let best = 0, top = score(0) * 1.02;
  for (const [range, inc] of [[15, 0.5], [0.5, 0.1], [0.1, 0.02]]) {
    const mid = best;
    for (let a = mid - range; a <= mid + range + 1e-9; a += inc) { const v = score(a); if (v > top) { top = v; best = a; } }
  }
  return Math.abs(best) < 0.04 ? 0 : best * Math.PI / 180;
}

/** Typical height of a text line's body in pixels (0 when unsure). */
function letterHeight(gray, w, h) {
  const cut = threshold(gray), seen = [];
  // Vertical ink-to-ink spans measured per column strip give the letter body robustly
  const strip = Math.max(24, Math.round(w / 24));
  for (let x0 = 0; x0 + strip <= w; x0 += strip) {
    let start = -1, gap = 0;
    for (let y = 0; y < h; y++) {
      let ink = 0;
      for (let x = x0; x < x0 + strip; x += 2) if (gray[y * w + x] <= cut) ink++;
      if (ink > 0) { if (start < 0) start = y; gap = 0; } else if (start >= 0 && ++gap > 1) { const tall = y - gap + 1 - start; if (tall > 6 && tall < h / 6) seen.push(tall); start = -1; }
    }
  }
  if (seen.length < 5) return 0;
  seen.sort((a, b) => a - b);
  return seen[seen.length >> 1];
}

/** Smooth resize of a gray image (cubic when growing, averaged when shrinking). */
function scaleGray(src, w, h, k) {
  if (k < 0.75) { const f = Math.max(1, Math.round(1 / k)); if (f > 1) { const s = shrink(src, w, h, f); return s; } }
  if (Math.abs(k - 1) < 0.08) return { data: src, w, h };
  const W = Math.round(w * k), H = Math.round(h * k), tmp = new Float32Array(W * h), out = new Uint8ClampedArray(W * H);
  const cubic = t => { t = Math.abs(t); return t < 1 ? 1.5 * t * t * t - 2.5 * t * t + 1 : t < 2 ? -0.5 * t * t * t + 2.5 * t * t - 4 * t + 2 : 0; };
  const plan = (N, n) => Array.from({ length: N }, (_, i) => { const c = (i + 0.5) / k - 0.5, b = Math.floor(c); return [-1, 0, 1, 2].map(o => [Math.max(0, Math.min(n - 1, b + o)), cubic(c - b - o)]); });
  const px = plan(W, w), py = plan(H, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) { const p = px[x], r = y * w; tmp[y * W + x] = src[r + p[0][0]] * p[0][1] + src[r + p[1][0]] * p[1][1] + src[r + p[2][0]] * p[2][1] + src[r + p[3][0]] * p[3][1]; }
  for (let y = 0; y < H; y++) { const [a, b, c, d] = py[y]; for (let x = 0; x < W; x++) out[y * W + x] = tmp[a[0] * W + x] * a[1] + tmp[b[0] * W + x] * b[1] + tmp[c[0] * W + x] * c[1] + tmp[d[0] * W + x] * d[1]; }
  return { data: out, w: W, h: H };
}

/**
 * Full cleaning. photo: look for a sheet and show the straightened picture.
 * Returns the picture to show, the picture to read, and how to map one to the other.
 */
function cleanPage(rgba, w, h, { photo = true, quarters = 0 } = {}) {
  let page = quarters ? quarter(rgba, w, h, quarters) : { data: rgba, w, h };
  if (photo) {
    const quad = findSheet(toGray(page.data), page.w, page.h);
    if (quad) {
      const mid = quad.reduce((a, q) => ({ x: a.x + q.x / 4, y: a.y + q.y / 4 }), { x: 0, y: 0 });
      // A hair inside the edge, so slivers of the desk are not read as letters
      page = flatten(page.data, page.w, page.h, quad.map(q => ({ x: q.x + (mid.x - q.x) * 0.012, y: q.y + (mid.y - q.y) * 0.012 })));
    }
  }
  let gray = evenLight(toGray(page.data), page.w, page.h);
  let dark = 0;
  for (let i = 0; i < gray.length; i += 7) if (gray[i] < 110) dark++;
  if (dark > gray.length / 7 * 0.55) gray = gray.map(v => 255 - v); // white letters on a dark page
  const angle = findSlant(gray, page.w, page.h);
  if (angle) {
    const flat = turn(page.data, page.w, page.h, angle);
    if (photo) page.data = flat;
    gray = evenLight(toGray(flat), page.w, page.h);
  }
  const tall = letterHeight(gray, page.w, page.h);
  const room = Math.sqrt(24e6 / (page.w * page.h));
  const k = tall ? Math.min(room, Math.max(0.34, Math.min(3, TEXT_HEIGHT / tall))) : 1;
  const read = scaleGray(gray, page.w, page.h, k);
  return { view: page, read, scale: read.w / page.w, angle: photo ? 0 : angle, tall };
}

if (typeof self !== 'undefined' && typeof self.postMessage === 'function' && typeof window === 'undefined') {
  self.onmessage = async ({ data }) => {
    const { id, image, options } = data;
    try {
      const canvas = new OffscreenCanvas(image.width, image.height), ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, image.width, image.height);
      ctx.drawImage(image, 0, 0);
      image.close();
      const px = ctx.getImageData(0, 0, canvas.width, canvas.height);
      canvas.width = canvas.height = 1;
      const r = cleanPage(px.data, px.width, px.height, options);
      const picture = async (rgba, w, h, type, quality) => {
        const c = new OffscreenCanvas(w, h);
        c.getContext('2d').putImageData(new ImageData(rgba, w, h), 0, 0);
        return c.convertToBlob({ type, quality });
      };
      const g = r.read.data, full = new Uint8ClampedArray(g.length * 4);
      for (let i = 0; i < g.length; i++) { full[i * 4] = full[i * 4 + 1] = full[i * 4 + 2] = g[i]; full[i * 4 + 3] = 255; }
      const [view, read] = await Promise.all([picture(r.view.data, r.view.w, r.view.h, 'image/jpeg', 0.88), picture(full, r.read.w, r.read.h, 'image/png')]);
      self.postMessage({ id, result: { view, w: r.view.w, h: r.view.h, read, scale: r.scale, angle: r.angle } });
    } catch (err) { self.postMessage({ id, error: err.message || 'Could not read this page.' }); }
  };
}
