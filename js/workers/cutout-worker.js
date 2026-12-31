/* ==========================================================================
   Toolkit Pro — cutout worker
   Finds the subject (MODNet, or BiRefNet lite for HD), then refines the mask at
   full resolution with a color guided filter (He et al.) and removes the old
   background's color from soft edges (blur-fusion, Forte).
   ========================================================================== */
'use strict';

const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
const HD = 'https://cdn.jsdelivr.net/npm/icun-pin-birefnet-lite@1.0.0/model/onnx/model_fp16.onnx.part-';
const STORE = 'toolkit-models-v1';

const MODELS = {
  fast: {
    runtime: 'ort.wasm.min.js', provider: 'wasm', bytes: 12984781,
    urls: [new URL('../../models/modnet-fp16.onnx', self.location.href).href],
    mean: [0.5, 0.5, 0.5], std: [0.5, 0.5, 0.5], logits: false,
    size: (w, h) => { // short side 512, both sides a multiple of 32
      const k = 512 / Math.min(w, h), fit = v => Math.max(32, Math.min(1024, Math.round(v * k / 32) * 32));
      return [fit(w), fit(h)];
    }
  },
  hd: {
    runtime: 'ort.webgpu.min.js', provider: 'webgpu', bytes: 98484532,
    urls: Array.from({ length: 12 }, (_, i) => `${HD}${String(i).padStart(3, '0')}.bin`),
    sha256: 'eff9216bb2f9d3f023d9c2b7196845a7485739ab1f231593633e4d2344ffc516',
    mean: [0.485, 0.456, 0.406], std: [0.229, 0.224, 0.225], logits: true,
    size: () => [512, 512]
  }
};

/* ---- Models: downloaded once, then read from the browser's cache ----------- */
async function fetchModel(model, onProgress) {
  const cache = self.caches ? await caches.open(STORE).catch(() => null) : null;
  let done = 0;
  const read = async url => {
    const hit = await cache?.match(url);
    const res = hit || await fetch(url);
    if (!res.ok) throw new Error('Download failed.');
    if (hit) { const b = new Uint8Array(await hit.arrayBuffer()); done += b.length; onProgress(done / model.bytes); return b; }
    const parts = [], reader = res.body.getReader();
    let length = 0;
    for (;;) {
      const { value, done: end } = await reader.read();
      if (end) break;
      parts.push(value); length += value.length; done += value.length;
      onProgress(Math.min(1, done / model.bytes));
    }
    const bytes = new Uint8Array(length);
    let at = 0;
    for (const p of parts) { bytes.set(p, at); at += p.length; }
    return bytes;
  };
  const chunks = [];
  for (let i = 0; i < model.urls.length; i += 4) chunks.push(...await Promise.all(model.urls.slice(i, i + 4).map(read)));
  const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.length; }
  const drop = () => Promise.all(model.urls.map(u => cache?.delete(u)));
  if (all.length !== model.bytes) { await drop(); throw new Error('Download failed.'); }
  if (model.sha256) {
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', all))].map(b => b.toString(16).padStart(2, '0')).join('');
    if (hash !== model.sha256) { await drop(); throw new Error('Download failed.'); }
  }
  // Kept only once the whole file is proven good
  if (cache) await Promise.all(model.urls.map((u, i) => cache.put(u, new Response(chunks[i])))).catch(() => {});
  return all;
}

const sessions = {};
let runtime = null;
function session(name, onProgress) {
  sessions[name] = sessions[name] || (async () => {
    const model = MODELS[name];
    if (runtime !== model.runtime) { importScripts(ORT + model.runtime); runtime = model.runtime; }
    self.ort.env.wasm.wasmPaths = ORT;
    self.ort.env.wasm.numThreads = 1;
    self.ort.env.logLevel = 'error';
    const bytes = await fetchModel(model, onProgress);
    try { return await self.ort.InferenceSession.create(bytes, { executionProviders: [model.provider], graphOptimizationLevel: 'all' }); }
    catch (_) { throw new Error(name === 'hd' ? 'HD does not work on this device.' : 'Could not start on this device.'); }
  })();
  sessions[name].catch(() => { delete sessions[name]; });
  return sessions[name];
}

/* ---- Small image helpers --------------------------------------------------- */
const canvasOf = (w, h) => { const c = new OffscreenCanvas(w, h); return [c, c.getContext('2d', { willReadFrequently: true })]; };

/** Pixels of an image at another size, halving in steps so shrinking stays sharp. */
function pixels(image, w, h) {
  let source = image, sw = image.width, sh = image.height;
  while (sw > w * 2 && sh > h * 2) {
    const nw = Math.ceil(sw / 2), nh = Math.ceil(sh / 2);
    const [c, ctx] = canvasOf(nw, nh);
    ctx.drawImage(source, 0, 0, nw, nh);
    source = c; sw = nw; sh = nh;
  }
  const [, ctx] = canvasOf(w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h).data;
}

/** Mean over a (2r+1) square, with running sums; edges average what is there. */
function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  const pass = (from, to, n, lines, step, lineStep) => {
    for (let l = 0; l < lines; l++) {
      const base = l * lineStep;
      let sum = 0, count = 0;
      for (let i = 0; i <= Math.min(r, n - 1); i++) { sum += from[base + i * step]; count++; }
      for (let i = 0; i < n; i++) {
        to[base + i * step] = sum / count;
        if (i + r + 1 < n) { sum += from[base + (i + r + 1) * step]; count++; }
        if (i - r >= 0) { sum -= from[base + (i - r) * step]; count--; }
      }
    }
  };
  pass(src, tmp, w, h, 1, w);
  pass(tmp, out, h, w, w, 1);
  return out;
}

/* ---- Subject mask ------------------------------------------------------------ */
async function predict(name, image, onProgress) {
  const s = await session(name, onProgress), model = MODELS[name];
  const [w, h] = model.size(image.width, image.height);
  const px = pixels(image, w, h), n = w * h, input = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) input[c * n + i] = (px[i * 4 + c] / 255 - model.mean[c]) / model.std[c];
  const result = await s.run({ [s.inputNames[0]]: new self.ort.Tensor('float32', input, [1, 3, h, w]) });
  const raw = result[s.outputNames[s.outputNames.length - 1]].data, mask = new Float32Array(n);
  for (let i = 0; i < n; i++) mask[i] = Math.max(0, Math.min(1, model.logits ? 1 / (1 + Math.exp(-raw[i])) : raw[i]));
  return { mask, w, h };
}

/**
 * Color guided filter: in each small window the mask is modelled as a·color + b.
 * The coefficients are smooth, so they enlarge cleanly and pick up hair-level detail
 * when applied to the full-size photo.
 */
function guided({ mask, w, h }, px, radius, eps) {
  const n = w * h, P = [0, 1, 2].map(c => Float32Array.from({ length: n }, (_, i) => px[i * 4 + c] / 255));
  const mean = v => boxBlur(v, w, h, radius);
  const product = (u, v) => mean(u.map((x, i) => x * v[i]));
  const m = P.map(mean), mp = mean(mask), cp = P.map(p => product(p, mask));
  const C = { rr: product(P[0], P[0]), rg: product(P[0], P[1]), rb: product(P[0], P[2]), gg: product(P[1], P[1]), gb: product(P[1], P[2]), bb: product(P[2], P[2]) };
  const a = [0, 1, 2].map(() => new Float32Array(n)), b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const [r, g, u] = [m[0][i], m[1][i], m[2][i]], p = mp[i];
    const rr = C.rr[i] - r * r + eps, rg = C.rg[i] - r * g, rb = C.rb[i] - r * u, gg = C.gg[i] - g * g + eps, gb = C.gb[i] - g * u, bb = C.bb[i] - u * u + eps;
    const x = cp[0][i] - r * p, y = cp[1][i] - g * p, z = cp[2][i] - u * p;
    const A = gg * bb - gb * gb, B = rb * gb - rg * bb, D = rg * gb - rb * gg, det = rr * A + rg * B + rb * D;
    a[0][i] = (A * x + B * y + D * z) / det;
    a[1][i] = (B * x + (rr * bb - rb * rb) * y + (rg * rb - rr * gb) * z) / det;
    a[2][i] = (D * x + (rg * rb - rr * gb) * y + (rr * gg - rg * rg) * z) / det;
    b[i] = p - a[0][i] * r - a[1][i] * g - a[2][i] * u;
  }
  return [...a.map(mean), mean(b)];
}

/** Smooth subject and background colors around the edge, from nearby sure pixels. */
function edgeColors(alpha, px, w, h) {
  const n = w * h, front = [], back = [];
  const radii = [Math.max(8, Math.round(Math.max(w, h) / 12)), 5];
  let F = [0, 1, 2].map(c => Float32Array.from({ length: n }, (_, i) => px[i * 4 + c]));
  const I = F;
  let B = F;
  for (const r of radii) {
    const wa = boxBlur(alpha, w, h, r), nextF = [], nextB = [];
    for (let c = 0; c < 3; c++) {
      const fa = boxBlur(F[c].map((v, i) => v * alpha[i]), w, h, r), ba = boxBlur(B[c].map((v, i) => v * (1 - alpha[i])), w, h, r);
      const f = new Float32Array(n), g = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const sf = fa[i] / (wa[i] + 1e-4), sb = ba[i] / (1 - wa[i] + 1e-4), al = alpha[i];
        front[c] = front[c] || new Float32Array(n); back[c] = back[c] || new Float32Array(n);
        front[c][i] = sf; back[c][i] = sb;
        f[i] = Math.max(0, Math.min(255, sf + al * (I[c][i] - al * sf - (1 - al) * sb)));
        g[i] = sb;
      }
      nextF.push(f); nextB.push(g);
    }
    F = nextF; B = nextB;
  }
  return [...front, ...back];
}

/* ---- One open photo ------------------------------------------------------------ */
let photo = null; // { image, w, h, coef: 10 planes }

function open(image, found) {
  const px = pixels(image, found.w, found.h);
  const ab = guided(found, px, Math.max(2, Math.round(Math.min(found.w, found.h) / 170)), 1e-5);
  const alpha = applyMask(ab, px, found.w * found.h);
  photo = { image, w: found.w, h: found.h, planes: [...ab, ...edgeColors(alpha, px, found.w, found.h)], guess: found.mask };
}

const settle = v => (v < 0.02 ? 0 : v > 0.98 ? 1 : (v - 0.02) / 0.96); // removes faint haze and pinholes
function applyMask(ab, px, n) {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = settle(ab[0][i] * px[i * 4] / 255 + ab[1][i] * px[i * 4 + 1] / 255 + ab[2][i] * px[i * 4 + 2] / 255 + ab[3][i]);
  return out;
}

/** Cut-out picture at any size. softness: 0 crisp – 50 as found – 100 feathered. */
function render(W, H, softness) {
  const { image, w, h, planes } = photo;
  const [canvas, ctx] = canvasOf(W, H);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, W, H);
  const gain = softness < 50 ? 1 + (50 - softness) / 10 : 1;
  const feather = softness > 50 ? Math.round((softness - 50) / 50 * Math.min(W, H) * 0.006) : 0;
  const BAND = 512;
  // The wide mask is only kept when feathering needs its neighbours
  let soft = null;
  const columns = new Int32Array(W), tx = new Float32Array(W);
  for (let x = 0; x < W; x++) { const f = Math.max(0, Math.min(w - 1.001, (x + 0.5) * w / W - 0.5)); columns[x] = f | 0; tx[x] = f - columns[x]; }

  const walk = visit => {
    for (let top = 0; top < H; top += BAND) {
      const rows = Math.min(BAND, H - top), img = ctx.getImageData(0, top, W, rows), d = img.data;
      for (let r = 0; r < rows; r++) {
        const y = top + r, fy = Math.max(0, Math.min(h - 1.001, (y + 0.5) * h / H - 0.5)), y0 = fy | 0, ty = fy - y0;
        for (let x = 0; x < W; x++) {
          const i = y0 * w + columns[x], wx = tx[x], k00 = (1 - wx) * (1 - ty), k01 = wx * (1 - ty), k10 = (1 - wx) * ty, k11 = wx * ty;
          visit(d, (r * W + x) * 4, y * W + x, i, k00, k01, k10, k11);
        }
      }
      ctx.putImageData(img, 0, top);
    }
  };
  const at = (p, i, a, b, c, e) => p[i] * a + p[i + 1] * b + p[i + w] * c + p[i + w + 1] * e;
  const alphaAt = (d, o, i, a, b, c, e) => {
    let v = (at(planes[0], i, a, b, c, e) * d[o] + at(planes[1], i, a, b, c, e) * d[o + 1] + at(planes[2], i, a, b, c, e) * d[o + 2]) / 255 + at(planes[3], i, a, b, c, e);
    v = settle(v);
    return gain === 1 ? v : Math.max(0, Math.min(1, (v - 0.5) * gain + 0.5));
  };
  if (feather) {
    soft = new Float32Array(W * H);
    walk((d, o, j, i, a, b, c, e) => { soft[j] = alphaAt(d, o, i, a, b, c, e); });
    soft = boxBlur(boxBlur(soft, W, H, feather), W, H, feather);
  }
  walk((d, o, j, i, a, b, c, e) => {
    const hard = alphaAt(d, o, i, a, b, c, e), v = soft ? soft[j] * Math.min(1, hard * 2) : hard;
    if (hard > 0 && hard < 1) {
      for (let ch = 0; ch < 3; ch++) {
        const f = at(planes[4 + ch], i, a, b, c, e), g = at(planes[7 + ch], i, a, b, c, e);
        d[o + ch] = f + hard * (d[o + ch] - hard * f - (1 - hard) * g);
      }
    }
    d[o + 3] = v * 255 + 0.5;
  });
  return canvas.transferToImageBitmap();
}

self.onmessage = async ({ data }) => {
  const { id, task } = data;
  try {
    if (task === 'open') {
      const found = await predict(data.model, data.image, p => self.postMessage({ id, progress: p }));
      open(data.image, found);
      const mask = Uint8Array.from(found.mask, v => v * 255);
      self.postMessage({ id, result: { mask, w: found.w, h: found.h } }, [mask.buffer]);
    } else if (task === 'render') {
      const image = render(data.w, data.h, data.softness);
      self.postMessage({ id, result: image }, [image]);
    }
  } catch (err) {
    self.postMessage({ id, error: err.message || 'Something went wrong.' });
  }
};
