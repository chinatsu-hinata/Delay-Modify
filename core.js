/*
 * offset-calibrator / core.js
 * 纯计算：不碰 DOM、不联网。浏览器里挂到 window.OffsetCore，Node 里挂到 globalThis。
 *
 * ── 游戏表（每个游戏怎么描述自己的判定）──────────────────────────
 *   {
 *     "CHUNITHM": {
 *       "a0": true,              // 支持音频延迟
 *       "a1": true,              // 支持判定延迟
 *       "tiers": [
 *         { "name": "JUSTICE", "role": "center", "dir": true },  // 正中档，这档数字里含早/晚
 *         { "name": "ATTACK",  "role": "near" },
 *         { "name": "MISS",    "role": "miss" }
 *       ]
 *     }
 *   }
 *   role：center 正中 / near 近 / far 远 / miss 漏
 *   dir ：纯标记 —— 这一档的数字里是否包含 fast / late（早 / 晚）。
 *         不产生额外输入框，也不参与换算；玩家只填结算上显示的数字。
 *   ms  ：这一档的判定边界，从正中算起的半宽（毫秒）。单个数 = ±Xms；
 *         写成 [早, 晚] 就是不对称窗口。只有「center 档写了 ms」的游戏才给数值。
 *   fl  ：true = 结算里有 Fast / Late 两栏（能看早晚）。不写按 true 处理；
 *         写 false 的游戏直接判「用不了」（命中率是偶函数，看不出往哪边调）。
 *   unit：延迟输入框的单位。不写 = 'ms'，即 1 个单位 = 1 毫秒。三种写法：
 *           unit: 'ms'                              // 也可写 's' / '毫秒' / '秒'
 *           unit: { label: '游戏内数值', per: 0 }     // 单位说不清 → 只给方向，不报数值
 *           unit: { label: '游戏内数值', per: 0.1 }   // 知道换算就填：1 个单位 = 0.1ms
 *         per 为 0 时 fit3cell 直接放弃算数值，界面文案也会换成「往大调一点」。
 *   markup：给用户的提示（字符串），选到这个游戏就显示在「⓪ 选游戏」下面。
 *
 *   老格式仍然能读：[[支持音频, 支持判定], ["Perfect", "Good", "Bad", "Miss"]]
 *   会按「第一个 = 正中、最后一个 = 漏、中间 = 近」自动补 role。
 *
 * ── 一局 = 一个 run ──────────────────────────────────────────────
 *   { game: 'CHUNITHM', tiers: [{ n: 1050 }, { n: 30 }, { n: 10 }], a0: 0, a1: 30 }
 *   n = 这一档的数量（就是结算上显示的数字，不拆早/晚）
 *
 * ── 指标 ────────────────────────────────────────────────────────
 *   命中率 p    = 正中档数量 / 总音符        ← strict 只算最严档，inclusive 合所有正中档
 *   环带占比    = (总音符 − 正中档) / 总音符  ← 丢档率，越小越稳
 */
(function (root) {
  'use strict';

  /* ── 内置游戏表（不读任何外部文件） ─────────────────────────── */
  var DEFAULT_GAMES = {
    'Phigros': {
      a0: true, a1: false,
      tiers: [
        { name: 'Perfect', role: 'center' },
        { name: 'Good', role: 'near' },
        { name: 'Bad', role: 'far' },
        { name: 'Miss', role: 'miss' }
      ]
    },
    'Arcaea/韵律源点': {
      a0: true, a1: false,fl:true,
      tiers: [
        // Pure = 游戏的 Perfect 档，内部还分大P(±25ms)/小P，结算只给合计数 → 按合计算，边界取小P
        { name: 'Pure', role: 'center', ms: 50 },
        { name: 'Far', role: 'near' },
        { name: 'Lost', role: 'miss' }
      ]
    },
    'CHUNITHM/中二节奏': {
      a0: true, a1: true, fl: true,
      // 判定调整的单位说不清（不是直接写 ms）→ per:0 时只给方向、不报数值
      unit: { label: '游戏内数值', per: 0 },
      tiers: [
        {name:"Justice Critical", role:"center",ms:33},
        { name: 'JUSTICE', role: 'center',ms:67}, 
        { name: 'ATTACK', role: 'near',ms:100},
        { name: 'MISS', role: 'miss' }
      ]
    },
    'maimaiDX/舞萌DX': {
      a0: true, a1: true, fl: true,
      // 判定延迟的单位说不清（填的是游戏里显示的那个数）→ per:0 时只给方向、不报数值
      unit: { label: '游戏内数值', per: 0 },
      tiers: [
        {name:"Critical", role:"center",ms:17}, //大P=16.666ms
        { name: 'Perfect', role: 'center',ms:50},
        { name: 'Great', role: 'near',ms:100 },
        { name: 'Good', role: 'far',ms:150},
        { name: 'Miss', role: 'miss' }
      ]
    },
    'Vivid/Stasis':{
      a0:true,a1:true,
      tiers:[
        {name:'Critical',role:'center',dir:true,ms:70},
        {name:'Great',role:'near',ms:110},
        {name: 'Good', role: 'far',ms:[-200,150]},
        {name: 'Miss', role: 'miss' }
      ]
    },
    "Project SEKAI/世界计划":{
      a0:false,a1:true,fl:true,
      // 判定调整的单位说不清 → per:0 时只给方向、不报数值
      unit: { label: '游戏内数值', per: 0 },
      tiers:[
        { name: 'Perfect', role: 'center',ms:42},
        { name: 'Great', role: 'near',ms:84},
        { name: 'Good', role: 'far',ms:109},
        {name:"Bad",role:"far",ms:125},
        { name: 'Miss', role: 'miss' }
      ]
    },
    "Rotaeno/旋转音律":{
      a0:true,a1:false,fl:true,
      tiers:[
        {name:"Perfect+",role:'center'},
        { name: 'Perfect', role: 'near'},
        { name: 'Good', role: 'far' },
        { name: 'Miss', role: 'miss' }
      ]
    },
    "O.N.G.E.K.I./音击":{
      a0: true, a1: true, fl: true,
      tiers: [
        {name:"Critical Break", role:"center"},
        { name: 'Break', role: 'center'}, 
        { name: 'Hit', role: 'near' },
        { name: 'MISS', role: 'miss' }
      ]
    },
    "Paradigm Reboot/范式起源":{
      a0: true, a1: true,
      tiers: [
        {name:"Decrypted", role:"center"},
        { name: 'Received', role: 'near' },
        { name: 'MISS', role: 'miss' }
      ]
    },
    "Muse Dash/喵斯快跑":{
      a0: true, a1: false, fl:true,
      tiers: [
        {name:"Perfect", role:"center",ms:50},
        { name: 'Great', role: 'near',ms:130},
        { name: 'Miss', role: 'miss'}
      ]
    },
    "World Dai Star/演剧星世界":{
      a0: true, a1: false, fl:true,
      tiers: [
        {name:"Perfect+", role:"center",ms:25},
        { name: 'Perfect', role: 'center',ms:40},
        { name: 'Great', role: 'near',ms:70},
        {name:"Good",role:"far",ms:100},
        {name:"Bad",role:"far",ms:125},
        {name:"Miss",role:"Miss"}
      ]
    },
    "TAKUMI3":{
      a0: true, a1: true, fl:true,
      tiers: [
        {name:"JUST(Rainbow)", role:"center"},
        {name:"Just(Yellow)",role:"center"},
        { name: 'GOOD', role: 'near'},
        {name:"OK",role:"far"},
        {name:"Miss",role:"Miss"}
      ]
    },
    "Lanota/调律诗篇":{
      a0: true, a1: false, fl:false,
      tiers: [
        {name:"Harmony", role:"center"},,
        { name: 'Tune', role: 'near'},
        {name:"Fail",role:"Miss"}
      ]
    },
    "Cytus II":{
      a0: false, a1: true, fl:false,
      tiers: [
        {name:"Perfect", role:"center"},
        { name: 'Good', role: 'near'},
        {name:"Bad",role:"far"},
        {name:"Miss",role:"Miss"}
      ]
    },
  };

  var ROLE_LABEL = { center: '正中', near: '近', far: '远', miss: '漏' };





  /* ── 小工具 ──────────────────────────────────────────────── */

  function toInt(v) {
    var n = Math.floor(Number(v));
    return isFinite(n) && n > 0 ? n : 0;
  }

  function roleOf(v) {
    var r = String(v == null ? '' : v).trim().toLowerCase();
    return ROLE_LABEL[r] ? r : '';
  }

  // 判定窗口：单数 n → [n, n]（对称）；[早, 晚] → 两侧都取正数（写 [-150, 200] 也认）
  function normalizeWindow(raw) {
    if (raw == null) return null;
    if (Array.isArray(raw)) {
      if (raw.length < 2) return null;
      var early = Math.abs(Number(raw[0]));
      var late = Math.abs(Number(raw[1]));
      if (!isFinite(early) || !isFinite(late)) return null;
      if (!(early > 0) || !(late > 0)) return null;
      return [early, late];
    }
    var n = Number(raw);
    if (!isFinite(n) || n <= 0) return null;
    return [n, n];
  }

  function cleanTier(raw) {
    if (raw == null) return null;

    var name, role, dir, ms, nest;
    if (typeof raw === 'string') {
      name = raw.trim();
      role = '';
      dir = false;
      ms = null;
      nest = false;
    } else if (typeof raw === 'object') {
      name = String(raw.name == null ? '' : raw.name).trim();
      role = roleOf(raw.role);
      dir = raw.dir === true || raw.hasDir === true || raw.direction === true;
      ms = normalizeWindow(raw.ms);
      // nest：「这一档的数字里包含上面（更窄）那几档」，填结算原数字即可，程序自动做减法
      nest = raw.nest === true || raw.contains === true || raw.overlap === true;
    } else {
      return null;
    }
    if (!name) return null;

    return { name: name, role: role, dir: !!dir, ms: ms, nest: !!nest };
  }

  /* ── 游戏表 ──────────────────────────────────────────────── */

  function normalizeGames(raw) {
    var out = {};
    if (!raw || typeof raw !== 'object') return out;

    Object.keys(raw).forEach(function (key) {
      var name = String(key == null ? '' : key).trim();
      if (!name) return;

      var entry = raw[key];
      var a0 = false;
      var a1 = false;
      var fl = false;
      var list = [];
      var legacy = false;

      if (Array.isArray(entry)) {
        // 老格式：[[a0, a1], ['Perfect', 'Good', ...]]
        if (entry.length < 2) return;
        var flags = entry[0];
        if (!Array.isArray(flags) || flags.length < 2) return;
        a0 = flags[0] === true;
        a1 = flags[1] === true;
        list = Array.isArray(entry[1]) ? entry[1] : [];
        legacy = true;
      } else if (entry && typeof entry === 'object') {
        a0 = entry.a0 === true || entry.audio === true;
        a1 = entry.a1 === true || entry.judgment === true || entry.visual === true;
        // fl：结算画面上有没有「整局一对」的 Fast / Late 计数（与档位的 dir 是两件事）
        fl = entry.fl === true || entry.fastLate === true || entry.hasFastLate === true;
        if (Array.isArray(entry.tiers)) list = entry.tiers;
        else if (Array.isArray(entry.judging)) { list = entry.judging; legacy = true; }
      } else {
        return;
      }

      if (!a0 && !a1) return;               // 两栏都不支持的游戏不显示

      var tiers = list.map(cleanTier).filter(Boolean);
      if (!tiers.length) return;

      if (legacy) {
        tiers.forEach(function (t, i) {
          if (t.role) return;
          if (i === 0) t.role = 'center';
          else if (i === tiers.length - 1) t.role = 'miss';
          else t.role = 'near';
        });
      }
      if (!tiers.some(function (t) { return t.role === 'center'; })) tiers[0].role = 'center';

      // 兼容：老表只标了档位级 dir、没写游戏级 fl —— 那就当作「这局有 Fast/Late」
      if (!fl) fl = tiers.some(function (t) { return t.dir; });

      out[name] = {
        a0: a0, a1: a1, tiers: tiers, fl: fl,
        // markup：给用户的说明（「结算里 X 对应 Y」「这个游戏要注意什么」），纯文本、原样显示
        markup: (entry && !Array.isArray(entry) && typeof entry.markup === 'string') ? entry.markup : '',
        // unit：延迟设置的单位。per = 1 个「游戏内单位」等于多少毫秒；per=0 表示说不清 → 只给方向
        unit: parseUnit(entry && !Array.isArray(entry) ? entry.unit : null)
      };
    });

    return out;
  }

  function gameNames(games) { return Object.keys(games || {}); }

  // 延迟设置的单位：默认毫秒。per = 1 个「游戏内单位」等于多少毫秒；per=0 表示说不清（那就只给方向）
  var UNIT_ALIAS = {
    ms: { label: 'ms', per: 1 }, '毫秒': { label: 'ms', per: 1 },
    s: { label: 's', per: 1000 }, '秒': { label: 's', per: 1000 }
  };

  function parseUnit(u) {
    if (!u) return { label: 'ms', per: 1 };
    if (typeof u === 'string') {
      var hit = UNIT_ALIAS[u.trim()];
      if (hit) return { label: hit.label, per: hit.per };
      return { label: u.trim() || '游戏内数值', per: 0 };
    }
    if (typeof u === 'object') {
      var label = (typeof u.label === 'string' && u.label) ? u.label : '游戏内数值';
      var per = Number(u.per !== undefined ? u.per : u.msPer);
      if (!isFinite(per) || per < 0) per = 0;
      return { label: label, per: per };
    }
    return { label: 'ms', per: 1 };
  }

  function gameInfo(games, game) {
    var g = games && games[game];
    if (!g) return { a0: false, a1: false, tiers: [], centerCount: 0, hasDir: false, fl: false, unit: parseUnit(null) };

    var tiers = g.tiers.map(function (t) {
      return {
        name: t.name, role: t.role, dir: !!t.dir, nest: !!t.nest,
        ms: t.ms ? t.ms.slice() : null
      };
    });

    return {
      a0: !!g.a0,
      a1: !!g.a1,
      tiers: tiers,
      centerCount: tiers.filter(function (t) { return t.role === 'center'; }).length,
      hasDir: tiers.some(function (t) { return t.dir; }),
      fl: !!g.fl,
      markup: g.markup || '',
      unit: g.unit || parseUnit(null)
    };
  }

  // 可以当「正中」用的档位：角色是 center、而且知道判定窗口半宽（ms）。
  // 一个游戏常有好几个（舞萌 Critical ±17 / Perfect ±50），让玩家自己挑一个。
  function centers(games, game) {
    var info = gameInfo(games, game);
    var list = [];
    info.tiers.forEach(function (t, i) {
      if (t.role !== 'center') return;
      var w = t.ms && t.ms.length ? Math.abs(t.ms[0]) : 0;
      if (w > 0) list.push({ index: i, name: t.name, w: w });
    });
    list.sort(function (a, b) { return a.w - b.w; });
    return list;
  }
  function axisValue(run, axis) {
    return Number(axis === 'a1' ? run.a1 : run.a0) || 0;
  }
/* ── 单局指标 ────────────────────────────────────────────── */

  function normalizeRows(run, info) {
    var src = run && Array.isArray(run.tiers) ? run.tiers : [];
    var seen = 0;                     // 上面几档已经数过的数量（给 nest 档做减法）

    return info.tiers.map(function (t, i) {
      var raw = src[i] || {};
      var n = toInt(raw.n);
      // nest 档：玩家填的是结算原数字（包含上面更窄的档），这里换成「只属于它自己的部分」
      var eff = t.nest ? Math.max(0, n - seen) : n;
      seen += eff;
      return { name: t.name, role: t.role, dir: t.dir, nest: t.nest, n: eff, raw: n };
    });
  }

  function computeMetrics(run, games, mode) {
    var info = gameInfo(games, run && run.game);
    var rows = normalizeRows(run, info);

    var total = rows.reduce(function (a, r) { return a + r.n; }, 0);

    // 命中档 = 除了 Miss 以外的所有档（正中 / 近 / 远）
    var hitN = rows.reduce(function (a, r) {
      return a + (r.role === 'miss' ? 0 : r.n);
    }, 0);

    // 整局一对 Fast / Late：它们覆盖所有命中档，所以从「命中总数」里扣
    var f = Math.min(Math.max(0, toInt(run && run.f)), hitN);
    var s = Math.min(Math.max(0, toInt(run && run.s)), hitN - f);
    var directional = (f + s) > 0;

    var centers = rows.filter(function (r) { return r.role === 'center'; });
    var centerN = centers.reduce(function (a, r) { return a + r.n; }, 0);
    var strictN = centers[0] ? centers[0].n : 0;

    var hasDir = info.hasDir;
    // 游戏声明「结算有 Fast/Late」（游戏级 fl）但一个都没填：命中率会偏高，界面要给提示
    var partial = info.fl && !directional && hitN > 0;

    // 有 Fast/Late 时：正中 = 命中总数 − 早 − 晚（所有命中档一起看）
    // 没有时：沿用「正中档 / 总音符」，并可切「只用最严档 / 正中档合并」
    var pStrict, pInclusive, edge;
    if (directional) {
      var onTime = Math.max(0, hitN - f - s);
      pStrict = total > 0 ? onTime / total : 0;
      pInclusive = pStrict;
      edge = onTime;
    } else {
      pStrict = total > 0 ? strictN / total : 0;
      pInclusive = total > 0 ? centerN / total : 0;
      edge = (mode === 'inclusive' && centers.length > 1) ? centerN : strictN;
    }

    var m = mode === 'inclusive' && centers.length > 1 ? 'inclusive' : 'strict';

    return {
      rows: rows,
      counts: rows.map(function (r) { return r.n; }),   // 老界面还按数组用
      total: total,
      hitN: hitN,
      centerN: centerN,
      strictN: strictN,
      fast: f,
      late: s,
      directional: directional,
      hasDir: hasDir,
      partial: partial,
      p: m === 'inclusive' ? pInclusive : pStrict,
      pStrict: pStrict,
      pInclusive: pInclusive,
      ring: total > 0 ? (total - edge) / total : 0,
      w: NaN,
      mode: m,
      centerCount: centers.length
    };
  }

  /* ── 按轴值分组 ──────────────────────────────────────────── */

  function groupRuns(runs, axis, games, mode) {
    var buckets = new Map();

    (runs || []).forEach(function (run) {
      var x = axisValue(run, axis);
      if (!buckets.has(x)) buckets.set(x, []);
      buckets.get(x).push(computeMetrics(run, games, mode));
    });

    var groups = [];
    buckets.forEach(function (list, x) {
      var n = list.length;
      var mean = list.reduce(function (a, m) { return a + m.p; }, 0) / n;
      var sd = 0;
      if (n > 1) {
        var ss = list.reduce(function (a, m) { return a + (m.p - mean) * (m.p - mean); }, 0);
        sd = Math.sqrt(ss / (n - 1));
      }
      var ringMean = list.reduce(function (a, m) { return a + m.ring; }, 0) / n;

      groups.push({
        axis: x,
        n: n,
        mean: mean,
        sd: sd,
        ring: ringMean,
        w: NaN,
        spread: Math.max.apply(null, list.map(function (m) { return m.p; })) -
          Math.min.apply(null, list.map(function (m) { return m.p; }))
      });
    });

    groups.sort(function (a, b) { return a.axis - b.axis; });
    return groups;
  }

  function binomTwoSided(n, k) {
    if (!n) return 1;
    var c = 1, tail = 0;
    for (var i = 0; i <= n; i++) {
      if (i >= k) tail += c;
      c = c * (n - i) / (i + 1);
    }
    return Math.min(1, 2 * tail / Math.pow(2, n));
  }

  function directionVote(runs, axis, games, mode) {
    var tally = new Map();
    (runs || []).forEach(function (run) {
      var x = axisValue(run, axis);
      tally.set(x, (tally.get(x) || 0) + 1);
    });
    if (!tally.size) return null;

    // 只用局数最多的那个设置；并列时取更接近 0 的（更保守）
    var pickX = null, pickN = -1;
    tally.forEach(function (n, x) {
      if (n > pickN || (n === pickN && Math.abs(x) < Math.abs(pickX))) {
        pickX = x;
        pickN = n;
      }
    });

    var early = 0, late = 0, unclear = 0, noCount = 0, used = 0;
    (runs || []).forEach(function (run) {
      if (axisValue(run, axis) !== pickX) return;
      var m = computeMetrics(run, games, mode);
      var f = m.fast, s = m.late;
      if (!(f + s > 0)) { noCount++; return; }
      used++;
      var z = (s - f) / Math.sqrt(f + s);
      if (z >= 1) late++;
      else if (z <= -1) early++;
      else unclear++;
    });

    var votes = early + late;
    var dir = null;
    // 3 票才给方向：2 局全同向有一半概率只是运气，p 值最大也只有 0.5
    if (votes >= 3 && early !== late) dir = late > early ? 'late' : 'early';
    var p = dir ? binomTwoSided(votes, Math.max(early, late)) : 1;

    return {
      axis: pickX,
      n: pickN,
      used: used,
      early: early,
      late: late,
      unclear: unclear,
      noCount: noCount,
      votes: votes,
      dir: dir,
      p: p,
      step: 15,
      // 「票数够」和「票数一边倒」是两件事：6 票 4:2 也压不住运气
      weak: votes < 5 || p > 0.1
    };
  }

  /* ── 三格似然（早 / 正中 / 晚）：给数值，顺便估出 σ ──────── */

  // 标准正态 CDF（Abramowitz–Stegun 7.1.26，误差 < 1.5e-7）
  function normCdf(z) {
    var sgn = z < 0 ? -1 : 1;
    var a = Math.abs(z);
    var k = 1 / (1 + 0.2316419 * a);
    var poly = k * (0.319381530 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429))));
    var c = 1 - Math.exp(-0.5 * a * a) / Math.sqrt(2 * Math.PI) * poly;
    return sgn > 0 ? c : 1 - c;
  }

  // 轴值单位：|x| <= 1.5 当秒（1ms = 0.001），否则当毫秒
  function axisUnit(points) {
    var big = 0;
    (points || []).forEach(function (p) { big = Math.max(big, Math.abs(Number(p.axis) || 0)); });
    return big <= 1.5 ? 0.001 : 1;
  }

  /*
   * fit3cell(points, winMs, perUnit)
   *   points: [{ axis, c, f, l }]  axis = 这一局用的延迟（游戏内单位）
   *   winMs : 正中档的半宽（ms），来自游戏表；换了「正中」档就往里传别的数
   *   perUnit: 1 个游戏内单位 = 多少 ms（来自游戏表的 unit.per）；不传就按数值大小猜
   *            perUnit = 0（不知道单位）→ 直接返回 null：算不出 ms 就不该硬报数值
   * 返回 { mu, sigma, se, chi2, df, phi, ok, ... }，mu 用 axis 的单位，sigma/se 用 ms
   *   se 是 mu 的标准误 —— 换成 ms 交出去，免得调用方自己换算时漏乘 unit.per
   */
  function fit3cell(points, winMs, perUnit) {
    if (!(Number(winMs) > 0)) return null;
    var data = (points || []).filter(function (p) {
      return p && ((Number(p.c) || 0) + (Number(p.f) || 0) + (Number(p.l) || 0)) > 0;
    });
    if (data.length < 3) return null;
    var axisSeen = {};
    data.forEach(function (p) { axisSeen[p.axis] = 1; });
    if (Object.keys(axisSeen).length < 2) return null;

    // u = 1 个游戏内单位等于多少 ms。窗口和 σ 都要在同一套单位里，
    // 所以 axis 单位的 1 个单位要除 u 才回到「多少 ms」。
    var u = (perUnit === undefined || perUnit === null)
      ? (axisUnit(data) === 0.001 ? 1000 : 1)
      : (Number(perUnit) || 0);
    if (!(u > 0)) return null;          // 单位不认识的游戏：只给方向
    // 表里标的是 ms，但玩家填进来的数全是 |x| ≤ 1.5（明显是秒）→ 按秒算，别把 0.085 当成 0.085ms
    if (u === 1 && axisUnit(data) === 0.001) u = 1000;
    var W = Number(winMs) / u;

    var lo = Infinity, hi = -Infinity;
    data.forEach(function (p) {
      var x = Number(p.axis);
      if (x < lo) lo = x;
      if (x > hi) hi = x;
    });

    function nll(mu, s) {
      if (!(s > 0)) return Infinity;
      var v = 0;
      for (var i = 0; i < data.length; i++) {
        var p = data[i];
        var a = normCdf((p.axis - mu + W) / s);
        var b = normCdf((p.axis - mu - W) / s);
        var pC = Math.max(0, a - b);
        var pF = Math.max(0, b);
        var pL = Math.max(0, 1 - a);
        var sum = pF + pC + pL;
        if (!(sum > 0)) return Infinity;
        var c = Number(p.c) || 0, f = Number(p.f) || 0, l = Number(p.l) || 0;
        if (f > 0) v -= f * Math.log(Math.max(pF / sum, 1e-12));
        if (c > 0) v -= c * Math.log(Math.max(pC / sum, 1e-12));
        if (l > 0) v -= l * Math.log(Math.max(pL / sum, 1e-12));
      }
      return v;
    }

    // 网格粗搜 → 逐步收窄
    var best = null;
    var muLo = lo - 3 * W, muHi = hi + 3 * W;
    var sLo = 0.25 * W, sHi = 6 * W;
    for (var i = 0; i <= 120; i++) {
      var mu = muLo + (muHi - muLo) * i / 120;
      for (var j = 0; j <= 60; j++) {
        var s = sLo * Math.pow(sHi / sLo, j / 60);
        var v = nll(mu, s);
        if (!best || v < best.v) best = { v: v, mu: mu, s: s };
      }
    }
    if (!best) return null;

    var stepMu = (muHi - muLo) / 120, stepS = best.s * 0.05;
    for (var it = 0; it < 300; it++) {
      var moved = false;
      for (var dm = -1; dm <= 1; dm++) {
        for (var ds = -1; ds <= 1; ds++) {
          if (!dm && !ds) continue;
          var mu2 = best.mu + dm * stepMu, s2 = best.s + ds * stepS;
          if (!(s2 > 1e-9)) continue;
          var v2 = nll(mu2, s2);
          if (v2 < best.v - 1e-9) { best = { v: v2, mu: mu2, s: s2 }; moved = true; }
        }
      }
      if (!moved) {
        stepMu /= 2; stepS /= 2;
        if (stepMu < W * 1e-6) break;
      }
    }

    // 数值 Hessian → mu 的标准误
    var h = 0.02 * W;
    var f0 = best.v;
    var dpp = (nll(best.mu + h, best.s) - 2 * f0 + nll(best.mu - h, best.s)) / (h * h);
    var dss = (nll(best.mu, best.s + h) - 2 * f0 + nll(best.mu, best.s - h)) / (h * h);
    var dps = (nll(best.mu + h, best.s + h) - nll(best.mu + h, best.s - h) -
               nll(best.mu - h, best.s + h) + nll(best.mu - h, best.s - h)) / (4 * h * h);
    var det = dpp * dss - dps * dps;
    var seMu = det > 0 ? Math.sqrt(dss / det) : NaN;

    // 拟合优度：三格卡方。phi 大说明「各局状态差得多」，误差要按它放大
    var chi2 = 0, cells = 0;
    data.forEach(function (p) {
      var total = (Number(p.c) || 0) + (Number(p.f) || 0) + (Number(p.l) || 0);
      var a = normCdf((p.axis - best.mu + W) / best.s);
      var b = normCdf((p.axis - best.mu - W) / best.s);
      var pr = [Math.max(0, b), Math.max(0, a - b), Math.max(0, 1 - a)];
      var sum = pr[0] + pr[1] + pr[2];
      var obs = [Number(p.f) || 0, Number(p.c) || 0, Number(p.l) || 0];
      for (var ii = 0; ii < 3; ii++) {
        var e = sum > 0 ? total * pr[ii] / sum : 0;
        if (e > 0) { chi2 += (obs[ii] - e) * (obs[ii] - e) / e; cells++; }
      }
    });
    var df = Math.max(1, cells - 2);
    var phi = chi2 / df;
    // best.s 是 axis 单位（可能是秒），乘回去才是 ms
    var sigmaMs = best.s * u;
    var seMs = (isFinite(seMu) ? seMu : NaN) * Math.sqrt(Math.max(1, phi)) * u;

    return {
      mu: best.mu,
      sigma: sigmaMs,
      se: seMs,
      chi2: chi2,
      df: df,
      phi: phi,
      n: data.length,
      winMs: Number(winMs),
      nll: best.v,
      // ok＝可以放心报数值：抖动在合理范围、各局状态没有差到离谱
      ok: isFinite(best.mu) && isFinite(sigmaMs) && sigmaMs > 2 && sigmaMs < 120 && phi <= 8
    };
  }

  /* ── 总体判定：只回答「往哪边调」，不给数值 ────────────── */

  function analyzeVote(runs, axis, games, mode) {
    var vote = directionVote(runs, axis, games, mode);
    var groups = groupRuns(runs, axis, games, mode);
    var bestHit = null;
    groups.forEach(function (g) {
      if (!bestHit || g.mean > bestHit.mean) bestHit = g;
    });

    var verdict;
    if (!runs || !runs.length) verdict = "empty";
    else if (!vote || vote.votes < 3) verdict = "few";
    else if (!vote.dir) verdict = "split";
    else verdict = "enough";

    var need = verdict === "few" ? Math.max(0, 3 - (vote ? vote.votes : 0)) : 0;
    return {
      verdict: verdict,
      vote: vote,
      groups: groups,
      bestHit: bestHit,
      need: need,
      n: (runs || []).length
    };
  }

  /* ── 导出 ────────────────────────────────────────────────── */

  var api = {
    DEFAULT_GAMES: DEFAULT_GAMES,
    ROLE_LABEL: ROLE_LABEL,
    normalizeGames: normalizeGames,
    gameNames: gameNames,
    gameInfo: gameInfo,
    centers: centers,
    axisValue: axisValue,
    computeMetrics: computeMetrics,
    groupRuns: groupRuns,
    binomTwoSided: binomTwoSided,
    directionVote: directionVote,
    normCdf: normCdf,
    fit3cell: fit3cell,
    analyzeVote: analyzeVote
  };

  root.OffsetCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
