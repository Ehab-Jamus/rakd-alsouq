/* ركض السوق — المحرك الرئيسي (Three.js) */
(function () {
  'use strict';
  const L = window.RakdLogic;
  const $ = (id) => document.getElementById(id);

  window.addEventListener('error', (e) => {
    const box = $('errorBox');
    if (box) { box.textContent = 'خطأ: ' + e.message; box.classList.remove('hidden'); }
  });

  /* ================= التخزين ================= */
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* تجاهل */ } },
  };

  /* ================= الصوت (يتولد بالكود) ================= */
  const Sfx = {
    ctx: null, master: null, noiseBuf: null, muted: store.get('rakd_mute', false),
    init() {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 0.6;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    },
    setMuted(m) {
      this.muted = m; store.set('rakd_mute', m);
      if (this.master) this.master.gain.value = m ? 0 : 0.5;
    },
    tone(freq, dur, type, vol, slideTo, delay) {
      if (!this.ctx || this.muted) return;
      const t = this.ctx.currentTime + (delay || 0);
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + dur + 0.03);
    },
    noise(dur, vol, freq) {
      if (!this.ctx || this.muted) return;
      const t = this.ctx.currentTime;
      const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf;
      const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(f); f.connect(g); g.connect(this.master);
      s.start(t); s.stop(t + dur);
    },
    coin() { this.tone(1320, 0.07, 'triangle', 0.16); this.tone(1980, 0.12, 'triangle', 0.12, null, 0.05); },
    jump() { this.tone(280, 0.2, 'square', 0.07, 720); },
    slide() { this.noise(0.3, 0.18, 700); },
    lane() { this.noise(0.09, 0.09, 2600); },
    power() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.16, 'triangle', 0.14, null, i * 0.07)); },
    shieldBreak() { this.noise(0.35, 0.3, 1500); this.tone(500, 0.3, 'sawtooth', 0.08, 120); },
    bump() { this.tone(160, 0.18, 'square', 0.14, 70); this.noise(0.15, 0.2, 500); },
    crash() { this.noise(0.6, 0.45, 350); this.tone(220, 0.55, 'sawtooth', 0.14, 45); },
    click() { this.tone(880, 0.05, 'sine', 0.1); },
  };

  /* ================= أدوات بناء الأشكال ================= */
  const litMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler();
  const tmpP = new THREE.Vector3(), tmpS = new THREE.Vector3(), tmpC = new THREE.Color();

  const GEO = {
    box: new THREE.BoxGeometry(1, 1, 1),
    cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
    cyl6: new THREE.CylinderGeometry(0.5, 0.5, 1, 6),
    cone: new THREE.ConeGeometry(0.5, 1, 6),
    sph: new THREE.SphereGeometry(0.5, 8, 6),
    dome: new THREE.SphereGeometry(0.5, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2),
    oct: new THREE.OctahedronGeometry(0.5, 0),
    wheel: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
  };

  // يدمج قطع كثيرة في شبكة وحدة (أو ثنتين: عادية ومضيئة) لتقليل نداءات الرسم = أداء أحسن على الجوال
  function merged(parts) {
    const buckets = { lit: [], glow: [] };
    for (const pt of parts) {
      const src = GEO[pt.g] || pt.g;
      const g = src.index ? src.toNonIndexed() : src.clone();
      tmpE.set(...(pt.r || [0, 0, 0]));
      tmpQ.setFromEuler(tmpE);
      tmpP.set(...(pt.p || [0, 0, 0]));
      tmpS.set(...(pt.s || [1, 1, 1]));
      tmpM.compose(tmpP, tmpQ, tmpS);
      g.applyMatrix4(tmpM);
      const n = g.attributes.position.count;
      const col = new Float32Array(n * 3);
      tmpC.set(pt.c);
      for (let i = 0; i < n; i++) { col[i * 3] = tmpC.r; col[i * 3 + 1] = tmpC.g; col[i * 3 + 2] = tmpC.b; }
      buckets[pt.glow ? 'glow' : 'lit'].push({ pos: g.attributes.position.array, nor: g.attributes.normal.array, col });
      g.dispose();
    }
    const out = {};
    for (const key of ['lit', 'glow']) {
      const list = buckets[key];
      if (!list.length) continue;
      let total = 0; for (const it of list) total += it.pos.length;
      const pos = new Float32Array(total), nor = new Float32Array(total), col = new Float32Array(total);
      let off = 0;
      for (const it of list) { pos.set(it.pos, off); nor.set(it.nor, off); col.set(it.col, off); off += it.pos.length; }
      const bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      bg.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      bg.setAttribute('color', new THREE.BufferAttribute(col, 3));
      bg.computeBoundingSphere();
      out[key] = bg;
    }
    return out;
  }
  function meshFrom(geos) {
    const grp = new THREE.Group();
    if (geos.lit) grp.add(new THREE.Mesh(geos.lit, litMat));
    if (geos.glow) grp.add(new THREE.Mesh(geos.glow, glowMat));
    return grp;
  }

  /* ================= المشهد ================= */
  const canvas = $('c');
  const dpr = window.devicePixelRatio || 1;
  let pixelRatio = Math.min(dpr, 1.75);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: dpr < 2, powerPreference: 'high-performance' });
  renderer.setPixelRatio(pixelRatio);

  const scene = new THREE.Scene();
  const FOG_COLOR = 0xf0a070;
  scene.fog = new THREE.Fog(FOG_COLOR, 45, 135);

  // سماء الغروب: تدرّج مرسوم بالكود
  (function makeSky() {
    const cv = document.createElement('canvas'); cv.width = 4; cv.height = 256;
    const cx = cv.getContext('2d');
    const gr = cx.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#2b1d4e'); gr.addColorStop(0.35, '#7b3f72');
    gr.addColorStop(0.62, '#e2725b'); gr.addColorStop(0.8, '#f6a96c'); gr.addColorStop(1, '#f6c07e');
    cx.fillStyle = gr; cx.fillRect(0, 0, 4, 256);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    scene.background = tex;
  })();

  scene.add(new THREE.HemisphereLight(0xffe0b8, 0x6a4a7a, 1.5));
  const sunLight = new THREE.DirectionalLight(0xffb07a, 1.9);
  sunLight.position.set(-6, 9, -12);
  scene.add(sunLight);

  const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 260);

  // الأفق البعيد: شمس ومدينة قباب ومآذن تتحرك مع اللاعب
  const horizon = new THREE.Group();
  (function makeHorizon() {
    const sun = new THREE.Mesh(new THREE.CircleGeometry(16, 28), new THREE.MeshBasicMaterial({ color: 0xffb35c, fog: false }));
    sun.position.set(6, 9, -215);
    horizon.add(sun);
    const halo = new THREE.Mesh(new THREE.CircleGeometry(24, 28), new THREE.MeshBasicMaterial({ color: 0xffc98a, fog: false, transparent: true, opacity: 0.35 }));
    halo.position.set(6, 9, -216);
    horizon.add(halo);
    const rng = L.mulberry32(7);
    const parts = [];
    const sil = 0x6e3f66, sil2 = 0x8a4a6a;
    for (let i = 0; i < 26; i++) {
      const x = -95 + i * 7.5 + rng() * 3;
      const h = 6 + rng() * 14, w = 5 + rng() * 5;
      const c = rng() < 0.5 ? sil : sil2;
      parts.push({ g: 'box', c, p: [x, h / 2 - 2, -200], s: [w, h, 4] });
      if (rng() < 0.35) parts.push({ g: 'dome', c, p: [x, h - 2, -200], s: [w * 0.8, w * 0.7, w * 0.8] });
      if (rng() < 0.2) {
        const mh = h + 10 + rng() * 8;
        parts.push({ g: 'cyl6', c, p: [x + w / 2, mh / 2 - 2, -199], s: [1.4, mh, 1.4] });
        parts.push({ g: 'cone', c, p: [x + w / 2, mh - 1, -199], s: [2, 3, 2] });
      }
    }
    const geo = merged(parts).lit;
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
    horizon.add(m);
  })();
  scene.add(horizon);

  /* ================= قطع الطريق والديكور (تتكرر) ================= */
  const SEG_LEN = 30, SEG_COUNT = 6;
  const PAL_WALL = [0xe9c46a, 0xf2b880, 0xd4a373, 0xcb997e, 0xe6b98a, 0xdcae7a];
  const PAL_CLOTH = [0xc0392b, 0x2a9d8f, 0x6a4c93, 0xe76f51, 0x1d6fa3, 0xd4a017];
  const PAL_LANT = [0xffc04d, 0xff7a4d, 0x9be27a, 0xffe08a, 0x66d9ff];

  function buildSegmentVariant(seed) {
    const rng = L.mulberry32(seed);
    const pick = (a) => a[Math.floor(rng() * a.length)];
    const P = [];
    const H = SEG_LEN / 2;
    // الأرضية: طريق حجري + فواصل المسارات + أرصفة
    P.push({ g: 'box', c: 0xd8a46a, p: [0, -0.15, 0], s: [7.2, 0.3, SEG_LEN] });
    for (let i = 0; i < 6; i++) P.push({ g: 'box', c: 0xc8925a, p: [(i % 3 - 1) * 2.2, 0.005, -H + 2.5 + i * 5], s: [1.6, 0.02, 2.2] });
    P.push({ g: 'box', c: 0x9c6b3f, p: [-1.1, 0.01, 0], s: [0.1, 0.02, SEG_LEN] });
    P.push({ g: 'box', c: 0x9c6b3f, p: [1.1, 0.01, 0], s: [0.1, 0.02, SEG_LEN] });
    for (const side of [-1, 1]) {
      P.push({ g: 'box', c: 0xb98252, p: [side * 5.1, 0.1, 0], s: [3, 0.5, SEG_LEN] });
      // مباني
      let z = -H;
      while (z < H - 2) {
        const len = 6 + rng() * 5, ht = 5 + rng() * 6, wall = pick(PAL_WALL);
        const cz = Math.min(z + len / 2, H - len / 2);
        P.push({ g: 'box', c: wall, p: [side * 8.6, ht / 2, cz], s: [4, ht, len - 0.3] });
        P.push({ g: 'box', c: 0xf3d9b1, p: [side * 8.6, ht + 0.2, cz], s: [4.3, 0.4, len] });
        // باب مقوّس وشبابيك
        P.push({ g: 'box', c: 0x4a2c2a, p: [side * 6.58, 1.2, cz], s: [0.05, 2.4, 1.4] });
        P.push({ g: 'cyl', c: 0x4a2c2a, p: [side * 6.58, 2.4, cz], s: [0.05, 1.4, 1.4], r: [0, 0, Math.PI / 2] });
        if (ht > 6) for (const wz of [-len / 4, len / 4]) P.push({ g: 'box', c: 0x5b3a4a, p: [side * 6.58, ht - 1.8, cz + wz], s: [0.06, 1.2, 0.8] });
        if (rng() < 0.3) P.push({ g: 'dome', c: 0xf1e3c8, p: [side * 8.6, ht + 0.4, cz], s: [2.8, 2.2, 2.8] });
        z += len;
      }
      // بسطات السوق على الرصيف بمظلات ملونة
      for (let k = 0; k < 2; k++) {
        const sz = -H + 4 + k * 15 + rng() * 6;
        const cloth = pick(PAL_CLOTH);
        P.push({ g: 'box', c: 0x7a4a2a, p: [side * 5.2, 0.85, sz], s: [1.6, 0.9, 3] });
        P.push({ g: 'box', c: pick([0xe63946, 0xf4a261, 0x8ab17d, 0xffd166]), p: [side * 5.2, 1.4, sz], s: [1.3, 0.25, 2.6] });
        P.push({ g: 'box', c: 0x5a3a22, p: [side * 4.45, 1.6, sz - 1.4], s: [0.1, 3.2, 0.1] });
        P.push({ g: 'box', c: 0x5a3a22, p: [side * 4.45, 1.6, sz + 1.4], s: [0.1, 3.2, 0.1] });
        P.push({ g: 'box', c: cloth, p: [side * 5.3, 3.1, sz], s: [2.2, 0.12, 3.4], r: [0, 0, side * -0.35] });
        P.push({ g: 'box', c: 0xfff1d6, p: [side * 4.3, 2.75, sz], s: [0.06, 0.35, 3.4] });
      }
      if (rng() < 0.5) { // نخلة
        const pz = -H + 3 + rng() * (SEG_LEN - 6);
        P.push({ g: 'cyl6', c: 0x8b5a2b, p: [side * 6.3, 2.5, pz], s: [0.35, 5, 0.35], r: [0, 0, side * 0.08] });
        for (let f = 0; f < 6; f++) {
          const a = f / 6 * Math.PI * 2;
          P.push({ g: 'box', c: 0x3f7d3a, p: [side * 6.5 + Math.cos(a) * 1.1, 5, pz + Math.sin(a) * 1.1], s: [2.4, 0.08, 0.5], r: [0, -a, -0.35] });
        }
      }
    }
    // حبل فوانيس فوق الشارع
    const ropeZ = -H + 5 + rng() * 20;
    P.push({ g: 'box', c: 0x3b2a2a, p: [0, 6.6, ropeZ], s: [13.4, 0.05, 0.05] });
    for (let i = 0; i < 4; i++) {
      const lx = -4.8 + i * 3.2 + (rng() - 0.5);
      const drop = 0.6 + rng() * 0.6;
      P.push({ g: 'box', c: 0x3b2a2a, p: [lx, 6.6 - drop / 2, ropeZ], s: [0.03, drop, 0.03] });
      P.push({ g: 'oct', c: pick(PAL_LANT), p: [lx, 6.6 - drop - 0.35, ropeZ], s: [0.5, 0.8, 0.5], glow: true });
      P.push({ g: 'cyl6', c: 0x6b4a1a, p: [lx, 6.6 - drop, ropeZ], s: [0.28, 0.1, 0.28] });
    }
    // بوابة قوسية أحياناً
    if (rng() < 0.3) {
      const az = -H + 3;
      for (const sx of [-1, 1]) P.push({ g: 'box', c: 0xe7c590, p: [sx * 4.1, 3.5, az], s: [0.9, 7, 1] });
      P.push({ g: 'box', c: 0xe7c590, p: [0, 7.4, az], s: [9.1, 1.2, 1] });
      P.push({ g: 'box', c: 0x2a9d8f, p: [0, 7.4, az + 0.52], s: [6, 0.4, 0.05] });
    }
    return merged(P);
  }
  const segVariants = [11, 23, 37, 41, 53, 67].map(buildSegmentVariant);
  const segments = [];
  for (let i = 0; i < SEG_COUNT; i++) {
    const v = segVariants[i % segVariants.length];
    const lit = new THREE.Mesh(v.lit, litMat), glow = new THREE.Mesh(v.glow, glowMat);
    const g = new THREE.Group(); g.add(lit); g.add(glow);
    scene.add(g);
    segments.push({ group: g, lit, glow, z: 0 });
  }
  function setSegVariant(seg, idx) { const v = segVariants[idx]; seg.lit.geometry = v.lit; seg.glow.geometry = v.glow; }

  /* ================= العوائق ================= */
  const OB_GEO = {
    barrier: merged([ // بسطة بهارات منخفضة
      { g: 'box', c: 0x8b5a2b, p: [0, 0.35, 0], s: [1.8, 0.7, 0.7] },
      { g: 'box', c: 0x6b4220, p: [0, 0.72, 0], s: [1.9, 0.06, 0.8] },
      { g: 'cyl', c: 0xb5651d, p: [-0.55, 0.88, 0], s: [0.5, 0.28, 0.5] },
      { g: 'cone', c: 0xd62828, p: [-0.55, 1.07, 0], s: [0.45, 0.2, 0.45] },
      { g: 'cyl', c: 0xb5651d, p: [0, 0.88, 0], s: [0.5, 0.28, 0.5] },
      { g: 'cone', c: 0xf6bd60, p: [0, 1.07, 0], s: [0.45, 0.2, 0.45] },
      { g: 'cyl', c: 0xb5651d, p: [0.55, 0.88, 0], s: [0.5, 0.28, 0.5] },
      { g: 'cone', c: 0x6a994e, p: [0.55, 1.07, 0], s: [0.45, 0.2, 0.45] },
      { g: 'box', c: 0xffe08a, p: [0, 0.4, 0.36], s: [1.6, 0.08, 0.02], glow: true },
    ]),
    awning: merged([ // مظلة قماش مخططة
      { g: 'box', c: 0x5a3a22, p: [-1.0, 1.4, 0], s: [0.14, 2.8, 0.14] },
      { g: 'box', c: 0x5a3a22, p: [1.0, 1.4, 0], s: [0.14, 2.8, 0.14] },
      { g: 'box', c: 0xc0392b, p: [-0.7, 2.0, 0], s: [0.6, 1.1, 0.25] },
      { g: 'box', c: 0xfff1d6, p: [0, 2.0, 0], s: [0.6, 1.1, 0.25] },
      { g: 'box', c: 0xc0392b, p: [0.7, 2.0, 0], s: [0.6, 1.1, 0.25] },
      { g: 'box', c: 0x3b2a2a, p: [0, 2.6, 0], s: [2.2, 0.1, 0.1] },
      { g: 'cone', c: 0xffd166, p: [-0.7, 1.35, 0], s: [0.18, 0.25, 0.18], r: [Math.PI, 0, 0] },
      { g: 'cone', c: 0xffd166, p: [0, 1.35, 0], s: [0.18, 0.25, 0.18], r: [Math.PI, 0, 0] },
      { g: 'cone', c: 0xffd166, p: [0.7, 1.35, 0], s: [0.18, 0.25, 0.18], r: [Math.PI, 0, 0] },
      { g: 'oct', c: 0xffc04d, p: [0, 2.85, 0], s: [0.3, 0.45, 0.3], glow: true },
    ]),
    cart: merged((() => { // عربة تمر خشبية
      const p = [
        { g: 'box', c: 0x9c6b3f, p: [0, 1.05, 0], s: [1.75, 0.9, 3.3] },
        { g: 'box', c: 0x7a4a2a, p: [0, 0.62, 0], s: [1.85, 0.12, 3.4] },
        { g: 'box', c: 0x6b3f1f, p: [0, 1.52, 0], s: [1.85, 0.08, 3.4] },
        { g: 'box', c: 0x5a3a22, p: [0, 0.8, 1.95], s: [0.12, 0.12, 0.9] },
      ];
      for (const sx of [-1, 1]) for (const sz of [-1.05, 1.05]) {
        p.push({ g: 'wheel', c: 0x4a2c1a, p: [sx * 0.95, 0.42, sz], s: [0.84, 0.14, 0.84], r: [0, 0, Math.PI / 2] });
        p.push({ g: 'cyl', c: 0xd4a017, p: [sx * 1.03, 0.42, sz], s: [0.2, 0.05, 0.2], r: [0, 0, Math.PI / 2] });
      }
      const rng = L.mulberry32(99);
      for (let i = 0; i < 14; i++) p.push({ g: 'sph', c: rng() < 0.5 ? 0x6b2f12 : 0x8a3f18, p: [(rng() - 0.5) * 1.3, 1.65 + rng() * 0.25, (rng() - 0.5) * 2.8], s: [0.45, 0.35, 0.35] });
      for (const sx of [-0.8, 0.8]) for (const sz of [-1.5, 1.5]) p.push({ g: 'box', c: 0x5a3a22, p: [sx, 2.2, sz], s: [0.08, 1.3, 0.08] });
      p.push({ g: 'box', c: 0x2a9d8f, p: [0, 2.9, 0], s: [1.9, 0.12, 3.5] });
      p.push({ g: 'box', c: 0xfff1d6, p: [0, 2.82, 1.76], s: [1.9, 0.25, 0.04] });
      p.push({ g: 'box', c: 0xffe08a, p: [0, 1.05, 1.66], s: [1.2, 0.18, 0.02], glow: true });
      return p;
    })()),
    camel: merged((() => { // جمل توصيل آلي (رأسه باتجاه اللاعب)
      const metal = 0xb08d57, dark = 0x5c4a3a, joint = 0x3a3030;
      const p = [
        { g: 'box', c: metal, p: [0, 1.75, 0], s: [1.25, 0.95, 2.1] },
        { g: 'box', c: 0xc9a46a, p: [0, 2.35, -0.1], s: [0.95, 0.5, 1.0] },
        { g: 'sph', c: 0xc9a46a, p: [0, 2.6, -0.1], s: [0.9, 0.5, 0.95] },
        { g: 'box', c: metal, p: [0, 2.55, 1.15], s: [0.4, 1.3, 0.4], r: [0.45, 0, 0] },
        { g: 'box', c: metal, p: [0, 3.2, 1.55], s: [0.5, 0.45, 0.85] },
        { g: 'box', c: dark, p: [0, 3.05, 1.95], s: [0.42, 0.25, 0.1] },
        { g: 'box', c: 0x66e0ff, p: [-0.26, 3.3, 1.7], s: [0.03, 0.12, 0.22], glow: true },
        { g: 'box', c: 0x66e0ff, p: [0.26, 3.3, 1.7], s: [0.03, 0.12, 0.22], glow: true },
        { g: 'box', c: joint, p: [0, 1.25, 0], s: [1.1, 0.1, 1.9] },
        { g: 'box', c: 0xc0392b, p: [-0.75, 1.75, -0.2], s: [0.3, 0.7, 0.9] },
        { g: 'box', c: 0x2a9d8f, p: [0.75, 1.75, -0.2], s: [0.3, 0.7, 0.9] },
        { g: 'box', c: 0xffd166, p: [0, 1.75, -1.07], s: [0.8, 0.12, 0.03], glow: true },
      ];
      for (const sx of [-0.42, 0.42]) for (const sz of [-0.8, 0.8]) {
        p.push({ g: 'cyl', c: dark, p: [sx, 0.7, sz], s: [0.22, 1.3, 0.22] });
        p.push({ g: 'sph', c: joint, p: [sx, 0.75, sz], s: [0.3, 0.3, 0.3] });
        p.push({ g: 'box', c: joint, p: [sx, 0.05, sz + 0.05], s: [0.32, 0.1, 0.4] });
      }
      return p;
    })()),
  };
  const obPools = { barrier: [], awning: [], cart: [], camel: [] };
  const obstacles = [];
  function acquireOb(type, x, z) {
    let ob = obPools[type].pop();
    if (!ob) { ob = { type, group: meshFrom(OB_GEO[type]) }; scene.add(ob.group); }
    ob.x = x; ob.z = z; ob.hit = false;
    ob.group.position.set(x, 0, z); ob.group.visible = true; ob.group.rotation.set(0, 0, 0);
    obstacles.push(ob);
    return ob;
  }
  function releaseOb(i) { const ob = obstacles[i]; ob.group.visible = false; obPools[ob.type].push(ob); obstacles.splice(i, 1); }

  /* ================= التمرات الذهبية (InstancedMesh = نداء رسم واحد) ================= */
  const MAX_DATES = 220;
  const dateGeo = new THREE.SphereGeometry(0.22, 8, 6); dateGeo.scale(1, 1.55, 1);
  const dateMat = new THREE.MeshLambertMaterial({ color: 0xffb020, emissive: 0x8a5200 });
  const dateMesh = new THREE.InstancedMesh(dateGeo, dateMat, MAX_DATES);
  dateMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  dateMesh.frustumCulled = false;
  scene.add(dateMesh);
  const dates = []; // {x,y,z}
  const dObj = new THREE.Object3D();
  function addDate(x, y, z) { if (dates.length < MAX_DATES) dates.push({ x, y, z, pulled: false }); }

  /* ================= القوى الخاصة ================= */
  const POWER_GEO = {
    cloak: merged([
      { g: 'cone', c: 0x7b2cbf, p: [0, 0, 0], s: [0.9, 1.1, 0.5] },
      { g: 'box', c: 0xc99cff, p: [0, 0.45, 0.26], s: [0.5, 0.1, 0.02], glow: true },
      { g: 'sph', c: 0xe0c3ff, p: [0, 0.6, 0], s: [0.25, 0.25, 0.25], glow: true },
    ]),
    magnet: merged([
      { g: 'sph', c: 0x6a994e, p: [0, 0, 0], s: [0.55, 0.95, 0.55] },
      { g: 'cyl', c: 0x3f5f2a, p: [0, 0.52, 0], s: [0.1, 0.18, 0.1] },
      { g: 'box', c: 0xb7f08f, p: [0, 0, 0.27], s: [0.06, 0.7, 0.02], glow: true },
    ]),
    shield: merged([
      { g: 'oct', c: 0xe9c46a, p: [0, 0, 0], s: [0.95, 1.1, 0.95] },
      { g: 'oct', c: 0xfff1c1, p: [0, 0, 0], s: [0.5, 0.6, 0.5], glow: true },
    ]),
  };
  const POWER_COLORS = { cloak: 0xb46cff, magnet: 0x8fe06a, shield: 0xffd166 };
  const POWER_NAMES = { cloak: 'عباءة الريح', magnet: 'مغناطيس الهيل', shield: 'درع الرمل' };
  const ringGeo = new THREE.TorusGeometry(0.75, 0.05, 6, 20);
  const pwPools = { cloak: [], magnet: [], shield: [] };
  const powerups = [];
  function acquirePower(type, x, z) {
    let pw = pwPools[type].pop();
    if (!pw) {
      const g = meshFrom(POWER_GEO[type]);
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: POWER_COLORS[type], transparent: true, opacity: 0.7 }));
      g.add(ring);
      pw = { type, group: g, ring }; scene.add(g);
    }
    pw.x = x; pw.z = z; pw.y = 1.2;
    pw.group.position.set(x, pw.y, z); pw.group.visible = true;
    powerups.push(pw);
  }
  function releasePower(i) { const pw = powerups[i]; pw.group.visible = false; pwPools[pw.type].push(pw); powerups.splice(i, 1); }

  /* ================= البطل: ولد على سكيت بورد طائر ================= */
  const hero = new THREE.Group();
  const heroParts = (() => {
    const M = (c) => new THREE.MeshLambertMaterial({ color: c });
    const box = (w, h, d, c, x, y, z, parent) => { const m = new THREE.Mesh(GEO.box, M(c)); m.scale.set(w, h, d); m.position.set(x, y, z); parent.add(m); return m; };
    const board = new THREE.Group(); hero.add(board);
    box(0.78, 0.1, 1.55, 0x2a9d8f, 0, 0.36, 0, board);
    box(0.7, 0.03, 1.4, 0xf4d58d, 0, 0.42, 0, board);
    const glowB = new THREE.Mesh(GEO.box, new THREE.MeshBasicMaterial({ color: 0x7ff5ff })); glowB.scale.set(0.55, 0.04, 1.2); glowB.position.set(0, 0.29, 0); board.add(glowB);
    for (const z of [-0.5, 0.5]) { const t = new THREE.Mesh(GEO.cyl, new THREE.MeshBasicMaterial({ color: 0xbff9ff })); t.scale.set(0.3, 0.06, 0.3); t.position.set(0, 0.26, z); board.add(t); }

    const rider = new THREE.Group(); rider.position.y = 0.42; hero.add(rider);
    const legL = box(0.2, 0.62, 0.24, 0x2f3e5c, -0.15, 0.33, 0.1, rider);
    const legR = box(0.2, 0.62, 0.24, 0x2f3e5c, 0.15, 0.33, -0.1, rider);
    box(0.24, 0.1, 0.34, 0xf1faee, -0.15, 0.05, 0.12, rider);
    box(0.24, 0.1, 0.34, 0xf1faee, 0.15, 0.05, -0.08, rider);
    box(0.58, 0.66, 0.34, 0xe76f51, 0, 0.95, 0, rider);       // ثوب قصير برتقالي
    box(0.6, 0.12, 0.36, 0x264653, 0, 0.66, 0, rider);         // حزام
    const armL = box(0.15, 0.56, 0.18, 0xe76f51, -0.37, 0.98, 0, rider);
    const armR = box(0.15, 0.56, 0.18, 0xe76f51, 0.37, 0.98, 0, rider);
    box(0.62, 0.14, 0.38, 0xf4a261, 0, 1.3, 0, rider);         // لثمة على الرقبة
    box(0.42, 0.44, 0.42, 0xc68642, 0, 1.58, 0, rider);        // الراس
    box(0.46, 0.16, 0.46, 0x1d3557, 0, 1.84, 0, rider);        // طاقية
    box(0.36, 0.05, 0.25, 0x1d3557, 0, 1.78, 0.32, rider);     // حافة الطاقية للخلف
    box(0.08, 0.3, 0.08, 0xf4a261, 0.25, 1.25, 0.25, rider);   // طرف اللثمة
    // عباءة الريح (تبان وقت الطيران)
    const cape = new THREE.Mesh(GEO.box, new THREE.MeshLambertMaterial({ color: 0x7b2cbf, emissive: 0x2a0a50 }));
    cape.scale.set(0.7, 1.1, 0.05); cape.position.set(0, 0.85, 0.3); cape.visible = false; rider.add(cape);
    // درع الرمل
    const shield = new THREE.Mesh(new THREE.SphereGeometry(1.25, 14, 10), new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.22, depthWrite: false }));
    shield.position.y = 1.1; shield.visible = false; hero.add(shield);
    // حلقة المغناطيس
    const mag = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.05, 6, 24), new THREE.MeshBasicMaterial({ color: 0x9be27a, transparent: true, opacity: 0.8 }));
    mag.rotation.x = Math.PI / 2; mag.position.y = 0.5; mag.visible = false; hero.add(mag);
    // ظل بسيط
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.6, 16), new THREE.MeshBasicMaterial({ color: 0x3a1a10, transparent: true, opacity: 0.3, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    scene.add(shadow);
    return { board, rider, legL, legR, armL, armR, cape, shield, mag, shadow };
  })();
  scene.add(hero);

  /* ================= حارس السوق (روبوت) ================= */
  const guard = meshFrom(merged([
    { g: 'cyl', c: 0x4a4e69, p: [0, 0.35, 0], s: [1.1, 0.3, 1.1] },
    { g: 'cyl', c: 0xff4d4d, p: [0, 0.18, 0], s: [0.8, 0.06, 0.8], glow: true },
    { g: 'box', c: 0x8d99ae, p: [0, 1.25, 0], s: [1.05, 1.3, 0.75] },
    { g: 'box', c: 0x2b2d42, p: [0, 1.25, -0.39], s: [0.6, 0.5, 0.04] },
    { g: 'box', c: 0xffd166, p: [0, 1.4, -0.41], s: [0.25, 0.25, 0.02], glow: true },
    { g: 'box', c: 0x8d99ae, p: [0, 2.2, 0], s: [0.75, 0.6, 0.65] },
    { g: 'box', c: 0xff3b3b, p: [0, 2.25, -0.33], s: [0.55, 0.14, 0.03], glow: true },
    { g: 'cyl', c: 0x2b2d42, p: [0, 2.65, 0], s: [0.05, 0.4, 0.05] },
    { g: 'sph', c: 0xff3b3b, p: [0, 2.9, 0], s: [0.15, 0.15, 0.15], glow: true },
    { g: 'box', c: 0x6c757d, p: [-0.68, 1.45, -0.35], s: [0.22, 0.22, 0.9] },
    { g: 'box', c: 0x6c757d, p: [0.68, 1.45, -0.35], s: [0.22, 0.22, 0.9] },
    { g: 'box', c: 0x2b2d42, p: [-0.68, 1.45, -0.85], s: [0.3, 0.3, 0.2] },
    { g: 'box', c: 0x2b2d42, p: [0.68, 1.45, -0.85], s: [0.3, 0.3, 0.2] },
  ]));
  scene.add(guard);

  /* ================= حالة اللعبة ================= */
  const G = {
    state: 'menu', t: 0, speed: 0, dist: 0, dates: 0, score: 0, best: store.get('rakd_best', 0),
    nextRowZ: 0, guardDist: 3, guardTarget: 3, dieT: 0, rng: Math.random,
    p: { lane: 1, prevLane: 1, x: 0, y: 0, vy: 0, z: 0, sliding: 0, flying: 0, magnet: 0, shield: false, invuln: 0, stumble: 0 },
  };

  function resetWorld() {
    while (obstacles.length) releaseOb(obstacles.length - 1);
    while (powerups.length) releasePower(powerups.length - 1);
    dates.length = 0;
    const p = G.p;
    Object.assign(p, { lane: 1, prevLane: 1, x: 0, y: 0, vy: 0, z: 0, sliding: 0, flying: 0, magnet: 0, shield: false, invuln: 0, stumble: 0 });
    G.t = 0; G.speed = L.BASE_SPEED; G.dist = 0; G.dates = 0; G.score = 0;
    G.nextRowZ = -45; G.guardDist = 2.5; G.guardTarget = 2.5; G.dieT = 0;
    segments.forEach((s, i) => { s.z = 15 - SEG_LEN / 2 - i * SEG_LEN; s.group.position.z = s.z; setSegVariant(s, i % segVariants.length); });
    for (let i = 0; i < 8; i++) addDate(0, 0.9, -12 - i * 2.2); // تمرات ترحيبية
    hero.rotation.set(0, 0, 0);
    lastHud = {};
  }

  /* ================= توليد الصفوف ================= */
  function spawnRow(z) {
    const row = L.makeRow(G.rng, G.t);
    for (const o of row.obstacles) acquireOb(o.type, L.laneX(o.lane), z);
    if (G.p.flying > 0.8) {
      const lane = Math.floor(G.rng() * 3);
      for (let i = 0; i < 8; i++) addDate(L.laneX(lane), L.FLY_HEIGHT + 1.0, z + 2 + i * 1.6);
    } else if (row.dates) {
      const d = row.dates, x = L.laneX(d.lane);
      if (d.arc) {
        for (let i = 0; i < d.count; i++) {
          const k = (i - (d.count - 1) / 2) / ((d.count - 1) / 2 + 0.5);
          addDate(x, 0.9 + 2.0 * (1 - k * k), z + (i - (d.count - 1) / 2) * 1.5);
        }
      } else {
        for (let i = 0; i < d.count; i++) addDate(x, 0.9, z + 3 + i * 1.6);
      }
    }
    if (row.power) acquirePower(row.power.type, L.laneX(row.power.lane), z);
  }

  /* ================= التحكم ================= */
  function act(a) {
    if (G.state !== 'playing') return;
    const p = G.p;
    if (a === 'left' || a === 'right') {
      const nl = L.clampLane(p.lane + (a === 'left' ? -1 : 1));
      if (nl !== p.lane) { p.prevLane = p.lane; p.lane = nl; Sfx.lane(); }
    } else if (a === 'up') {
      if (p.flying > 0) return;
      if (p.y < 0.05) { p.vy = L.JUMP_V; p.sliding = 0; Sfx.jump(); }
    } else if (a === 'down') {
      if (p.flying > 0) return;
      if (p.y > 0.05) p.vy = -28;
      p.sliding = L.SLIDE_TIME; Sfx.slide();
    }
  }

  const KEYMAP = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', Space: 'up', ArrowDown: 'down', KeyS: 'down' };
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' || e.code === 'KeyP') { togglePause(); return; }
    if ((e.code === 'Enter' || e.code === 'Space') && (G.state === 'menu' || G.state === 'over')) { e.preventDefault(); startGame(); return; }
    const a = KEYMAP[e.code];
    if (a) { e.preventDefault(); if (!e.repeat) act(a); }
  });

  // السحب باللمس: نستجيب أثناء الحركة (أسرع إحساس) مو بس عند رفع الإصبع
  let touch = null;
  const SWIPE = 28;
  window.addEventListener('touchstart', (e) => {
    if (e.target.closest && e.target.closest('button')) return;
    const t = e.changedTouches[0]; touch = { x: t.clientX, y: t.clientY, done: false };
  }, { passive: true });
  window.addEventListener('touchmove', (e) => {
    if (G.state === 'playing') e.preventDefault();
    if (!touch || touch.done) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touch.x, dy = t.clientY - touch.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE) return;
    touch.done = true;
    if (Math.abs(dx) > Math.abs(dy)) act(dx < 0 ? 'left' : 'right'); else act(dy < 0 ? 'up' : 'down');
  }, { passive: false });
  window.addEventListener('touchend', () => { touch = null; }, { passive: true });

  /* ================= الواجهة ================= */
  const ui = {
    hud: $('hud'), score: $('score'), dates: $('dates'), powers: $('powers'), toast: $('toast'),
    start: $('startScreen'), pause: $('pauseScreen'), over: $('overScreen'),
    muteBtn: $('muteBtn'), pauseBtn: $('pauseBtn'),
  };
  function show(el, on) { el.classList.toggle('hidden', !on); }
  let toastTimer = 0;
  function toast(msg) { ui.toast.textContent = msg; ui.toast.classList.add('show'); toastTimer = 1.3; }
  function refreshMute() { ui.muteBtn.textContent = Sfx.muted ? '🔇' : '🔊'; }
  refreshMute();
  $('bestStart').textContent = G.best;

  let lastHud = {};
  function updateHud() {
    const p = G.p;
    if (lastHud.score !== G.score) { ui.score.textContent = G.score; lastHud.score = G.score; }
    if (lastHud.dates !== G.dates) { ui.dates.textContent = G.dates; lastHud.dates = G.dates; }
    const key = (p.flying > 0 ? 'c' + Math.ceil(p.flying * 10) : '') + (p.magnet > 0 ? 'm' + Math.ceil(p.magnet * 10) : '') + (p.shield ? 's' : '');
    if (lastHud.powers !== key) {
      lastHud.powers = key;
      let h = '';
      const chip = (type, frac) => `<div class="power-chip" style="--pc:#${POWER_COLORS[type].toString(16)}">${POWER_NAMES[type]}${frac === null ? '' : `<div class="bar"><i style="width:${Math.round(frac * 100)}%"></i></div>`}</div>`;
      if (p.flying > 0) h += chip('cloak', p.flying / L.FLY_TIME);
      if (p.magnet > 0) h += chip('magnet', p.magnet / L.MAGNET_TIME);
      if (p.shield) h += chip('shield', null);
      ui.powers.innerHTML = h;
    }
  }

  function startGame() {
    Sfx.init(); Sfx.click();
    resetWorld();
    G.state = 'playing';
    show(ui.start, false); show(ui.over, false); show(ui.pause, false);
    show(ui.hud, true); show(ui.pauseBtn, true);
    toast('اركض!');
  }
  function goHome() {
    G.state = 'menu'; resetWorld();
    $('bestStart').textContent = G.best;
    show(ui.over, false); show(ui.pause, false); show(ui.hud, false); show(ui.pauseBtn, false);
    show(ui.start, true);
  }
  function togglePause(force) {
    if (G.state === 'playing' && force !== false) { G.state = 'paused'; show(ui.pause, true); Sfx.ctx && Sfx.ctx.suspend(); }
    else if (G.state === 'paused' && force !== true) { G.state = 'playing'; show(ui.pause, false); Sfx.init(); }
  }
  function die() {
    G.state = 'dying'; G.dieT = 0; G.guardTarget = 1.6;
    Sfx.crash();
    if (navigator.vibrate) try { navigator.vibrate(120); } catch (e) { /* */ }
  }
  function gameOver() {
    G.state = 'over';
    const rec = G.score > G.best;
    if (rec) { G.best = G.score; store.set('rakd_best', G.best); }
    store.set('rakd_total_dates', store.get('rakd_total_dates', 0) + G.dates);
    $('finalScore').textContent = G.score; $('finalDates').textContent = G.dates; $('bestOver').textContent = G.best;
    show($('newRecord'), rec);
    show(ui.hud, false); show(ui.pauseBtn, false); show(ui.over, true);
  }

  $('startBtn').addEventListener('click', startGame);
  $('againBtn').addEventListener('click', startGame);
  $('homeBtn').addEventListener('click', () => { Sfx.click(); goHome(); });
  $('pauseHomeBtn').addEventListener('click', () => { Sfx.init(); Sfx.click(); goHome(); });
  $('resumeBtn').addEventListener('click', () => togglePause(false));
  ui.pauseBtn.addEventListener('click', () => togglePause(true));
  ui.muteBtn.addEventListener('click', () => { Sfx.init(); Sfx.setMuted(!Sfx.muted); refreshMute(); Sfx.click(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { togglePause(true); if (Sfx.ctx) Sfx.ctx.suspend(); }
  });
  // زر الرجوع في أندرويد ينادي هذي الدالة؛ ترجع true إذا تعاملت معه
  window.rakdBack = function () {
    if (G.state === 'playing') { togglePause(true); return true; }
    if (G.state === 'paused' || G.state === 'over') { goHome(); return true; }
    return false;
  };

  /* ================= التحديث كل إطار ================= */
  function pickup(p, dt) {
    const px = p.x, py = p.y + 1.0, pz = p.z;
    for (let i = dates.length - 1; i >= 0; i--) {
      const d = dates[i];
      if (d.z > pz + 8) { dates.splice(i, 1); continue; }
      if (p.magnet > 0 && !d.pulled && Math.abs(d.z - pz) < 14 && d.z < pz + 1) d.pulled = true;
      if (d.pulled) {
        const k = Math.min(1, dt * 18);
        d.x += (px - d.x) * k; d.y += (py - d.y) * k; d.z += (pz - d.z) * k;
      }
      if (Math.abs(d.x - px) < 0.85 && Math.abs(d.z - pz) < 0.9 && Math.abs(d.y - py) < 1.3) {
        dates.splice(i, 1); G.dates++; Sfx.coin();
      }
    }
    for (let i = powerups.length - 1; i >= 0; i--) {
      const pw = powerups[i];
      if (pw.z > pz + 8) { releasePower(i); continue; }
      if (Math.abs(pw.x - px) < 1.0 && Math.abs(pw.z - pz) < 1.1 && Math.abs(pw.y - py) < 1.6) {
        const type = pw.type; releasePower(i);
        if (type === 'cloak') { p.flying = L.FLY_TIME; p.sliding = 0; }
        else if (type === 'magnet') p.magnet = L.MAGNET_TIME;
        else if (type === 'shield') p.shield = true;
        Sfx.power(); toast(POWER_NAMES[type] + '!');
      }
    }
  }

  function checkHits(p) {
    for (let i = 0; i < obstacles.length; i++) {
      const ob = obstacles[i];
      if (ob.hit || !L.collides(ob, p)) continue;
      if (p.invuln > 0) continue;
      if (p.shield) {
        p.shield = false; ob.hit = true; ob.group.visible = false; p.invuln = 1.0;
        Sfx.shieldBreak(); toast('انكسر درع الرمل!');
        continue;
      }
      const changing = Math.abs(p.x - L.laneX(p.lane)) > 0.3;
      if (changing) { // صدمة جانبية = تعثّر، والثانية خلال ٦ ثواني = خسارة
        if (p.stumble > 0) { die(); return; }
        p.lane = p.prevLane; p.stumble = 6; p.invuln = 0.6; G.guardTarget = 3.2;
        Sfx.bump(); toast('انتبه! الحارس وراك');
        continue;
      }
      die(); return;
    }
  }

  function update(dt) {
    const p = G.p;
    if (G.state === 'playing') {
      G.t += dt;
      G.speed = L.speedAt(G.t);
      const dz = G.speed * dt;
      p.z -= dz; G.dist += dz;
      p.x += (L.laneX(p.lane) - p.x) * Math.min(1, dt * 14);
      if (p.flying > 0) {
        p.flying -= dt;
        p.y += (L.FLY_HEIGHT - p.y) * Math.min(1, dt * 4); p.vy = 0;
        if (p.flying <= 0) { p.flying = 0; p.invuln = Math.max(p.invuln, 1.2); }
      } else {
        p.vy -= L.GRAVITY * dt; p.y += p.vy * dt;
        if (p.y <= 0) { p.y = 0; p.vy = 0; }
      }
      if (p.sliding > 0) p.sliding = Math.max(0, p.sliding - dt);
      if (p.magnet > 0) p.magnet = Math.max(0, p.magnet - dt);
      if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
      if (p.stumble > 0) { p.stumble = Math.max(0, p.stumble - dt); if (p.stumble === 0) G.guardTarget = 18; }
      if (G.t > 2.5 && p.stumble === 0) G.guardTarget = 18;

      while (G.nextRowZ > p.z - 150) { spawnRow(G.nextRowZ); G.nextRowZ -= L.rowSpacing(G.speed); }
      checkHits(p);
      if (G.state === 'playing') pickup(p, dt);
      G.score = L.scoreOf(G.dist, G.dates);
    } else if (G.state === 'dying') {
      G.dieT += dt;
      G.speed *= Math.pow(0.02, dt);
      p.z -= G.speed * dt;
      if (p.y > 0) { p.vy -= L.GRAVITY * dt; p.y = Math.max(0, p.y + p.vy * dt); }
      if (G.dieT > 1.3) gameOver();
    } else if (G.state === 'menu') {
      G.t += dt; p.z -= 6 * dt; // حركة هادية بالخلفية
      G.guardTarget = 4;
    }

    for (let i = obstacles.length - 1; i >= 0; i--) if (obstacles[i].z > p.z + 12) releaseOb(i);
    for (const s of segments) {
      if (s.z - SEG_LEN / 2 > p.z + 14) {
        s.z -= SEG_COUNT * SEG_LEN; s.group.position.z = s.z;
        setSegVariant(s, Math.floor(G.rng() * segVariants.length));
      }
    }
    if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) ui.toast.classList.remove('show'); }
  }

  /* ================= الرسم والحركة البصرية ================= */
  let clock = 0;
  function render(dt) {
    clock += dt;
    const p = G.p, P = heroParts;
    hero.position.set(p.x, p.y, p.z);
    const lean = (L.laneX(p.lane) - p.x) * -0.18;
    hero.rotation.z = lean;
    P.board.position.y = Math.sin(clock * 9) * 0.05;
    const sl = p.sliding > 0 && p.y < 0.6;
    P.rider.scale.y += ((sl ? 0.55 : 1) - P.rider.scale.y) * Math.min(1, dt * 18);
    P.rider.rotation.x += ((sl ? 0.35 : (p.y > 0.2 ? -0.15 : 0)) - P.rider.rotation.x) * Math.min(1, dt * 12);
    const sw = Math.sin(clock * 6) * 0.25;
    P.armL.rotation.x = sw; P.armR.rotation.x = -sw;
    P.cape.visible = p.flying > 0;
    if (P.cape.visible) P.cape.rotation.x = -0.6 + Math.sin(clock * 14) * 0.15;
    P.shield.visible = p.shield; if (p.shield) P.shield.rotation.y += dt;
    P.mag.visible = p.magnet > 0; if (P.mag.visible) P.mag.scale.setScalar(1 + Math.sin(clock * 8) * 0.08);
    hero.visible = !(p.invuln > 0 && G.state === 'playing' && Math.floor(clock * 14) % 2 === 0);
    if (G.state === 'dying') { hero.rotation.x = Math.min(1.1, G.dieT * 3); }
    P.shadow.position.set(p.x, 0.02, p.z);
    P.shadow.scale.setScalar(Math.max(0.3, 1 - p.y * 0.15));

    // الحارس
    G.guardDist += (G.guardTarget - G.guardDist) * Math.min(1, dt * (G.state === 'dying' ? 3 : 1.2));
    guard.position.set(guard.position.x + (p.x - guard.position.x) * Math.min(1, dt * 4), 0.4 + Math.sin(clock * 5) * 0.12, p.z + G.guardDist);
    guard.visible = G.guardDist < 16;

    // التمرات
    let n = 0;
    for (const d of dates) {
      if (d.z < p.z - 140 || n >= MAX_DATES) continue;
      dObj.position.set(d.x, d.y + Math.sin(clock * 4 + d.z) * 0.08, d.z);
      dObj.rotation.set(0.3, clock * 3 + d.z, 0);
      dObj.updateMatrix();
      dateMesh.setMatrixAt(n++, dObj.matrix);
    }
    dateMesh.count = n;
    dateMesh.instanceMatrix.needsUpdate = true;

    for (const pw of powerups) {
      pw.group.position.y = pw.y + Math.sin(clock * 3) * 0.2;
      pw.group.rotation.y = clock * 2;
    }

    // الكاميرا
    const camY = 4.6 + p.y * 0.55, camZ = p.z + 8.2;
    camera.position.x += (p.x * 0.55 - camera.position.x) * Math.min(1, dt * 6);
    camera.position.y += (camY - camera.position.y) * Math.min(1, dt * 6);
    camera.position.z = camZ;
    camera.lookAt(camera.position.x * 0.5, 1.4 + p.y * 0.45, p.z - 7);
    horizon.position.set(camera.position.x * 0.8, 0, p.z);

    renderer.render(scene, camera);
  }

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // في الوضع العمودي نوسّع زاوية الرؤية عشان المسارات الثلاثة تبان
    const vfov = 2 * Math.atan(Math.tan((29 * Math.PI) / 180) / camera.aspect) * 180 / Math.PI;
    camera.fov = Math.max(58, Math.min(88, vfov));
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  // جودة متكيّفة: إذا الجهاز بطيء ننزّل دقة الرسم تلقائياً
  const perf = { acc: 0, frames: 0, checked: 0 };
  function adapt(rawDt) {
    if (G.state !== 'playing' || perf.checked >= 2) return;
    perf.acc += rawDt; perf.frames++;
    if (perf.acc >= 3) {
      const avg = perf.acc / perf.frames;
      if (avg > 1 / 45 && pixelRatio > 1) {
        pixelRatio = Math.max(1, pixelRatio - 0.5);
        renderer.setPixelRatio(pixelRatio); resize();
      }
      perf.acc = 0; perf.frames = 0; perf.checked++;
    }
  }

  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const raw = (now - last) / 1000; last = now;
    const dt = Math.min(0.05, Math.max(0, raw));
    if (G.state !== 'paused') update(dt);
    adapt(raw);
    render(G.state === 'paused' ? 0 : dt);
    if (G.state === 'playing') updateHud();
  }

  resetWorld();
  requestAnimationFrame(frame);

  // واجهة للاختبار الآلي
  window.__rakd = { G, act, startGame, goHome, togglePause, update, obstacles, dates, powerups, store };
})();
