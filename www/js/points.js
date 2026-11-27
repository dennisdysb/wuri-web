/* 戊日不上香 · 修为＋功德体系（2026-11-27 联动版；原 v602 双币制退役）
 * 设计依据：~/workspace/wuri-app/points-leveling-design.md（联动版，唯一事实来源）
 * 与 ~/workspace/virtual-daoguan-design/realm-alchemy-herbs.md（十境表）。
 * 双账：修为只升级（永不消耗、永不倒扣）、功德只花在赛博道观建殿上。
 * 灵石已于 2026-11-27 退役（用户定：直接去掉，不转功德）；兑换、续签、
 * 分享/里程碑灵石奖励一并撤下。旧账本（v1）迁移时只保留修为事件。
 * 境界：正统内丹十境（《钟吕传道集》五阶拆十境，每境初/中/圆满三重），
 * 门槛 0/150/400/800/1400/2200/3200/4500/6000/8000（与赛博道观同一张表）。
 * 时间制：1 修为/分钟。计时类打卡按实记分钟；计次类每次按 25 分钟标准；
 * 每日经文推荐按推荐分钟数；跟唱按段时长×档位系数（90+ 2.0／75+ 1.5／
 * 60+ 1.0／<60 0.5），段时长不足 1 分钟按 1 分钟计，修为四舍五入取整。
 * 功德（2026-11-27 用户定，新口径）：修己的算修为，利他的算功德。
 * 功德只靠三条路：① 捐修为换功德（5 修为 = 1 功德，每天最多换 5 个，
 * 即每天最多捐 25 修为）；② 帮别人浇灵草 +1（每天最多 3 次，道观那边）；
 * ③ 邀人一起共修 +1（道观那边）；④ 上供 +1（花修为摆供品，道观那边）。
 * 读经、跟唱、早晚课、打坐都是自己修，只给修为，不给功德。功德每天总
 * 上限还是 5。功德只花在赛博道观建殿上（长明灯 5／小工程 100／财神殿
 * 500／文昌 800／玉皇 1200／三官 1600／斗姆 2000，每工程每人有捐献上限）。
 * 境界按累计修为算，捐了不掉境；可用余额 = 累计修为 − 已捐修为 − 已兑换
 * 修为（兑换功能另见设计文档待定）。
 * 跟唱重唱补差价：同一段同一天按当日最好成绩算，只补差价（新档位值 −
 * 已得值，高于 0 才补），低分/平分不得分；每段当日上限即最好档位值。
 * 本地先记账（localStorage wuri_points_v1），有后端时同步到
 * pay.shengboyu.ca /api/points/*（匿名 device_id，不登录、只传分数/动作、
 * 不传音频；同步失败不阻塞本地记账）。后端是同一份赚分表的第二道校验。
 * 连续天数取「修行打卡记录（wuri_daka_records）＋积分打卡事件」的并集：
 * v602 之前攒的连续照算，不从零起。
 * 境界进阶 = 累计修为到门槛 ＋ 上一境顶部突破任务完成（失败不扣分、可反复试）。
 * 初一十五翻倍用 App 现有农历逻辑（Solar/lunarOf）判断农历初一/十五。
 * 颜色只走 CSS 变量链；文案走 i18n（points_*）。
 */
var WuriPoints = (function () {
  'use strict';

  /* ---------- 常量（与后端 worker.js POINTS_* 同源，改一处须同步改另一处） ---------- */
  var API = 'https://pay.shengboyu.ca/api/points';
  var LS_KEY = 'wuri_points_v1';
  var LS_DAKA_RECORDS = 'wuri_daka_records';
  var LS_DAKA_HABITS = 'wuri_daka_habits';
  var DAILY_XIU_CAP = 100;          /* 每日修为上限 */
  var COUNT_MINUTES = 25;           /* 计次类每次按 25 分钟标准计 */
  var GONGDE_DAILY_CAP = 5;         /* 每日功德上限（与赛博道观同一口径） */
  var DONATE_RATE = 5;              /* 捐修为换功德：5 修为 = 1 功德（2026-11-27 用户定） */
  var DONATE_AMOUNTS = [5, 10, 25]; /* 快捷捐量（修为）→ 1/2/5 功德 */
  /* 兑换目录（2026-11-27 用户定，修为计价；与后端 POINTS_CATALOG 同源，
   * 改一处须同步改另一处。一次购买永久拥有；称号须达到对应境界。
   * 壁纸 10 修为一张，由用户供图，暂无条目，到货后加 wp_*（kind 'wallpaper'）。
   * 表情包/头像框沿用 v602 旧名；称号按新十境取名（旧 炼气/筑基/金丹/元婴
   * 是已废的仙侠境界名，不再用）。两个 App 共用同一套目录与后端 redeem。 */
  var CATALOG = {
    emoji_fairy:  { cost: 15, kind: 'emoji', realm: 0 },
    frame_teal:   { cost: 30, kind: 'frame', realm: 0 },
    frame_gold:   { cost: 30, kind: 'frame', realm: 0 },
    title_caiyao:       { cost: 50, kind: 'title', realm: 1 },
    title_xiaozhoutian: { cost: 50, kind: 'title', realm: 2 },
    title_dazhoutian:   { cost: 50, kind: 'title', realm: 3 },
    title_dengzhen:     { cost: 50, kind: 'title', realm: 9 }
  };
  /* 正统内丹十境（《钟吕传道集》五阶拆十境；门槛与赛博道观同一张表，
   * 见 virtual-daoguan-design/realm-alchemy-herbs.md）。task 为离境门槛
   * （做到才能进下一境）：第 3 境须完整做一次早课或晚课；第 5 境须连续
   * 打卡 7 天（对应道观「连续 7 天共修到场」）。 */
  var REALMS = [
    { name: '炼己筑基', min: 0,    task: { type: 'streak', n: 3 } },
    { name: '采药归炉', min: 150,  task: { type: 'streak', n: 7 } },
    { name: '小周天',   min: 400,  task: { type: 'kefull', n: 1 } },
    { name: '大周天',   min: 800,  task: { type: 'sing75', n: 5 } },
    { name: '炼精化气', min: 1400, task: { type: 'streak', n: 7 } },
    { name: '炼气化神', min: 2200, task: { type: 'sing75', n: 10 } },
    { name: '阳神初现', min: 3200, task: { type: 'streak', n: 30 } },
    { name: '炼神还虚', min: 4500, task: { type: 'sing75', n: 25 } },
    { name: '炼虚合道', min: 6000, task: { type: 'streak', n: 60 } },
    { name: '合道登真', min: 8000, task: null }
  ];
  /* 赛博道观（捐功德建殿入口） */
  var DAOGUAN_URL = 'https://saibo-daoguan-pilot.pages.dev/';

  /* ---------- 小工具 ---------- */
  function t(key) {
    try { if (typeof window.t === 'function') return window.t(key); } catch (e) {}
    return key;
  }
  /* t() 不支持插值；带 {n}/{realm} 的键一律走 tr(key, {n:.., realm:..}) */
  function tr(key, params) {
    var v = t(key);
    if (params) Object.keys(params).forEach(function (k) {
      v = v.split('{' + k + '}').join(String(params[k]));
    });
    return v;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function todayStr(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function parseDay(s) {
    var p = String(s || '').split('-');
    return new Date(+p[0], (+p[1] || 1) - 1, +p[2] || 1);
  }
  function addDays(dayStr, n) {
    var d = parseDay(dayStr);
    d.setDate(d.getDate() + n);
    return todayStr(d);
  }
  function uid() {
    return 'pt-' + Date.now().toString(36) + Math.floor(Math.random() * 0xffffff).toString(36);
  }
  /* 农历日（初一/十五判定）：优先 App 内置 lunar-javascript（Solar 全局），
   * 其次 app.js 的 lunarOf；都没有则返回 null（不翻倍，不报错）。 */
  function lunarDayOf(dayStr) {
    try {
      var p = String(dayStr).split('-');
      var y = +p[0], m = +p[1], d = +p[2];
      if (window.Solar && typeof Solar.fromYmd === 'function') {
        return Solar.fromYmd(y, m, d).getLunar().getDay();
      }
      if (typeof window.lunarOf === 'function') {
        return window.lunarOf(y, m, d).getDay();
      }
    } catch (e) {}
    return null;
  }
  function isDoubleDay(dayStr) {
    var d = lunarDayOf(dayStr || todayStr());
    return d === 1 || d === 15;
  }

  /* ---------- 账本 ---------- */
  function blankLedger() {
    return { v: 2, device: uid(), events: [], redeems: [], activeTitle: null, server: null };
  }
  var ledger = blankLedger();
  function load() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return;
      var d = JSON.parse(raw);
      if (!d || !Array.isArray(d.events)) return;
      if (d.v === 2) {
        ledger = d;
        if (!ledger.device) ledger.device = uid();
        /* v2 账本补字段（兑换是 2026-11-27 后加的，老账本没有这两项） */
        if (!Array.isArray(ledger.redeems)) ledger.redeems = [];
        if (!('activeTitle' in ledger)) ledger.activeTitle = null;
        return;
      }
      /* v1 → v2 迁移（2026-11-27 灵石退役）：只保留修为事件（x），灵石、
       * 兑换、续签、里程碑、称号字段全部丢弃，不转功德。 */
      if (d.v === 1) {
        ledger = { v: 2, device: d.device || uid(), events: [], redeems: [], activeTitle: null, server: null };
        d.events.forEach(function (e) {
          if (!e || typeof e.x !== 'number') return;
          ledger.events.push({ id: e.id || uid(), day: e.day, action: e.action,
            x: e.x || 0, g: 0, meta: e.meta || {}, ts: e.ts || Date.now(),
            s: e.s ? 1 : 0 });
        });
      }
    } catch (e) {}
  }
  function save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(ledger)); } catch (e) {}
  }
  load();

  /* 累计修为（境界用，捐了也不掉）＋已捐出修为＋已兑换修为＋可用余额 */
  function totals() {
    var x = 0, g = 0, dn = 0, rd = 0;
    ledger.events.forEach(function (e) {
      x += e.x || 0; g += e.g || 0;
      if (e.meta) dn += (e.meta.donated || 0) + (e.meta.spent || 0) + (e.meta.redeemed || 0);
    });
    (ledger.redeems || []).forEach(function (r) { rd += r.cost || 0; });
    return { xiuxing: x, gongde: g, donated: dn, redeemed: rd, balance: x - dn - rd };
  }
  function todayXiuxing(day) {
    day = day || todayStr();
    var s = 0;
    ledger.events.forEach(function (e) { if (e.day === day) s += e.x || 0; });
    return s;
  }
  function todayGongde(day) {
    day = day || todayStr();
    var s = 0;
    ledger.events.forEach(function (e) { if (e.day === day) s += e.g || 0; });
    return s;
  }
  function hasEvent(action, day, section, hid) {
    for (var i = 0; i < ledger.events.length; i++) {
      var e = ledger.events[i];
      if (e.action !== action || e.day !== day) continue;
      if (section != null && (!e.meta || e.meta.section !== section)) continue;
      if (hid != null && (!e.meta || e.meta.hid !== hid)) continue;
      return true;
    }
    return false;
  }
  function singEarned(sectionId, day) {
    var s = 0;
    ledger.events.forEach(function (e) {
      if (e.action === 'sing' && e.day === day && e.meta && e.meta.section === sectionId) s += e.x || 0;
    });
    return s;
  }
  /* 打卡日并集：修行打卡记录（v602 前的连续照算）＋积分打卡事件 */
  function checkinDays() {
    var set = {};
    try {
      var recs = JSON.parse(localStorage.getItem(LS_DAKA_RECORDS) || '[]');
      if (Array.isArray(recs)) recs.forEach(function (r) { if (r && r.date) set[r.date] = true; });
    } catch (e) {}
    ledger.events.forEach(function (e) { if (e.action === 'checkin') set[e.day] = true; });
    return set;
  }
  function lastCheckinDay() {
    var set = checkinDays(), last = null;
    Object.keys(set).forEach(function (d) { if (last === null || d > last) last = d; });
    return last;
  }
  function streak() {
    var set = checkinDays();
    var today = todayStr();
    var cur = set[today] ? today : addDays(today, -1);
    var n = 0, start = null;
    while (set[cur]) { n++; start = cur; cur = addDays(cur, -1); }
    return { n: n, start: start };
  }
  function sing75Count() {
    var set = {};
    ledger.events.forEach(function (e) {
      if (e.action === 'sing' && e.meta && Number(e.meta.score) >= 75 && e.meta.section) {
        set[e.meta.section + '|' + e.day] = true;
      }
    });
    return Object.keys(set).length;
  }
  /* 满分早晚课次数（按日去重：一天最多算 1 次） */
  function kefullCount() {
    var set = {};
    ledger.events.forEach(function (e) {
      if (e.action === 'checkin' && e.meta && e.meta.kind === 'kegong' && e.meta.done === true) {
        set[e.day] = true;
      }
    });
    return Object.keys(set).length;
  }
  function taskDone(task) {
    if (!task) return true;
    if (task.type === 'streak') return streak().n >= task.n;
    if (task.type === 'sing75') return sing75Count() >= task.n;
    if (task.type === 'kefull') return kefullCount() >= task.n;
    return false;
  }
  function taskProgress(task) {
    if (!task) return { have: 0, need: 0, done: true };
    var have = task.type === 'streak' ? streak().n
      : (task.type === 'sing75' ? sing75Count() : kefullCount());
    return { have: have, need: task.n, done: have >= task.n };
  }
  /* 纯函数：给定累计修为/连续/75+ 段数/满分早晚课天数，算当前境界（供测试与 UI 共用） */
  function realmFor(total, streakN, sing75N, kefullN) {
    var idx = 0;
    function done(task) {
      if (!task) return true;
      if (task.type === 'streak') return streakN >= task.n;
      if (task.type === 'sing75') return sing75N >= task.n;
      if (task.type === 'kefull') return (kefullN || 0) >= task.n;
      return false;
    }
    for (var i = 1; i < REALMS.length; i++) {
      if (total < REALMS[i].min) break;
      if (!done(REALMS[i - 1].task)) break;
      idx = i;
    }
    var cur = REALMS[idx], nxt = REALMS[idx + 1] || null;
    var p = 1, sub = '圆满';
    if (nxt) {
      p = Math.max(0, Math.min(1, (total - cur.min) / (nxt.min - cur.min)));
      sub = p < 1 / 3 ? '初期' : (p < 2 / 3 ? '中期' : '圆满');
    }
    return { idx: idx, name: cur.name, sub: sub, min: cur.min,
             next: nxt ? { name: nxt.name, min: nxt.min } : null,
             progress: p, task: cur.task };
  }
  function realmInfo() {
    var tot = totals();
    return realmFor(tot.xiuxing, streak().n, sing75Count(), kefullCount());
  }

  /* ---------- 记账核心：先本地落账，再异步同步 ----------
   * award(action, baseX, meta, day)：baseX 为翻倍前修为。2026-11-27 新口径：
   * award() 只记修为（g 恒为 0），功德只由 donateXiuxing() 入账（捐修为
   * 换功德），任何修己路径都不能再直接给功德。每日修为上限 100 截断修为。 */
  function award(action, baseX, meta, day) {
    day = day || todayStr();
    meta = meta || {};
    var dbl = isDoubleDay(day);
    var x = baseX * (dbl ? 2 : 1);
    var remain = DAILY_XIU_CAP - todayXiuxing(day);
    var xAward = Math.max(0, Math.min(x, remain));
    var capped = xAward < x;
    var g = 0;
    if (xAward === 0) {
      return { awarded: false, reason: capped ? 'cap' : 'zero', x: 0, g: 0, double: dbl, capped: capped };
    }
    var ev = { id: uid(), day: day, action: action, x: xAward, g: g,
               meta: meta, ts: Date.now(), s: 0 };
    ev.meta.double = dbl;
    ledger.events.push(ev);
    save();
    syncPushSoon();
    renderCard();
    return { awarded: true, x: xAward, g: g, double: dbl, capped: capped, event: ev };
  }
  /* ---------- 捐修为换功德（2026-11-27 用户定：5 修为 = 1 功德） ----------
   * 捐多少、换多少、每日上限、可用余额四道关全在本地先算（整捐整换，不拆零）；
   * 后端是第二道校验（同口径：5:1、每日 5、余额）。捐出的修为进建殿池子，
   * 累计修为（境界用）不动。道观那边的上供／浇别人草／邀人同样走这套账，
   * 由道观端记账（action 'offering'/'water_help'/'invite'）。 */
  function donateXiuxing(amount) {
    var day = todayStr();
    amount = Math.floor(Number(amount) || 0);
    if (amount <= 0 || amount % DONATE_RATE !== 0) {
      return { awarded: false, reason: 'bad-amount', x: 0, g: 0 };
    }
    var g = amount / DONATE_RATE;
    var allowed = GONGDE_DAILY_CAP - todayGongde(day);
    if (g > allowed) {
      return { awarded: false, reason: 'gongde-cap', x: 0, g: 0, allowed: Math.max(0, allowed) };
    }
    var bal = totals().balance;
    if (amount > bal) {
      return { awarded: false, reason: 'not-enough', x: 0, g: 0, balance: bal };
    }
    var ev = { id: uid(), day: day, action: 'donate', x: 0, g: g,
               meta: { donated: amount, rate: DONATE_RATE }, ts: Date.now(), s: 0 };
    ledger.events.push(ev);
    save();
    syncPushSoon();
    renderCard();
    return { awarded: true, x: 0, g: g, donated: amount };
  }
  /* ---------- 修为兑换（2026-11-27 用户定，修为计价；两个 App 共用） ----------
   * 只做数字物品；称号须达到对应境界；一次购买永久拥有。本地先记账
   * （ledger.redeems），再异步同步到后端 /api/points/redeem（同一套目录，
   * 后端是第二道校验：境界门槛＋可用余额＋去重）。 */
  function isOwned(itemId) {
    return (ledger.redeems || []).some(function (r) { return r.item === itemId; });
  }
  function redeem(itemId) {
    var item = CATALOG[itemId];
    if (!item) return { ok: false, reason: 'unknown-item' };
    if (isOwned(itemId)) return { ok: true, dup: true, item: itemId };
    var tot = totals();
    if (tot.xiuxing < REALMS[item.realm].min) {
      return { ok: false, reason: 'realm-locked', need: REALMS[item.realm].min };
    }
    if (tot.balance < item.cost) {
      return { ok: false, reason: 'not-enough', balance: tot.balance, cost: item.cost };
    }
    ledger.redeems.push({ item: itemId, cost: item.cost, ts: Date.now(), s: 0 });
    save();
    syncPushSoon();
    renderCard();
    return { ok: true, item: itemId, cost: item.cost, balance: tot.balance - item.cost };
  }
  function setActiveTitle(itemId) {
    if (!isOwned(itemId)) return { ok: false, reason: 'not-owned' };
    if (!CATALOG[itemId] || CATALOG[itemId].kind !== 'title') return { ok: false, reason: 'not-title' };
    ledger.activeTitle = itemId;
    save();
    renderCard();
    return { ok: true };
  }
  /* 跟唱档位系数：90+ 2.0／75+ 1.5／60+ 1.0／<60 0.5；修为四舍五入取整 */
  function singCoeff(score) {
    if (score >= 90) return 2;
    if (score >= 75) return 1.5;
    if (score >= 60) return 1;
    return 0.5;
  }
  function singTierValue(score, durationMin) {
    return Math.round(Math.max(1, durationMin) * singCoeff(score));
  }
  /* 跟唱补差价：同一段同一天按当日最好成绩算，只补差价（新档位值 − 已得值，
   * 高于 0 才补）；低分/平分不得分。durationMin 为段时长（分钟）。 */
  function awardSing(sectionId, score100, durationMin, opts) {
    opts = opts || {};
    var day = opts.day || todayStr();
    var sc = Math.max(0, Math.min(100, Number(score100) || 0));
    var dur = Number(durationMin) || 0;
    var expected = singTierValue(sc, dur);
    if (isDoubleDay(day)) expected = expected * 2;
    var already = singEarned(sectionId, day);
    var topUp = expected - already;
    if (topUp <= 0) {
      return { awarded: false, reason: 'no-better', x: 0, g: 0, expected: expected, already: already };
    }
    /* award() 内会再算翻倍：此处传翻倍前值（topUp 需除以翻倍系数还原） */
    var baseTopUp = isDoubleDay(day) ? topUp / 2 : topUp;
    var r = award('sing', baseTopUp,
      { section: sectionId, score: Math.round(sc * 10) / 10, duration_min: Math.round(dur * 100) / 100 }, day);
    r.expected = expected;
    r.already = already;
    return r;
  }
  /* 修行打卡（practice.js addRecord 每次调用）：计时类按实记分钟（secs/60
   * 四舍五入）；计次类每次 25 分钟标准，同习惯同日去重（早课/晚课每日各 1 次）。
   * 打卡只给修为，不给功德（2026-11-27 新口径：功德只靠捐修为／利他）。 */
  function habitType(hid) {
    try {
      var list = JSON.parse(localStorage.getItem(LS_DAKA_HABITS) || '[]');
      if (Array.isArray(list)) {
        for (var i = 0; i < list.length; i++) {
          if (list[i] && list[i].id === hid) return list[i].type || 'count';
        }
      }
    } catch (e) {}
    return 'count';
  }
  function awardPractice(hid, secs, day) {
    day = day || todayStr();
    /* 早课/晚课不走即时记账（第二次修订）：只认功课经验证流程（keEnd 结算）。
     * 纵深防御：任何旧路径直接调 awardPractice('zaoke'/'wanke') 都拒绝。 */
    if (KE_HABITS[hid]) return { awarded: false, reason: 'ke-flow', x: 0, g: 0 };
    var type = habitType(hid);
    if (type === 'timed') {
      var mins = Math.max(0, Math.round((secs || 0) / 60));
      if (mins <= 0) return { awarded: false, reason: 'zero', x: 0, g: 0 };
      var rt = award('checkin', mins, { hid: hid, kind: 'timed', minutes: mins }, day);
      return rt;
    }
    if (hasEvent('checkin', day, null, hid)) {
      return { awarded: false, reason: 'dup', x: 0, g: 0 };
    }
    var r = award('checkin', COUNT_MINUTES, { hid: hid, kind: 'count', minutes: COUNT_MINUTES }, day);
    return r;
  }
  /* ---------- 早课/晚课打卡验证（v602 第二次修订，设计文档第三节） ----------
   * 点一下不算：点早课/晚课 → 打开功课经（正一 s01／全真 s02，首次选传统，
   * 以后可改），早课定位早坛、晚课定位晚坛；从上划到当日功课部分的文末
   * （该部分覆盖率 ≥90%）并且本次阅读前台可见停留 ≥10 分钟 → 满 25 修为；
   * 只打开没划完也算打卡（不断签），按实际停留分钟 ×1（打开即最低 1），上限 25。
   * 停留只计前台可见时长（document.visibilityState + 阅读器正开着该经；
   * 切后台/锁屏/切走 tab 都不计——阅读器在 #tab-jing 内，切 tab 即 display:none）。
   * 实体书用户同样走此流程：App 只验证 App 内行为（打开、划到底、停留），
   * 书上内容靠自觉——荣誉制，与 v601 排名同一逻辑。
   * 记账口径：kind:'kegong'（服务端同名校验：minutes=可见分钟 1–25，
   * 满分须 done 且 minutes≥10；同习惯同日去重）。满分 25 修为，不给功德
   * （2026-11-27 新口径：早晚课是自己修，功德只靠捐修为）。 */
  var KE_FULL_MIN = 10;            /* 满分停留底线（分钟），防秒划到底，可调 */
  var KE_FULL_X = 25;              /* 满分修为（= 计次类 25 分钟标准） */
  var KE_DONE_FRAC = 0.90;         /* “划完”：当日功课部分覆盖率 ≥90% */
  var LS_KE_TRADITION = 'wuri_kegong_tradition';
  var LS_KE_SESSION = 'wuri_points_ke_session';
  var KE_PARTS = {                 /* 各传统早坛/晚坛的节序范围（含端点） */
    s01: { morning: [0, 37], evening: [38, 66] },   /* 正一：67 节 */
    s02: { morning: [0, 10], evening: [11, 18] }    /* 全真：19 节 */
  };
  var KE_HABITS = { zaoke: 'morning', wanke: 'evening' };

  function keTradition() {
    try {
      var v = localStorage.getItem(LS_KE_TRADITION);
      return (v === 's01' || v === 's02') ? v : null;
    } catch (e) { return null; }
  }
  function keSetTradition(sid) {
    if (sid !== 's01' && sid !== 's02') return false;
    try { localStorage.setItem(LS_KE_TRADITION, sid); } catch (e) {}
    return true;
  }
  /* 早课/晚课的目标经与节区（s06 只是早坛，不作晚课用，故不在此表） */
  function keTarget(hid) {
    var kind = KE_HABITS[hid];
    if (!kind) return null;
    var sid = keTradition();
    if (!sid) return null;
    var part = KE_PARTS[sid][kind];
    return { hid: hid, kind: kind, sid: sid, firstSec: part[0], lastSec: part[1],
             title: sid === 's01' ? '正一早晚功课经' : '全真早晚功课经' };
  }
  function keLoadSession() {
    try {
      var s = JSON.parse(localStorage.getItem(LS_KE_SESSION) || 'null');
      if (s && s.hid && s.day && s.sid && s.kind) return s;
    } catch (e) {}
    return null;
  }
  var keSession = keLoadSession();
  function keSaveSession() {
    try {
      if (keSession) { keSession.updatedAt = Date.now(); localStorage.setItem(LS_KE_SESSION, JSON.stringify(keSession)); }
      else localStorage.removeItem(LS_KE_SESSION);
    } catch (e) {}
  }
  function keStart(hid, day) {
    day = day || todayStr();
    if (!KE_HABITS[hid]) return { ok: false, reason: 'not-ke' };
    var t = keTarget(hid);
    if (!t) { /* v604：不再弹传统选择框——未存过传统默认全真 s02（已存 s01/s02 沿用原值） */
      keSetTradition('s02');
      t = keTarget(hid);
    }
    if (!t) return { ok: false, reason: 'no-tradition' };
    if (hasEvent('checkin', day, null, hid)) return { ok: false, reason: 'dup' };
    if (keSession && keSession.day === day && keSession.hid === hid && !keSession.awarded) {
      keEnsureTicker();
      return { ok: true, resumed: true, session: keSession, target: t };
    }
    if (keSession && !keSession.awarded) keEnd('switch'); /* 旧会话（异常中断）先按已得结算 */
    keSession = { hid: hid, day: day, sid: t.sid, kind: t.kind,
                  visibleSecs: 0, done: false, lastFrac: 0, awarded: false, startedAt: Date.now() };
    keSaveSession();
    keEnsureTicker();
    return { ok: true, resumed: false, session: keSession, target: t };
  }
  var keTicker = 0, keTickCount = 0;
  function keEnsureTicker() {
    if (keTicker) return;
    try {
      keTicker = setInterval(function () { keTick(); }, 1000);
    } catch (e) {}
  }
  /* 前台可见判定：页面可见 ＋ 阅读器正渲染着本次会话的经
   * （getClientRects 为空 = 祖先 tab 被 display:none，即已切走，不计）。 */
  function keReaderActive() {
    if (!keSession || keSession.awarded) return false;
    try {
      if (document.visibilityState !== 'visible') return false;
      var r = document.getElementById('jing-reader');
      if (!r || r.hidden || !r.getClientRects || r.getClientRects().length === 0) return false;
      if (window._jingCurrentId !== keSession.sid) return false;
      return true;
    } catch (e) { return false; }
  }
  function keTick() {
    if (!keReaderActive()) return;
    keSession.visibleSecs += 1;
    keTickCount += 1;
    if (keTickCount % 15 === 0) keSaveSession(); /* 掉电不丢太多 */
    keMaybeComplete();
  }
  function keMaybeComplete() {
    if (!keSession || keSession.awarded) return false;
    if (keSession.done && keSession.visibleSecs >= KE_FULL_MIN * 60) {
      keEnd('auto');
      return true;
    }
    return false;
  }
  /* 阅读器每拍进度保存时调用（jingwen.js saveProgressNow）：更新划到底标记 */
  function keProgress(sid) {
    if (!keSession || keSession.awarded || !sid || sid !== keSession.sid) return null;
    var frac = null;
    try {
      if (typeof window.__wuriKePartCoverage === 'function') {
        var part = KE_PARTS[keSession.sid][keSession.kind];
        frac = window.__wuriKePartCoverage(sid, part[0], part[1]);
      }
    } catch (e) { frac = null; }
    if (frac == null) return null;
    keSession.lastFrac = frac;
    if (frac >= KE_DONE_FRAC) keSession.done = true;
    keSaveSession();
    keMaybeComplete();
    return { frac: frac, done: keSession.done, visibleSecs: keSession.visibleSecs };
  }
  /* 结算：满分（划完＋待够）25，否则按可见分钟 ×1（最低 1，上限 25）。
   * 失败（每日上限已满）不标记，留待重开续算。 */
  function keEnd(origin) {
    if (!keSession) return { awarded: false, reason: 'no-session', x: 0, g: 0 };
    var s = keSession;
    if (s.awarded) return { awarded: false, reason: 'dup', x: 0, g: 0 };
    var full = s.done && s.visibleSecs >= KE_FULL_MIN * 60;
    var visMin = Math.round(s.visibleSecs / 60);
    var scoreMin = Math.min(KE_FULL_X, Math.max(1, visMin));
    var x = full ? KE_FULL_X : scoreMin;
    var meta = { hid: s.hid, kind: 'kegong', minutes: full ? KE_FULL_X : scoreMin,
                 sid: s.sid, part: s.kind, done: !!s.done, visibleMin: visMin };
    var r = award('checkin', x, meta, s.day);
    if (r.awarded) {
      s.awarded = true;
      keSaveSession();
      writeDakaRecord(s.hid, s.visibleSecs, s.day);
      try {
        window.dispatchEvent(new CustomEvent('wuri-ke-ended',
          { detail: { hid: s.hid, day: s.day, x: r.x, g: r.g, full: full,
                      done: !!s.done, visibleMin: visMin, capped: !!r.capped,
                      double: !!r.double, origin: origin || 'close' } }));
      } catch (e) {}
    }
    return r;
  }
  /* 功课经打卡也写一条 wuri_daka_records（修行页统计/热力图/小组件同源） */
  function writeDakaRecord(hid, secs, day) {
    try {
      var recs = JSON.parse(localStorage.getItem(LS_DAKA_RECORDS) || '[]');
      if (!Array.isArray(recs)) recs = [];
      recs.push({ hid: hid, date: day, secs: secs || 0, ts: Date.now() });
      localStorage.setItem(LS_DAKA_RECORDS, JSON.stringify(recs));
    } catch (e) {}
  }
  function keStatus(sid) {
    if (!keSession) return null;
    if (sid && keSession.sid !== sid) return null;
    return { hid: keSession.hid, kind: keSession.kind, sid: keSession.sid,
             visibleSecs: keSession.visibleSecs, visibleMin: Math.floor(keSession.visibleSecs / 60),
             done: !!keSession.done, lastFrac: keSession.lastFrac || 0,
             awarded: !!keSession.awarded, fullMin: KE_FULL_MIN, fullX: KE_FULL_X,
             day: keSession.day };
  }
  function keEndIfOtherSid(id) {
    if (keSession && !keSession.awarded && keSession.sid !== id) keEnd('switch');
  }
  /* 切后台/锁屏瞬间落盘（停留秒数不丢；恢复后 ticker 的可见判定继续把关） */
  try {
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') keSaveSession();
    });
  } catch (e) {}

  /* 今日经文推荐读完：sid/secIdx/分钟数须与今日推荐一致才记账（防刷：只认推荐本身）。
   * minutes 取推荐的封顶分钟数（recommendJing 已按 10 分钟封顶）。 */
  function todayRecommend() {
    try {
      if (typeof window.recommendJing !== 'function' || typeof window.lunarOf !== 'function') return null;
      var now = new Date();
      var l = window.lunarOf(now.getFullYear(), now.getMonth() + 1, now.getDate());
      return window.recommendJing(l);
    } catch (e) { return null; }
  }
  function onDailyJingRead(sid, secIdx) {
    var rec = todayRecommend();
    if (!rec || rec.sid !== sid) return { awarded: false, reason: 'not-today-rec', x: 0, g: 0 };
    if (rec.secIdx != null && secIdx !== rec.secIdx) return { awarded: false, reason: 'not-today-unit', x: 0, g: 0 };
    if (rec.secIdx == null && secIdx != null) return { awarded: false, reason: 'not-today-unit', x: 0, g: 0 };
    var day = todayStr();
    if (hasEvent('jing_read', day)) return { awarded: false, reason: 'dup', x: 0, g: 0 };
    var minutes = Math.max(1, Math.round(Number(rec.minutes) || 0));
    var r = award('jing_read', minutes, { sid: sid, sec: secIdx, minutes: minutes }, day);
    renderCard();
    return r;
  }
  /* 推荐读完判定（jingwen.js saveProgressNow 每拍调用）：用阅读器探针
   * __wuriExcerptCoverage 算推荐范围（节内起止字偏移，end 按段落切）的
   * 覆盖率，≥90% 即算读完；无度量数据时本拍不判（等节加载后再试）。 */
  function onDailyJingProgress(sid) {
    var rec = todayRecommend();
    if (!rec || rec.sid !== sid || rec.secIdx == null) return { awarded: false, reason: 'not-today-unit', x: 0, g: 0 };
    var day = todayStr();
    if (hasEvent('jing_read', day)) return { awarded: false, reason: 'dup', x: 0, g: 0 };
    var frac = null;
    try {
      if (typeof window.__wuriExcerptCoverage === 'function') {
        var chars = rec.excerptChars || rec.chars || 0;
        frac = window.__wuriExcerptCoverage(sid, rec.secIdx, rec.charOff || 0, chars);
      }
    } catch (e) { frac = null; }
    if (frac == null) return { awarded: false, reason: 'no-metrics', x: 0, g: 0 };
    if (frac < 0.9) return { awarded: false, reason: 'not-done', x: 0, g: 0 };
    return onDailyJingRead(sid, rec.secIdx);
  }

  /* ---------- 后端同步（尽力而为：失败不阻塞本地；400 永久拒绝不再重试） ---------- */
  var syncTimer = 0, syncBusy = false;
  function syncPushSoon() {
    if (syncTimer) return;
    syncTimer = setTimeout(function () { syncTimer = 0; syncPush(); }, 1500);
  }
  function postJSON(url, body) {
    return fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) { return r.json().catch(function () { return null; }); });
  }
  function syncPush() {
    if (syncBusy || typeof fetch !== 'function') return;
    var pendingE = ledger.events.filter(function (e) { return !e.s; });
    var pendingR = (ledger.redeems || []).filter(function (r) { return !r.s; });
    if (!pendingE.length && !pendingR.length) { syncPull(); return; }
    syncBusy = true;
    var chain = Promise.resolve();
    pendingE.forEach(function (ev) {
      chain = chain.then(function () {
        return postJSON(API + '/award', {
          device_id: ledger.device, action: ev.action, xiuxing: ev.x,
          lingshi: 0, gongde: ev.g || 0, day: ev.day, meta: ev.meta
        }).then(function (r) {
          if (r && r.ok) ev.s = 1;
          else if (r && r.ok === false) ev.s = 2; /* 400 类永久拒绝：不再重试 */
        }).catch(function () { /* 网络失败：留待下次 */ });
      });
    });
    pendingR.forEach(function (rd) {
      chain = chain.then(function () {
        return postJSON(API + '/redeem', { device_id: ledger.device, item_id: rd.item })
          .then(function (r) { if (r && r.ok) rd.s = 1; else if (r && r.ok === false) rd.s = 2; })
          .catch(function () { /* 网络失败：留待下次 */ });
      });
    });
    chain.then(function () { save(); syncBusy = false; syncPull(); })
      .catch(function () { syncBusy = false; });
  }
  function syncPull() {
    if (typeof fetch !== 'function') return;
    fetch(API + '/state?device_id=' + encodeURIComponent(ledger.device))
      .then(function (r) { return r.json(); })
      .then(function (r) {
        if (r && r.ok) { ledger.server = { xiuxing: r.xiuxing, gongde: (r.gongde != null ? r.gongde : null), redeemed: (r.redeemed != null ? r.redeemed : null), balance: (r.balance != null ? r.balance : null), streak: r.streak, ts: Date.now() }; save(); renderCard(); }
      })
      .catch(function () {});
  }

  /* ---------- 境界展示卡（我的页 #points-card-body；无容器时静默跳过） ---------- */
  function taskLabel(task) {
    if (!task) return '';
    if (task.type === 'streak') return tr('points_task_streak').replace('{n}', String(task.n));
    if (task.type === 'kefull') return tr('points_task_kefull').replace('{n}', String(task.n));
    return tr('points_task_sing75').replace('{n}', String(task.n));
  }
  function renderCard() {
    var host = document.getElementById('points-card-body');
    if (!host) return;
    var tot = totals(), ri = realmInfo(), st = streak();
    var todayX = todayXiuxing(), todayG = todayGongde();
    var unsynced = ledger.events.filter(function (e) { return !e.s; }).length +
      (ledger.redeems || []).filter(function (r) { return !r.s; }).length;
    var tp = taskProgress(ri.task);
    var activeTitle = ledger.activeTitle && CATALOG[ledger.activeTitle]
      ? tr('points_item_' + ledger.activeTitle) : '';
    var html = '<div class="points-bal-row">' +
      '<div class="points-bal"><b>' + tot.xiuxing + '</b><span>' + esc(tr('points_xiuxing')) + '</span></div>' +
      '<div class="points-bal"><b>' + tot.gongde + '</b><span>' + esc(tr('points_gongde')) + '</span></div>' +
      '<div class="points-bal"><b>' + st.n + '</b><span>' + esc(tr('points_streak')) + '</span></div>' +
      '<div class="points-bal"><b>' + todayX + '/' + DAILY_XIU_CAP + '</b><span>' + esc(tr('points_today')) + '</span></div>' +
      '</div>' +
      '<div class="points-realm"><span class="points-realm-name">' + esc(ri.name) + ' · ' + esc(ri.sub) + '</span>' +
      (activeTitle ? '<span class="points-title-active">' + esc(activeTitle) + '</span>' : '') + '</div>' +
      '<div class="points-progress"><div class="points-progress-bar" style="width:' +
      Math.round(ri.progress * 100) + '%"></div></div>' +
      '<p class="hint points-next">' + (ri.next
        ? esc(tr('points_next')) + ' ' + esc(ri.next.name) + ' · ' + tot.xiuxing + '/' + ri.next.min
        : esc(tr('points_realm_done'))) + '</p>';
    if (ri.task) {
      html += '<p class="hint points-task">' + esc(tr('points_breakthrough')) + '：' + esc(taskLabel(ri.task)) +
        '（' + tp.have + '/' + tp.need + '）' + (tp.done ? ' ✓' : '') + '</p>';
    }
    html += '<p class="hint points-gongde-today">' + esc(tr('points_gongde_today', { n: todayG })) + '</p>';
    html += '<p class="hint points-balance">' + esc(tr('points_balance', { n: tot.balance })) + ' · ' +
      esc(tr('points_donate_rate')) + '</p>';
    html += '<div class="btn-row points-donate-row">' + DONATE_AMOUNTS.map(function (m) {
      var gg = m / DONATE_RATE;
      var dis = (m > tot.balance || gg > GONGDE_DAILY_CAP - todayG) ? ' disabled' : '';
      return '<button class="btn small points-donate-xiuxing" type="button" data-amount="' + m + '"' + dis + '>' +
        esc(tr('points_donate_btn', { m: m, g: gg })) + '</button>';
    }).join('') + '</div>';
    html += '<p class="hint small" id="points-donate-msg"></p>';
    html += '<div class="btn-row"><button class="btn small" id="points-donate-btn" type="button">' +
      esc(tr('points_donate')) + '</button></div>' +
      '<p class="hint small">' + esc(tr('points_donate_hint')) + '</p>';
    html += '<div class="points-redeem"><div class="row-title">' + esc(tr('points_redeem')) + '</div>';
    Object.keys(CATALOG).forEach(function (id) {
      var item = CATALOG[id];
      var owned = isOwned(id);
      var locked = tot.xiuxing < REALMS[item.realm].min;
      var poor = tot.balance < item.cost;
      var btn;
      if (item.kind === 'title' && owned) {
        btn = '<button class="btn small" data-points-title="' + esc(id) + '" type="button">' +
          esc(ledger.activeTitle === id ? tr('points_active') : tr('points_activate')) + '</button>';
      } else if (owned) {
        btn = '<span class="points-owned">' + esc(tr('points_owned')) + '</span>';
      } else if (locked) {
        btn = '<span class="points-locked">' + esc(tr('points_need_realm')).replace('{realm}', REALMS[item.realm].name) + '</span>';
      } else {
        btn = '<button class="btn small" data-points-redeem="' + esc(id) + '" type="button"' +
          (poor ? ' disabled' : '') + '>' + item.cost + ' ' + esc(tr('points_xiuxing')) + '</button>';
      }
      html += '<div class="points-item"><span class="points-item-name">' + esc(tr('points_item_' + id)) +
        '<i>' + esc(tr('points_cat_' + item.kind)) + '</i></span>' + btn + '</div>';
    });
    html += '<p class="hint small">' + esc(tr('points_wallpaper_soon')) + '</p></div>';
    html += '<p class="hint small points-sync">' +
      (unsynced ? esc(tr('points_unsynced')).replace('{n}', String(unsynced)) : esc(tr('points_synced'))) +
      (ledger.server ? ' · ' + esc(tr('points_server')) + ' ' + ledger.server.xiuxing + '/' +
        (ledger.server.gongde != null ? ledger.server.gongde : '—') : '') +
      '</p>';
    host.innerHTML = html;
    var db = document.getElementById('points-donate-btn');
    if (db) db.addEventListener('click', function () {
      try { window.open(DAOGUAN_URL, '_blank'); } catch (e) { location.href = DAOGUAN_URL; }
    });
    var xbs = host.querySelectorAll ? host.querySelectorAll('.points-donate-xiuxing') : [];
    for (var i = 0; i < xbs.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var r = donateXiuxing(Number(btn.getAttribute('data-amount')));
          var msg = document.getElementById('points-donate-msg');
          if (msg) {
            if (r.awarded) msg.textContent = tr('points_donate_done', { m: r.donated, g: r.g });
            else if (r.reason === 'gongde-cap') msg.textContent = tr('points_donate_capped');
            else if (r.reason === 'not-enough') msg.textContent = tr('points_donate_no_balance');
          }
        });
      })(xbs[i]);
    }
    var rbs = host.querySelectorAll ? host.querySelectorAll('[data-points-redeem]') : [];
    for (var j = 0; j < rbs.length; j++) {
      (function (btn) {
        btn.addEventListener('click', function () { redeem(btn.getAttribute('data-points-redeem')); });
      })(rbs[j]);
    }
    var tbs = host.querySelectorAll ? host.querySelectorAll('[data-points-title]') : [];
    for (var k = 0; k < tbs.length; k++) {
      (function (btn) {
        btn.addEventListener('click', function () { setActiveTitle(btn.getAttribute('data-points-title')); });
      })(tbs[k]);
    }
  }

  /* 我的页切到可见时再渲染一次（卡片在 tab-me 内，首屏不一定挂载） */
  function bind() {
    renderCard();
    document.addEventListener('click', function () {
      var tab = document.getElementById('tab-me');
      if (tab && !tab.hidden && tab.offsetParent !== null) renderCard();
    });
    setTimeout(function () { syncPush(); }, 2000);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind);
  } else {
    bind();
  }

  return {
    awardPractice: awardPractice, onDailyJingRead: onDailyJingRead,
    onDailyJingProgress: onDailyJingProgress,
    donateXiuxing: donateXiuxing,
    redeem: redeem, isOwned: isOwned, setActiveTitle: setActiveTitle,
    keTradition: keTradition, keSetTradition: keSetTradition, keTarget: keTarget,
    keStart: keStart, keEnd: keEnd, keStatus: keStatus, keProgress: keProgress,
    keEndIfOtherSid: keEndIfOtherSid, keReaderActive: keReaderActive, keTick: keTick,
    awardSing: awardSing,
    totals: totals, todayXiuxing: todayXiuxing, todayGongde: todayGongde,
    kefullCount: kefullCount,
    streak: streak, sing75Count: sing75Count, realmInfo: realmInfo,
    isDoubleDay: isDoubleDay, renderCard: renderCard,
    getDevice: function () { return ledger.device; },
    getLedger: function () { return ledger; },
    /* 供冒烟测试的纯函数／探针（生产不调用） */
    _test: {
      REALMS: REALMS,
      DAILY_XIU_CAP: DAILY_XIU_CAP, COUNT_MINUTES: COUNT_MINUTES,
      GONGDE_DAILY_CAP: GONGDE_DAILY_CAP,
      DONATE_RATE: DONATE_RATE, DONATE_AMOUNTS: DONATE_AMOUNTS,
      donateXiuxing: donateXiuxing,
      CATALOG: CATALOG, redeem: redeem, isOwned: isOwned, setActiveTitle: setActiveTitle,
      singCoeff: singCoeff, singTierValue: singTierValue,
      realmFor: realmFor, isDoubleDay: isDoubleDay,
      lunarDayOf: lunarDayOf, todayStr: todayStr, addDays: addDays,
      KE_FULL_MIN: KE_FULL_MIN, KE_FULL_X: KE_FULL_X, KE_DONE_FRAC: KE_DONE_FRAC,
      KE_PARTS: KE_PARTS, KE_HABITS: KE_HABITS,
      keTradition: keTradition, keSetTradition: keSetTradition, keTarget: keTarget,
      keStart: keStart, keEnd: keEnd, keStatus: keStatus, keProgress: keProgress,
      keEndIfOtherSid: keEndIfOtherSid, keReaderActive: keReaderActive, keTick: keTick,
      getKeSession: function () { return keSession; },
      setKeSession: function (d) { keSession = d; keSaveSession(); },
      totals: totals, todayGongde: todayGongde, kefullCount: kefullCount,
      streak: streak, sing75Count: sing75Count,
      realmInfo: realmInfo, taskProgress: taskProgress,
      reset: function () { ledger = blankLedger(); save(); },
      setLedger: function (d) { ledger = d; save(); },
      getLedger: function () { return ledger; }
    }
  };
})();
