// اختبار اللعبة في متصفح حقيقي: node tests/browser.test.js
const { chromium } = require('playwright');
const path = require('path');
const out = process.argv[2] || '.';
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 400, height: 860 }, deviceScaleFactor: 2, hasTouch: true });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('file://' + path.resolve(__dirname, '../game/index.html'));
  await page.waitForTimeout(1500);
  await page.screenshot({ path: out + '/1-start.png' });
  await page.click('#startBtn');
  const st = () => page.evaluate(() => ({ s: window.__rakd.G.state, lane: window.__rakd.G.p.lane, y: window.__rakd.G.p.y, sl: window.__rakd.G.p.sliding, dist: window.__rakd.G.dist, sp: window.__rakd.G.speed }));
  if ((await st()).s !== 'playing') throw new Error('ما بدأت اللعبة');
  await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(50);
  if ((await st()).lane !== 0) throw new Error('السهم اليسار ما اشتغل');
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(50);
  if ((await st()).lane !== 2) throw new Error('السهم اليمين ما اشتغل');
  await page.keyboard.press('ArrowUp'); await page.waitForTimeout(150);
  if (!((await st()).y > 0.5)) throw new Error('النطة ما اشتغلت');
  await page.waitForTimeout(700);
  await page.keyboard.press('ArrowDown'); await page.waitForTimeout(60);
  if (!((await st()).sl > 0)) throw new Error('الزحلقة ما اشتغلت');
  // سحب باللمس عبر أحداث touch
  const swipe = (dx, dy) => page.evaluate(([dx, dy]) => {
    const mk = (x, y) => new Touch({ identifier: 1, target: document.body, clientX: x, clientY: y });
    const fire = (type, x, y) => document.body.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [mk(x, y)], changedTouches: [mk(x, y)] }));
    fire('touchstart', 200, 400); fire('touchmove', 200 + dx, 400 + dy); fire('touchend', 200 + dx, 400 + dy);
  }, [dx, dy]);
  await page.waitForTimeout(800);
  await swipe(-80, 0); await page.waitForTimeout(50);
  if ((await st()).lane !== 1) throw new Error('السحب لليسار ما اشتغل');
  // بوت بسيط يلعب: يتفادى العوائق
  await page.evaluate(() => {
    const R = window.__rakd, L = window.RakdLogic;
    window.__bot = setInterval(() => {
      const p = R.G.p; if (R.G.state !== 'playing') return;
      const ahead = R.obstacles.filter(o => !o.hit && o.z < p.z && o.z > p.z - 14);
      const inLane = (ln) => ahead.filter(o => Math.abs(o.x - L.laneX(ln)) < 0.1);
      const cur = inLane(p.lane);
      if (!cur.length) return;
      const near = cur.reduce((a, b) => a.z > b.z ? a : b);
      const need = L.OBSTACLES[near.type].need;
      if (need === 'jump' && p.z - near.z < 5.5) R.act('up');
      else if (need === 'slide' && p.z - near.z < 4) R.act('down');
      else if (need === 'lane') {
        const opts = [p.lane - 1, p.lane + 1].filter(l => l >= 0 && l <= 2).sort((a, b) => inLane(a).length - inLane(b).length);
        R.act(opts[0] < p.lane ? 'left' : 'right');
      }
    }, 30);
  });
  await page.waitForTimeout(6000);
  await page.screenshot({ path: out + '/2-play.png' });
  const mid = await st();
  console.log('بعد ٧ ثواني:', JSON.stringify(mid));
  if (mid.dist < 60) throw new Error('اللاعب ما يتحرك');
  // جرّب القوى
  await page.evaluate(() => { const p = window.__rakd.G.p; p.flying = 6; p.magnet = 8; p.shield = true; });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: out + '/3-powers.png' });
  const d0 = await page.evaluate(() => window.__rakd.G.dates);
  await page.waitForTimeout(3000);
  const d1 = await page.evaluate(() => window.__rakd.G.dates);
  console.log('تمرات وقت الطيران:', d0, '->', d1);
  // الخسارة: نوقف البوت وننتظر
  await page.evaluate(() => { clearInterval(window.__bot); const p = window.__rakd.G.p; p.flying = 0; p.shield = false; p.magnet = 0; });
  await page.waitForFunction(() => window.__rakd.G.state === 'over', null, { timeout: 30000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: out + '/4-over.png' });
  const res = await page.evaluate(() => ({ best: localStorage.getItem('rakd_best'), score: window.__rakd.G.score, txt: document.getElementById('overScreen').innerText }));
  console.log('النتيجة:', res.score, 'المحفوظ:', res.best);
  if (Number(res.best) !== res.score) throw new Error('أعلى سكور ما انحفظ');
  if (!res.txt.includes('العب مرة ثانية')) throw new Error('زر العب مرة ثانية مفقود');
  // يبقى محفوظ بعد إعادة التحميل
  await page.reload(); await page.waitForTimeout(800);
  const bs = await page.textContent('#bestStart');
  if (Number(bs) !== res.score) throw new Error('الأعلى ما ظهر بعد إعادة التحميل');
  await page.click('#startBtn'); await page.waitForTimeout(300);
  await page.click('#muteBtn');
  if ((await page.textContent('#muteBtn')).trim() !== '🔇') throw new Error('زر الكتم');
  // قياس سرعة الإطارات
  const fps = await page.evaluate(() => new Promise(r => { let n = 0; const t0 = performance.now(); (function f() { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else r(n / 2); })(); }));
  const calls = await page.evaluate(() => 0);
  console.log('FPS (متصفح برمجي بدون كرت شاشة):', fps);
  if (errors.length) throw new Error('أخطاء: ' + errors.join(' | '));
  console.log('✓ اختبار المتصفح نجح');
  await browser.close();
})().catch(e => { console.error('✗', e.message); process.exit(1); });
