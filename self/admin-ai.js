/* ==========================================================================
   后台 AI 操作面板 · admin-ai.js
   只与本模块的四个接口交互；所有写操作都由服务端二次校验并留痕。
   ========================================================================== */
(function () {
  'use strict';

  function boot() {
  var root = document.getElementById('admAi');
  if (!root) return;

  // 面板位于后台栅格内，祖先的堆叠上下文会把 z-index 困住（被站点顶栏盖住）；
  // 挂到 body 下后才能真正浮在顶栏与管理页之上。
  if (root.parentNode && root.parentNode !== document.body) document.body.appendChild(root);

  var $ = function (id) { return document.getElementById(id); };
  var openBtn = $('admAiOpen');
  var textEl = $('admAiText');
  var planBtn = $('admAiPlanBtn');
  var backBtn = $('admAiBack');
  var execBtn = $('admAiExecBtn');
  var againBtn = $('admAiAgain');
  var undoBtn = $('admAiUndoBtn');
  var stepAsk = $('admAiAsk');
  var stepPlan = $('admAiPlan');
  var stepDone = $('admAiDone');
  var itemsEl = $('admAiItems');
  var replyEl = $('admAiReply');
  var resultsEl = $('admAiResults');
  var examplesEl = $('admAiExamples');
  var modelEl = $('admAiModel');

  var state = { planId: null, token: null, items: [], undoToken: null, busy: false, loaded: false };
  var lastFocus = null;

  var SAMPLES = [
    '把题目 1001 的标题改成「A+B Problem」，难度设为入门',
    '给班级「示例班」加作业：题目 1001、1002，今天 0 点开始',
    '往训练「示例训练」的「第一课」开头加题 1003',
    '用 AI 给 1001 评难度并写入'
  ];

  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // 实心字形（星火）不能描边，需要单独标记；其余图标都是线条网格
  var SOLID_ICONS = { 'i-spark': 1 };

  function icon(id, cls) {
    var solid = SOLID_ICONS[id] ? ' ic-solid' : '';
    return '<svg class="ic' + solid + ' ' + (cls || '') + '"><use href="#' + id + '"/></svg>';
  }

  function post(url, data) {
    return fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify(data || {})
    }).then(function (r) {
      return r.json().catch(function () {
        return { ok: false, error: '服务器返回异常（HTTP ' + r.status + '）' };
      });
    });
  }

  function showStep(name) {
    stepAsk.hidden = name !== 'ask';
    stepPlan.hidden = name !== 'plan';
    stepDone.hidden = name !== 'done';
  }

  function setBusy(busy, label) {
    state.busy = busy;
    planBtn.disabled = busy;
    execBtn.disabled = busy;
    undoBtn.disabled = busy;
    againBtn.disabled = busy;
    if (label) planBtn.textContent = label;
    else planBtn.textContent = '解析需求';
  }

  /* ── 打开 / 关闭 ───────────────────────────────────────────────────── */
  function open() {
    lastFocus = document.activeElement;
    root.hidden = false;
    // 下一帧加 class，保证过渡动画生效
    requestAnimationFrame(function () { root.classList.add('open'); });
    document.documentElement.classList.add('adm-ai-open');
    if (!state.loaded) loadStatus();
    setTimeout(function () { if (textEl) textEl.focus(); }, 60);
  }

  function close() {
    root.classList.remove('open');
    document.documentElement.classList.remove('adm-ai-open');
    setTimeout(function () { root.hidden = true; }, 200);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function isOpen() { return !root.hidden; }

  /* ── 状态与示例 ───────────────────────────────────────────────────── */
  function loadStatus() {
    fetch('/admin/ai/status', { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        state.loaded = true;
        if (!d || !d.ok) {
          modelEl.textContent = '不可用';
          return;
        }
        modelEl.textContent = d.enabled ? d.model : '未配置密钥';
        if (Array.isArray(d.samples) && d.samples.length) renderExamples(d.samples);
        else renderExamples(SAMPLES);
        if (!d.enabled) {
          replyEl.textContent = '站点还没有配置 AI 密钥：请在 config.json 里设置 API_KEY（或 ai_ops.api_key）。';
        }
      })
      .catch(function () { modelEl.textContent = '连接失败'; renderExamples(SAMPLES); });
  }

  function renderExamples(list) {
    examplesEl.innerHTML = '';
    list.slice(0, 4).forEach(function (s) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'adm-ai-ex';
      b.textContent = s;
      b.addEventListener('click', function () {
        textEl.value = s;
        textEl.focus();
      });
      examplesEl.appendChild(b);
    });
  }

  /* ── 解析 ─────────────────────────────────────────────────────────── */
  function doPlan() {
    if (state.busy) return;
    var text = String(textEl.value || '').trim();
    if (!text) { textEl.focus(); return; }

    setBusy(true, '解析中…');
    replyEl.textContent = '';
    itemsEl.innerHTML = '';
    showStep('plan');

    post('/admin/ai/plan', { text: text }).then(function (d) {
      setBusy(false);
      if (!d || !d.ok) {
        showStep('ask');
        replyEl.textContent = '';
        flashError((d && d.error) || '解析失败');
        return;
      }
      if (d.empty) {
        showStep('ask');
        flashError(d.reply || '没有识别到可执行的操作。');
        return;
      }
      state.planId = d.planId;
      state.token = d.token;
      state.items = d.items || [];
      renderPlan(d.reply, state.items);
    }).catch(function (e) {
      setBusy(false);
      showStep('ask');
      flashError('请求失败：' + (e && e.message ? e.message : e));
    });
  }

  function flashError(msg) {
    var el = document.createElement('div');
    el.className = 'adm-ai-warn';
    el.textContent = msg;
    var old = document.querySelector('.adm-ai-flash');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    el.classList.add('adm-ai-flash');
    stepAsk.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 6000);
  }

  function renderPlan(reply, items) {
    showStep('plan');
    replyEl.textContent = reply || '';
    itemsEl.innerHTML = '';

    items.forEach(function (it) {
      var card = document.createElement('div');
      card.className = 'adm-ai-card' + (it.ok ? '' : ' bad');

      var head = document.createElement('div');
      head.className = 'adm-ai-card-head';
      head.innerHTML = icon(it.ok ? 'i-spark' : 'i-alert') + '<span>' + esc(it.label || it.type) + '</span>' +
        (it.danger ? '<span class="adm-ai-tag">高危</span>' : '');
      card.appendChild(head);

      var body = document.createElement('div');
      body.className = 'adm-ai-card-body';

      if (!it.ok) {
        body.innerHTML = '<div class="adm-ai-err">' + esc(it.error || '无法生成预览') + '</div>' +
          candidatesHtml(it.candidates) + notesHtml(it.notes);
        card.appendChild(body);
        itemsEl.appendChild(card);
        return;
      }

      var p = it.preview || {};
      var html = '';
      if (p.title) html += '<div class="adm-ai-title-line">' + esc(p.title) + '</div>';
      if (Array.isArray(p.fields) && p.fields.length) html += diffHtml(p.fields);
      if (p.table && p.table.rows && p.table.rows.length) html += tableHtml(p.table);
      html += notesHtml(p.notes);
      if (Array.isArray(it.warnings) && it.warnings.length) {
        html += '<div class="adm-ai-warn">' + it.warnings.map(esc).join('<br>') + '</div>';
      }
      body.innerHTML = html;
      card.appendChild(body);
      itemsEl.appendChild(card);
    });

    var okCount = items.filter(function (x) { return x.ok; }).length;
    var hasDanger = items.some(function (x) { return x.ok && x.danger; });
    execBtn.disabled = okCount === 0;
    execBtn.textContent = okCount ? ('确认执行（' + okCount + ' 项' + (hasDanger ? '，含高危' : '') + '）') : '没有可执行项';
    execBtn.classList.toggle('danger', hasDanger);
  }

  function diffHtml(fields) {
    var rows = fields.map(function (f) {
      var from = String(f.before || '');
      var to = String(f.after || '');
      var body;
      if (from && to && from !== to) {
        body = '<span class="from">' + esc(from) + '</span><span class="arrow">→</span><span class="to">' + esc(to) + '</span>';
      } else if (to) {
        body = '<span class="to">' + esc(to) + '</span>';
      } else {
        body = '<span class="from">' + esc(from) + '</span>';
      }
      return '<tr><th>' + esc(f.label) + '</th><td>' + body + '</td></tr>';
    }).join('');
    return '<table class="adm-ai-diff">' + rows + '</table>';
  }

  function tableHtml(table) {
    var head = '<tr>' + (table.head || []).map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr>';
    var rows = (table.rows || []).map(function (r) {
      return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>';
    }).join('');
    return '<table class="adm-ai-table">' + head + rows + '</table>';
  }

  function notesHtml(notes) {
    if (!notes || !notes.length) return '';
    return '<ul class="adm-ai-note">' + notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>';
  }

  function candidatesHtml(list) {
    if (!list || !list.length) return '';
    return '<div class="adm-ai-cands">候选：' + list.map(function (c) {
      return '<code>#' + esc(c.id) + ' ' + esc(c.title) + '</code>';
    }).join('') + '</div>';
  }

  /* ── 执行 ─────────────────────────────────────────────────────────── */
  function doExecute() {
    if (state.busy) return;
    var okItems = state.items.filter(function (x) { return x.ok; });
    if (!okItems.length) return;

    var danger = okItems.some(function (x) { return x.danger; });
    var lines = ['即将执行 ' + okItems.length + ' 项操作：'];
    okItems.forEach(function (x, i) {
      var t = (x.preview && x.preview.title) || x.label;
      lines.push('  ' + (i + 1) + '. ' + t);
    });
    if (danger) lines.push('', '⚠ 其中包含高危操作（可能改动题目编号或大量数据），请再次确认。');
    lines.push('', '确认执行？');

    var skip = window.__admAiSkipConfirm === true;
    if (!skip && !window.confirm(lines.join('\n'))) return;

    setBusy(true);
    execBtn.textContent = '执行中…';
    post('/admin/ai/execute', {
      planId: state.planId, token: state.token, confirmed: true
    }).then(function (d) {
      setBusy(false);
      if (!d || !d.ok) {
        execBtn.textContent = '确认执行';
        resultsEl.innerHTML = '<div class="adm-ai-warn">' + esc((d && d.error) || '执行失败') + '</div>';
        showStep('done');
        return;
      }
      state.undoToken = d.undoToken || null;
      renderResults(d.results || [], '执行完成');
      showStep('done');
    }).catch(function (e) {
      setBusy(false);
      execBtn.textContent = '确认执行';
      resultsEl.innerHTML = '<div class="adm-ai-warn">请求失败：' + esc(e && e.message ? e.message : e) + '</div>';
      showStep('done');
    });
  }

  function renderResults(results, title) {
    resultsEl.innerHTML = '';
    var ok = 0;
    results.forEach(function (r) {
      if (r.ok) ok++;
      var el = document.createElement('div');
      el.className = 'adm-ai-res ' + (r.ok ? 'ok' : 'bad');
      var sub = '';
      if (Array.isArray(r.warnings) && r.warnings.length) sub = '<span class="sub">' + r.warnings.map(esc).join('<br>') + '</span>';
      el.innerHTML = icon(r.ok ? 'i-check' : 'i-close') +
        '<span class="msg">' + esc(r.ok ? (r.message || '已完成') : (r.error || '失败')) + sub + '</span>';
      resultsEl.appendChild(el);
    });
    if (!results.length) resultsEl.innerHTML = '<div class="adm-ai-warn">没有返回结果。</div>';
    undoBtn.hidden = !state.undoToken;
    undoBtn.textContent = '撤销本次';
    var head = document.createElement('div');
    head.className = 'adm-ai-reply';
    head.textContent = (title || '执行完成') + '：成功 ' + ok + ' 项，失败 ' + (results.length - ok) + ' 项。';
    resultsEl.insertBefore(head, resultsEl.firstChild);
  }

  /* ── 撤销 ─────────────────────────────────────────────────────────── */
  function doUndo() {
    if (state.busy || !state.undoToken) return;
    if (window.__admAiSkipConfirm !== true && !window.confirm('撤销刚才这一批操作？只对支持撤销的项生效。')) return;
    setBusy(true);
    undoBtn.textContent = '撤销中…';
    post('/admin/ai/undo', { undoToken: state.undoToken }).then(function (d) {
      setBusy(false);
      undoBtn.textContent = '撤销本次';
      if (!d || !d.ok) {
        resultsEl.insertAdjacentHTML('afterbegin', '<div class="adm-ai-warn">' + esc((d && d.error) || '撤销失败') + '</div>');
        return;
      }
      state.undoToken = null;
      undoBtn.hidden = true;
      renderResults(d.results || [], '撤销结果');
    }).catch(function (e) {
      setBusy(false);
      undoBtn.textContent = '撤销本次';
      resultsEl.insertAdjacentHTML('afterbegin', '<div class="adm-ai-warn">请求失败：' + esc(e && e.message ? e.message : e) + '</div>');
    });
  }

  /* ── 事件 ─────────────────────────────────────────────────────────── */
  if (openBtn) openBtn.addEventListener('click', open);
  root.addEventListener('click', function (e) {
    if (e.target && e.target.closest && e.target.closest('[data-ai-close]')) close();
  });
  planBtn.addEventListener('click', doPlan);
  execBtn.addEventListener('click', doExecute);
  undoBtn.addEventListener('click', doUndo);
  backBtn.addEventListener('click', function () {
    showStep('ask');
    textEl.focus();
  });
  againBtn.addEventListener('click', function () {
    state.planId = null;
    state.token = null;
    state.items = [];
    state.undoToken = null;
    textEl.value = '';
    showStep('ask');
    textEl.focus();
  });

  textEl.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      doPlan();
    }
  });

  document.addEventListener('keydown', function (e) {
    var mod = e.ctrlKey || e.metaKey;
    if (mod && (e.key === 'j' || e.key === 'J')) {
      e.preventDefault();
      if (isOpen()) close(); else open();
      return;
    }
    if (e.key === 'Escape' && isOpen()) close();
  });

  renderExamples(SAMPLES);
  }

  // 脚本位于内容列开头，面板 DOM 在其后，必须等解析完成再初始化
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
