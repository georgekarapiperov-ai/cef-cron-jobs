// Traitors Night portraits. Runs on the phone, no photo ever leaves it before it is finished.
// Two small AI models (face finder and person cut-out, Google MediaPipe) find the person; then the picture is relit
// and placed in front of the same castle backdrops the other portraits have. The face itself is never redrawn.
window.TNPortrait = (() => {
  "use strict";
  const V = "0.10.21";
  const here = (document.currentScript && document.currentScript.src || location.href).replace(/[^/]*(\?.*)?(#.*)?$/, "");
  const LIBS = [window.TNApp ? here + "ai/lib" : null, window.TN_VISION || null, "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@" + V, "https://unpkg.com/@mediapipe/tasks-vision@" + V].filter(Boolean);
  const BACKS = ["brown", "red", "gold"];
  const plates = {};
  let seg = null, det = null, loading = null;
  const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h || w; return c; };
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const image = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });

  async function loadPlates() { for (const b of BACKS) if (!plates[b]) plates[b] = await image(here + "ai/bg-" + b + ".jpg"); }
  function load() {
    if (loading) return loading;
    loading = (async () => {
      await loadPlates();
      let err = null;
      for (const lib of LIBS) {
        try {
          const m = await import(lib + "/vision_bundle.mjs");
          const files = await m.FilesetResolver.forVisionTasks(lib + "/wasm");
          seg = await m.ImageSegmenter.createFromOptions(files, { baseOptions: { modelAssetPath: here + "ai/selfie_segmenter.tflite", delegate: "CPU" }, runningMode: "IMAGE", outputConfidenceMasks: true, outputCategoryMask: false });
          det = await m.FaceDetector.createFromOptions(files, { baseOptions: { modelAssetPath: here + "ai/blaze_face_short_range.tflite", delegate: "CPU" }, runningMode: "IMAGE", minDetectionConfidence: 0.4 });
          return true;
        } catch (e) { err = e; seg = det = null; }
      }
      loading = null;
      throw err || new Error("no library");
    })();
    return loading;
  }

  // how sure the AI is, for every pixel, that it belongs to a person (0..1)
  function personMask(c) {
    let out = null;
    seg.segment(c, r => {
      const ms = r.confidenceMasks, m = ms[ms.length - 1];
      out = { w: m.width, h: m.height, a: Float32Array.from(m.getAsFloat32Array()) };
    });
    return out;
  }
  function resize(m, W, H) {
    if (m.w === W && m.h === H) return m.a;
    const o = new Float32Array(W * H), fx = m.w / W, fy = m.h / H;
    for (let y = 0; y < H; y++) {
      const v = clamp((y + 0.5) * fy - 0.5, 0, m.h - 1), y0 = v | 0, y1 = Math.min(m.h - 1, y0 + 1), ty = v - y0;
      for (let x = 0; x < W; x++) {
        const u = clamp((x + 0.5) * fx - 0.5, 0, m.w - 1), x0 = u | 0, x1 = Math.min(m.w - 1, x0 + 1), tx = u - x0;
        o[y * W + x] = (m.a[y0 * m.w + x0] * (1 - tx) + m.a[y0 * m.w + x1] * tx) * (1 - ty) + (m.a[y1 * m.w + x0] * (1 - tx) + m.a[y1 * m.w + x1] * tx) * ty;
      }
    }
    return o;
  }
  // average over a (2r+1) square, edges repeated
  function box(a, W, H, r) {
    const t = new Float32Array(W * H), o = new Float32Array(W * H), n = 2 * r + 1;
    for (let y = 0; y < H; y++) {
      const i = y * W; let s = a[i] * r; for (let x = 0; x < r; x++) s += a[i + Math.min(W - 1, x)];
      for (let x = 0; x < W; x++) { s += a[i + Math.min(W - 1, x + r)]; t[i + x] = s / n; s -= a[i + Math.max(0, x - r)]; }
    }
    for (let x = 0; x < W; x++) {
      let s = t[x] * r; for (let y = 0; y < r; y++) s += t[Math.min(H - 1, y) * W + x];
      for (let y = 0; y < H; y++) { s += t[Math.min(H - 1, y + r) * W + x]; o[y * W + x] = s / n; s -= t[Math.max(0, y - r) * W + x]; }
    }
    return o;
  }
  const mul = (a, b) => { const o = new Float32Array(a.length); for (let i = 0; i < o.length; i++) o[i] = a[i] * b[i]; return o; };
  // guided filter: the rough outline follows the real edges of hair and clothes
  function guided(I, p, W, H, r, eps) {
    const mI = box(I, W, H, r), mp = box(p, W, H, r), cII = box(mul(I, I), W, H, r), cIp = box(mul(I, p), W, H, r), A = new Float32Array(W * H), B = new Float32Array(W * H);
    for (let i = 0; i < A.length; i++) { A[i] = (cIp[i] - mI[i] * mp[i]) / (cII[i] - mI[i] * mI[i] + eps); B[i] = mp[i] - A[i] * mI[i]; }
    const a = box(A, W, H, r), b = box(B, W, H, r), o = new Float32Array(W * H);
    for (let i = 0; i < o.length; i++) o[i] = clamp(a[i] * I[i] + b[i], 0, 1);
    return o;
  }
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  // the square around head and shoulders, placed like in the other portraits
  function frameFor(img) {
    const W = img.width, H = img.height; let f = null;
    if (det) {
      const c = canvas(W, H); c.getContext("2d").drawImage(img, 0, 0);
      const d = det.detect(c).detections.map(x => x.boundingBox).sort((a, b) => b.width * b.height - a.width * a.height)[0];
      if (d) f = { x: d.originX, y: d.originY, w: d.width, h: d.height };
    }
    if (!f) { const s = Math.min(W, H); return { x: (W - s) / 2, y: (H - s) * (H > W ? 0.3 : 0.5), s, face: null }; }
    let s = Math.max(f.w, f.h) * 2.75;
    s = Math.min(s, W * 1.0, H * 1.25);
    const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
    // the photo must fill the bottom and, if it can, both sides; above the head the backdrop continues
    const x = clamp(cx - s / 2, 0, Math.max(0, W - s)), y = Math.min(cy - s * 0.44, H - s);
    return { x, y, s, face: { x: (f.x - x) / s, y: (f.y - y) / s, w: f.w / s, h: f.h / s } };
  }

  function light(img, fr, back, S) {
    const N = S * S, c = canvas(S), x = c.getContext("2d", { willReadFrequently: true });
    x.imageSmoothingQuality = "high";
    x.drawImage(img, -fr.x * S / fr.s, -fr.y * S / fr.s, img.width * S / fr.s, img.height * S / fr.s);
    const top = Math.max(0, Math.ceil(-fr.y * S / fr.s)); // rows above the photo
    const src = x.getImageData(0, 0, S, S), d = src.data, L = new Float32Array(N), ch = [new Float32Array(N), new Float32Array(N), new Float32Array(N)];
    for (let i = 0, k = 0; i < N; i++, k += 4) { for (let q = 0; q < 3; q++) ch[q][i] = d[k + q] / 255; L[i] = 0.3 * ch[0][i] + 0.59 * ch[1][i] + 0.11 * ch[2][i]; }
    const rough = resize(personMask(c), S, S), fine = guided(L, rough, S, S, Math.round(S / 90), 0.0012), A = new Float32Array(N);
    for (let i = 0; i < N; i++) A[i] = (i / S | 0) < top + 2 ? 0 : smooth(0.22, 0.8, fine[i] * 0.72 + rough[i] * 0.28);
    // hair and edges: take the colour from inside the person, so no old background shines through
    const sure = new Float32Array(N); for (let i = 0; i < N; i++) sure[i] = A[i] > 0.93 ? 1 : 0.0001;
    const r1 = Math.round(S / 70), ws = box(sure, S, S, r1), F = ch.map(q => { const b = box(mul(q, sure), S, S, r1); for (let i = 0; i < N; i++) { const t = smooth(0.45, 0.95, A[i]); b[i] = q[i] * t + (b[i] / ws[i]) * (1 - t); } return b; });
    // exposure: bring the face to the brightness of the other portraits
    let n = 0, m = 0; const av = [0, 0, 0], fc = fr.face || { x: 0.35, y: 0.25, w: 0.3, h: 0.35 };
    for (let yy = (fc.y + fc.h * 0.15) * S | 0; yy < (fc.y + fc.h * 0.95) * S; yy++) for (let xx = (fc.x + fc.w * 0.2) * S | 0; xx < (fc.x + fc.w * 0.8) * S; xx++) { const i = yy * S + xx; if (A[i] > 0.8) { m += 0.3 * F[0][i] + 0.59 * F[1][i] + 0.11 * F[2][i]; for (let q = 0; q < 3; q++) av[q] += F[q][i]; n++; } }
    m = n ? m / n : 0.5;
    // white balance: faces shot under blue or green light move towards the warm light of the castle
    if (n && fr.face) {
      const [ar, ag, ab] = av.map(z => Math.max(0.02, z / n)), kr = clamp(Math.pow(1.36 / (ar / ag), 0.65), 1, 1.35), kb = clamp(Math.pow(0.74 / (ab / ag), 0.65), 0.65, 1), norm = 1 / (0.3 * kr + 0.59 + 0.11 * kb);
      for (let i = 0; i < N; i++) { F[0][i] = clamp(F[0][i] * kr * norm, 0, 1); F[1][i] = clamp(F[1][i] * norm, 0, 1); F[2][i] = clamp(F[2][i] * kb * norm, 0, 1); }
    }
    // darker skin stays darker: only part of the difference is corrected
    const goal = 0.5 + (m - 0.5) * 0.38, gam = clamp(Math.log(goal) / Math.log(clamp(m, 0.08, 0.92)), 0.62, 1.6);
    const wide = box(box(A, S, S, S / 28 | 0), S, S, S / 28 | 0), shade = box(box(A, S, S, S / 12 | 0), S, S, S / 12 | 0), near = box(A, S, S, Math.max(2, S / 110 | 0));
    const bc = canvas(S), bx = bc.getContext("2d", { willReadFrequently: true }); bx.imageSmoothingQuality = "high"; bx.drawImage(plates[back], 0, 0, S, S);
    const b = bx.getImageData(0, 0, S, S).data, out = x.createImageData(S, S), o = out.data, off = S / 30 | 0;
    const glow = back === "red" ? [1, 0.46, 0.22] : [1, 0.62, 0.26];
    for (let yy = 0; yy < S; yy++) for (let xx = 0; xx < S; xx++) {
      const i = yy * S + xx, k = i * 4, u = xx / S, v = yy / S, a = A[i];
      let r = F[0][i], g = F[1][i], l = F[2][i];
      const yy0 = Math.max(0.004, 0.3 * r + 0.59 * g + 0.11 * l), lift = Math.min(Math.pow(yy0, gam) / yy0, 3); r *= lift; g *= lift; l *= lift;
      // soft contrast, a little less colour, then candle light: gold in the lights, brown in the darks
      const y0 = 0.3 * r + 0.59 * g + 0.11 * l, y1 = y0 + 0.42 * (y0 - 0.45) * (1 - Math.abs(2 * y0 - 1)), sat = 0.93;
      r = y1 + (r - y0) * sat; g = y1 + (g - y0) * sat; l = y1 + (l - y0) * sat;
      const hi = smooth(0.55, 1, y0); r = r * (1.05 + 0.05 * hi) + 0.012; g = g * (0.945 - 0.02 * hi); l = l * 0.83;
      // key light from the upper left, falling off to the right and to the bottom
      const key = 1.1 - 0.2 * u - 0.3 * smooth(0.62, 1.05, v) - 0.05 * v;
      r *= key; g *= key; l *= key;
      // orange rim along the left edge, softer on the right
      const wl = wide[yy * S + Math.max(0, xx - off)], wr = wide[yy * S + Math.min(S - 1, xx + off)], up = wide[Math.max(0, yy - off) * S + xx];
      const inEdge = clamp(1.6 - 1.6 * near[i] + 0.35, 0, 1), rim = a * (smooth(0.1, 0.75, 1 - wl) * 0.62 + smooth(0.3, 1, 1 - wr) * 0.2 + smooth(0.45, 1, 1 - up) * 0.12) * (0.32 + 0.68 * inEdge) * (0.3 + y1) * (1 - 0.6 * smooth(0.75, 1, v));
      r += rim * glow[0]; g += rim * glow[1]; l += rim * glow[2];
      // the backdrop, darker behind the person
      const sh = 1 - 0.3 * shade[i], br = b[k] / 255 * sh, bg = b[k + 1] / 255 * sh, bb = b[k + 2] / 255 * sh;
      const e = Math.min(u, 1 - u, v, 1 - v), vg = 0.72 + 0.28 * smooth(0, 0.16, e), gr = (Math.random() - 0.5) * 0.022;
      o[k] = 255 * clamp((r * a + br * (1 - a)) * vg + gr, 0, 1); o[k + 1] = 255 * clamp((g * a + bg * (1 - a)) * vg + gr, 0, 1); o[k + 2] = 255 * clamp((l * a + bb * (1 - a)) * vg + gr, 0, 1); o[k + 3] = 255;
    }
    x.putImageData(out, 0, 0);
    let area = 0; for (let i = 0; i < N; i++) area += A[i];
    return { canvas: c, area: area / N };
  }
  function toJpeg(c, size, max) {
    const o = canvas(size), x = o.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(c, 0, 0, size, size);
    let q = 0.9, url = o.toDataURL("image/jpeg", q);
    while (url.length > max && q > 0.4) { q -= 0.07; url = o.toDataURL("image/jpeg", q); }
    return url;
  }
  async function toImage(file) {
    if (file instanceof HTMLCanvasElement) return file;
    let im; try { im = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { im = await image(URL.createObjectURL(file)); }
    const k = Math.min(1, 1600 / Math.max(im.width, im.height)), c = canvas(Math.round(im.width * k), Math.round(im.height * k));
    c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
    return c;
  }
  // a photo in, a finished castle portrait out
  async function make(file, back) {
    const img = await toImage(file); await load();
    const fr = frameFor(img), r = light(img, fr, back, 640);
    if (!fr.face && r.area < 0.05) throw new Error("nobody");
    const sq = canvas(768); sq.getContext("2d").drawImage(img, -fr.x * 768 / fr.s, -fr.y * 768 / fr.s, img.width * 768 / fr.s, img.height * 768 / fr.s);
    return { url: toJpeg(r.canvas, 360, 80000), crop: sq, face: !!fr.face, img };
  }
  // the live camera picture with the same backdrop and light, simplified so it stays fluid
  const live = { a: null, m: null };
  function preview(video, out, back, mirror) {
    const S = out.width, x = out.getContext("2d"), s = Math.min(video.videoWidth, video.videoHeight);
    if (!s) return;
    const a = live.a || (live.a = canvas(256)), ax = a.getContext("2d", { willReadFrequently: true });
    ax.save(); if (mirror) { ax.translate(256, 0); ax.scale(-1, 1); } ax.globalCompositeOperation = "copy";
    ax.drawImage(video, (video.videoWidth - s) / 2, (video.videoHeight - s) / 2, s, s, 0, 0, 256, 256); ax.restore();
    const f = live.f && live.f.width === S ? live.f : (live.f = canvas(S)), fx = f.getContext("2d");
    fx.save(); if (mirror) { fx.translate(S, 0); fx.scale(-1, 1); } fx.globalCompositeOperation = "copy";
    fx.drawImage(video, (video.videoWidth - s) / 2, (video.videoHeight - s) / 2, s, s, 0, 0, S, S); fx.restore();
    if (seg && plates[back]) {
      const p = personMask(a), mk = live.m && live.m.width === p.w ? live.m : (live.m = canvas(p.w, p.h)), mx = mk.getContext("2d"), id = mx.createImageData(p.w, p.h);
      for (let i = 0; i < p.a.length; i++) id.data[i * 4 + 3] = 255 * smooth(0.25, 0.75, p.a[i]);
      mx.putImageData(id, 0, 0);
      fx.globalCompositeOperation = "destination-in"; fx.imageSmoothingQuality = "high"; fx.drawImage(mk, 0, 0, S, S);
      fx.globalCompositeOperation = "source-atop";
    } else fx.globalCompositeOperation = "source-over";
    fx.globalCompositeOperation = "source-atop";
    let g = fx.createLinearGradient(0, 0, S, S * 0.4); g.addColorStop(0, "rgba(255,150,50,.34)"); g.addColorStop(0.55, "rgba(255,170,80,.12)"); g.addColorStop(1, "rgba(30,12,4,.34)"); fx.fillStyle = g; fx.fillRect(0, 0, S, S);
    x.globalCompositeOperation = "source-over"; if (plates[back]) x.drawImage(plates[back], 0, 0, S, S); x.drawImage(f, 0, 0);
    g = x.createRadialGradient(S / 2, S * 0.45, S * 0.3, S / 2, S * 0.45, S * 0.78); g.addColorStop(0, "rgba(10,4,2,0)"); g.addColorStop(1, "rgba(10,4,2,.62)"); x.fillStyle = g; x.fillRect(0, 0, S, S);
  }
  return { load, make, preview, BACKS, ready: () => !!seg, plate: b => here + "ai/bg-" + b + ".jpg" };
})();
