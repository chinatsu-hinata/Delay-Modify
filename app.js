/* 延迟方向判断器 — 页面逻辑
   主线：看 Fast / Late 往哪边偏 → 告诉用户往大调还是往小调。
   加料：游戏表里有判定窗口（ms）时，用早/正中/晚三格计数顺便估一个数值。 */
(function () {
  'use strict';

  var Core = window.OffsetCore;
  var GAMES = Core.normalizeGames(Core.DEFAULT_GAMES);
  var KEY = 'offset-lite:state';

  // 只有一个延迟值：音频延迟和判定延迟是同一套算法，玩家填哪个都行
  // center：哪一档算「正中」（决定判定窗口半宽 W 用哪个数）
  var state = { game: 'maimaiDX/舞萌DX', center: '', runs: [] };

  var $ = function (id) { return document.getElementById(id); };
  var gameSelect = $('gameSelect');
  var gameHint = $('gameHint');
  var gameMarkup = $('gameMarkup');
  var centerPick = $('centerPick');
  var centerSelect = $('centerSelect');
  var tierFields = $('tierFields');
  var dirFields = $('dirFields');
  var axisFields = $('axisFields');
  var form = $('runForm');
  var formError = $('formError');
  var verdictLabel = $('verdictLabel');
  var verdictValue = $('verdictValue');
  var verdictSub = $('verdictSub');
  var warnings = $('warnings');
  var reasons = $('reasons');
  var runsHead = $('runsHead');
  var runsBody = $('runsBody');
  var runsHint = $('runsHint');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function info() { return Core.gameInfo(GAMES, state.game); }

  /* 这款游戏的延迟单位：{ label, per }。per = 1 个单位等于多少 ms，0 表示说不清 */
  function unitOf() {
    var u = info().unit;
    return u && typeof u === 'object' ? u : { label: 'ms', per: 1 };
  }

  /* 方向卡里的步长固定是 15ms；显示时换成这款游戏自己的单位（单位是「秒」就写 0.015） */
  function unitAmount(ms, per) {
    if (!(per > 0) || per === 1) return String(Math.round(ms * 10) / 10);
    return String(Math.round((ms / per) * 1000) / 1000);
  }

  /* 每局都记了自己属于哪个游戏：切游戏只是换个「当前游戏」看，数据一条都不删 */
  function gameOf(run) { return run && run.game ? run.game : state.game; }

  /* 当前这款游戏的局（记录表、结论、拟合都只看这一批） */
  function myRuns() {
    return state.runs.filter(function (r) { return gameOf(r) === state.game; });
  }

  /* 能当「正中」的档位：角色是 center、而且游戏表里写了判定窗口半宽（ms） */
  function centerList() { return Core.centers(GAMES, state.game); }

  /* 当前选中的正中档（没选过就用最窄的那个），没有窗口信息时返回 null */
  function pickCenter() {
    var list = centerList();
    if (!list.length) return null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].name === state.center) return list[i];
    }
    return list[0];
  }

  /* 一局用的延迟（单一字段，内部仍存成 a1，计算不区分轴） */
  function delayOf(run) {
    var v = Number(run && run.delay);
    if (isFinite(v)) return v;
    var a1 = Number(run && run.a1);
    return isFinite(a1) ? a1 : 0;
  }

  /* ---------- 存档 ---------- */

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return;
      var data = JSON.parse(raw);
      if (data && data.game && GAMES[data.game]) {
        state.game = data.game;
        state.runs = Array.isArray(data.runs) ? data.runs : [];
        state.runs.forEach(function (r) { if (r && !r.game) r.game = state.game; });
        state.center = typeof data.center === 'string' ? data.center : '';
      }
    } catch (e) { /* 读不出来就当空的 */ }
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* 私隐模式就不存 */ }
  }

  /* ---------- 表单 ---------- */

  function field(id, label, hint, value, extra) {
    var step = extra && extra.step ? extra.step : '1';
    var min = extra && extra.min !== undefined ? extra.min : 0;
    var mode = extra && extra.inputmode ? extra.inputmode : 'numeric';
    return '<div class="field">' +
      '<label for="' + id + '">' + esc(label) +
      (hint ? ' <span class="unit">' + esc(hint) + '</span>' : '') +
      '</label>' +
      '<input id="' + id + '" name="' + id + '" type="number" inputmode="' + mode + '" step="' + step + '"' +
      (min == null ? '' : ' min="' + min + '"') +
      ' value="' + (value == null ? '' : esc(value)) + '">' +
      '</div>';
  }

  function renderGames() {
    gameSelect.innerHTML = Core.gameNames(GAMES).map(function (name) {
      return '<option value="' + esc(name) + '"' + (name === state.game ? ' selected' : '') + '>' + esc(name) + '</option>';
    }).join('');
  }

  /* 游戏表里的 markup：给这个游戏专用的说明（没有就藏起来） */
  function renderMarkup() {
    var text = info().markup;
    gameMarkup.hidden = !text;
    gameMarkup.textContent = text || '';
  }

  /* 正中档下拉：游戏里可能有「小P / 大P」两档都算正中，让玩家自己挑 */
  function renderCenterPick() {
    var list = centerList();
    if (!list.length) {
      centerPick.hidden = true;
      centerSelect.innerHTML = '';
      return;
    }
    centerPick.hidden = false;
    var cur = pickCenter();
    centerSelect.innerHTML = list.map(function (c) {
      return '<option value="' + esc(c.name) + '"' + (cur && c.name === cur.name ? ' selected' : '') + '>' +
        esc(c.name) + '（±' + c.w + 'ms）</option>';
    }).join('');
  }

  function renderTierFields() {
    var g = info();
    tierFields.innerHTML = g.tiers.map(function (t, i) {
      return field('t' + i, t.name, t.nest ? '（含上档）' : '', '');
    }).join('');
  }

  function renderDirFields() {
    var g = info();
    if (!g.fl) {
      dirFields.hidden = true;
      dirFields.innerHTML = '';
      return;
    }
    dirFields.hidden = false;
    dirFields.innerHTML = field('runF', 'Fast', '整局，可留空') + field('runS', 'Late', '整局，可留空');
  }

  function renderDelayField() {
    var u = unitOf();
    axisFields.innerHTML = field('fDelay', '这一局用的延迟',
      '当前设置，单位：' + u.label + '（可填负数/小数）', '',
      { min: null, step: 'any', inputmode: 'decimal' });
  }

  function updateGameHint() {
    var g = info();
    var parts = ['判定档位：' + g.tiers.map(function (t) {
      return t.name + (t.nest ? '（含上档）' : '');
    }).join(' / ')];
    if (g.fl) parts.push('结算有 Fast / Late → 会出现一对格子，这两栏是唯一能看方向的东西');
    if (g.tiers.some(function (t) { return t.nest; })) parts.push('「含上档」的档位：照结算填原数字，程序自己减掉上面几档');
    var picked = pickCenter();
    if (picked) parts.push('正中档按你选的「' + picked.name + '」算（窗口 ±' + picked.w + 'ms）');
    gameHint.textContent = parts.join('；');
  }

  function readNum(id) {
    var el = $(id);
    if (!el) return 0;
    var v = Number(el.value);
    return isFinite(v) ? v : 0;
  }

  function readForm() {
    var g = info();
    var picked = pickCenter();
    var run = {
      game: state.game,
      delay: readNum('fDelay'),
      f: readNum('runF'),
      s: readNum('runS'),
      center: picked ? picked.name : '',
      tiers: []
    };
    g.tiers.forEach(function (t, i) { run.tiers.push({ n: readNum('t' + i) }); });
    return run;
  }

  function clearForm() {
    info().tiers.forEach(function (t, i) { var el = $('t' + i); if (el) el.value = ''; });
    ['runF', 'runS', 'fDelay'].forEach(function (id) { var el = $(id); if (el) el.value = ''; });
  }

  /* ---------- 记录 ---------- */

  function compat(run) {
    return { game: run.game, a0: 0, a1: delayOf(run), f: run.f, s: run.s, tiers: run.tiers };
  }

  function fnum(v) {
    var n = Number(v) || 0;
    if (Math.abs(n - Math.round(n)) < 1e-9) return String(Math.round(n));
    return String(Number(n.toFixed(2)));
  }

  /* 延迟的数怎么显示：秒（≤1.5）给 4 位小数，毫秒给整数/一位小数 */
  function fmtAxis(v) {
    var n = Number(v) || 0;
    if (Math.abs(n) <= 1.5) {
      return n.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
    }
    return String(Math.round(n * 10) / 10);
  }

  function renderRuns() {
    var list = myRuns();
    runsHead.innerHTML = '<tr><th>#</th><th>延迟</th><th>各档</th><th>早 / 晚</th><th>命中率</th><th></th></tr>';

    if (!list.length) {
      runsBody.innerHTML = '<tr><td colspan="6" class="empty">还没有记录。上面填一局的结算数字，点「加入记录」。</td></tr>';
      runsHint.textContent = '';
      return;
    }

    runsBody.innerHTML = list.map(function (run, idx) {
      var m = Core.computeMetrics(compat(run), GAMES, 'strict');
      var counts = m.rows.map(function (r) { return r.n; }).join(' / ');
      var fl = (m.fast + m.late) ? (m.fast + ' / ' + m.late) : '—';
      return '<tr>' +
        '<td>' + (idx + 1) + '</td>' +
        '<td>' + esc(fmtAxis(delayOf(run))) + '</td>' +
        '<td>' + esc(counts) + '</td>' +
        '<td>' + esc(fl) + '</td>' +
        '<td>' + (m.total ? (m.p * 100).toFixed(1) + '%' : '—') + '</td>' +
        '<td><button type="button" class="ghost small danger" data-del="' + state.runs.indexOf(run) + '">删</button></td>' +
        '</tr>';
    }).join('');

    var tally = {};
    list.forEach(function (r) { var v = delayOf(r); tally[v] = (tally[v] || 0) + 1; });
    var keys = Object.keys(tally).map(function (k) { return fmtAxis(k) + '（' + tally[k] + ' 局）'; }).join('、');
    runsHint.textContent = '共 ' + list.length + ' 局，用了 ' + Object.keys(tally).length + ' 个设置：' + keys;
  }

  /* 三格计数的点：axis / 正中 c / 早 f / 晚 l（正中取玩家选的那一档）
     正中计数夹一下：正常数据里「正中档计数」≈「命中总数 − 早 − 晚」，
     但有的游戏 Fast/Late 连正中档也一起数 —— 那种情况按后面这个公式退让，别让 c 虚高。 */
  function buildPoints(picked) {
    return myRuns().map(function (run) {
      var m = Core.computeMetrics(compat(run), GAMES, 'strict');
      var row = m.rows[picked.index];
      var tierC = row ? (Number(row.n) || 0) : 0;
      var restC = Math.max(0, m.hitN - m.fast - m.late);
      return {
        axis: delayOf(run),
        c: Math.max(0, Math.min(tierC, restC)),
        f: Number(m.fast) || 0,
        l: Number(m.late) || 0
      };
    });
  }

  function meanAxis() {
    var list = myRuns();
    if (!list.length) return 0;
    var s = 0;
    list.forEach(function (r) { s += delayOf(r); });
    return s / list.length;
  }

  /* ---------- 结论 ---------- */

  function renderAnalysis() {
    warnings.innerHTML = '';
    reasons.innerHTML = '';

    function note(html) {
      var box = document.createElement('div');
      box.innerHTML = html;
      reasons.appendChild(box);
    }
    function warn(html) {
      var box = document.createElement('div');
      box.innerHTML = html;
      warnings.appendChild(box);
    }

    var g = info();
    var unit = unitOf();

    // ① 结算里没有 Fast / Late：只剩命中率（偶函数），判断不了方向
    //    放在「有没有数据」前面：一选到这个游戏就该知道用不了，别让用户白打
    if (!g.fl) {
      verdictLabel.textContent = '用不了';
      verdictValue.textContent = '—';
      verdictSub.textContent = '这个游戏的结算不显示 Fast / Late —— 命中率看不出早晚，算不出往哪调。换一个能看到早/晚的游戏再测吧～';
      if (g.markup) note(esc(g.markup));
      return;
    }

    if (!myRuns().length) {
      verdictLabel.textContent = '还没有数据';
      verdictValue.textContent = '—';
      verdictSub.textContent = '同一个设置先打 3 局，把数字填进来吧～';
      return;
    }

    var runs = myRuns().map(function (r) {
      return { game: r.game, a0: 0, a1: delayOf(r), f: r.f, s: r.s, tiers: r.tiers };
    });
    var res = Core.analyzeVote(runs, 'a1', GAMES, 'strict');
    var v = res.vote;

    // ② 有判定窗口 → 用三格计数顺便估个数（单位说不清的游戏就不算：per 传 0 会返回 null）
    var picked = pickCenter();
    var fit = picked ? Core.fit3cell(buildPoints(picked), picked.w, unit.per) : null;
    var noUnit = !!picked && !(unit.per > 0);

    if (fit && fit.ok) {
      var seMs = isFinite(fit.se) ? Math.max(1, Math.round(fit.se)) : 0;
      verdictLabel.textContent = '建议';
      verdictValue.textContent = fmtAxis(fit.mu);
      verdictSub.textContent = seMs
        ? ('大约是最优值，误差 ±' + seMs + 'ms 左右（试探值，不是结论）')
        : '大约是最优值（试探值，不是结论）';
      note('你的抖动 <b>σ ≈ ' + Math.round(fit.sigma) + 'ms</b>（按「' + esc(picked.name) +
        '」窗口 ±' + picked.w + 'ms 和早/正中/晚三格一起估的）。');
      note('想更准就<b>隔天复测</b>：σ 是人的手，练不出来多少；多打几局只压得过一点点抖动。');
      if (v && v.dir) {
        var wantBig = fit.mu > meanAxis();
        var voteBig = v.dir === 'late';
        if (wantBig === voteBig) {
          note('方向票也指这边，两边对得上。');
        } else {
          warn('方向票指的方向和这个数相反 —— 先按方向票小步试，别一次跳太多。');
        }
      }
      return;
    }

    // ③ 拟合估出来了但不可信：先按方向走，把「为什么不给数」说清楚
    if (fit && !fit.ok) {
      warn('这几局之间差得有点多（拟合优度 φ=' + fit.phi.toFixed(1) + '）—— 数值先别当真，先按方向调，再补一局。');
    }

    if (res.verdict === 'few') {
      verdictLabel.textContent = '票还不够';
      verdictValue.textContent = '—';
      verdictSub.textContent = '再打 ' + res.need + ' 局就够了（设置别动）。';
      if (v && v.noCount) warn('有 ' + v.noCount + ' 局没填 Fast / Late —— 命中率看不出早晚，往哪调只能靠这两栏。');
      if (v && v.unclear) note('有 ' + v.unclear + ' 局早晚几乎持平，没投票。');
      if (noUnit) note('这个游戏的延迟单位表里不知道（1 个单位等于多少 ms 没写）—— 只给方向，不给数值。');
      else if (!picked) note('这个游戏在表里没有判定窗口，只给方向，不给数值。');
      return;
    }

    if (res.verdict === 'split') {
      verdictLabel.textContent = '两边都差不多';
      verdictValue.textContent = '不用动';
      verdictSub.textContent = '早晚一半一半 —— 设置已经接近了，先别改。';
      note('想再确认就隔天复测：同样的设置再打 3 局。');
      return;
    }

    var isLate = v.dir === 'late';
    var side = isLate ? '大' : '小';
    var when = '你打' + (isLate ? '晚' : '早') + '啦';
    verdictLabel.textContent = '建议';
    if (unit.per > 0) {
      var stepText = unitAmount(v.step, unit.per);
      verdictValue.textContent = '往' + side + '调 ' + stepText;
      verdictSub.textContent = when + ' → 延迟往' + side + '调 ' + stepText + ' 试试（试探值，不是结论）';
    } else {
      // 单位说不清的游戏：给方向，但不给「15」这种数字（那个数是 ms）
      verdictValue.textContent = '往' + side + '调一点';
      verdictSub.textContent = when + ' → 延迟往' + side + '调一点试试（试探值，不是结论）';
    }

    if (v.votes < 5) note('局数还少，先当方向。');
    else if (v.p > 0.1) note('早晚差得还不多，先当方向。');

    if (v.unclear) note('有 ' + v.unclear + ' 局早晚几乎持平，没投票。');
    if (noUnit) note('这个游戏的延迟单位表里不知道（1 个单位等于多少 ms 没写）—— 只给方向，不给数值。');
    else if (!picked) note('这个游戏在表里没有判定窗口，只给方向，不给数值。');
    if (res.bestHit && Math.abs(res.bestHit.axis - v.axis) > 1e-9) {
      note('参考：命中率最高的设置是 ' + esc(fmtAxis(res.bestHit.axis)) + '（' +
        (res.bestHit.mean * 100).toFixed(1) + '%），和这组不是同一个值。');
    }
  }

  function refresh() {
    save();
    renderRuns();
    renderAnalysis();
  }

  /* ---------- 事件 ---------- */

  gameSelect.addEventListener('change', function () {
    state.game = gameSelect.value;
    state.center = '';
    // 不清 runs：每局都带着自己的 game，切回来还在
    renderGames(); renderMarkup(); renderCenterPick(); renderTierFields(); renderDirFields(); renderDelayField();
    updateGameHint();
    refresh();
  });

  centerSelect.addEventListener('change', function () {
    state.center = centerSelect.value;
    updateGameHint();
    refresh();
  });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    formError.hidden = true;
    var delayEl = $('fDelay');
    if (delayEl && String(delayEl.value).trim() === '') {
      formError.textContent = '这一局用的延迟没填 —— 留空会按 0 记，几局全挤在 0 上就算不出东西了。';
      formError.hidden = false;
      return;
    }
    var run = readForm();
    var m = Core.computeMetrics(compat(run), GAMES, 'strict');
    if (!m.total) {
      formError.textContent = '至少填一个档位的数字。';
      formError.hidden = false;
      return;
    }
    if (!(m.fast + m.late)) {
      formError.textContent = 'Fast / Late 没填：这一局只能算命中率，看不出往哪调。还是记下来，但建议补上。';
      formError.hidden = false;
    }
    state.runs.push(run);
    clearForm();
    refresh();
  });

  runsBody.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-del]');
    if (!btn) return;
    state.runs.splice(Number(btn.getAttribute('data-del')), 1);
    refresh();
  });

  $('recalcBtn').addEventListener('click', refresh);

  $('clearBtn').addEventListener('click', function () {
    if (!confirm('确定清空这款游戏的所有记录吗？清掉就找不回来了（别的游戏不受影响）。')) return;
    // 只清当前这款游戏的记录，别的游戏留着
    state.runs = state.runs.filter(function (r) { return gameOf(r) !== state.game; });
    refresh();
  });

  /* ---------- 启动 ---------- */

  load();
  renderGames();
  renderMarkup();
  renderCenterPick();
  renderTierFields();
  renderDirFields();
  renderDelayField();
  updateGameHint();
  refresh();
})();
