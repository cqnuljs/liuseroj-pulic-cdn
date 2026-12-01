/* 内容与审核（教师后台 /teacher/admin/review/:page）
 * 六入口各一页：内容审核 / 简介批量审查 / 全部题解 / 题解加精 / 题目讨论 / 全部剪贴板
 * 33oi 风格：统计头 + 类型 tab 带计数 + details 展开全文 + 行内裁决 + 批量操作
 */
(function () {
  'use strict';

  var app = document.getElementById('reviewApp');
  if (!app) return;

  var els = {
    stats: document.getElementById('rvStatChips'),
    toolbar: document.getElementById('rvToolbar'),
    body: document.getElementById('rvBody'),
    headTip: document.getElementById('rvHeadTip')
  };

  var PAGE = window.RV_PAGE || app.getAttribute('data-page') || 'queue';
  /* 全校范围的设置卡（审核设置 / 加精设置）只给管理员，教师直接看不到 */
  var IS_ALL = !!(window.RV_SCOPE && window.RV_SCOPE.all);

  var KIND_SHORT = { solution: '题解投稿', discussion: '讨论/旧题解', bio: '个人简介', feature: '加精评审' };
  var STATUS_LABEL = {
    pending: '待人工', approved: '已通过', rejected: '已拒绝',
    ignored: '已忽略', expired: '已失效', done: '已归档'
  };
  var SOL_STATUS_LABEL = { pending: '待审', accepted: '已通过', rejected: '已驳回', withdrawn: '作者撤回' };

  var state = {
    page: PAGE,
    overview: null,
    queue: { kind: 'all', page: 1, apply: true, selected: {} },
    recent: { kind: 'all' },
    solutions: { pill: 'all', status: 'all', vis: '', q: '', page: 1 },
    featured: { pill: 'all', only: false, q: '', page: 1 },
    discussion: { pill: 'all', q: '', page: 1 },
    pastes: { q: '', page: 1 },
    meow: { page: 1 }
  };

  // 深链：教师后台首页「题解待审」入口带 ?status=pending
  try {
    var qs = new URLSearchParams(location.search);
    var st = qs.get('status');
    if (st && ['pending', 'accepted', 'rejected', 'all'].indexOf(st) >= 0) {
      state.solutions.status = st;
      state.solutions.pill = st === 'all' ? 'all' : st;
    }
    var kd = qs.get('kind');
    if (kd && ['solution', 'discussion', 'bio', 'feature'].indexOf(kd) >= 0) state.queue.kind = kd;
  } catch (e) { /* 老浏览器忽略 */ }

  /* ---------------------------------------------------------- 工具 */

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function fmtTime(v) {
    if (!v) return '—';
    if (/^\d{4}-/.test(String(v))) return String(v).slice(0, 16);
    var d = new Date(Number(v) * 1000);
    if (isNaN(d.getTime())) return String(v);
    function p(x) { return (x < 10 ? '0' : '') + x; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function fmtMs(v) {
    if (!v) return '—';
    var n = Number(v);
    var d = new Date(n > 1e12 ? n : n * 1000);
    if (isNaN(d.getTime())) return String(v);
    function p(x) { return (x < 10 ? '0' : '') + x; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
      + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function toast(msg, cls) {
    var t = document.getElementById('rvToast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'rvToast';
      document.body.appendChild(t);
    }
    t.className = cls || '';
    t.textContent = msg;
    t.style.display = 'block';
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.style.display = 'none'; }, 3600);
  }

  function api(method, url, body) {
    return fetch(url, {
      method: method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      credentials: 'same-origin',
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: 'HTTP ' + r.status }; });
    });
  }

  function badge(cls, text) {
    return '<span class="rv-badge ' + cls + '">' + esc(text) + '</span>';
  }

  function pager(container, total, page, pageSize, onGo) {
    var pages = Math.max(1, Math.ceil(total / pageSize));
    if (pages <= 1) { container.innerHTML = ''; return; }
    container.innerHTML = '<div class="rv-pager">'
      + '<button data-go="prev"' + (page <= 1 ? ' disabled' : '') + '>上一页</button>'
      + '<span>第 ' + page + ' / ' + pages + ' 页 · 共 ' + total + ' 条</span>'
      + '<button data-go="next"' + (page >= pages ? ' disabled' : '') + '>下一页</button>'
      + '</div>';
    container.querySelectorAll('button[data-go]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.disabled) return;
        onGo(page + (b.getAttribute('data-go') === 'next' ? 1 : -1));
      });
    });
  }

  function actionsCell(items) {
    return items.map(function (it) {
      return '<a class="rv-link ' + (it.cls || '') + '" data-act="' + it.act + '" data-id="' + esc(it.id) + '"'
        + (it.aid != null ? ' data-aid="' + esc(it.aid) + '"' : '') + '>' + esc(it.label) + '</a>';
    }).join('<span class="rv-mut"> · </span>');
  }

  function bindActions(root, handler) {
    root.querySelectorAll('[data-act]').forEach(function (a) {
      a.addEventListener('click', function (e) {
        e.preventDefault();
        handler(a.getAttribute('data-act'), a.getAttribute('data-id'), a);
      });
    });
  }

  /* ---------------------------------------------------------- 统计头 */

  function loadOverview() {
    return api('GET', '/teacher/admin/review/api/overview').then(function (d) {
      if (!d.ok) return;
      state.overview = d;
      renderOverview();
    });
  }

  function renderOverview() {
    var d = state.overview;
    if (!d) return;
    var s = d.stats || {};
    els.stats.innerHTML = [
      { cls: s.pending > 0 ? 'warn' : 'ok', go: 'queue', label: '待人工', v: s.pending },
      { cls: 'ok', go: 'queue', label: '自动通过', v: s.pass },
      { cls: s.block > 0 ? 'warn' : '', go: 'queue', label: '自动拦截', v: s.block },
      { label: '已处理', v: s.handled },
      { label: '今日 AI 成本', v: '¥' + (((s.today && s.today.cost) || 0) / 1000).toFixed(3), mut: (s.today && s.today.calls) || 0, go: 'queue' },
      { cls: d.solutions.pending > 0 ? 'warn' : '', go: 'solutions', label: '待审题解', v: d.solutions.pending },
      { cls: '', go: 'featured', label: '精华题解', v: d.featured },
      { cls: d.articles.hidden > 0 ? 'warn' : '', go: 'discussion', label: '隐藏讨论帖', v: d.articles.hidden },
      { cls: '', go: 'pastes', label: '剪贴板', v: d.pastes },
      { cls: d.bio.pending > 0 ? 'warn' : '', go: 'bio', label: '简介待审', v: d.bio.pending },
      { cls: d.meow && d.meow.pending > 0 ? 'warn' : '', go: 'queue', label: '喵喵待审', v: (d.meow && d.meow.pending) || 0 }
    ].map(function (c) {
      return '<span class="rv-chip ' + (c.cls || '') + '" data-go="' + c.go + '">'
        + '<span class="rv-mut">' + esc(c.label) + '</span><b>' + esc(String(c.v)) + '</b>'
        + (c.mut != null ? '<span class="rv-mut">(' + c.mut + ' 次)</span>' : '')
        + '</span>';
    }).join('');
    els.stats.querySelectorAll('[data-go]').forEach(function (chip) {
      chip.addEventListener('click', function () {
        var go = chip.getAttribute('data-go');
        if (go !== state.page) location.href = '/teacher/admin/review/' + go;
      });
    });
    if (state.page === 'queue') {
      renderQueueStats();
      renderQueuePills();
      renderQueueStaleButton();
    }
  }

  /* ---------------------------------------------------------- 页面初始化 */

  var PAGE_TIP = {
    queue: '统计与队列每 60 秒自动刷新；通过/拒绝默认联动原内容，可在工具栏关闭联动；喵喵待审在本页「喵喵待审」卡处理。',
    bio: '批量审查逐条调用 AI，幂等可重复跑；简介的人工裁决在「内容审核」页的「个人简介」类型里。',
    solutions: '题解投稿的审核入口：通过/驳回直接写 problem_solution，作者可在题目页看到。',
    featured: '加精只影响前台排序与「精华」标签；模型与分数线' + (IS_ALL ? '在「加精设置」里改' : '由管理员统一设置') + '，AI 评分仅供参考。',
    discussion: '题目讨论、题解讨论与全局讨论都在这里；隐藏不删帖，可随时恢复显示。',
    pastes: '全部剪贴板（含私有）：删除为物理删除，不可恢复。'
  };

  /* ---------------------------------------------------------- 渲染调度 */

  function render() {
    app.classList.remove('rv-qmode');
    els.body.innerHTML = '<div class="rv-loading"><i class="spinner loading icon"></i> 加载中…</div>';
    els.toolbar.innerHTML = '';
    if (els.headTip) els.headTip.textContent = PAGE_TIP[state.page] || '';
    if (state.page === 'queue') renderQueue();
    else if (state.page === 'bio') renderBio();
    else if (state.page === 'solutions') renderSolutions();
    else if (state.page === 'featured') renderFeatured();
    else if (state.page === 'discussion') renderDiscussion();
    else if (state.page === 'pastes') renderPastes();
  }

  function bindToolbarSearch(input, onGo) {
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') onGo();
    });
  }

  /* ---------------------------------------------- 内容审核（33oi 版式） */

  var PILL_KINDS = ['solution', 'discussion', 'bio'];

  function renderQueue() {
    app.classList.add('rv-qmode');
    els.body.innerHTML = queueMainCard() + queueListCard() + meowCard() + queueOtherCard()
      + (IS_ALL ? queueSettingsCard() : '') + queueRecentCard();
    bindQueueEvents();
    bindMeowEvents();
    renderQueueStats();
    renderQueuePills();
    loadQueueTable();
    loadMeow();
    loadRecent();
    if (IS_ALL) loadSettings();
  }

  function queueMainCard() {
    return '<div class="rv-card rv-sec">'
      + '<div class="rv-sec-hd"><h1 class="rv-sec-title">内容审核</h1>'
      + '<div class="rv-sec-tools">'
      + '<a class="rv-btn mini" href="/teacher/admin/review/solutions?status=pending">题解待审（<span id="rvTbSol">0</span>）</a>'
      + '<a class="rv-btn mini" href="/teacher/admin/review/bio">个人简介批量审查</a>'
      + '<a class="rv-btn mini" href="/teacher/admin">返回管理后台</a>'
      + '</div></div>'
      + '<div class="rv-sec-bd">'
      + '<p class="rv-desc">这里统一处理题解、讨论、喵喵与个人简介的审核：学生内容先经规则层与 AI 审核，通过自动发布，违规自动拦截，存疑进入人工队列；喵喵待审和简介待审也在这里处理。教师及以上免审。</p>'
      + '<p class="rv-statsline" id="rvQStats"><span class="rv-mut">统计加载中…</span></p>'
      + '</div></div>';
  }

  function queueListCard() {
    return '<div class="rv-card rv-sec" id="rv-pending">'
      + '<div class="rv-sec-hd"><h2 class="rv-sec-title">人工审核队列<span class="rv-sub" id="rvQCount"></span></h2>'
      + '<div class="rv-sec-tools">'
      + '<label class="rv-check"><input type="checkbox" id="rvQApply"' + (state.queue.apply ? ' checked' : '') + '> 联动原内容</label>'
      + '<button class="rv-btn mini" id="rvQRefresh">刷新</button>'
      + '</div></div>'
      + '<div class="rv-sec-bd">'
      + '<div class="rv-pills" id="rvQPills"></div>'
      + '<div id="rvQTableWrap"><div class="rv-loading"><i class="spinner loading icon"></i> 加载中…</div></div>'
      + '<div id="rvQPager"></div>'
      + '<div id="rvQStaleWrap"></div>'
      + '</div></div>';
  }

  function queueOtherCard() {
    return '<div class="rv-card rv-sec">'
      + '<div class="rv-sec-hd"><h2 class="rv-sec-title">其他审核</h2></div>'
      + '<div class="rv-sec-bd">'
      + '<p class="rv-desc">被规则/AI 拦截、但没有停留在人工队列里的题解与帖子，在各自页面按状态查看和恢复；本页只处理排队中的记录。</p>'
      + '<p><a class="rv-btn primary" href="/teacher/admin/review/solutions?status=pending">题解待审（<span id="rvTbSol2">0</span>）</a> '
      + '<a class="rv-btn" href="/teacher/admin/review/bio">个人简介批量审查</a></p>'
      + '<p class="rv-desc" style="margin:12px 0 0;">个人简介的待审记录在队列的「个人简介」分类里（通过 / 拒绝 / 标记失效都在那里）。</p>'
      + '</div></div>';
  }

  function queueSettingsCard() {
    return '<div class="rv-card rv-sec" id="rv-settings">'
      + '<div class="rv-sec-hd"><h2 class="rv-sec-title">审核设置</h2>'
      + '<div class="rv-sec-tools"><span class="rv-mut" id="rvSetProv"></span></div></div>'
      + '<div class="rv-sec-bd" id="rvSetBody"><div class="rv-loading"><i class="spinner loading icon"></i> 加载中…</div></div></div>';
  }

  function queueRecentCard() {
    return '<div class="rv-card rv-sec" id="rv-recent">'
      + '<div class="rv-sec-hd"><h2 class="rv-sec-title">最近记录</h2></div>'
      + '<div class="rv-sec-bd" id="rvQRecentBody"><div class="rv-loading"><i class="spinner loading icon"></i> 加载中…</div></div></div>';
  }

  function bindQueueEvents() {
    var apply = document.getElementById('rvQApply');
    if (apply) apply.addEventListener('change', function () { state.queue.apply = this.checked; });
    var refresh = document.getElementById('rvQRefresh');
    if (refresh) refresh.addEventListener('click', function () {
      loadOverview(); loadQueueTable(); loadRecent();
    });
    var pills = document.getElementById('rvQPills');
    if (pills) pills.addEventListener('click', function (e) {
      var el = e.target.closest ? e.target.closest('.rv-pill') : null;
      if (!el) return;
      e.preventDefault();
      var k = el.getAttribute('data-kind');
      if (k === state.queue.kind) return;
      state.queue.kind = k;
      state.queue.page = 1;
      state.queue.selected = {};
      renderQueuePills();
      loadQueueTable();
    });
  }

  function renderQueueStats() {
    var host = document.getElementById('rvQStats');
    if (!host || !state.overview) return;
    var s = state.overview.stats || {};
    var cost = ((s.today && s.today.cost) || 0) / 1000;
    host.innerHTML = [
      ['待处理', s.pending], ['自动通过', s.pass], ['自动拦截', s.block],
      ['已处理', s.handled], ['AI 花费', '¥' + cost.toFixed(3)]
    ].map(function (it) {
      return '<span class="rv-stat">' + esc(it[0]) + '：<b>' + esc(String(it[1] == null ? 0 : it[1])) + '</b></span>';
    }).join('');
    var n = String(((state.overview.solutions || {}).pending) || 0);
    var a = document.getElementById('rvTbSol');
    var b = document.getElementById('rvTbSol2');
    if (a) a.textContent = n;
    if (b) b.textContent = n;
  }

  function renderQueuePills() {
    var host = document.getElementById('rvQPills');
    if (!host) return;
    var d = state.overview || {};
    var kinds = d.queueKinds || {};
    var items = [{ k: 'all', label: '全部', n: (d.stats && d.stats.pending) || 0 }];
    PILL_KINDS.forEach(function (k) {
      items.push({ k: k, label: KIND_SHORT[k], n: kinds[k] || 0 });
    });
    host.innerHTML = items.map(function (it) {
      return '<a class="rv-pill' + (state.queue.kind === it.k ? ' on' : '') + '" data-kind="' + it.k + '">'
        + esc(it.label) + ' <b>' + it.n + '</b></a>';
    }).join('');
  }

  function contentCell(e, withReason) {
    return '<details class="rv-details" data-id="' + e.id + '">'
      + '<summary>' + esc(e.preview || '(无内容)') + '</summary>'
      + '<div class="rv-full-scroll"><pre class="rv-full-content" data-full="' + e.id + '">加载中…</pre>'
      + (withReason && e.reason ? '<p class="rv-reason">理由：' + esc(e.reason) + '</p>' : '')
      + '</div></details>';
  }

  function queueRow(e) {
    var kindCell = esc(KIND_SHORT[e.kind] || e.kind);
    if (e.targetUrl) {
      kindCell += '<div><a class="rv-link" href="' + esc(e.targetUrl) + '" target="_blank" rel="noopener">查看目标</a></div>';
    }
    if (e.expirable) {
      kindCell += '<div class="rv-status-stale">'
        + (e.targetExists ? '简介审查已关闭，仅可标记失效' : '目标已不存在，仅可标记失效') + '</div>';
    }
    var acts = e.expirable
      ? actionsCell([{ act: 'expire', id: e.id, label: '标记失效', cls: 'warn' }])
      : actionsCell([
          { act: 'approve', id: e.id, label: '通过' },
          { act: 'reject', id: e.id, label: '拒绝', cls: 'neg' }
        ]);
    return '<tr>'
      + '<td><input type="checkbox" class="rv-sel" data-id="' + e.id + '"></td>'
      + '<td class="rv-nowrap rv-mut">' + esc(fmtTime(e.created_at)) + '</td>'
      + '<td><a class="rv-link" href="/user/' + e.user_id + '" target="_blank" rel="noopener">'
      + esc(e.username || ('UID ' + e.user_id)) + '</a></td>'
      + '<td>' + kindCell + '</td>'
      + '<td>' + esc(e.category || '其他')
      + (e.source ? '<span class="rv-sub">' + esc(e.source) + '</span>' : '') + '</td>'
      + '<td class="rv-qcontent">' + contentCell(e) + '</td>'
      + '<td class="rv-qreason">'
      + (e.reason ? '<div class="rv-reason">' + esc(e.reason) + '</div>' : '<span class="rv-mut">—</span>')
      + '</td>'
      + '<td class="rv-nowrap">' + acts + '</td>'
      + '</tr>';
  }

  function loadQueueTable() {
    var st = state.queue;
    api('GET', '/teacher/admin/review/api/queue?kind=' + encodeURIComponent(st.kind) + '&page=' + st.page)
      .then(function (d) {
        var wrap = document.getElementById('rvQTableWrap');
        if (!wrap) return;
        if (!d.ok) {
          wrap.innerHTML = '<p class="rv-empty-txt">' + esc(d.error || '加载失败') + '</p>';
          return;
        }
        var rows = d.rows || [];
        var cnt = document.getElementById('rvQCount');
        if (cnt) cnt.textContent = d.total ? '（' + d.total + '）' : '';
        var pagerHost = document.getElementById('rvQPager');
        if (!rows.length) {
          wrap.innerHTML = '<p class="rv-empty-txt">暂无待审内容。</p>';
          if (pagerHost) pagerHost.innerHTML = '';
          renderQueueStaleButton();
          return;
        }
        var html = '<div class="rv-table-wrap"><table class="rv-table rv-qtable">'
          + '<colgroup><col class="rv-col-cb"><col class="rv-col-time"><col class="rv-col-user">'
          + '<col class="rv-col-kind"><col class="rv-col-cat"><col>'
          + '<col class="rv-col-reason"><col class="rv-col-acts"></colgroup>'
          + '<thead><tr><th><input type="checkbox" id="rvQAll"></th><th>时间</th><th>用户</th>'
          + '<th>类型</th><th>分类</th><th>内容</th><th>AI 理由</th><th>操作</th></tr></thead><tbody>';
        rows.forEach(function (e) { html += queueRow(e); });
        html += '</tbody></table></div>'
          + '<div class="rv-batchbar" id="rvBatchBar">已选 <b id="rvBatchCount">0</b> 条'
          + '<button class="rv-btn mini pos" id="rvBatchApprove">批量通过</button>'
          + '<button class="rv-btn mini neg" id="rvBatchReject">批量拒绝</button>'
          + '<button class="rv-btn mini" id="rvBatchClear">清空选择</button>'
          + '</div>';
        wrap.innerHTML = html;
        bindQueueTable();
        renderQueueStaleButton();
        if (pagerHost) {
          pager(pagerHost, d.total, d.page, d.pageSize, function (p) {
            st.page = p; loadQueueTable();
          });
        }
      });
  }

  function bindDetails(root) {
    (root || els.body).querySelectorAll('.rv-details').forEach(function (dt) {
      dt.addEventListener('toggle', function () {
        if (!dt.open) return;
        var pre = dt.querySelector('.rv-full-content');
        if (!pre || pre.getAttribute('data-loaded') === '1') return;
        pre.setAttribute('data-loaded', '1');
        api('GET', '/teacher/admin/review/api/content?id=' + dt.getAttribute('data-id')).then(function (r) {
          pre.textContent = (r.ok && r.row && r.row.content) ? r.row.content : '(无内容)';
        });
      });
    });
  }

  function bindQueueTable() {
    var st = state.queue;
    var bar = document.getElementById('rvBatchBar');
    function syncSel() {
      var n = Object.keys(st.selected).length;
      var c = document.getElementById('rvBatchCount');
      if (c) c.textContent = n;
      if (bar) bar.classList.toggle('show', n > 0);
    }
    els.body.querySelectorAll('.rv-sel').forEach(function (cb) {
      var id = cb.getAttribute('data-id');
      if (st.selected[id]) cb.checked = true;
      cb.addEventListener('change', function () {
        if (cb.checked) st.selected[id] = true; else delete st.selected[id];
        syncSel();
      });
    });
    var all = document.getElementById('rvQAll');
    if (all) all.addEventListener('change', function () {
      els.body.querySelectorAll('.rv-sel').forEach(function (cb) {
        cb.checked = all.checked;
        var id = cb.getAttribute('data-id');
        if (all.checked) st.selected[id] = true; else delete st.selected[id];
      });
      syncSel();
    });
    var clear = document.getElementById('rvBatchClear');
    if (clear) clear.addEventListener('click', function () {
      st.selected = {};
      els.body.querySelectorAll('.rv-sel').forEach(function (cb) { cb.checked = false; });
      syncSel();
    });
    var ba = document.getElementById('rvBatchApprove');
    var br = document.getElementById('rvBatchReject');
    if (ba) ba.addEventListener('click', function () { batchDecide('approve'); });
    if (br) br.addEventListener('click', function () { batchDecide('reject'); });
    syncSel();
    bindDetails(els.body);
    bindActions(els.body, function (act, id) { doDecide(act, id); });
  }

  function batchDecide(action) {
    var st = state.queue;
    var ids = Object.keys(st.selected);
    if (!ids.length) return;
    if (!window.confirm('确定批量' + (action === 'approve' ? '通过' : '拒绝') + '这 ' + ids.length + ' 条记录？')) return;
    api('POST', '/teacher/admin/review/decide/batch', {
      ids: ids, action: action, apply: st.apply
    }).then(function (d) {
      if (!d.ok) { toast(d.error || '批量操作失败', 'err'); return; }
      toast('完成 ' + d.done + ' 条，联动业务 ' + d.applied + ' 条'
        + (d.errors && d.errors.length ? '；失败：' + d.errors.join('；') : ''),
        d.errors && d.errors.length ? 'err' : 'ok');
      st.selected = {};
      refreshQueueAll();
    });
  }

  function refreshQueueAll() {
    loadOverview();
    loadQueueTable();
    loadRecent();
  }

  function renderQueueStaleButton() {
    var host = document.getElementById('rvQStaleWrap');
    if (!host) return;
    /* 清理失效记录是全校级操作（跨班级），只给管理员 */
    if (state.overview && state.overview.scope && !state.overview.scope.all) { host.innerHTML = ''; return; }
    var n = (state.overview && state.overview.stale) || 0;
    if (!n) { host.innerHTML = ''; return; }
    host.innerHTML = '<button class="rv-btn mini" id="rvQStale">清理失效记录（' + n + '）</button>'
      + '<span class="rv-mut" style="margin-left:8px;">目标已被删除的待审记录，标记失效只移出队列，不改动任何内容。</span>';
    document.getElementById('rvQStale').addEventListener('click', function () {
      if (!window.confirm('确定清理这 ' + n + ' 条失效记录？只会把它们移出队列，不会改动任何内容。')) return;
      api('POST', '/teacher/admin/review/expire-stale').then(function (d) {
        toast(d.ok ? '已清理 ' + d.closed + ' 条' : (d.error || '清理失败'), d.ok ? 'ok' : 'err');
        refreshQueueAll();
      });
    });
  }

  function doDecide(action, id) {
    var st = state.queue;
    if (action === 'expire') {
      if (!window.confirm('标记为失效只会把这条记录移出队列，不会改动业务内容。确定吗？')) return;
      api('POST', '/teacher/admin/review/decide', { id: Number(id), action: 'expire', apply: false }).then(function (d) {
        toast(d.ok ? '已标记失效' : (d.error || '操作失败'), d.ok ? 'ok' : 'err');
        refreshQueueAll();
      });
      return;
    }
    if (action === 'reject' && !window.confirm('确定拒绝这条内容？（联动原内容开启时会同时隐藏/驳回原帖）')) return;
    api('POST', '/teacher/admin/review/decide', { id: Number(id), action: action, apply: st.apply }).then(function (d) {
      if (!d.ok) { toast(d.error || '操作失败', 'err'); return; }
      toast((action === 'approve' ? '已通过' : '已拒绝') + (d.applied ? '，并已联动业务表' : ''), 'ok');
      refreshQueueAll();
    });
  }

  /* ---------------------------------------------------------- 最近记录 */

  function verdictCell(e) {
    var v = e.verdict === 'pass' ? '<span class="rv-v-pass">通过</span>'
      : (e.verdict === 'block' ? '<span class="rv-v-block">拦截</span>'
        : '<span class="rv-v-review">存疑</span>');
    if (e.source) v += '<span class="rv-sub">' + esc(e.source) + '</span>';
    if (e.status === 'approved') v += '<span class="rv-status-ok">已通过</span>';
    else if (e.status === 'rejected') v += '<span class="rv-status-bad">已拒绝</span>';
    else if (e.status === 'expired') v += '<span class="rv-status-stale">已失效</span>';
    else if (e.status === 'ignored') v += '<span class="rv-status-stale">已忽略</span>';
    return v;
  }

  function loadRecent() {
    api('GET', '/teacher/admin/review/api/recent?kind=all').then(function (d) {
      var host = document.getElementById('rvQRecentBody');
      if (!host) return;
      if (!d.ok) { host.innerHTML = '<p class="rv-empty-txt">' + esc(d.error || '加载失败') + '</p>'; return; }
      var rows = (d.rows || []).slice(0, 20);
      if (!rows.length) { host.innerHTML = '<p class="rv-empty-txt">暂无记录。</p>'; return; }
      var html = '<div class="rv-table-wrap"><table class="rv-table rv-table-fixed rv-recent">'
        + '<colgroup><col style="width:8rem"><col style="width:11rem"><col style="width:12rem">'
        + '<col style="width:10rem"><col></colgroup>'
        + '<thead><tr><th>时间</th><th>用户</th><th>类型</th><th>判定</th><th>内容</th></tr></thead><tbody>';
      rows.forEach(function (e) {
        html += '<tr>'
          + '<td class="rv-nowrap rv-mut">' + esc(fmtTime(e.created_at)) + '</td>'
          + '<td class="rv-nowrap"><a class="rv-link" href="/user/' + e.user_id + '" target="_blank" rel="noopener">'
          + esc(e.username || ('UID ' + e.user_id)) + '</a></td>'
          + '<td>' + esc(KIND_SHORT[e.kind] || e.kind)
          + ((e.targetUrl || e.category)
            ? '<div>'
              + (e.targetUrl ? '<a class="rv-link" href="' + esc(e.targetUrl) + '" target="_blank" rel="noopener">查看目标</a>' : '')
              + (e.category ? '<span class="rv-sub">' + esc(e.category) + '</span>' : '')
              + '</div>'
            : '')
          + '</td>'
          + '<td class="rv-nowrap">' + verdictCell(e) + '</td>'
          + '<td>' + contentCell(e, true) + '</td>'
          + '</tr>';
      });
      html += '</tbody></table></div>';
      host.innerHTML = html;
      bindDetails(host);
    });
  }

  /* ---------------------------------------------------------- 审核设置 */

  function opt(value, label, cur) {
    return '<option value="' + value + '"' + (value === cur ? ' selected' : '') + '>' + esc(label) + '</option>';
  }

  function settingsFormHtml(c, def) {
    return '<form class="rv-form" id="rvSetForm">'
      + '<div class="rv-form-item"><label class="rv-check"><input type="checkbox" name="enabled"'
      + (c.enabled ? ' checked' : '') + '> 全站 AI 审核（题解 / 讨论 / 简介）</label>'
      + '<p class="rv-desc" style="margin:6px 0 0;">关闭后，学生内容不再送 AI 审核（公式深度等技术检查仍然生效）；'
      + 'AI 故障或超预算时自动转为人工审核，不会直接放行。</p></div>'
      + '<div class="rv-row">'
      + '<div class="rv-col"><div class="rv-form-item"><label>审核模型</label>'
      + '<input type="text" name="model" value="' + esc(c.model) + '" placeholder="默认：' + esc(def.model) + '"></div></div>'
      + '<div class="rv-col"><div class="rv-form-item"><label>每日预算（元，0 = 不限）</label>'
      + '<input type="text" name="dailyBudget" value="' + esc(String(c.dailyBudgetYuan)) + '"></div></div>'
      + '<div class="rv-col"><div class="rv-form-item"><label>单用户每日上限（0 = 默认 50）</label>'
      + '<input type="text" name="rateLimit" value="' + esc(String(c.rateLimit)) + '"></div></div>'
      + '</div>'
      + '<div class="rv-form-item"><label>违禁词（每行一个）</label>'
      + '<textarea name="words" rows="6" placeholder="每行一个词，命中即拦截，不进 AI">' + esc(c.words) + '</textarea></div>'
      + '<div class="rv-form-item"><label>待审词（每行一个）</label>'
      + '<textarea name="reviewWords" rows="6" placeholder="每行一个词，命中进人工审核队列（不直接拦截）">'
      + esc(c.reviewWords) + '</textarea>'
      + '<p class="rv-desc" style="margin:6px 0 0;">命中这些词的内容不会直接拦截，而是隐藏后进入人工审核队列；'
      + 'AI 也无法自动放行或删除。</p></div>'
      + '<div class="rv-row">'
      + '<div class="rv-col"><div class="rv-form-item"><label>链接审核</label>'
      + '<select name="linkReview">'
      + opt('external', '仅站外链接转人工（推荐）', c.linkReview)
      + opt('all', '所有链接转人工', c.linkReview)
      + opt('off', '不按链接转人工（交给 AI）', c.linkReview)
      + '</select>'
      + '<p class="rv-desc" style="margin:6px 0 0;">外链不会直接拦截：AI 判通过后，'
      + '只有指向站外（且不在信任域名里）的链接才转人工。</p></div></div>'
      + '<div class="rv-col rv-col-2"><div class="rv-form-item"><label>信任域名（每行一个）</label>'
      + '<textarea name="linkAllow" rows="4" placeholder="例如 example.com（自动匹配其子域名）">'
      + esc(c.linkAllow) + '</textarea></div></div>'
      + '</div>'
      + '<div class="rv-form-item"><label>审核 Prompt</label>'
      + '<textarea name="prompt" rows="10">' + esc(c.prompt) + '</textarea>'
      + '<p class="rv-desc" style="margin:6px 0 0;">清空并保存后恢复为内置默认值；讨论、简介共用这一套。</p></div>'
      + '<div class="rv-form-item"><label>题解审核 Prompt</label>'
      + '<textarea name="promptSolution" rows="8" placeholder="留空复用上面的通用 Prompt">'
      + esc(c.promptSolution) + '</textarea>'
      + '<p class="rv-desc" style="margin:6px 0 0;">只对题解正文生效；题解通常包含代码/公式，'
      + '自定义时建议写明「不要仅因代码或公式判违规」。</p></div>'
      + '<button type="submit" class="rv-btn primary">保存配置</button>'
      + '</form>';
  }

  function mountSettings(d) {
    var host = document.getElementById('rvSetBody');
    if (!host) return;
    host.innerHTML = settingsFormHtml(d.config, d.defaults);
    var prov = document.getElementById('rvSetProv');
    if (prov) {
      prov.textContent = (d.defaults.apiKeyConfigured ? '' : '未配置密钥 · ')
        + d.defaults.providerLabel + ' · 默认模型 ' + d.defaults.model;
    }
    var form = document.getElementById('rvSetForm');
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      api('POST', '/teacher/admin/review/api/settings', {
        enabled: form.enabled.checked,
        model: form.model.value.trim(),
        dailyBudget: form.dailyBudget.value.trim(),
        rateLimit: form.rateLimit.value.trim(),
        words: form.words.value,
        reviewWords: form.reviewWords.value,
        linkReview: form.linkReview.value,
        linkAllow: form.linkAllow.value,
        prompt: form.prompt.value,
        promptSolution: form.promptSolution.value
      }).then(function (r) {
        if (!r.ok) { toast(r.error || '保存失败', 'err'); return; }
        toast('审核设置已保存', 'ok');
        mountSettings(r);
      });
    });
  }

  function loadSettings() {
    api('GET', '/teacher/admin/review/api/settings').then(function (d) {
      var host = document.getElementById('rvSetBody');
      if (!host) return;
      if (!d.ok) { host.innerHTML = '<p class="rv-empty-txt">' + esc(d.error || '加载失败') + '</p>'; return; }
      mountSettings(d);
    });
  }

  /* ---------------------------------------------- 简介批量审查（33oi 版式） */

  function renderBio() {
    app.classList.add('rv-qmode');
    els.body.innerHTML = bioMainCard() + bioOverviewCard();
    bindBioEvents();
    loadBio();
  }

  function bioMainCard() {
    return '<div class="rv-card rv-sec">'
      + '<div class="rv-sec-hd"><h1 class="rv-sec-title">个人简介批量审查</h1>'
      + '<div class="rv-sec-tools">'
      + '<a class="rv-btn mini" href="/teacher/admin/review/queue?kind=bio">待审简介<span id="rvBioPending"></span></a>'
      + '<a class="rv-btn mini" href="/teacher/admin/review/queue">内容审核</a>'
      + '<a class="rv-btn mini" href="/teacher/admin">返回管理后台</a>'
      + '</div></div>'
      + '<div class="rv-sec-bd">'
      + '<p class="rv-desc">对所有个人简介非空的用户执行一次 AI 审核：通过后公开展示，未通过则隐藏直到本人下次修改。已有最终审核结果且简介未变的用户会被跳过，可安全重复执行。</p>'
      + '<div class="rv-bioform">'
      + '<button class="rv-btn primary" id="rvBioStart">开始批量审查</button>'
      + '<label class="rv-check"><input type="checkbox" id="rvBioDry"> 试跑（不写库、不调 AI）</label>'
      + '<label class="rv-check">限制条数<input type="text" id="rvBioLimit" class="rv-bio-limit" placeholder="0 = 全部"></label>'
      + '</div>'
      + '<div id="rvBioStatus"></div>'
      + '</div></div>';
  }

  function bioOverviewCard() {
    return '<div class="rv-card rv-sec">'
      + '<div class="rv-sec-hd"><h2 class="rv-sec-title">审查概览</h2>'
      + '<div class="rv-sec-tools"><span class="rv-mut" id="rvBioPol"></span></div></div>'
      + '<div class="rv-sec-bd">'
      + '<p class="rv-statsline" id="rvBioStats"><span class="rv-mut">统计加载中…</span></p>'
      + '<p class="rv-desc" id="rvBioNote" style="margin:12px 0 0;"></p>'
      + '</div></div>';
  }

  function bindBioEvents() {
    var btn = document.getElementById('rvBioStart');
    btn.addEventListener('click', function () {
      if (btn.disabled) return;
      var limit = parseInt(document.getElementById('rvBioLimit').value, 10) || 0;
      var dryRun = document.getElementById('rvBioDry').checked;
      if (!dryRun && !window.confirm('开始批量审查？（每条简介都会调用 AI，会产生费用）')) return;
      btn.disabled = true;
      btn.textContent = '正在启动…';
      api('POST', '/teacher/admin/review/bio/batch', { limit: limit, dryRun: dryRun }).then(function (d) {
        if (!d.ok) {
          toast(d.error || '启动失败', 'err');
          btn.disabled = false;
          btn.textContent = '开始批量审查';
          return;
        }
        toast(dryRun ? '试跑已启动（不写库、不调 AI）' : '批量审查已启动', 'ok');
        loadBio();
      });
    });
  }

  var bioPoll = null;

  function loadBio() {
    clearTimeout(bioPoll);
    api('GET', '/teacher/admin/review/api/bio').then(function (d) {
      if (!d.ok || state.page !== 'bio') return;
      var s = d.stats || {}, b = d.batch || {}, cfg = d.settings || {};

      var host = document.getElementById('rvBioStatus');
      if (host) host.innerHTML = bioStatusBlock(b);

      var btn = document.getElementById('rvBioStart');
      if (btn) {
        btn.disabled = !!b.running;
        btn.textContent = b.running ? '审查进行中…' : '开始批量审查';
      }

      var stat = document.getElementById('rvBioStats');
      if (stat) {
        stat.innerHTML = [
          ['有简介的用户', s.nonempty], ['已建档', s.recorded], ['已通过', s.approved],
          ['已拒绝', s.rejected], ['待审', s.pending], ['未覆盖', s.legacy]
        ].map(function (it) {
          return '<span class="rv-stat">' + esc(it[0]) + '：<b>' + esc(String(it[1] == null ? 0 : it[1])) + '</b></span>';
        }).join('');
      }

      var pol = document.getElementById('rvBioPol');
      if (pol) {
        pol.innerHTML = '简介审查 ' + (cfg.bioEnabled ? badge('on', '开') : badge('off', '关'))
          + ' 展示门禁 ' + (cfg.bioGate ? badge('on', '开') : badge('off', '关'))
          + ' 结果私信 ' + (cfg.notify ? badge('on', '开') : badge('off', '关'))
          + (IS_ALL ? ' <a class="rv-link" href="/teacher/admin/review/queue#rv-settings">修改</a>' : '');
      }

      var note = document.getElementById('rvBioNote');
      if (note) {
        note.innerHTML = s.legacy > 0
          ? '未覆盖 ' + s.legacy + ' 条：有简介但还没有审查记录的用户，执行一次批量审查即可补齐。'
          : '';
      }

      var pend = document.getElementById('rvBioPending');
      if (pend) pend.textContent = s.pending ? '（' + s.pending + '）' : '';

      if (b.running) bioPoll = setTimeout(loadBio, 2500);
    });
  }

  function bioStatusBlock(b) {
    if (!b || (!b.running && !b.finishedAt && !b.startedAt)) {
      return '<div class="rv-biostatus"><p class="rv-mut">暂无运行记录，点击上方按钮开始一次审查。</p></div>';
    }
    var pct = b.total ? Math.min(100, Math.round(b.done * 100 / b.total)) : (b.finishedAt ? 100 : 0);
    return '<div class="rv-biostatus">'
      + '<p>' + (b.running ? '<span class="rv-bio-running">正在运行</span>' : '<span class="rv-bio-done">已结束</span>')
      + ' 进度：' + (b.done || 0) + ' / ' + (b.total || 0)
      + (b.running && b.currentUid ? ' · 当前 UID ' + esc(String(b.currentUid)) : '')
      + (b.dryRun ? ' · <span class="rv-mut">试跑</span>' : '')
      + '</p>'
      + '<p>审核通过：' + (b.approved || 0) + ' · 审核未通过：' + (b.rejected || 0)
      + ' · 跳过：' + (b.skipped || 0) + ' · 失败：' + (b.failed || 0) + '</p>'
      + '<p class="rv-biostatus-time">开始：' + esc(fmtMs(b.startedAt))
      + (b.finishedAt ? ' · 结束：' + esc(fmtMs(b.finishedAt)) : '') + '</p>'
      + (b.error ? '<p class="rv-bio-err">' + esc(b.error) + '</p>' : '')
      + '<div class="rv-progress"><i style="width:' + pct + '%"></i></div>'
      + '</div>';
  }

  /* ---------------------------------------------- 喵喵待审（queue 页，33oi #meow 区块） */

  /* 33oi 口径：内容审核页只放「喵喵待审」队列（通过 / 驳回），
   * 全量查看与删除留在 /meow/admin（喵喵广场管理）。 */
  function meowCard() {
    return '<div class="rv-card rv-sec" id="rv-meow">'
      + '<div class="rv-sec-hd"><h2 class="rv-sec-title">喵喵待审<span class="rv-sub" id="rvMeowCount"></span></h2>'
      + '<div class="rv-sec-tools">'
      + '<button class="rv-btn mini" id="rvMeowRefresh">刷新</button>'
      + '<a class="rv-btn mini" href="/meow/admin" target="_blank" rel="noopener">喵喵广场管理</a>'
      + '</div></div>'
      + '<div class="rv-sec-bd">'
      + '<p class="rv-desc">普通用户发帖先经规则层 + AI 审核，自动拦截与存疑的落在这里人工裁决：通过后公开展示，驳回后仅作者自己可见；全量查看与删除在「喵喵广场管理」。</p>'
      + '<div id="rvMeowTable"><div class="rv-loading"><i class="spinner loading icon"></i> 加载中…</div></div>'
      + '<div id="rvMeowPager"></div>'
      + '</div></div>';
  }

  function bindMeowEvents() {
    var rf = document.getElementById('rvMeowRefresh');
    if (rf) rf.addEventListener('click', function () { loadMeow(); });
  }

  function loadMeow() {
    var st = state.meow;
    api('GET', '/teacher/admin/review/api/meow?status=pending&page=' + st.page).then(function (d) {
      if (state.page !== 'queue') return;
      var host = document.getElementById('rvMeowTable');
      if (!host) return;
      if (!d.ok) {
        host.innerHTML = '<div class="rv-empty">' + esc(d.error || '加载失败') + '</div>';
        return;
      }
      var cnt = document.getElementById('rvMeowCount');
      if (cnt) cnt.textContent = d.total ? '（' + d.total + '）' : '';

      var rows = d.rows || [];
      if (!rows.length) {
        host.innerHTML = '<p class="rv-desc">暂无待审喵喵。</p>';
      } else {
        host.innerHTML = '<div class="rv-table-wrap"><table class="rv-table">'
          + '<colgroup><col style="width:140px"><col style="width:130px"><col>'
          + '<col style="width:230px"><col style="width:110px"></colgroup><thead><tr>'
          + '<th>时间</th><th>用户</th><th>内容</th><th>AI 理由</th><th>操作</th></tr></thead><tbody>'
          + rows.map(function (r) {
            var text = String(r.content || '');
            var ai = [];
            if (r.category) {
              ai.push('<div class="rv-mut">' + esc(r.category) + (r.verdictSource ? ' / ' + esc(r.verdictSource) : '') + '</div>');
            }
            if (r.aiReason) {
              ai.push('<div class="rv-mut rv-clamp" title="' + esc(r.aiReason) + '">' + esc(r.aiReason) + '</div>');
            }
            var aiCell = ai.length ? ai.join('') : '<span class="rv-mut">—</span>';
            return '<tr>'
              + '<td class="rv-mut rv-nowrap">' + fmtTime(r.createdAt) + '</td>'
              + '<td class="rv-nowrap">' + esc(r.username || ('UID ' + r.userId)) + '</td>'
              + '<td><details class="rv-meow-details"><summary>' + esc(text.slice(0, 120))
              + (text.length > 120 ? '…' : '') + '</summary><pre class="rv-meow-full">' + esc(text) + '</pre></details></td>'
              + '<td>' + aiCell + '</td>'
              + '<td class="rv-nowrap">' + actionsCell([
                { act: 'approve', id: r.id, label: '通过', cls: '' },
                { act: 'reject', id: r.id, label: '驳回', cls: 'neg' }
              ]) + '</td>'
              + '</tr>';
          }).join('')
          + '</tbody></table></div>';
      }
      bindActions(host, function (act, id) {
        id = Number(id);
        if (act === 'reject' && !window.confirm('确定驳回喵喵 #' + id + '？驳回后仅作者自己可见。')) return;
        api('POST', '/teacher/admin/review/meow/decide', { id: id, action: act }).then(function (r) {
          toast(r.ok ? (act === 'approve' ? '已通过' : '已驳回') : (r.error || '操作失败'), r.ok ? 'ok' : 'err');
          if (r.ok) { loadMeow(); loadOverview(); }
        });
      });
      pager(document.getElementById('rvMeowPager'), d.total, d.page, d.pageSize, function (p) {
        st.page = p; loadMeow();
      });
    });
  }

  /* ---------------------------------------------- 全部题解（33oi 版式） */

  var SOL_PILLS = [
    { k: 'all', label: '全部', status: 'all', vis: '' },
    { k: 'pending', label: '待审', status: 'pending', vis: '' },
    { k: 'accepted', label: '已通过', status: 'accepted', vis: '' },
    { k: 'rejected', label: '已驳回', status: 'rejected', vis: '' },
    { k: 'visible', label: '前台展示', status: 'all', vis: 'public' }
  ];

  function solPill() {
    var st = state.solutions;
    for (var i = 0; i < SOL_PILLS.length; i++) {
      if (SOL_PILLS[i].status === st.status && SOL_PILLS[i].vis === (st.vis || '')) return SOL_PILLS[i].k;
    }
    return 'all';
  }

  function renderSolutions() {
    app.classList.add('rv-qmode');
    els.body.innerHTML = solMainCard() + solListCard();
    bindSolEvents();
    loadSolutions();
  }

  function solMainCard() {
    return '<div class="rv-card rv-sec">'
      + '<div class="rv-sec-hd"><h1 class="rv-sec-title">全部题解</h1>'
      + '<div class="rv-sec-tools">'
      + '<a class="rv-btn mini" href="/discussion/solutions" target="_blank" rel="noopener">前台题解板块</a>'
      + '<a class="rv-btn mini" href="/teacher/admin/review/queue">内容审核</a>'
      + '<a class="rv-btn mini" href="/teacher/admin">返回管理后台</a>'
      + '</div></div>'
      + '<div class="rv-sec-bd">'
      + '<p class="rv-desc">与前台「讨论 → 题解板块」同一批内容：题解正文存在 problem_solution，上架状态由旧 article 的 is_public 决定，通过审核后自动出现在 <a class="rv-link" href="/discussion/solutions" target="_blank" rel="noopener">/discussion/solutions</a>。这里可以展开全文、改审核状态、单独上下架；下架只改可见性，不删内容与评论。</p>'
      + '<p class="rv-statsline" id="rvSolStats"><span class="rv-mut">统计加载中…</span></p>'
      + '</div></div>';
  }

  function solListCard() {
    return '<div class="rv-card rv-sec">'
      + '<div class="rv-sec-hd"><h2 class="rv-sec-title">题解列表<span class="rv-sub" id="rvSolCount"></span></h2>'
      + '<div class="rv-sec-tools">'
      + '<input type="text" id="rvSolQ" class="rv-solq" placeholder="标题 / 题目 / 作者 / id">'
      + '<button class="rv-btn mini" id="rvSolGo">查询</button>'
      + '<button class="rv-btn mini" id="rvSolRefresh">刷新</button>'
      + '</div></div>'
      + '<div class="rv-sec-bd">'
      + '<div class="rv-pills" id="rvSolPills"></div>'
      + '<div id="rvSolTable"><div class="rv-loading"><i class="spinner loading icon"></i> 加载中…</div></div>'
      + '<div id="rvSolPager"></div>'
      + '</div></div>';
  }

  function bindSolEvents() {
    var st = state.solutions;
    var q = document.getElementById('rvSolQ');
    if (q) {
      q.value = st.q || '';
      bindToolbarSearch(q, function () { st.q = q.value.trim(); st.page = 1; loadSolutions(); });
    }
    var go = document.getElementById('rvSolGo');
    if (go) go.addEventListener('click', function () {
      st.q = q.value.trim(); st.page = 1; loadSolutions();
    });
    var rf = document.getElementById('rvSolRefresh');
    if (rf) rf.addEventListener('click', function () { loadSolutions(); });
    var pills = document.getElementById('rvSolPills');
    if (pills) pills.addEventListener('click', function (e) {
      var el = e.target.closest ? e.target.closest('.rv-pill') : null;
      if (!el) return;
      e.preventDefault();
      var k = el.getAttribute('data-pill');
      var item = null;
      SOL_PILLS.forEach(function (x) { if (x.k === k) item = x; });
      if (!item) return;
      st.pill = item.k; st.status = item.status; st.vis = item.vis; st.page = 1;
      loadSolutions();
    });
  }

  function renderSolPills(counts) {
    var host = document.getElementById('rvSolPills');
    if (!host) return;
    var cur = solPill();
    host.innerHTML = SOL_PILLS.map(function (p) {
      var n = p.k === 'all' ? counts.total : (p.k === 'visible' ? counts.visible : (counts[p.k] || 0));
      return '<a class="rv-pill' + (cur === p.k ? ' on' : '') + '" data-pill="' + p.k + '">'
        + esc(p.label) + ' <b>' + (n == null ? 0 : n) + '</b></a>';
    }).join('');
  }

  function solVisText(r) {
    if (r.artVis === 1) return badge('visible', '前台展示');
    if (r.artVis === 0) return badge('hidden', '前台已隐藏');
    if (r.artVis === -1) return badge('pending', '未公开');
    return badge('ignored', '无前台帖');
  }

  function solRow(r) {
    var statusBadge = badge(r.status, SOL_STATUS_LABEL[r.status] || r.status);
    var acts = [];
    if (r.status !== 'accepted') acts.push({ act: 'accept', id: r.id, label: '通过' });
    if (r.status !== 'rejected') acts.push({ act: 'reject', id: r.id, label: '驳回', cls: 'neg' });
    if (r.articleId && r.artVis !== 1 && r.status === 'accepted') acts.push({ act: 'publish', id: r.id, aid: r.articleId, label: '上架' });
    if (r.articleId && r.artVis === 1) acts.push({ act: 'unpublish', id: r.id, aid: r.articleId, label: '下架', cls: 'warn' });
    var links = '<a class="rv-link" href="/solution/' + r.id + '" target="_blank" rel="noopener">详情</a>'
      + '<span class="rv-mut"> · </span><a class="rv-link" href="/solution/' + r.id + '/edit" target="_blank" rel="noopener">编辑</a>';
    return '<tr>'
      + '<td class="rv-soltitle">'
      + '<details class="rv-details" data-sol="' + r.id + '">'
      + '<summary>' + esc(r.title) + ' <span class="rv-mut">#' + r.id + '</span></summary>'
      + '<div class="rv-full-scroll"><pre class="rv-full-content" data-loaded="0">加载中…</pre></div>'
      + '</details>'
      + (r.rejectReason ? '<div class="rv-rej">驳回理由：' + esc(r.rejectReason) + '</div>' : '')
      + '</td>'
      + '<td>' + (r.problemId
        ? '<a class="rv-link" href="/problem/' + r.problemId + '" target="_blank" rel="noopener">#' + r.problemId + '</a>'
          + '<div class="rv-mut rv-clamp">' + esc(r.problemTitle || '') + '</div>'
        : '<span class="rv-mut">—</span>') + '</td>'
      + '<td><a class="rv-link" href="/user/' + r.userId + '" target="_blank" rel="noopener">'
      + esc(r.username || ('UID ' + r.userId)) + '</a></td>'
      + '<td class="rv-nowrap rv-mut">' + r.views + ' · ' + r.comments + '</td>'
      + '<td class="rv-nowrap rv-mut">' + esc(fmtTime(r.publicTime)) + '</td>'
      + '<td>' + statusBadge + '<div class="rv-solvis">' + solVisText(r) + '</div></td>'
      + '<td class="rv-nowrap">' + actionsCell(acts) + '<div class="rv-sollinks">' + links + '</div></td>'
      + '</tr>';
  }

  function bindSolDetails() {
    els.body.querySelectorAll('.rv-details[data-sol]').forEach(function (dt) {
      dt.addEventListener('toggle', function () {
        if (!dt.open) return;
        var pre = dt.querySelector('.rv-full-content');
        if (!pre || pre.getAttribute('data-loaded') === '1') return;
        pre.setAttribute('data-loaded', '1');
        api('GET', '/teacher/admin/review/api/solution/content?id=' + dt.getAttribute('data-sol')).then(function (r) {
          pre.textContent = (r.ok && r.row && r.row.content) ? r.row.content : '(无内容)';
        });
      });
    });
  }

  function loadSolutions() {
    var st = state.solutions;
    api('GET', '/teacher/admin/review/api/solutions?status=' + encodeURIComponent(st.status)
      + '&vis=' + encodeURIComponent(st.vis || '')
      + '&q=' + encodeURIComponent(st.q) + '&page=' + st.page).then(function (d) {
      var wrap = document.getElementById('rvSolTable');
      if (!wrap) return;
      if (!d.ok) { wrap.innerHTML = '<p class="rv-empty-txt">' + esc(d.error || '加载失败') + '</p>'; return; }
      var c = d.counts || {};
      renderSolPills(c);
      var stats = document.getElementById('rvSolStats');
      if (stats) {
        stats.innerHTML = [
          ['题解总数', c.total], ['已通过', c.accepted], ['已驳回', c.rejected],
          ['待审', c.pending], ['前台展示', c.visible]
        ].map(function (it) {
          return '<span class="rv-stat">' + esc(it[0]) + '：<b>' + esc(String(it[1] == null ? 0 : it[1])) + '</b></span>';
        }).join('');
      }
      var cnt = document.getElementById('rvSolCount');
      if (cnt) cnt.textContent = d.total ? '（' + d.total + '）' : '';
      var rows = d.rows || [];
      var pagerHost = document.getElementById('rvSolPager');
      if (!rows.length) {
        wrap.innerHTML = '<p class="rv-empty-txt">没有符合条件的题解。</p>';
        if (pagerHost) pagerHost.innerHTML = '';
        return;
      }
      wrap.innerHTML = '<div class="rv-table-wrap"><table class="rv-table rv-soltable">'
        + '<colgroup><col><col style="width:190px"><col style="width:120px"><col style="width:88px">'
        + '<col style="width:118px"><col style="width:118px"><col style="width:180px"></colgroup>'
        + '<thead><tr><th>标题（点击展开全文）</th><th>所属题目</th><th>作者</th>'
        + '<th>浏览 · 评论</th><th>时间</th><th>状态</th><th>操作</th></tr></thead><tbody>'
        + rows.map(solRow).join('')
        + '</tbody></table></div>';
      bindSolDetails();
      bindActions(els.body, function (act, id, el) {
        var aid = el.getAttribute('data-aid');
        if (act === 'accept' || act === 'reject') {
          var body = { id: Number(id), status: act === 'accept' ? 'accepted' : 'rejected' };
          if (act === 'reject') {
            var reason = window.prompt('驳回理由（会展示给作者）：', '内容不符合题解规范');
            if (reason === null) return;
            body.reason = reason;
          } else if (!window.confirm('通过题解 #' + id + '？通过后会自动上架到前台题解板块并私信作者。')) {
            return;
          }
          api('POST', '/teacher/admin/review/solution/status', body).then(function (r) {
            toast(r.ok ? '题解 #' + id + ' 已' + (act === 'accept' ? '通过' : '驳回') : (r.error || '操作失败'), r.ok ? 'ok' : 'err');
            loadOverview(); loadSolutions();
          });
          return;
        }
        if (act === 'publish' || act === 'unpublish') {
          var visible = act === 'publish';
          if (!visible && !window.confirm('下架后前台题解板块不再显示这条题解（内容与评论保留）。确定吗？')) return;
          api('POST', '/teacher/admin/review/article/visibility', { id: Number(aid), visible: visible }).then(function (r) {
            toast(r.ok ? (visible ? '已上架到前台' : '已下架') : (r.error || '操作失败'), r.ok ? 'ok' : 'err');
            loadSolutions();
          });
        }
      });
      if (pagerHost) {
        pager(pagerHost, d.total, d.page, d.pageSize, function (p) { st.page = p; loadSolutions(); });
      }
    });
  }

  /* ---------------------------------------------------------- 题解加精 */

  var FEAT_PILLS = [
    { k: 'all', label: '全部题解' },
    { k: 'featured', label: '仅精华' },
    { k: 'suggest', label: 'AI 建议加精' },
    { k: 'unreviewed', label: '未评审' }
  ];

  function renderFeatured() {
    app.classList.add('rv-qmode');
    els.body.innerHTML = featMainCard() + (IS_ALL ? featSettingsCard() : '')
      + featListCard() + featRecentCard();
    bindFeatEvents();
    loadFeatured();
    if (IS_ALL) loadFeatSettings();
    loadFeatRecent();
  }

  function featMainCard() {
    return '<div class="rv-card rv-sec">'
      + '<div class="rv-sec-hd"><h1 class="rv-sec-title">题解加精</h1>'
      + '<div class="rv-sec-tools">'
      + '<a class="rv-btn mini" href="/discussion/solutions" target="_blank" rel="noopener">前台题解板块</a>'
      + '<a class="rv-btn mini" href="/teacher/admin/review/solutions">全部题解</a>'
      + '<a class="rv-btn mini" href="/teacher/admin">返回管理后台</a>'
      + '</div></div>'
      + '<div class="rv-sec-bd">'
      + '<p class="rv-desc">精华题解在前台「全部题解」列表置顶并带红色「精华」标签。AI 评审只给参考分与建议，不会自动加精；加精与否由你决定，可随时取消。</p>'
      + '<p class="rv-statsline" id="rvFeatStats"><span class="rv-mut">统计加载中…</span></p>'
      + '</div></div>';
  }

  function featSettingsCard() {
    return '<div class="rv-card rv-sec">'
      + '<div class="rv-sec-hd"><h2 class="rv-sec-title">加精设置</h2>'
      + '<div class="rv-sec-tools"><span class="rv-mut" id="rvFeatModelInfo"></span></div></div>'
      + '<div class="rv-sec-bd">'
      + '<p class="rv-desc">提示词必须要求模型只输出 JSON 对象（score / reason / suggest）。留空 = 使用内置默认，以后内置提示词升级会自动跟随。</p>'
      + '<div class="rv-featrow">'
      + '<label class="rv-featf">模型<input type="text" id="rvFeatModel" placeholder="留空跟随全局审核模型"></label>'
      + '<label class="rv-featf rv-featf-num">通过分数<input type="number" id="rvFeatPass" min="0" max="100" step="1"></label>'
      + '<button class="rv-btn primary" id="rvFeatSave">保存加精设置</button>'
      + '</div>'
      + '<textarea id="rvFeatPrompt" class="rv-feat-prompt" placeholder="自定义评审提示词（留空使用内置默认）"></textarea>'
      + '<details class="rv-feat-def"><summary>查看内置默认提示词</summary><pre id="rvFeatDefPrompt">加载中…</pre></details>'
      + '</div></div>';
  }

  function featListCard() {
    return '<div class="rv-card rv-sec">'
      + '<div class="rv-sec-hd"><h2 class="rv-sec-title">题解列表<span class="rv-sub" id="rvFeatCount"></span></h2>'
      + '<div class="rv-sec-tools">'
      + '<input type="text" id="rvFeatQ" class="rv-solq" placeholder="标题 / 题目 / 作者 / id">'
      + '<button class="rv-btn mini" id="rvFeatGo">查询</button>'
      + '<button class="rv-btn mini" id="rvFeatRefresh">刷新</button>'
      + '</div></div>'
      + '<div class="rv-sec-bd">'
      + '<div class="rv-pills" id="rvFeatPills"></div>'
      + '<div id="rvFeatTable"><div class="rv-loading"><i class="spinner loading icon"></i> 加载中…</div></div>'
      + '<div id="rvFeatPager"></div>'
      + '</div></div>';
  }

  function featRecentCard() {
    return '<div class="rv-card rv-sec">'
      + '<div class="rv-sec-hd"><h2 class="rv-sec-title">最近评审记录</h2>'
      + '<div class="rv-sec-tools"><span class="rv-mut">AI 评审与手动加精都记在这里</span></div></div>'
      + '<div class="rv-sec-bd"><div id="rvFeatRecent"><div class="rv-loading"><i class="spinner loading icon"></i> 加载中…</div></div></div>'
      + '</div>';
  }

  function bindFeatEvents() {
    var st = state.featured;
    var q = document.getElementById('rvFeatQ');
    if (q) {
      q.value = st.q || '';
      bindToolbarSearch(q, function () { st.q = q.value.trim(); st.page = 1; loadFeatured(); });
    }
    var go = document.getElementById('rvFeatGo');
    if (go) go.addEventListener('click', function () {
      st.q = document.getElementById('rvFeatQ').value.trim(); st.page = 1; loadFeatured();
    });
    var rf = document.getElementById('rvFeatRefresh');
    if (rf) rf.addEventListener('click', function () { loadFeatured(); });
    var pills = document.getElementById('rvFeatPills');
    if (pills) pills.addEventListener('click', function (e) {
      var el = e.target.closest ? e.target.closest('.rv-pill') : null;
      if (!el) return;
      e.preventDefault();
      st.pill = el.getAttribute('data-pill');
      st.only = st.pill === 'featured';
      st.page = 1;
      loadFeatured();
    });
    var save = document.getElementById('rvFeatSave');
    if (save) save.addEventListener('click', function () {
      if (save.disabled) return;
      save.disabled = true;
      api('POST', '/teacher/admin/review/api/featured/settings', {
        model: document.getElementById('rvFeatModel').value.trim(),
        passScore: Number(document.getElementById('rvFeatPass').value),
        promptFeature: document.getElementById('rvFeatPrompt').value
      }).then(function (d) {
        save.disabled = false;
        toast(d.ok ? '加精设置已保存' : (d.error || '保存失败'), d.ok ? 'ok' : 'err');
        if (d.ok) { loadFeatSettings(); loadFeatured(); }
      });
    });
  }

  function featPillsHtml(counts) {
    return FEAT_PILLS.map(function (p) {
      var n = p.k === 'all' ? counts.total
        : (p.k === 'featured' ? counts.featured
          : (p.k === 'suggest' ? counts.suggest : counts.unreviewed));
      return '<a class="rv-pill' + (state.featured.pill === p.k ? ' on' : '') + '" data-pill="' + p.k + '">'
        + esc(p.label) + '<span class="rv-mut"> ' + (n == null ? 0 : n) + '</span></a>';
    }).join('');
  }

  function loadFeatured() {
    var st = state.featured;
    api('GET', '/teacher/admin/review/api/featured?pill=' + encodeURIComponent(st.pill)
      + '&q=' + encodeURIComponent(st.q) + '&page=' + st.page).then(function (d) {
      if (!d.ok || state.page !== 'featured') {
        var t = document.getElementById('rvFeatTable');
        if (t) t.innerHTML = '<div class="rv-empty">' + esc(d.error || '加载失败') + '</div>';
        return;
      }
      var counts = d.counts || {};
      var stats = document.getElementById('rvFeatStats');
      if (stats) {
        stats.innerHTML = [
          ['共', (counts.total || 0) + ' 篇'],
          ['精华', counts.featured || 0],
          ['已评审', counts.reviewed || 0],
          ['AI 建议加精', counts.suggest || 0],
          ['未评审', counts.unreviewed || 0],
          ['平均分', counts.avgScore == null ? '—' : counts.avgScore],
          ['通过分数', counts.passScore == null ? 80 : counts.passScore]
        ].map(function (it) {
          return '<span class="rv-stat">' + esc(it[0]) + '：<b>' + esc(String(it[1])) + '</b></span>';
        }).join('');
      }
      var pills = document.getElementById('rvFeatPills');
      if (pills) pills.innerHTML = featPillsHtml(counts);
      var cnt = document.getElementById('rvFeatCount');
      if (cnt) cnt.textContent = '共 ' + (d.total || 0) + ' 篇';

      var rows = d.rows || [];
      var host = document.getElementById('rvFeatTable');
      if (!rows.length) {
        host.innerHTML = '<div class="rv-empty">没有符合条件的题解。</div>';
      } else {
        host.innerHTML = '<div class="rv-table-wrap"><table class="rv-table">'
          + '<colgroup><col style="width:112px"><col style="width:150px"><col><col style="width:120px">'
          + '<col style="width:150px"><col style="width:130px"></colgroup><thead><tr>'
          + '<th>发布</th><th>题目</th><th>题解</th><th>作者</th><th>AI 评审</th><th>操作</th></tr></thead><tbody>'
          + rows.map(function (r) {
            var scoreCell = r.score != null
              ? '<b>' + r.score + ' 分</b>'
                + (r.reason ? '<div class="rv-mut rv-clamp">' + esc(r.reason) + '</div>' : '')
                + (r.reviewedAt ? '<div class="rv-mut">' + esc(r.reviewedAt) + '</div>' : '')
              : '<span class="rv-mut">未评审</span>';
            var acts = [
              { act: 'review', id: r.id, label: 'AI 评审', cls: 'warn' },
              r.featured
                ? { act: 'unfeature', id: r.id, label: '取消精华', cls: 'neg' }
                : { act: 'feature', id: r.id, label: '设为精华', cls: '' }
            ];
            return '<tr>'
              + '<td class="rv-mut rv-nowrap">' + fmtTime(r.publicTime) + '</td>'
              + '<td><a class="rv-link" href="/problem/' + r.problemId + '" target="_blank" rel="noopener">#' + r.problemId + '</a>'
              + '<div class="rv-mut rv-clamp">' + esc(r.problemTitle) + '</div></td>'
              + '<td class="rv-clamp">' + (r.featured ? badge('featured', '精华') : '')
              + '<a href="/solution/' + r.id + '" target="_blank" rel="noopener">' + esc(r.title) + '</a>'
              + '<div class="rv-mut">' + esc(r.excerpt) + '</div></td>'
              + '<td class="rv-nowrap">' + esc(r.username || ('UID ' + r.userId))
              + (r.likes ? '<div class="rv-mut" title="点赞">▲ ' + r.likes + '</div>' : '') + '</td>'
              + '<td>' + scoreCell + '</td>'
              + '<td class="rv-nowrap">' + actionsCell(acts) + '</td>'
              + '</tr>';
          }).join('')
          + '</tbody></table></div>';
      }
      bindActions(host, function (act, id) {
        if (act === 'review') {
          toast('AI 评审中…（约 10~30 秒）');
          api('POST', '/teacher/admin/review/feature/review', { id: Number(id) }).then(function (r) {
            if (!r.ok) { toast(r.error || '评审失败', 'err'); return; }
            toast('评审完成：' + (r.score == null ? '无评分' : r.score + ' 分') + '（' + (r.suggest === 'feature' ? '建议加精' : '建议保持') + '）', 'ok');
            loadFeatured(); loadFeatRecent(); loadOverview();
          });
        } else if (act === 'feature' || act === 'unfeature') {
          var feat = act === 'feature';
          if (feat && !window.confirm('把题解 #' + id + ' 设为精华？前台列表会置顶并加「精华」标签。')) return;
          api('POST', '/teacher/admin/review/feature/set', { id: Number(id), featured: feat }).then(function (r) {
            toast(r.ok ? (feat ? '已设为精华' : '已取消精华') : (r.error || '操作失败'), r.ok ? 'ok' : 'err');
            if (r.ok) { loadFeatured(); loadFeatRecent(); loadOverview(); }
          });
        }
      });
      pager(document.getElementById('rvFeatPager'), d.total, d.page, d.pageSize, function (p) {
        st.page = p; loadFeatured();
      });
    });
  }

  function loadFeatSettings() {
    api('GET', '/teacher/admin/review/api/featured/settings').then(function (d) {
      if (!d.ok || state.page !== 'featured') return;
      var c = d.config || {}, def = d.defaults || {};
      var model = document.getElementById('rvFeatModel');
      var pass = document.getElementById('rvFeatPass');
      var prompt = document.getElementById('rvFeatPrompt');
      var info = document.getElementById('rvFeatModelInfo');
      var defBox = document.getElementById('rvFeatDefPrompt');
      if (model) model.value = c.model || '';
      if (pass) pass.value = (c.passScore == null ? def.passScore : c.passScore);
      if (prompt) prompt.value = c.promptFeature || '';
      if (info) info.textContent = '当前服务商 ' + (def.providerLabel || '—') + ' · 默认模型 ' + (def.model || '—');
      if (defBox) defBox.textContent = def.prompt || '';
    });
  }

  function loadFeatRecent() {
    api('GET', '/teacher/admin/review/api/featured/recent').then(function (d) {
      if (!d.ok || state.page !== 'featured') return;
      var host = document.getElementById('rvFeatRecent');
      if (!host) return;
      var rows = d.rows || [];
      if (!rows.length) {
        host.innerHTML = '<div class="rv-empty">还没有评审记录。点列表里的「AI 评审」开始第一篇。</div>';
        return;
      }
      host.innerHTML = '<div class="rv-table-wrap"><table class="rv-table">'
        + '<colgroup><col style="width:120px"><col><col style="width:120px">'
        + '<col style="width:80px"><col style="width:110px"><col style="width:150px"></colgroup><thead><tr>'
        + '<th>时间</th><th>题解</th><th>作者</th><th>评分</th><th>精华</th><th>AI 结论</th></tr></thead><tbody>'
        + rows.map(function (r) {
          return '<tr>'
            + '<td class="rv-mut rv-nowrap">' + esc(r.time || '—') + '</td>'
            + '<td class="rv-clamp">' + (r.problemId ? '<a class="rv-link" href="/problem/' + r.problemId + '" target="_blank" rel="noopener">#' + r.problemId + '</a> ' : '')
            + '<a href="/solution/' + r.id + '" target="_blank" rel="noopener">' + esc(r.title) + '</a></td>'
            + '<td class="rv-nowrap">' + esc(r.username || ('UID ' + r.userId)) + '</td>'
            + '<td>' + (r.score == null ? '<span class="rv-mut">—</span>' : '<b>' + r.score + '</b>') + '</td>'
            + '<td>' + (r.featured ? badge('featured', '精华') : '<span class="rv-mut">未加精</span>') + '</td>'
            + '<td class="rv-clamp">' + esc(r.reason || '—') + '</td>'
            + '</tr>';
        }).join('')
        + '</tbody></table></div>';
    });
  }

  /* ---------------------------------------------------------- 题目讨论 */

  var DISC_PILLS = [
    { k: 'all', label: '全部讨论' },
    { k: 'problems', label: '题目讨论' },
    { k: 'solutions', label: '题解讨论' },
    { k: 'global', label: '全局讨论' },
    { k: 'hidden', label: '已隐藏' }
  ];

  function renderDiscussion() {
    app.classList.add('rv-qmode');
    els.body.innerHTML = discMainCard() + discListCard();
    bindDiscEvents();
    loadDiscussion();
  }

  function discMainCard() {
    return '<div class="rv-card rv-sec">'
      + '<div class="rv-sec-hd"><h1 class="rv-sec-title">题目讨论</h1>'
      + '<div class="rv-sec-tools">'
      + '<a class="rv-btn mini" href="/discussion/global" target="_blank" rel="noopener">全部讨论</a>'
      + '<a class="rv-btn mini" href="/discussion/problems" target="_blank" rel="noopener">题目讨论板块</a>'
      + '<a class="rv-btn mini" href="/teacher/admin">返回管理后台</a>'
      + '</div></div>'
      + '<div class="rv-sec-bd">'
      + '<p class="rv-desc">这里汇总所有题目页面内的讨论，另有迁移过来的题解讨论与全局讨论。隐藏不删帖：正文与回复都保留，只在前台不可见，可随时恢复。</p>'
      + '<p class="rv-statsline" id="rvDiscStats"><span class="rv-mut">统计加载中…</span></p>'
      + '</div></div>';
  }

  function discListCard() {
    return '<div class="rv-card rv-sec">'
      + '<div class="rv-sec-hd"><h2 class="rv-sec-title">讨论列表<span class="rv-sub" id="rvDiscCount"></span></h2>'
      + '<div class="rv-sec-tools">'
      + '<input type="text" id="rvDiscQ" class="rv-solq" placeholder="标题 / 正文 / 题目 / 作者 / id">'
      + '<button class="rv-btn mini" id="rvDiscGo">查询</button>'
      + '<button class="rv-btn mini" id="rvDiscRefresh">刷新</button>'
      + '</div></div>'
      + '<div class="rv-sec-bd">'
      + '<div class="rv-pills" id="rvDiscPills"></div>'
      + '<div id="rvDiscTable"><div class="rv-loading"><i class="spinner loading icon"></i> 加载中…</div></div>'
      + '<div id="rvDiscPager"></div>'
      + '</div></div>';
  }

  function bindDiscEvents() {
    var st = state.discussion;
    var q = document.getElementById('rvDiscQ');
    if (q) {
      q.value = st.q || '';
      bindToolbarSearch(q, function () { st.q = q.value.trim(); st.page = 1; loadDiscussion(); });
    }
    var go = document.getElementById('rvDiscGo');
    if (go) go.addEventListener('click', function () {
      st.q = document.getElementById('rvDiscQ').value.trim(); st.page = 1; loadDiscussion();
    });
    var rf = document.getElementById('rvDiscRefresh');
    if (rf) rf.addEventListener('click', function () { loadDiscussion(); });
    var pills = document.getElementById('rvDiscPills');
    if (pills) pills.addEventListener('click', function (e) {
      var el = e.target.closest ? e.target.closest('.rv-pill') : null;
      if (!el) return;
      e.preventDefault();
      st.pill = el.getAttribute('data-pill');
      st.page = 1;
      loadDiscussion();
    });
  }

  function discPillsHtml(counts) {
    return DISC_PILLS.map(function (p) {
      var n = p.k === 'all' ? counts.total
        : (p.k === 'problems' ? counts.problems
          : (p.k === 'solutions' ? counts.solutions
            : (p.k === 'global' ? counts.global : counts.hidden)));
      return '<a class="rv-pill' + (state.discussion.pill === p.k ? ' on' : '') + '" data-pill="' + p.k + '">'
        + esc(p.label) + '<span class="rv-mut"> ' + (n == null ? 0 : n) + '</span></a>';
    }).join('');
  }

  function discRow(r) {
    var hidden = r.isPublic <= 0;
    var tags = '';
    if (hidden) tags += badge('hidden', '已隐藏');
    if (r.isSolutionPost) tags += '<span class="rv-dtag">题解帖</span>';
    var scope = '';
    if (r.problemId) {
      scope = '<span class="rv-dpid"><a href="/problem/' + r.problemId + '" target="_blank" rel="noopener">#'
        + r.problemId + '</a> ' + esc((r.problemTitle || '').slice(0, 24)) + '</span>'
        + '<span class="rv-mut"> · </span>';
    } else if (!r.isSolutionPost) {
      scope = '<span class="rv-dtag">全局</span>';
    }
    var last = r.lastReply
      ? esc(r.lastReply.username || ('UID ' + r.lastReply.userId)) + ' · ' + fmtTime(r.lastReply.time)
      : '暂无回复';
    return '<tbody class="rv-dgroup">'
      + '<tr>'
      + '<td class="rv-dstat" rowspan="2"><span class="rv-ddot ' + esc(r.fresh) + '" title="'
      + (r.fresh === 'hot' ? '3 天内有回复' : (r.fresh === 'warm' ? '7 天内有回复' : '更久无回复')) + '"></span></td>'
      + '<td class="rv-dtitle">' + tags
      + scope
      + '<a class="rv-dlink" href="/article/' + r.id + '" target="_blank" rel="noopener">' + esc(r.title) + '</a>'
      + '</td>'
      + '<td class="rv-dnum" rowspan="2" title="回复数"><i class="comment outline icon"></i>' + (r.comments || 0) + '</td>'
      + '<td class="rv-dact" rowspan="2">' + actionsCell([
        hidden
          ? { act: 'show', id: r.id, label: '恢复显示', cls: '' }
          : { act: 'hide', id: r.id, label: '隐藏', cls: 'neg' }
      ]) + '</td>'
      + '</tr>'
      + '<tr>'
      + '<td class="rv-dmeta">'
      + '<span>' + esc(r.username || ('UID ' + r.userId)) + '</span>'
      + '<span class="rv-mut"> · 最后回复 </span>' + last
      + '<span class="rv-mut"> · 发帖 </span>' + fmtTime(r.publicTime)
      + '<span class="rv-mut"> · </span>' + (r.views || 0) + '<span class="rv-mut"> 浏览</span>'
      + '</td>'
      + '</tr>'
      + '</tbody>';
  }

  function loadDiscussion() {
    var st = state.discussion;
    api('GET', '/teacher/admin/review/api/discussion?type=' + encodeURIComponent(st.pill)
      + '&q=' + encodeURIComponent(st.q) + '&page=' + st.page).then(function (d) {
      if (state.page !== 'discussion') return;
      var host = document.getElementById('rvDiscTable');
      if (!host) return;
      if (!d.ok) {
        host.innerHTML = '<div class="rv-empty">' + esc(d.error || '加载失败') + '</div>';
        return;
      }
      var counts = d.counts || {};
      var stats = document.getElementById('rvDiscStats');
      if (stats) {
        stats.innerHTML = [
          ['共', (counts.total || 0) + ' 篇'],
          ['显示中', counts.visible || 0],
          ['题目讨论', counts.problems || 0],
          ['题解讨论', counts.solutions || 0],
          ['全局讨论', counts.global || 0],
          ['已隐藏', counts.hidden || 0]
        ].map(function (it) {
          return '<span class="rv-stat">' + esc(it[0]) + '：<b>' + esc(String(it[1])) + '</b></span>';
        }).join('');
      }
      var pills = document.getElementById('rvDiscPills');
      if (pills) pills.innerHTML = discPillsHtml(counts);
      var cnt = document.getElementById('rvDiscCount');
      if (cnt) cnt.textContent = '共 ' + (d.total || 0) + ' 篇';

      var rows = d.rows || [];
      if (!rows.length) {
        host.innerHTML = '<div class="rv-empty">没有符合条件的讨论帖。</div>';
      } else {
        host.innerHTML = '<div class="rv-dtable-wrap"><table class="rv-dtable">'
          + '<colgroup><col style="width:44px"><col><col style="width:88px"><col style="width:104px"></colgroup>'
          + '<thead><tr><th></th><th>标题 / 作者</th><th>回复</th><th>操作</th></tr></thead>'
          + rows.map(discRow).join('')
          + '</table></div>';
      }
      bindActions(host, function (act, id) {
        var visible = act === 'show';
        if (!visible && !window.confirm('确定隐藏讨论帖 #' + id + '？帖子不会物理删除，可随时恢复。')) return;
        api('POST', '/teacher/admin/review/article/visibility', { id: Number(id), visible: visible }).then(function (r) {
          toast(r.ok ? (visible ? '已恢复显示' : '已隐藏') : (r.error || '操作失败'), r.ok ? 'ok' : 'err');
          if (r.ok) { loadOverview(); loadDiscussion(); }
        });
      });
      pager(document.getElementById('rvDiscPager'), d.total, d.page, d.pageSize, function (p) {
        st.page = p; loadDiscussion();
      });
    });
  }

  /* ---------------------------------------------------------- 全部剪贴板 */

  function renderPastes() {
    app.classList.add('rv-qmode');
    els.body.innerHTML = pasteCard();
    bindPasteEvents();
    loadPastes();
  }

  function pasteCard() {
    return '<div class="rv-card rv-sec">'
      + '<div class="rv-sec-hd"><h1 class="rv-sec-title">全部剪贴板<span class="rv-sub" id="rvPasteCount"></span></h1>'
      + '<div class="rv-sec-tools">'
      + '<input type="text" id="rvPasteQ" class="rv-solq" placeholder="标题 / 作者 / id">'
      + '<button class="rv-btn mini" id="rvPasteGo">查询</button>'
      + '<button class="rv-btn mini" id="rvPasteRefresh">刷新</button>'
      + '</div></div>'
      + '<div class="rv-sec-bd">'
      + '<p class="rv-desc">含私有剪贴板。删除为物理删除，内容与历史都不可恢复；点标题可查看正文。</p>'
      + '<div id="rvPasteTable"><div class="rv-loading"><i class="spinner loading icon"></i> 加载中…</div></div>'
      + '<div id="rvPastePager"></div>'
      + '</div></div>';
  }

  function bindPasteEvents() {
    var st = state.pastes;
    var q = document.getElementById('rvPasteQ');
    if (q) {
      q.value = st.q || '';
      bindToolbarSearch(q, function () { st.q = q.value.trim(); st.page = 1; loadPastes(); });
    }
    var go = document.getElementById('rvPasteGo');
    if (go) go.addEventListener('click', function () {
      st.q = document.getElementById('rvPasteQ').value.trim(); st.page = 1; loadPastes();
    });
    var rf = document.getElementById('rvPasteRefresh');
    if (rf) rf.addEventListener('click', function () { loadPastes(); });
  }

  function loadPastes() {
    var st = state.pastes;
    api('GET', '/teacher/admin/review/api/pastes?q=' + encodeURIComponent(st.q) + '&page=' + st.page).then(function (d) {
      if (state.page !== 'pastes') return;
      var host = document.getElementById('rvPasteTable');
      if (!host) return;
      if (!d.ok) {
        host.innerHTML = '<div class="rv-empty">' + esc(d.error || '加载失败') + '</div>';
        return;
      }
      var cnt = document.getElementById('rvPasteCount');
      if (cnt) cnt.textContent = '共 ' + (d.total || 0) + ' 个';

      var rows = d.rows || [];
      if (!rows.length) {
        host.innerHTML = '<div class="rv-empty">没有找到剪贴板。</div>';
      } else {
        host.innerHTML = '<div class="rv-table-wrap"><table class="rv-table">'
          + '<colgroup><col style="width:150px"><col><col style="width:130px">'
          + '<col style="width:90px"><col style="width:130px"></colgroup><thead><tr>'
          + '<th>操作</th><th>标题</th><th>所有者</th><th>可见性</th><th>最后更新</th></tr></thead><tbody>'
          + rows.map(function (r) {
            return '<tr>'
              + '<td class="rv-nowrap">' + actionsCell([
                { act: 'view', id: r.id, label: '查看', cls: '' },
                { act: 'edit', id: r.id, label: '编辑', cls: '' },
                { act: 'del', id: r.id, label: '删除', cls: 'neg' }
              ]) + '</td>'
              + '<td><a class="rv-title" href="/paste/' + esc(r.id) + '" target="_blank" rel="noopener">' + esc(r.title) + '</a></td>'
              + '<td class="rv-nowrap">' + esc(r.username || ('UID ' + r.userId)) + '</td>'
              + '<td>' + (r.isPrivate ? badge('hidden', '私有') : badge('visible', '公开')) + '</td>'
              + '<td class="rv-nowrap rv-mut">' + esc(fmtTime(r.updateTs)) + '</td>'
              + '</tr>';
          }).join('')
          + '</tbody></table></div>';
      }
      bindActions(host, function (act, id) {
        if (act === 'view') { window.open('/paste/' + encodeURIComponent(id), '_blank', 'noopener'); return; }
        if (act === 'edit') { window.location.href = '/paste/' + encodeURIComponent(id) + '/edit'; return; }
        if (act !== 'del') return;
        if (!window.confirm('确定物理删除剪贴板 ' + id + '？此操作不可恢复！')) return;
        api('POST', '/teacher/admin/review/paste/delete', { id: id }).then(function (r) {
          toast(r.ok ? '已删除' : (r.error || '删除失败'), r.ok ? 'ok' : 'err');
          if (r.ok) { loadOverview(); loadPastes(); }
        });
      });
      pager(document.getElementById('rvPastePager'), d.total, d.page, d.pageSize, function (pg) {
        st.page = pg; loadPastes();
      });
    });
  }

  /* ---------------------------------------------------------- 工具条片段 */

  function toolbarHtml(items) { return '<div class="rv-toolbar">' + items.join('') + '</div>'; }
  function selectHtml(id, opts, cur) {
    return '<select id="' + id + '">' + opts.map(function (o) {
      return '<option value="' + o[0] + '"' + (o[0] === cur ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }).join('') + '</select>';
  }
  function inputHtml(id, ph, val) {
    return '<input type="text" id="' + id + '" placeholder="' + esc(ph) + '" value="' + esc(val || '') + '">';
  }
  function btnHtml(id, label, cls) {
    return '<button class="rv-btn mini ' + (cls || '') + '" id="' + id + '">' + esc(label) + '</button>';
  }

  /* ---------------------------------------------------------- 启动 */

  render();
  loadOverview();
  setInterval(loadOverview, 60000);
})();
