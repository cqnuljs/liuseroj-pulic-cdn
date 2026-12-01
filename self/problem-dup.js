/**
 * 题目判重的前端：状态条 + 候选面板 + 对比抽屉 + 五种处理。
 *
 * 三条硬约束（设计 §6.1）：
 *   1. 保存**永远不因判重失败**：接口 500 / 超时 / 断网一律直接放行；
 *   2. 判重不改表单值、不拦住输入，只读；
 *   3. 「确定 / 高度」才用模态（对比抽屉），其余用不遮罩的提示条。
 *
 * 依赖的后端接口（modules/problem.js）：
 *   POST /problem/:id/dup/check     草稿 vs 题库
 *   POST /problem/:id/dup/diff      草稿 vs 某候选（段落/样例对齐）
 *   POST /problem/:id/dup/decision  裁决留痕
 */
(function () {
  'use strict';

  var form = document.querySelector('form[action*="/edit"]');
  if (!form) return;

  var m = location.pathname.match(/\/problem\/(\d+)\/edit/);
  var problemId = m ? parseInt(m[1], 10) || 0 : 0;
  var isNew = problemId === 0;

  var RANK = { none: 0, adapt: 1, suspect: 2, high: 3, certain: 4 };
  var SRC = {
    title: 'title',
    description: 'description',
    input_format: 'input',
    output_format: 'output',
    example: 'example',
    limit_and_hint: 'hint'
  };
  var MIN_LEN = 40;          /* 与 fingerprint.MIN_LEN 一致 */
  var AUTO_LEN = 80;         /* 自动检查要求的最短题面 */
  var DEBOUNCE = 1500;
  var CHECK_TIMEOUT = 8000;
  var CACHE_TTL = 10000;

  var el = {};
  for (var k in SRC) el[k] = document.getElementById(SRC[k]);

  var cache = null;          /* { key, at, data } */
  var inFlight = null;
  var autoTimer = null;
  var current = null;        /* 抽屉里正在看的候选 */
  var currentDiff = null;
  var pass = false;          /* 已放行：下一次 submit 不再拦 */
  var busy = false;

  /* ---------------- 工具 ---------------- */

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function collect() {
    var o = {};
    for (var key in el) o[key] = el[key] ? el[key].value : '';
    return o;
  }

  function sigOfDraft() {
    return JSON.stringify(collect());
  }

  function withTimeout(p, ms) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { resolve(null); }, ms);
      p.then(function (v) { clearTimeout(t); resolve(v); },
        function (e) { clearTimeout(t); reject(e); });
    });
  }

  function api(path, body) {
    return fetch('/problem/' + problemId + '/dup/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
      credentials: 'same-origin'
    }).then(function (res) {
      if (!res.ok) throw new Error('服务返回 ' + res.status);
      return res.json();
    }).then(function (data) {
      if (!data || !data.ok) throw new Error((data && data.error) || '请求失败');
      return data;
    });
  }

  function $(sel, root) { return (root || document).querySelector(sel); }

  /* ---------------- 状态条 ---------------- */

  var mount = document.getElementById('pd-mount');
  if (!mount) {
    mount = document.createElement('div');
    form.insertBefore(mount, form.firstChild);
  }
  mount.className = 'pd-scope';
  mount.innerHTML = ''
    + '<div class="pd-bar" id="pd-bar" data-state="idle">'
    + '  <span class="pd-dot"></span>'
    + '  <span class="pd-bar-text" id="pd-bar-text">尚未检查是否与题库重复</span>'
    + '  <span class="pd-bar-sub" id="pd-bar-sub"></span>'
    + '  <span class="pd-bar-actions">'
    + '    <a class="pd-link" id="pd-check-now" href="javascript:;">立即检查</a>'
    + '    <a class="pd-link" id="pd-restore" href="javascript:;" hidden>恢复上次未保存的内容</a>'
    + '  </span>'
    + '</div>'
    + '<div class="pd-panel" id="pd-panel" hidden></div>';

  var bar = $('#pd-bar');
  var barText = $('#pd-bar-text');
  var barSub = $('#pd-bar-sub');
  var panel = $('#pd-panel');

  function setBar(state, text, sub) {
    bar.setAttribute('data-state', state);
    barText.textContent = text || '';
    barSub.textContent = sub || '';
  }

  /* ---------------- 抽屉 ---------------- */

  var drawer = document.createElement('div');
  drawer.className = 'pd-scope pd-drawer';
  drawer.id = 'pd-drawer';
  drawer.hidden = true;
  drawer.innerHTML = ''
    + '<div class="pd-mask" id="pd-mask"></div>'
    + '<div class="pd-sheet" role="dialog" aria-modal="true" aria-labelledby="pd-head-top">'
    + '  <div class="pd-head">'
    + '    <div class="pd-head-top" id="pd-head-top">'
    + '      <span class="pd-badge" id="pd-d-level">疑似</span>'
    + '      <span id="pd-d-title">对比</span>'
    + '      <span class="pd-conf"><span class="pd-conf-bar"><i id="pd-d-confbar" style="width:0"></i></span><span id="pd-d-conftxt"></span></span>'
    + '      <button type="button" class="pd-close" id="pd-d-close" title="关闭（Esc）">&times;</button>'
    + '    </div>'
    + '    <div class="pd-head-titles">'
    + '      <div><b id="pd-d-left"></b><div class="pd-head-sub">你的题目</div></div>'
    + '      <div class="pd-vs">↔</div>'
    + '      <div class="pd-t-right"><b id="pd-d-right"></b><div class="pd-head-sub" id="pd-d-rightmeta"></div></div>'
    + '    </div>'
    + '  </div>'
    + '  <div class="pd-body" id="pd-d-body"></div>'
    + '  <div id="pd-d-reasons"></div>'
    + '  <div class="pd-foot">'
    + '    <button type="button" class="pd-btn" data-act="derive">标为改编并关联</button>'
    + '    <button type="button" class="pd-btn" data-act="review">转人工复核</button>'
    + '    <button type="button" class="pd-btn" data-act="skip" id="pd-act-skip">跳过</button>'
    + '    <button type="button" class="pd-btn pd-btn-primary" data-act="import" id="pd-act-import">继续</button>'
    + '    <button type="button" class="pd-btn pd-btn-ghost" data-act="false_positive">这是误报</button>'
    + '    <span class="pd-foot-note">Esc 关闭 · Ctrl/Cmd+Enter 继续</span>'
    + '  </div>'
    + '  <div class="pd-derive" id="pd-derive" hidden>'
    + '    <div class="pd-derive-box">'
    + '      <h4>标为改编题</h4>'
    + '      <p>保存后会与原题建立关联，后续在题目页互相可见。</p>'
    + '      <div class="pd-derive-opts">'
    + '        <label class="pd-opt"><input type="radio" name="pd-rel" value="weaker" checked><span>弱化版<small>条件放宽 / 数据变弱，适合教学分层</small></span></label>'
    + '        <label class="pd-opt"><input type="radio" name="pd-rel" value="stronger"><span>加强版<small>数据范围更大或要求更高</small></span></label>'
    + '        <label class="pd-opt"><input type="radio" name="pd-rel" value="reskin"><span>同题换皮<small>只换背景故事，做法完全一样</small></span></label>'
    + '      </div>'
    + '      <div class="pd-derive-actions">'
    + '        <button type="button" class="pd-btn" id="pd-derive-cancel">取消</button>'
    + '        <button type="button" class="pd-btn pd-btn-primary" id="pd-derive-ok">确认并保存</button>'
    + '      </div>'
    + '    </div>'
    + '  </div>'
    + '</div>';
  document.body.appendChild(drawer);

  var dBody = $('#pd-d-body');
  var dReasons = $('#pd-d-reasons');

  function openDrawerShell() {
    drawer.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeDrawer() {
    drawer.hidden = true;
    $('#pd-derive').hidden = true;
    document.body.style.overflow = '';
    current = null;
    currentDiff = null;
  }

  /* ---------------- 提示条 ---------------- */

  var toastEl = document.createElement('div');
  toastEl.className = 'pd-scope pd-toast';
  toastEl.id = 'pd-toast';
  toastEl.hidden = true;
  document.body.appendChild(toastEl);

  var toastTimer = null;

  function hideToast() {
    clearTimeout(toastTimer);
    toastEl.hidden = true;
    toastEl.innerHTML = '';
  }

  /**
   * @param {{title:string, body?:string, actions?:Array<{label:string, primary?:boolean, fn:Function}>, auto?:number}} o
   */
  function toast(o) {
    hideToast();
    var acts = (o.actions || []).map(function (a, i) {
      return '<button type="button" class="pd-btn' + (a.primary ? ' pd-btn-primary' : '') + '" data-i="' + i + '">' + esc(a.label) + '</button>';
    }).join('');
    toastEl.innerHTML = ''
      + '<div class="pd-toast-title">' + esc(o.title) + '</div>'
      + (o.body ? '<div class="pd-toast-body">' + esc(o.body) + '</div>' : '')
      + (acts ? '<div class="pd-toast-actions">' + acts + '</div>' : '');
    toastEl.hidden = false;
    var btns = toastEl.querySelectorAll('button[data-i]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener('click', function () {
        var fn = (o.actions || [])[Number(this.getAttribute('data-i'))];
        hideToast();
        if (fn && fn.fn) fn.fn();
      });
    }
    if (o.auto) toastTimer = setTimeout(hideToast, o.auto);
  }

  /* ---------------- 检查 ---------------- */

  function isSilencedInSession(sig, candId) {
    try {
      return sessionStorage.getItem('pd-fp:' + sig + ':' + candId) === '1';
    } catch (e) { return false; }
  }

  function silenceInSession(sig, candId) {
    try { sessionStorage.setItem('pd-fp:' + sig + ':' + candId, '1'); } catch (e) { /* 隐私模式忽略 */ }
  }

  /* AI 语义复核（第 5 步轻量版）：指纹档位 none 且题面较短时，服务端异步跑 AI 判定，
     这里轮询同一接口，直到 ai.status 变成 done 后重渲染面板 */
  var aiPollTimer = null;
  function startAiPoll() {
    if (aiPollTimer) return;
    var tries = 0;
    aiPollTimer = setTimeout(function tick() {
      tries++;
      if (tries > 30 || !document.getElementById('pd-bar')) { aiPollTimer = null; return; }
      api('check', collect()).then(function (r) {
        if (r.ai && r.ai.status === 'done') {
          aiPollTimer = null;
          cache = { key: JSON.stringify(collect()), at: Date.now(), data: r };
          renderResult(r);
        } else if (r.ai && r.ai.status === 'pending') {
          aiPollTimer = setTimeout(tick, 4000);
        } else {
          aiPollTimer = null;
        }
      }).catch(function () { aiPollTimer = setTimeout(tick, 6000); });
    }, 4000);
  }

  function runCheck() {
    var draft = collect();
    var key = JSON.stringify(draft);
    if (cache && cache.key === key && Date.now() - cache.at < CACHE_TTL) {
      return Promise.resolve(cache.data);
    }
    if (inFlight) return inFlight;

    setBar('checking', '正在比对题库…', '');
    inFlight = withTimeout(api('check', draft), CHECK_TIMEOUT).then(function (r) {
      inFlight = null;
      if (!r) {
        setBar('error', '判重检查超时', '不影响保存，可稍后重试');
        return null;
      }
      cache = { key: key, at: Date.now(), data: r };      renderResult(r);
      return r;
    }).catch(function (e) {
      inFlight = null;
      setBar('error', '判重检查失败', '不影响保存：' + (e && e.message ? e.message : '网络异常'));
      return null;
    });
    return inFlight;
  }

  function shownItems(r) {
    var sig = (r && r.sig) || '';
    return ((r && r.items) || []).filter(function (it) {
      return RANK[it.level] >= RANK.adapt && !isSilencedInSession(sig, it.id);
    });
  }

  function renderResult(r) {
    var items = shownItems(r);
    panel.innerHTML = '';

    if (r.reason === 'too-short') {
      setBar('clean', '题面太短，暂不判重', '少于 ' + MIN_LEN + ' 字时相似度没有参考价值');
      panel.hidden = true;
      return;
    }
    if (r.ai && r.ai.status === 'pending') {
      setBar('checking', '指纹未发现相似，AI 语义复核中…', '短题面改写由 AI 判断任务是否相同，约需十几秒');
      panel.hidden = true;
      startAiPoll();
      return;
    }
    if (!items.length) {
      setBar('clean', '未发现相似题目', '已比对 ' + (r.candidates || 0) + ' 个候选' + (r.silenced ? '，跳过 ' + r.silenced + ' 道已确认的' : ''));
      panel.hidden = true;
      return;
    }

    var top = items[0];
    var lv = top.level;
    var strong = RANK[lv] >= RANK.high;
    var n = items.filter(function (it) { return RANK[it.level] >= RANK.suspect; }).length || items.length;
    setBar(strong ? (lv === 'certain' ? 'certain' : 'found') : 'found',
      (lv === 'certain' ? '发现确定重复' : (lv === 'high' ? '发现高度疑似重复' : '发现 ' + n + ' 道相似题目')),
      '#' + top.id + ' ' + (top.cand && top.cand.title ? top.cand.title : '')
      + ((top.evidence && top.evidence.length) ? ' · ' + top.evidence.slice(0, 2).map(function (e) { return e.label; }).join(' · ') : ''));

    panel.hidden = false;
    var html = items.slice(0, 6).map(function (it) {
      var ev = it.evidence.filter(function (e) { return e.strength > 0; }).slice(0, 2)
        .map(function (e) { return e.label; }).join(' · ');
      var t = it.cand && it.cand.title ? it.cand.title : '（无标题）';
      return ''
        + '<div class="pd-item" data-id="' + it.id + '">'
        + '  <span class="pd-badge" data-level="' + it.level + '">' + esc(it.label) + '</span>'
        + '  <div class="pd-item-main">'
        + '    <div class="pd-item-title"><a href="/problem/' + it.id + '" target="_blank" rel="noopener">#' + it.id + '</a> ' + esc(t) + '</div>'
        + '    <div class="pd-item-ev">' + esc(ev) + (it.copies > 1 ? ' · 题库里另有 ' + (it.copies - 1) + ' 份同内容副本' : '') + '</div>'
        + '  </div>'
        + '  <button type="button" class="pd-btn" data-open="' + it.id + '">查看对比</button>'
        + '</div>';
    }).join('');
    panel.innerHTML = html;

    var opens = panel.querySelectorAll('[data-open]');
    for (var i = 0; i < opens.length; i++) {
      opens[i].addEventListener('click', function () {
        var id = Number(this.getAttribute('data-open'));
        var it = items.filter(function (x) { return Number(x.id) === id; })[0];
        if (it) openDrawer(it);
      });
    }
  }

  /* ---------------- 抽屉渲染 ---------------- */

  function blockCls(sim) {
    if (!sim) return 'pd-p pd-p-diff';
    if (sim >= 70) return 'pd-p pd-p-hit';
    return 'pd-p pd-p-part';
  }

  function cellHtml(blocks, side) {
    if (!blocks || !blocks.length) {
      return '<div class="pd-cell pd-void" data-side="' + side + '">（空）</div>';
    }
    return '<div class="pd-cell" data-side="' + side + '">'
      + blocks.map(function (b) {
        return '<p class="' + blockCls(b.sim) + '">'
          + (b.sim ? '<span class="pd-tag">' + b.sim + '%</span>' : '')
          + esc(b.text) + '</p>';
      }).join('')
      + '</div>';
  }

  /* 并排渲染：左右各自把句子标出来，命中绿、部分相似黄、没对上橙。
     不做行级对齐——两边句子数常常不等，强行配对会让整段错位（见 diff.js 注释）。 */
  function renderField(field) {
    return '<div class="pd-section">' + esc(field.label)
      + '<span class="pd-sec-note">你的 ' + field.hitLeft + '/' + field.totalLeft
      + ' 句命中 · 候选 ' + field.hitRight + '/' + field.totalRight + ' 句命中</span></div>'
      + '<div class="pd-row pd-row-top">'
      + cellHtml(field.left, '你的题目')
      + cellHtml(field.right, '候选题目')
      + '</div>';
  }

  function renderSamples(d) {
    if (!d.samples || !d.samples.length) return '';
    var html = '<div class="pd-sample-head">样例对比'
      + '<span class="' + (d.sameGroups === d.totalGroups ? 'pd-same' : 'pd-notsame') + '">'
      + d.sameGroups + '/' + d.totalGroups + ' 组完全一致</span></div>';

    html += d.samples.map(function (s) {
      var tag = s.same ? '相同' : (s.sameInput ? '输入相同、输出不同' : '不同');
      var cls = s.same ? 'pd-hit' : 'pd-diff';
      var left = s.left
        ? '<pre>' + esc(s.left.input || '（空）') + '</pre><pre>' + esc(s.left.output || '（空）') + '</pre>'
        : '<pre>（无此组）</pre>';
      var right = s.right
        ? '<pre>' + esc(s.right.input || '（空）') + '</pre><pre>' + esc(s.right.output || '（空）') + '</pre>'
        : '<pre>（无此组）</pre>';
      return '<div class="pd-row">'
        + '<div class="pd-cell ' + cls + '" data-side="样例 ' + s.index + '（你的）">'
        + '<span class="pd-tag">' + esc(tag) + '</span>' + left + '</div>'
        + '<div class="pd-cell ' + cls + '" data-side="样例 ' + s.index + '（候选）">'
        + '<span class="pd-tag">' + esc(tag) + '</span>' + right + '</div>'
        + '</div>';
    }).join('');

    return html;
  }

  function renderReasons(d, item) {
    var ev = (d.evidence && d.evidence.length) ? d.evidence : (item.evidence || []);
    var rows = ev.map(function (e) {
      return '<div class="pd-ev" data-neg="' + (e.strength > 0 ? 0 : 1) + '">'
        + '<span class="pd-ev-dot"></span>'
        + '<span><span class="pd-ev-label">' + esc(e.label) + '</span> '
        + '<span class="pd-ev-detail">' + esc(e.detail || '') + '</span></span></div>';
    }).join('');
    var supp = (item.suppressed && item.suppressed.length)
      ? '<div class="pd-suppressed">判定说明：' + esc(item.suppressed.join('；')) + '</div>' : '';
    return '<div class="pd-reasons">'
      + '<div class="pd-reasons-title">相似原因（' + ev.length + ' 条证据）</div>'
      + (rows || '<div class="pd-ev">（无明确证据，仅靠综合相似度）</div>')
      + supp + '</div>';
  }

  function openDrawer(item) {
    current = item;
    openDrawerShell();
    $('#pd-d-level').textContent = item.label;
    $('#pd-d-level').setAttribute('data-level', item.level);
    $('#pd-head-top').setAttribute('data-level', item.level);
    $('#pd-d-title').textContent = item.level === 'certain' ? '确定重复 · 保存前请确认'
      : (item.level === 'high' ? '高度疑似重复 · 保存前请确认' : '相似题目');
    var conf = Math.round((item.conf || 0) * 100);
    $('#pd-d-confbar').style.width = conf + '%';
    $('#pd-d-conftxt').textContent = '置信度 ' + conf + ' · 综合分 ' + Math.round((item.score || 0) * 100);
    $('#pd-d-left').textContent = (collect().title || '（未填标题）');
    $('#pd-d-right').textContent = '#' + item.id + ' ' + (item.cand && item.cand.title ? item.cand.title : '');
    var meta = [];
    if (item.cand && item.cand.username) meta.push(item.cand.username);
    if (item.cand && item.cand.createTime) meta.push(String(item.cand.createTime).slice(0, 10));
    if (item.cand && item.cand.submitNum) meta.push(item.cand.submitNum + ' 次提交 / ' + item.cand.acNum + ' 通过');
    if (item.copies > 1) meta.push('另有 ' + (item.copies - 1) + ' 份副本');
    $('#pd-d-rightmeta').textContent = meta.join(' · ') || '本站题目';

    /* 默认动作：确定/高度默认「先不保存」，其余默认「继续」 */
    var skipFirst = RANK[item.level] >= RANK.high;
    $('#pd-act-skip').className = 'pd-btn' + (skipFirst ? ' pd-btn-danger' : '');
    $('#pd-act-import').className = 'pd-btn' + (skipFirst ? '' : ' pd-btn-primary');
    $('#pd-act-skip').textContent = skipFirst ? '跳过，先不保存（建议）' : '跳过，先不保存';
    $('#pd-act-import').textContent = isNew ? '继续导入' : '确认保存';

    dBody.innerHTML = '<div class="pd-row"><div class="pd-cell pd-void">正在生成对比…</div>'
      + '<div class="pd-cell pd-void"></div></div>';
    dReasons.innerHTML = '';

    api('diff', Object.assign(collect(), { candId: item.id })).then(function (d) {
      if (!current || Number(current.id) !== Number(item.id)) return;
      currentDiff = d;
      var html = '';
      (d.fields || []).forEach(function (f) { html += renderField(f); });
      html += renderSamples(d);
      if (!html) html = '<div class="pd-row"><div class="pd-cell pd-void">两侧题面都为空，无法对比。</div><div class="pd-cell pd-void"></div></div>';
      dBody.innerHTML = html;
      dReasons.innerHTML = renderReasons(d, item);
      dBody.scrollTop = 0;
    }).catch(function (e) {
      dBody.innerHTML = '<div class="pd-row"><div class="pd-cell pd-void">对比加载失败：' + esc(e.message) + '</div>'
        + '<div class="pd-cell pd-void"></div></div>';
    });
  }

  /* ---------------- 裁决 ---------------- */

  function postDecision(action, reason) {
    if (!current) return Promise.resolve();
    var sig = (cache && cache.data && cache.data.sig) || '';
    return api('decision', {
      candId: current.id,
      action: action,
      reason: reason || '',
      sig: sig,
      level: current.level,
      score: current.score,
      entry: 'single'
    }).catch(function () { /* 留痕失败绝不拦保存 */ });
  }

  function saveDraft() {
    try {
      localStorage.setItem('pd-draft:' + problemId, JSON.stringify({ at: Date.now(), fields: collect() }));
    } catch (e) { /* 忽略容量/隐私模式 */ }
  }

  function clearDraft() {
    try { localStorage.removeItem('pd-draft:' + problemId); } catch (e) { /* ignore */ }
  }

  /** 状态条右侧的「恢复上次内容」入口 */
  function showRestore(at) {
    var r = $('#pd-restore');
    if (!r) return;
    r.hidden = false;
    r.textContent = '恢复 ' + new Date(at || Date.now()).toLocaleTimeString() + ' 未保存的内容';
    r.onclick = function () {
      try {
        var d = JSON.parse(localStorage.getItem('pd-draft:' + problemId) || 'null');
        if (!d || !d.fields) return;
        Object.keys(SRC).forEach(function (key) {
          if (el[key] && d.fields[key] != null) el[key].value = d.fields[key];
        });
        r.hidden = true;
        cache = null;
        setBar('idle', '已恢复未保存的内容', '正在重新检查…');
        runCheck();
      } catch (e) { /* ignore */ }
    };
  }

  function release() {
    hideToast();
    closeDrawer();
    pass = true;
    clearDraft();
    if (typeof form.requestSubmit === 'function') form.requestSubmit();
    else form.submit();
  }

  function doAction(action, reason) {
    if (action === 'false_positive' && current) {
      silenceInSession((cache && cache.data && cache.data.sig) || '', current.id);
    }
    postDecision(action, reason).then(function () {
      if (action === 'skip') {
        saveDraft();
        showRestore(Date.now());
        closeDrawer();
        setBar('skipped', '已跳过保存', '内容仍保留在编辑区；' + (isNew ? '' : '题目保持原样。'));
        toast({
          title: '已跳过，内容没有丢失',
          body: '题目没有被保存。你可以继续修改，或点右上角「恢复上次未保存的内容」。',
          auto: 8000
        });
      } else {
        if (action === 'false_positive') {
          toast({ title: '已记为误报', body: '这道题不会再对你提示，同时会进入误报回流样本。', auto: 4000 });
        }
        release();
      }
    });
  }

  /* ---------------- 事件 ---------------- */

  $('#pd-check-now').addEventListener('click', function () {
    cache = null;
    runCheck();
  });

  $('#pd-mask').addEventListener('click', closeDrawer);
  $('#pd-d-close').addEventListener('click', closeDrawer);

  drawer.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('button[data-act]') : null;
    if (!btn) return;
    var act = btn.getAttribute('data-act');
    if (act === 'derive') {
      $('#pd-derive').hidden = false;
      return;
    }
    doAction(act);
  });

  $('#pd-derive-cancel').addEventListener('click', function () { $('#pd-derive').hidden = true; });
  $('#pd-derive-ok').addEventListener('click', function () {
    var picked = drawer.querySelector('input[name="pd-rel"]:checked');
    var rel = picked ? picked.value : 'weaker';
    var labels = { weaker: '弱化版', stronger: '加强版', reskin: '同题换皮' };
    doAction('derive', '关系：' + (labels[rel] || rel));
  });

  document.addEventListener('keydown', function (e) {
    if (drawer.hidden) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!$('#pd-derive').hidden) { $('#pd-derive').hidden = true; return; }
      closeDrawer();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      doAction('import');
    }
  });

  /* 输入 → 防抖自动检查 */
  form.addEventListener('input', function (e) {
    var t = e.target;
    if (!t || !t.id) return;
    var hit = Object.keys(SRC).some(function (key) { return SRC[key] === t.id; });
    if (!hit) return;
    if (autoTimer) clearTimeout(autoTimer);
    autoTimer = setTimeout(function () {
      var d = collect();
      var len = String(d.description || '').replace(/\s/g, '').length;
      if (len < AUTO_LEN) { setBar('idle', '尚未检查是否与题库重复', '题面写到 ' + AUTO_LEN + ' 字后自动检查'); return; }
      runCheck();
    }, DEBOUNCE);
  });

  /* 提交拦截：判重失败一律放行 */
  form.addEventListener('submit', function (e) {
    if (pass) return;
    if (busy) { e.preventDefault(); return; }

    var draft = collect();
    var len = String(draft.description || '').replace(/\s/g, '').length;
    if (len < MIN_LEN) { pass = true; return; }

    e.preventDefault();
    busy = true;
    var submitBtn = document.getElementById('submit_button');
    if (submitBtn) submitBtn.classList.add('loading');
    runCheck().then(function (r) {
      busy = false;
      if (submitBtn) submitBtn.classList.remove('loading');
      if (!r) { release(); return; }        /* 超时/失败/断网：直接放行 */
      var items = shownItems(r);
      if (!items.length) { release(); return; }

      var top = items[0];
      if (RANK[top.level] >= RANK.high) {
        openDrawer(top);
        return;
      }
      /* 疑似 / 改编：不遮罩，只提示一次，用户一键放行 */
      toast({
        title: '发现 ' + items.length + ' 道相似题目（' + top.label + '）',
        body: '#' + top.id + ' ' + (top.cand && top.cand.title ? top.cand.title : '') + '：'
          + (top.evidence[0] ? top.evidence[0].label : '题面相似'),
        actions: [
          { label: '看看对比', fn: function () { openDrawer(top); } },
          { label: '直接保存', primary: true, fn: release }
        ],
        auto: 12000
      });
    });
  }, true);

  /* 草稿恢复：刷新页面后如果 24 小时内跳过过，给一个入口（不自动覆盖当前内容） */
  (function checkDraft() {
    try {
      var raw = localStorage.getItem('pd-draft:' + problemId);
      if (!raw) return;
      var d = JSON.parse(raw);
      if (!d || !d.fields || Date.now() - (d.at || 0) > 24 * 3600 * 1000) return;
      showRestore(d.at);
    } catch (e) { /* ignore */ }
  })();

  /* 打开页面先给一个温和的初始态：有标题/题面就自动查一次 */
  (function initial() {
    var d = collect();
    var len = String(d.description || '').replace(/\s/g, '').length;
    if (len >= AUTO_LEN) {
      setTimeout(runCheck, 600);
    } else {
      setBar('idle', '尚未检查是否与题库重复', '题面写到 ' + AUTO_LEN + ' 字后自动检查');
    }
  })();
})();
