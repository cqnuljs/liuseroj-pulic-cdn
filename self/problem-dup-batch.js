/**
 * 批量导入预检的复核表交互。
 *
 * 三件事：改处理方式（逐条 / 批量）、预检与导入的进度轮询、对比抽屉。
 * 表格本身是服务端渲染的 —— 这里只做增量更新，避免「刷新一次跳一下」。
 *
 * 依赖的后端（modules/problem_dup_batch.js）：
 *   GET  /status  /job  /diff/:idx/:cand   /csv
 *   POST /action /bulk  /apply  /undo  /cancel  /resume
 */
(function () {
  'use strict';

  var P = window.PDB;
  if (!P || !P.base) return;

  var RANK = { none: 0, adapt: 1, suspect: 2, high: 3, certain: 4 };
  var items = P.items || [];
  var byIdx = {};
  items.forEach(function (it) { byIdx[it.idx] = it; });

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function api(path, body, method) {
    return fetch(P.base + path, {
      method: method || 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: (method === 'GET' || !body) ? undefined : JSON.stringify(body),
      credentials: 'same-origin'
    }).then(function (res) {
      if (!res.ok) throw new Error('服务返回 ' + res.status);
      return res.json();
    }).then(function (d) {
      if (!d || !d.ok) throw new Error((d && d.error) || '请求失败');
      return d;
    });
  }

  /* ---------------- 提示条 ---------------- */

  var toastEl = $('#pdb-toast');
  var toastTimer = null;
  /* 同上：提示条也是 fixed，必须离开页面容器 */
  if (toastEl && toastEl.parentNode !== document.body) document.body.appendChild(toastEl);

  function toast(title, body, actions, auto) {
    if (!toastEl) return;
    $('#pdb-toast-title').textContent = title || '';
    $('#pdb-toast-body').textContent = body || '';
    var box = $('#pdb-toast-actions');
    box.innerHTML = '';
    (actions || []).forEach(function (a) {
      var b = document.createElement('button');
      b.className = 'pd-btn' + (a.primary ? ' pd-btn-primary' : '');
      b.textContent = a.label;
      b.onclick = function () { hideToast(); if (a.fn) a.fn(); };
      box.appendChild(b);
    });
    toastEl.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    if (auto !== 0) toastTimer = setTimeout(hideToast, auto || 6000);
  }

  function hideToast() {
    if (toastEl) toastEl.hidden = true;
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
  }

  /* 上一页留下的结果（撤销/导入后要刷新，刷新会丢掉 toast，用 sessionStorage 带一句） */
  (function carryMessage() {
    var raw = null;
    try { raw = sessionStorage.getItem('pdb-flash'); sessionStorage.removeItem('pdb-flash'); } catch (e) {}
    if (!raw) return;
    try {
      var d = JSON.parse(raw);
      toast(d.title, d.body, [], 10000);
    } catch (e) { /* ignore */ }
  })();

  function flash(title, body) {
    try { sessionStorage.setItem('pdb-flash', JSON.stringify({ title: title, body: body })); } catch (e) {}
  }

  /* ---------------- 预检进度 ---------------- */

  var progress = $('#pdb-progress');
  var fill = $('#pdb-progress-fill');
  var ptext = $('#pdb-progress-txt');

  function pollStatus() {
    fetch(P.base + '/status', { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d || !d.ok) return;
        if (fill && d.total) fill.style.width = Math.round(d.checked / d.total * 100) + '%';
        if (ptext) {
          ptext.textContent = d.state === 'checking'
            ? '正在比对题库… 已看 ' + d.checked + '/' + d.total + ' 题'
            : '预检已暂停';
        }
        if (d.state === 'checking') {
          setTimeout(pollStatus, 1400);
        } else {
          location.reload();
        }
      })
      .catch(function () { setTimeout(pollStatus, 3000); });
  }

  if (P.state === 'checking') pollStatus();

  var cancelBtn = $('#pdb-cancel');
  if (cancelBtn) {
    cancelBtn.addEventListener('click', function () {
      cancelBtn.disabled = true;
      api('/cancel', {}).then(function () { location.reload(); })
        .catch(function (e) { cancelBtn.disabled = false; toast('停止失败', e.message); });
    });
  }

  var resumeBtn = $('#pdb-resume');
  if (resumeBtn) {
    resumeBtn.addEventListener('click', function () {
      resumeBtn.disabled = true;
      api('/resume', {}).then(function () {
        if (progress) progress.hidden = false;
        pollStatus();
      }).catch(function (e) { resumeBtn.disabled = false; toast('启动失败', e.message); });
    });
  }

  /* ---------------- 处理方式 ---------------- */

  function recount() {
    var imp = 0, skip = 0;
    $$('.pdb-sel').forEach(function (sel) {
      if (sel.value === 'skip') skip++; else imp++;
    });
    var a = $('#pdb-will-import');
    var b = $('#pdb-will-skip');
    if (a) a.textContent = imp;
    if (b) b.textContent = skip;
  }

  function setAction(idx, action, silent) {
    var sel = $('.pdb-sel[data-idx="' + idx + '"]');
    if (sel) sel.value = action;
    if (byIdx[idx]) byIdx[idx].action = action;
    recount();
    return api('/action', { idx: idx, action: action }).catch(function (e) {
      if (!silent) toast('保存失败', e.message);
      throw e;
    });
  }

  document.addEventListener('change', function (e) {
    var sel = e.target;
    if (!sel || !sel.classList || !sel.classList.contains('pdb-sel')) return;
    api('/action', { idx: Number(sel.getAttribute('data-idx')), action: sel.value })
      .then(function () { recount(); })
      .catch(function (err) {
        toast('保存失败', err.message + '（页面将刷新以恢复真实值）');
        setTimeout(function () { location.reload(); }, 1200);
      });
  });

  $$('[data-bulk-action]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var action = btn.getAttribute('data-bulk-action');
      var scope = btn.getAttribute('data-bulk-scope') || 'all';
      btn.disabled = true;
      api('/bulk', { scope: scope, action: action }).then(function (d) {
        btn.disabled = false;
        location.reload();
      }).catch(function (e) {
        btn.disabled = false;
        toast('批量设置失败', e.message);
      });
    });
  });

  /* ---------------- 筛选 ---------------- */

  var filter = 'all';
  $$('#pdb-filter .pdb-chip').forEach(function (chip) {
    chip.addEventListener('click', function () {
      $$('#pdb-filter .pdb-chip').forEach(function (c) { c.classList.remove('is-on'); });
      chip.classList.add('is-on');
      filter = chip.getAttribute('data-filter');
      applyFilter();
    });
  });

  function applyFilter() {
    $$('#pdb-table tbody tr').forEach(function (tr) {
      var level = tr.getAttribute('data-level') || '';
      var dup = Number(tr.getAttribute('data-dup')) || 0;
      var show = true;
      if (filter === 'shown') show = RANK[level] >= RANK.suspect;
      else if (filter === 'dup') show = RANK[level] >= RANK.high;
      else if (filter === 'clean') show = level === 'none' && !dup;
      else if (filter === 'batch') show = dup > 0;
      tr.setAttribute('data-hidden', show ? '0' : '1');
    });
  }

  /* ---------------- 导入 ---------------- */

  var applyBtns = [$('#pdb-apply'), $('#pdb-apply-top')].filter(Boolean);

  function pollJob(job) {
    if (!job || job.state !== 'running') {
      location.reload();
      return;
    }
    applyBtns.forEach(function (b) { b.textContent = '正在导入 ' + job.done + '/' + (job.total || '…'); });
    setTimeout(function () {
      fetch(P.base + '/job?job=' + encodeURIComponent(job.id), { credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (d) { pollJob(d && d.job); })
        .catch(function () { setTimeout(function () { pollJob(job); }, 1500); });
    }, 800);
  }

  function doApply() {
    var skip = $$('.pdb-sel').filter(function (s) { return s.value === 'skip'; }).length;
    var total = $$('.pdb-sel').length;
    var msg = '将导入 ' + (total - skip) + ' 题' + (skip ? '、跳过 ' + skip + ' 题' : '') + '。继续？';
    if (!confirm(msg)) return;
    applyBtns.forEach(function (b) { b.disabled = true; b.textContent = '正在提交…'; });
    api('/apply', {}).then(function (d) {
      pollJob(d.job);
    }).catch(function (e) {
      applyBtns.forEach(function (b) { b.disabled = false; b.textContent = '确认导入'; });
      toast('导入失败', e.message);
    });
  }

  applyBtns.forEach(function (b) { b.addEventListener('click', doApply); });

  /* ---------------- 撤销 ---------------- */

  var undoBtn = $('#pdb-undo');
  if (undoBtn) {
    undoBtn.addEventListener('click', function () {
      var n = items.filter(function (it) { return it.createdId; }).length;
      if (!confirm('撤销会删除本批新建的题目（有提交的题会自动跳过并保留）。\n确定撤销这一批吗？')) return;
      undoBtn.disabled = true;
      undoBtn.textContent = '正在撤销…';
      api('/undo', {}).then(function (d) {
        var body = '已删除 ' + d.removed + ' 题';
        if (d.skipped) body += '，跳过 ' + d.skipped + ' 题';
        if (d.failed && d.failed.length) {
          body += '；' + d.failed.length + ' 题未能撤销（' + d.failed.slice(0, 3).map(function (f) {
            return '#' + f.id + ' ' + f.reason;
          }).join('；') + '）';
        }
        body += '。备份在 uploads/tmp/dup_undo/' + P.base.split('/').pop() + '/';
        flash('撤回完成', body);
        location.reload();
      }).catch(function (e) {
        undoBtn.disabled = false;
        undoBtn.textContent = '撤销本批';
        toast('撤销失败', e.message);
      });
    });
  }

  /* ---------------- 对比抽屉 ---------------- */

  var drawer = $('#pdb-drawer');
  var dBody = $('#pdb-d-body');
  var dReasons = $('#pdb-d-reasons');
  var current = null;

  /* 抽屉与提示条必须挂到 body 上：它们是 position:fixed 的，
     放在页面容器里会被祖先的 transform / overflow 困住（实测抽屉被裁到内容区左侧）。 */
  if (drawer && drawer.parentNode !== document.body) document.body.appendChild(drawer);

  function blockCls(sim) {
    if (!sim) return 'pd-p pd-p-diff';
    if (sim >= 70) return 'pd-p pd-p-hit';
    return 'pd-p pd-p-part';
  }

  function cellHtml(blocks, side) {
    if (!blocks || !blocks.length) {
      return '<div class="pd-cell pd-void" data-side="' + esc(side) + '">（空）</div>';
    }
    return '<div class="pd-cell" data-side="' + esc(side) + '">'
      + blocks.map(function (b) {
        return '<p class="' + blockCls(b.sim) + '">'
          + (b.sim ? '<span class="pd-tag">' + b.sim + '%</span>' : '')
          + esc(b.text) + '</p>';
      }).join('')
      + '</div>';
  }

  function renderField(field) {
    return '<div class="pd-section">' + esc(field.label)
      + '<span class="pd-sec-note">导入的 ' + field.hitLeft + '/' + field.totalLeft
      + ' 句命中 · 候选 ' + field.hitRight + '/' + field.totalRight + ' 句命中</span></div>'
      + '<div class="pd-row pd-row-top">'
      + cellHtml(field.left, '导入的题目')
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
        + '<div class="pd-cell ' + cls + '" data-side="样例 ' + s.index + '（导入）">'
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

  function openDrawer(idx) {
    var it = byIdx[idx];
    if (!it || !it.candId) return;
    current = it;
    drawer.hidden = false;
    document.body.style.overflow = 'hidden';

    $('#pdb-d-level').textContent = it.label || '相似题目';
    $('#pdb-d-level').setAttribute('data-level', it.level);
    $('#pdb-head-top').setAttribute('data-level', it.level);
    $('#pdb-d-title').textContent = it.level === 'certain' ? '确定重复 · 建议跳过'
      : (it.level === 'high' ? '高度疑似重复 · 建议跳过' : '相似题目');
    var conf = Math.round(Math.min(0.99, it.score || 0) * 100);
    $('#pdb-d-confbar').style.width = conf + '%';
    $('#pdb-d-conftxt').textContent = '综合分 ' + conf;
    $('#pdb-d-left').textContent = it.title || '（无标题）';
    $('#pdb-d-right').textContent = '#' + it.candId + ' ' + (it.candTitle || '');
    $('#pdb-d-rightmeta').textContent = '题库中已有';

    dBody.innerHTML = '<div class="pd-row"><div class="pd-cell pd-void">正在生成对比…</div>'
      + '<div class="pd-cell pd-void"></div></div>';
    dReasons.innerHTML = '';

    fetch(P.base + '/diff/' + idx + '/' + it.candId, { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d || !d.ok) throw new Error((d && d.error) || '对比失败');
        if (!current || current.idx !== idx) return;
        var html = '';
        (d.fields || []).forEach(function (f) { html += renderField(f); });
        html += renderSamples(d);
        if (!html) html = '<div class="pd-row"><div class="pd-cell pd-void">两侧题面都为空，无法对比。</div><div class="pd-cell pd-void"></div></div>';
        dBody.innerHTML = html;
        dReasons.innerHTML = renderReasons(d, it);
        dBody.scrollTop = 0;
      })
      .catch(function (e) {
        dBody.innerHTML = '<div class="pd-row"><div class="pd-cell pd-void">对比加载失败：' + esc(e.message) + '</div>'
          + '<div class="pd-cell pd-void"></div></div>';
      });
  }

  function closeDrawer() {
    if (!drawer) return;
    drawer.hidden = true;
    document.body.style.overflow = '';
    current = null;
  }

  $$('.pdb-diff').forEach(function (btn) {
    btn.addEventListener('click', function () {
      openDrawer(Number(btn.getAttribute('data-idx')));
    });
  });

  if (drawer) {
    $('#pdb-d-close').addEventListener('click', closeDrawer);
    $('#pdb-mask').addEventListener('click', closeDrawer);
    $('#pdb-d-skip').addEventListener('click', function () {
      if (!current) return;
      var idx = current.idx;
      setAction(idx, 'skip').then(function () {
        closeDrawer();
        toast('已设为跳过', '第 ' + idx + ' 题不会建题。', [], 3500);
      }).catch(function () { closeDrawer(); });
    });
    $('#pdb-d-import').addEventListener('click', function () {
      if (!current) return;
      var idx = current.idx;
      setAction(idx, 'import').then(function () {
        closeDrawer();
        toast('已设为导入', '第 ' + idx + ' 题会正常建题。', [], 3500);
      }).catch(function () { closeDrawer(); });
    });
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && drawer && !drawer.hidden) closeDrawer();
  });
})();
