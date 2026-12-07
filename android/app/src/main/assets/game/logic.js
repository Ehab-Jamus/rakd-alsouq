/* ركض السوق — منطق اللعبة الصافي (بدون رسومات) عشان نقدر نختبره لحاله */
(function (root, factory) {
  const L = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = L;
  else root.RakdLogic = L;
})(this, function () {
  'use strict';

  const LANE_W = 2.2;
  const LANES = [-LANE_W, 0, LANE_W];

  const BASE_SPEED = 13;   // وحدة/ثانية عند البداية
  const MAX_SPEED = 34;
  const ACCEL = 0.22;      // زيادة السرعة كل ثانية

  const GRAVITY = 40;
  const JUMP_V = 13.5;
  const SLIDE_TIME = 0.75;
  const FLY_TIME = 6;
  const MAGNET_TIME = 9;
  const FLY_HEIGHT = 4.2;

  // need: jump = لازم تنط، slide = لازم تتزحلق، lane = لازم تغيّر المسار
  const OBSTACLES = {
    barrier: { need: 'jump', halfLen: 0.45, halfW: 0.9 },  // بسطة منخفضة
    awning: { need: 'slide', halfLen: 0.35, halfW: 0.95 }, // مظلة قماش معلّقة
    cart: { need: 'lane', halfLen: 1.7, halfW: 0.9 },      // عربة تمر
    camel: { need: 'lane', halfLen: 1.3, halfW: 0.85 },    // جمل توصيل آلي
  };
  const TYPE_WEIGHTS = [['barrier', 0.3], ['awning', 0.25], ['cart', 0.25], ['camel', 0.2]];
  const POWERS = ['cloak', 'magnet', 'shield'];

  const PLAYER_HALF_W = 0.35;
  const PLAYER_HALF_LEN = 0.4;
  const JUMP_CLEAR = 0.95;

  function speedAt(t) { return Math.min(MAX_SPEED, BASE_SPEED + ACCEL * Math.max(0, t)); }
  function laneX(i) { return LANES[i]; }
  function clampLane(i) { return Math.max(0, Math.min(2, i)); }

  function overlaps(ob, p) {
    const d = OBSTACLES[ob.type];
    return Math.abs(ob.x - p.x) < d.halfW + PLAYER_HALF_W &&
      Math.abs(ob.z - p.z) < d.halfLen + PLAYER_HALF_LEN;
  }
  function passes(ob, p) {
    if (p.flying > 0) return true;
    const need = OBSTACLES[ob.type].need;
    if (need === 'jump') return p.y > JUMP_CLEAR;
    if (need === 'slide') return p.sliding > 0 && p.y < 0.6;
    return false;
  }
  function collides(ob, p) { return overlaps(ob, p) && !passes(ob, p); }

  // المسافة بين صفوف العوائق: تكبر مع السرعة عشان يبقى فيه وقت للتصرف
  function rowSpacing(speed) { return Math.max(16, speed * 1.05); }

  function shuffle(arr, rng) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  function pickType(rng) {
    let r = rng(), acc = 0;
    for (const [type, w] of TYPE_WEIGHTS) { acc += w; if (r < acc) return type; }
    return TYPE_WEIGHTS[TYPE_WEIGHTS.length - 1][0];
  }

  /* يولّد صف عوائق. القاعدة الذهبية: ما يمتلي أكثر من مسارين، فدايماً فيه مسار فاضي. */
  function makeRow(rng, t) {
    const diff = Math.min(1, t / 100);
    const lanes = shuffle([0, 1, 2], rng);
    const n = rng() < 0.3 + 0.45 * diff ? 2 : 1;
    const obstacles = [];
    for (let i = 0; i < n; i++) obstacles.push({ lane: lanes[i], type: pickType(rng) });
    const freeLane = lanes[2];

    let dates = null;
    if (rng() < 0.75) {
      let lane = Math.floor(rng() * 3);
      let ob = obstacles.find(o => o.lane === lane);
      if (ob && OBSTACLES[ob.type].need === 'lane') { lane = freeLane; ob = null; }
      const arc = !!(ob && ob.type === 'barrier');
      dates = { lane, count: arc ? 5 : 4 + Math.floor(rng() * 4), arc };
    }
    let power = null;
    if (rng() < 0.07) power = { lane: freeLane, type: POWERS[Math.floor(rng() * POWERS.length)] };
    return { obstacles, dates, power, freeLane };
  }

  // مولّد أرقام عشوائية ثابت البذرة (للاختبار وللديكور)
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function scoreOf(dist, dates) { return Math.floor(dist) + dates * 5; }

  return {
    LANE_W, LANES, BASE_SPEED, MAX_SPEED, ACCEL, GRAVITY, JUMP_V, SLIDE_TIME,
    FLY_TIME, MAGNET_TIME, FLY_HEIGHT, OBSTACLES, POWERS, JUMP_CLEAR,
    speedAt, laneX, clampLane, overlaps, passes, collides, rowSpacing,
    makeRow, mulberry32, scoreOf,
  };
});
