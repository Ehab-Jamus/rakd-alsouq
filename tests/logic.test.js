// اختبارات منطق اللعبة: node tests/logic.test.js
const assert = require('assert');
const L = require('../game/logic.js');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('✓', name); };

t('السرعة تزيد مع الوقت وتوقف عند الحد', () => {
  assert.strictEqual(L.speedAt(0), L.BASE_SPEED);
  assert.ok(L.speedAt(30) > L.speedAt(10));
  assert.strictEqual(L.speedAt(10000), L.MAX_SPEED);
});
t('كل صف يترك مسار فاضي واحد على الأقل (10000 صف)', () => {
  const rng = L.mulberry32(1);
  for (let i = 0; i < 10000; i++) {
    const row = L.makeRow(rng, i * 0.1);
    const lanes = new Set(row.obstacles.map(o => o.lane));
    assert.ok(row.obstacles.length <= 2 && lanes.size === row.obstacles.length);
    assert.ok(!lanes.has(row.freeLane));
    if (row.power) assert.ok(!lanes.has(row.power.lane));
    if (row.dates) {
      const ob = row.obstacles.find(o => o.lane === row.dates.lane);
      assert.ok(!ob || L.OBSTACLES[ob.type].need !== 'lane', 'تمرات داخل عربة');
    }
  }
});
t('الصعوبة تزيد: صفوف بعائقين أكثر لاحقاً', () => {
  const cnt = (t0) => { const r = L.mulberry32(5); let c = 0; for (let i = 0; i < 2000; i++) c += L.makeRow(r, t0).obstacles.length === 2; return c; };
  assert.ok(cnt(120) > cnt(0) * 1.5);
});
const P = (o) => Object.assign({ x: 0, y: 0, z: 0, sliding: 0, flying: 0 }, o);
t('البسطة: النطة تعدّيك، الوقوف يصدمك', () => {
  const ob = { type: 'barrier', x: 0, z: 0 };
  assert.ok(L.collides(ob, P({})));
  assert.ok(!L.collides(ob, P({ y: 1.5 })));
  assert.ok(L.collides(ob, P({ sliding: 0.5 })));
});
t('المظلة: الزحلقة تعدّيك، الوقوف يصدمك', () => {
  const ob = { type: 'awning', x: 0, z: 0 };
  assert.ok(L.collides(ob, P({})));
  assert.ok(!L.collides(ob, P({ sliding: 0.4 })));
});
t('العربة والجمل: لازم تغيّر المسار، والعباءة تطيّرك فوقهم', () => {
  for (const type of ['cart', 'camel']) {
    const ob = { type, x: 0, z: 0 };
    assert.ok(L.collides(ob, P({ y: 2 })));
    assert.ok(L.collides(ob, P({ sliding: 0.5 })));
    assert.ok(!L.collides(ob, P({ x: L.LANE_W })));
    assert.ok(!L.collides(ob, P({ flying: 3, y: 4 })));
  }
});
t('النطة أعلى من حد العبور ومدتها كافية', () => {
  const peak = L.JUMP_V * L.JUMP_V / (2 * L.GRAVITY);
  assert.ok(peak > L.JUMP_CLEAR + 0.8);
  const airtimeAbove = 2 * Math.sqrt(2 * (peak - L.JUMP_CLEAR) / L.GRAVITY);
  // عند أعلى سرعة لازم الوقت فوق الحاجز يغطي طول البسطة واللاعب
  const need = (L.OBSTACLES.barrier.halfLen + 0.4) * 2 / L.MAX_SPEED;
  assert.ok(airtimeAbove > need * 2, airtimeAbove + ' vs ' + need);
});
t('المسافة بين الصفوف تعطي وقت لتغيير مسارين', () => {
  for (const s of [L.BASE_SPEED, 20, L.MAX_SPEED]) assert.ok(L.rowSpacing(s) / s >= 0.9);
});
t('حساب النقاط', () => { assert.strictEqual(L.scoreOf(100.9, 3), 115); });
console.log(`\nكل الاختبارات نجحت (${n})`);
