/* 后台 v2 · 题目管理（/admin/problems）
 *
 * 这一页只做「壳」：列表 / 筛选 / 分页由服务端渲染（buildProblemList），
 * 所有写操作都打 v1 留下的 /admin/problems/* 接口——批量、改题号、删除任务、
 * 题面直改、标签，后端那套事务顺序与迁移映射（5 张表 + training.json）原样复用。
 * 因此这里不出现任何 SQL 或迁移逻辑，只负责交互与展示。
 */
(function () {
  'use strict';

  var CFG = window.AV2_PB || {};
  var BASE = CFG.base || '/admin/problems';
  var DIFFS = CFG.diffs || [];
  var TONES = CFG.tones || ['av2-tag-blue', 'av2-tag-green', 'av2-tag-orange', 'av2-tag-teal', 'av2-tag-red', 'av2-tag-grey'];

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toneOf(name) {
    var h = 0, s = String(name == null ? '' : name);
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return TONES[h % TONES.length];
  }

  var toastEl = document.getElementById('av2Toast');
  function toast(text, isError) {
    if (!toastEl) return;
    toastEl.textContent = text;
    toastEl.className = 'av2-toast' + (isError ? ' is-error' : '');
    toastEl.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { toastEl.hidden = true; }, isError ? 6000 : 3200);
  }

  function request(method, url, body) {
    var opt = { method: method, credentials: 'same-origin', headers: {} };
    if (body !== undefined) {
      opt.headers['Content-Type'] = 'application/json';
      opt.body = JSON.stringify(body);
    }
    return fetch(url, opt).then(function (r) {
      return r.text().then(function (text) {
        var data = null;
        try { data = JSON.parse(text); } catch (e) { data = null; }
        return { ok: r.ok, status: r.status, data: data };
      });
    }).catch(function () {
      return { ok: false, status: 0, data: null };
    });
  }
  function apiError(r, fallback) {
    if (r.data && r.data.error) return r.data.error;
    if (r.status) return (fallback || '请求失败') + '：HTTP ' + r.status;
    return '网络请求失败，请检查连接';
  }

  /* ==================== 选中状态与批量条 ==================== */
  // 删除任务的状态机必须最先声明：批量条 / 选择逻辑都要读 DEL.running 来锁操作，
  // 声明晚一步，首次 syncSelection() 就会读到 undefined 抛错。
  var DEL = {
    running: false, jobId: null, total: 0, done: 0, ok: 0, fail: 0,
    startAt: 0, tick: null, poll: null, pollFail: 0,
    finished: false, stopping: false
  };


  var checkAll = document.getElementById('av2CheckAll');
  var bulkBar = document.getElementById('av2BulkBar');
  var selCount = document.getElementById('av2SelCount');
  var selTip = document.getElementById('av2SelTip');
  var bulkDiff = document.getElementById('av2BulkDiff');
  var bulkClear = document.getElementById('av2BulkClear');

  /* 批量难度下拉改成 Semantic UI 原生组件后，原生 select 会被 SUI 包进一层
     <div class="ui dropdown">，disabled / active 这些状态类都挂在外层容器上：
     只改 select.disabled 的话，下拉不会变灰、也照样能点开。 */
  var $bulkDiff = null;        // 原生 select（#av2BulkDiff）
  var $bulkDiffApi = null;     // SUI 容器：select 被包进的那层 .ui.dropdown
  var bulkDiffBusy = false;    // 程序化重置期间挡住 onChange，避免二次执行批量

  function setBulkDiffDisabled(off) {
    if (!bulkDiff) return;
    bulkDiff.disabled = !!off;
    if ($bulkDiffApi) $bulkDiffApi.toggleClass('disabled', !!off);
  }

  function resetBulkDiff() {
    if (!bulkDiff) return;
    if (!$bulkDiffApi) { bulkDiff.value = ''; return; }
    bulkDiffBusy = true;
    // clear() 会清掉内部值与选中项，但占位文字会回落成 SUI 的 "Select"，
    // 这里把中文占位补回去，和初始状态保持一致。
    $bulkDiffApi.dropdown('clear');
    $bulkDiffApi.children('.text').text('批量改难度');
    $bulkDiffApi.find('.menu .item').removeClass('active selected');
    bulkDiffBusy = false;
  }

  function rowChecks() { return $$('.av2-row-check'); }
  function selectedIds() {
    return rowChecks().filter(function (c) { return c.checked; })
      .map(function (c) { return parseInt(c.value, 10); })
      .filter(function (n) { return n > 0; });
  }

  function syncSelection() {
    var n = selectedIds().length;
    var all = rowChecks().length;
    if (selCount) selCount.textContent = n;
    if (bulkBar) bulkBar.classList.toggle('is-active', n > 0);
    $$('[data-bulk]').forEach(function (b) { b.disabled = n === 0 || DEL.running; });
    setBulkDiffDisabled(n === 0 || DEL.running);
    if (bulkClear) bulkClear.disabled = n === 0;
    if (selTip) selTip.hidden = n > 0;
    if (checkAll) {
      checkAll.checked = all > 0 && n === all;
      checkAll.indeterminate = n > 0 && n < all;
    }
    rowChecks().forEach(function (c) {
      var tr = c.closest('tr');
      if (tr) tr.classList.toggle('is-selected', c.checked);
    });
  }

  if (checkAll) {
    checkAll.addEventListener('change', function () {
      if (DEL.running) return;
      rowChecks().forEach(function (c) { c.checked = checkAll.checked; });
      syncSelection();
    });
  }
  document.addEventListener('change', function (e) {
    if (e.target && e.target.classList && e.target.classList.contains('av2-row-check')) syncSelection();
  });
  if (bulkClear) {
    bulkClear.addEventListener('click', function () {
      rowChecks().forEach(function (c) { c.checked = false; });
      syncSelection();
    });
  }
  syncSelection();

  /* ==================== 单题：状态 / 难度 ==================== */

  function pubHtml(pid, v) {
    if (Number(v) === 1) {
      return '<button type="button" class="av2-tag av2-tag-green av2-pub" data-id="' + pid + '" title="全站公开。点击设为未公开">公开</button>';
    }
    if (Number(v) === 2) {
      return '<button type="button" class="av2-tag av2-tag-blue av2-pub" data-id="' + pid + '" title="班级公开：仅所属班级可见。点击设为未公开">班级</button>';
    }
    return '<button type="button" class="av2-tag av2-tag-red av2-pub" data-id="' + pid + '" title="未公开：学生不可见。点击设为全站公开">未公开</button>';
  }

  var PUB_BUSY = false;
  document.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('.av2-pub') : null;
    if (!btn) return;
    e.preventDefault();
    if (DEL.running || PUB_BUSY) return;
    var pid = parseInt(btn.getAttribute('data-id'), 10);
    if (!(pid > 0)) return;
    PUB_BUSY = true;
    btn.style.opacity = '.45';
    request('POST', BASE + '/' + pid + '/toggle_public').then(function (r) {
      if (!r.ok || !r.data || !r.data.ok) {
        toast(apiError(r, '切换状态失败'), true);
        btn.style.opacity = '';
        return;
      }
      btn.outerHTML = pubHtml(pid, r.data.is_public);
      toast('题目 #' + pid + ' 已' + (Number(r.data.is_public) === 1 ? '公开' : '设为未公开'));
    }).then(function () {
      PUB_BUSY = false;
    });
  });

  document.addEventListener('change', function (e) {
    var sel = e.target;
    if (!sel || !sel.classList || !sel.classList.contains('av2-diff')) return;
    var pid = parseInt(sel.getAttribute('data-id'), 10);
    var d = parseInt(sel.value, 10);
    if (!(pid > 0) || isNaN(d)) return;
    sel.disabled = true;
    request('POST', BASE + '/batch', { action: 'set_difficulty', ids: [pid], value: d }).then(function (r) {
      if (!r.ok || !r.data || !r.data.ok || (r.data.failed && r.data.failed.length)) {
        var why = (r.data && r.data.failed && r.data.failed[0] && r.data.failed[0].reason) || apiError(r, '修改难度失败');
        toast('题目 #' + pid + '：' + why, true);
        sel.value = sel.getAttribute('data-prev') || sel.value;
        return;
      }
      toast('题目 #' + pid + ' 难度已改为「' + (DIFFS[d] || d) + '」');
    }).then(function () {
      sel.disabled = false;
      sel.setAttribute('data-prev', sel.value);
    });
  });

  /* ==================== 标签选择器（单题 / 批量 / 筛选共用） ==================== */

  var tagModal = document.getElementById('av2TagModal');
  var tagTitle = document.getElementById('av2TagTitle');
  var tagSub = document.getElementById('av2TagSub');
  var tagPicked = document.getElementById('av2TagPicked');
  var tagSearch = document.getElementById('av2TagSearch');
  var tagList = document.getElementById('av2TagList');
  var tagModeBox = document.getElementById('av2TagMode');
  var tagSave = document.getElementById('av2TagSave');

  // mode: edit（单题覆盖）| add / remove（批量加减）
  var TAGS = { mode: 'edit', pid: 0, ids: [], picked: new Map(), searched: [], busy: false };

  function renderPicked() {
    if (!TAGS.picked.size) {
      tagPicked.innerHTML = '<span class="av2-dim">还没有选任何标签</span>';
      return;
    }
    var html = '';
    TAGS.picked.forEach(function (name, id) {
      html += '<button type="button" class="av2-tag ' + toneOf(name) + ' av2-tagpick" data-drop="' + id + '" title="移除这个标签">' +
        esc(name) + ' <b>×</b></button>';
    });
    tagPicked.innerHTML = html;
  }

  function renderList() {
    if (!TAGS.searched.length) {
      tagList.innerHTML = '<div class="av2-taglist-empty">没有匹配的标签</div>';
      return;
    }
    tagList.innerHTML = TAGS.searched.map(function (t) {
      var picked = TAGS.picked.has(t.value);
      // 列表里用纯文本：200 个标签各着色时整块像彩噪，反而看不出是哪些名字
      return '<label class="av2-tagopt' + (picked ? ' is-picked' : '') + '">' +
        '<input type="checkbox" class="av2-check" value="' + t.value + '"' + (picked ? ' checked' : '') + '>' +
        '<span class="av2-tagopt-name">' + esc(t.name) + '</span></label>';
    }).join('');
  }

  var searchTimer = null;
  function loadTags(q) {
    tagList.innerHTML = '<div class="av2-taglist-empty">加载中…</div>';
    var url = '/api/v2/search/tags/' + encodeURIComponent(q || '');
    request('GET', url).then(function (r) {
      if (!r.ok || !r.data || !r.data.success) {
        tagList.innerHTML = '<div class="av2-taglist-empty">标签搜索失败，请重试</div>';
        return;
      }
      TAGS.searched = (r.data.results || []).map(function (x) {
        return { name: x.name, value: parseInt(x.value, 10) };
      });
      renderList();
    });
  }

  function openTagModal(mode, opts) {
    if (DEL.running) return;
    TAGS.mode = mode;
    TAGS.busy = false;
    TAGS.picked = new Map();
    TAGS.searched = [];
    TAGS.pid = (opts && opts.pid) || 0;
    TAGS.ids = (opts && opts.ids) || [];

    tagModeBox.hidden = mode !== 'add' && mode !== 'remove';
    if (mode === 'add' || mode === 'remove') {
      $$('button', tagModeBox).forEach(function (b) {
        b.classList.toggle('is-active', b.getAttribute('data-mode') === mode);
      });
    }
    if (mode === 'edit') {
      tagTitle.textContent = '编辑标签';
      tagSub.textContent = '题目 #' + TAGS.pid;
      (opts.tags || []).forEach(function (t) { TAGS.picked.set(parseInt(t.id, 10), t.name); });
    } else {
      tagTitle.textContent = mode === 'add' ? '批量添加标签' : '批量移除标签';
      tagSub.textContent = '已选 ' + TAGS.ids.length + ' 道题';
    }

    tagSearch.value = '';
    renderPicked();
    loadTags('');
    tagModal.hidden = false;
    setTimeout(function () { tagSearch.focus(); }, 30);
  }

  function closeTagModal() {
    tagModal.hidden = true;
    TAGS.busy = false;
  }

  document.addEventListener('click', function (e) {
    var cell = e.target.closest ? e.target.closest('.av2-tag-cell') : null;
    if (cell) {
      var pid = parseInt(cell.getAttribute('data-id'), 10);
      var tags = [];
      try { tags = JSON.parse(cell.getAttribute('data-tags') || '[]'); } catch (err) { tags = []; }
      openTagModal('edit', { pid: pid, tags: tags });
      return;
    }
    var drop = e.target.closest ? e.target.closest('[data-drop]') : null;
    if (drop && tagModal.contains(drop)) {
      TAGS.picked.delete(parseInt(drop.getAttribute('data-drop'), 10));
      renderPicked();
      renderList();
    }
  });

  if (tagPicked) {
    tagPicked.addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('av2-tagpick')) {
        e.preventDefault();
        e.target.click();
      }
    });
  }

  if (tagSearch) {
    tagSearch.addEventListener('input', function () {
      clearTimeout(searchTimer);
      var q = tagSearch.value.trim();
      searchTimer = setTimeout(function () { loadTags(q); }, 220);
    });
  }

  if (tagList) {
    tagList.addEventListener('change', function (e) {
      var cb = e.target;
      if (!cb || cb.type !== 'checkbox') return;
      var id = parseInt(cb.value, 10);
      var label = cb.closest('.av2-tagopt');
      var name = label ? label.querySelector('.av2-tag').textContent : ('#' + id);
      if (cb.checked) TAGS.picked.set(id, name);
      else TAGS.picked.delete(id);
      if (label) label.classList.toggle('is-picked', cb.checked);
      renderPicked();
    });
  }

  if (tagModeBox) {
    tagModeBox.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-mode]');
      if (!b) return;
      TAGS.mode = b.getAttribute('data-mode');
      $$('button', tagModeBox).forEach(function (x) { x.classList.toggle('is-active', x === b); });
      tagTitle.textContent = TAGS.mode === 'add' ? '批量添加标签' : '批量移除标签';
    });
  }

  function tagCellHtml(tags) {
    if (!tags.length) return '<span class="av2-dim">+ 添加标签</span>';
    var html = tags.slice(0, 2).map(function (t) {
      return '<span class="av2-tag ' + toneOf(t.name) + '">' + esc(t.name) + '</span>';
    }).join('');
    if (tags.length > 2) {
      html += '<span class="av2-tag av2-tag-grey" title="' + esc(tags.map(function (t) { return t.name; }).join('、')) + '">+' + (tags.length - 2) + '</span>';
    }
    return html;
  }

  if (tagSave) {
    tagSave.addEventListener('click', function () {
      if (TAGS.busy) return;
      var ids = Array.from(TAGS.picked.keys());
      // 批量加/去标签必须选至少一个标签
      if (!ids.length) {
        toast('请先选择标签', true);
        return;
      }
      TAGS.busy = true;
      tagSave.disabled = true;

      var done;
      if (TAGS.mode === 'edit') {
        done = request('POST', BASE + '/' + TAGS.pid + '/tags', { tag_ids: ids }).then(function (r) {
          if (!r.ok || !r.data || !r.data.ok) { toast(apiError(r, '保存标签失败'), true); return; }
          var cell = $('.av2-tag-cell[data-id="' + TAGS.pid + '"]');
          if (cell) {
            cell.innerHTML = tagCellHtml(r.data.tags || []);
            cell.setAttribute('data-tags', JSON.stringify((r.data.tags || []).map(function (t) {
              return { id: t.id, name: t.name };
            })));
          }
          closeTagModal();
          toast('题目 #' + TAGS.pid + ' 的标签已更新');
        });
      } else {
        var action = TAGS.mode === 'add' ? 'add_tags' : 'remove_tags';
        done = request('POST', BASE + '/batch', { action: action, ids: TAGS.ids, tag_ids: ids }).then(function (r) {
          if (!r.ok || !r.data || !r.data.ok) { toast(apiError(r, '批量改标签失败'), true); return; }
          var n = (r.data.success || []).length;
          var bad = (r.data.failed || []).length;
          closeTagModal();
          toast('已' + (TAGS.mode === 'add' ? '添加' : '移除') + '标签：成功 ' + n + ' 题' + (bad ? ('，失败 ' + bad + ' 题') : ''));
          setTimeout(function () { window.location.reload(); }, 700);
        });
      }
      done.then(function () { TAGS.busy = false; tagSave.disabled = false; });
    });
  }

  /* 按标签筛选已改成筛选条里的 Semantic 多选下拉（与 v1 同一交互），弹层只留单题编辑与批量加减 */

  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('[data-bulk="tags"]')) {
      var ids = selectedIds();
      if (!ids.length) return;
      openTagModal('add', { ids: ids });
    }
  });

  /* ==================== 弹层通用关闭 ==================== */

  function bindModal(id) {
    var el = document.getElementById(id);
    if (!el) return el;
    el.addEventListener('click', function (e) {
      var t = e.target;
      if (t.hasAttribute && t.hasAttribute('data-av2-close')) {
        if (id === 'av2DelModal' && DEL.running) return;   // 删除任务进行中不允许点掉
        el.hidden = true;
      }
    });
    return el;
  }
  bindModal('av2TagModal');
  bindModal('av2IdModal');
  bindModal('av2PcModal');
  bindModal('av2OpsModal');
  bindModal('av2DelModal');
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (DEL.running) return;
    ['av2TagModal', 'av2IdModal', 'av2PcModal', 'av2OpsModal'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el && !el.hidden) el.hidden = true;
    });
  });

  /* ==================== 改题号（先看影响面） ==================== */

  var idModal = document.getElementById('av2IdModal');
  var idInput = document.getElementById('av2IdInput');
  var idSub = document.getElementById('av2IdSub');
  var idState = document.getElementById('av2IdState');
  var idImpact = document.getElementById('av2IdImpact');
  var idSave = document.getElementById('av2IdSave');
  var ID = { pid: 0, oldId: 0, newId: 0, occupied: false, busy: false, timer: null };

  function impactHtml(imp) {
    var rows = [];
    rows.push('提交记录 <b>' + (imp.submissions || 0) + '</b> 条 · 讨论 <b>' + (imp.articles || 0) + '</b> · 题解 <b>' + (imp.solutions || 0) + '</b>');
    if ((imp.contests || []).length) rows.push('比赛：' + esc(imp.contests.join('、')));
    if ((imp.homeworks || []).length) rows.push('作业：' + esc(imp.homeworks.join('、')));
    if ((imp.problemLists || []).length) rows.push('题单：' + esc(imp.problemLists.join('、')));
    if (imp.trainingRefs) rows.push('训练计划里被引用 <b>' + imp.trainingRefs + '</b> 处');
    if (imp.testdataFiles) rows.push('测试数据 <b>' + imp.testdataFiles + '</b> 个文件（' + fmtBytes(imp.testdataBytes) + '）');
    if (imp.zipBytes) rows.push('数据包 ' + fmtBytes(imp.zipBytes));
    var html = rows.map(function (r) { return '<div>' + r + '</div>'; }).join('');
    if (imp.newId) {
      html += imp.occupied
        ? '<div class="is-warn">编号 #' + imp.newId + ' 已被其它题目占用，不能改到该编号。</div>'
        : '<div class="is-ok">编号 #' + imp.newId + ' 未被占用，可以迁移。</div>';
    }
    return html;
  }
  function fmtBytes(n) {
    n = Number(n) || 0;
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return (n / 1024).toFixed(1) + ' KB';
    return n + ' B';
  }

  function openIdModal(pid) {
    if (DEL.running) return;
    ID.pid = pid;
    ID.oldId = pid;
    ID.newId = 0;
    ID.occupied = false;
    ID.busy = false;
    idSub.textContent = '当前 #' + pid;
    idInput.value = '';
    idInput.min = 1;
    idImpact.hidden = true;
    idImpact.innerHTML = '';
    idSave.disabled = true;
    idState.textContent = '输入新编号后会自动预览影响面。';
    idModal.hidden = false;
    setTimeout(function () { idInput.focus(); }, 30);
    // 先拉一次影响面（不带 new_id），让人在输入前就知道这题被多少东西引用着
    request('GET', BASE + '/' + pid + '/change_id/impact').then(function (r) {
      if (!r.ok || !r.data || !r.data.ok) return;
      idImpact.innerHTML = impactHtml(r.data.impact || {});
      idImpact.hidden = false;
    });
  }

  function previewNewId() {
    var v = parseInt(idInput.value, 10);
    if (!(v > 0)) {
      idSave.disabled = true;
      ID.newId = 0;
      idState.textContent = '输入新编号后会自动预览影响面。';
      return;
    }
    if (v === ID.oldId) {
      idSave.disabled = true;
      idState.textContent = '新编号与当前编号相同。';
      return;
    }
    idState.textContent = '正在预览 #' + v + ' 的影响面…';
    request('GET', BASE + '/' + ID.pid + '/change_id/impact?new_id=' + encodeURIComponent(v)).then(function (r) {
      if (!r.ok || !r.data || !r.data.ok) {
        idSave.disabled = true;
        idState.textContent = apiError(r, '预览失败');
        return;
      }
      var imp = r.data.impact || {};
      ID.newId = v;
      ID.occupied = !!imp.occupied;
      idImpact.innerHTML = impactHtml(imp);
      idImpact.hidden = false;
      idState.textContent = ID.occupied ? '该编号已被占用' : '确认后会立即迁移，全程记录到操作日志。';
      idSave.disabled = ID.occupied;
    });
  }

  if (idInput) {
    idInput.addEventListener('input', function () {
      clearTimeout(ID.timer);
      ID.timer = setTimeout(previewNewId, 350);
    });
  }

  if (idSave) {
    idSave.addEventListener('click', function () {
      if (ID.busy || !ID.newId || ID.occupied) return;
      if (!window.confirm('确定把题目 #' + ID.oldId + ' 的编号改为 #' + ID.newId + '？\n提交、讨论、题解、比赛/作业、题单、训练、测试数据会一起迁移。')) return;
      ID.busy = true;
      idSave.disabled = true;
      idSave.textContent = '迁移中…';
      request('POST', BASE + '/' + ID.oldId + '/change_id', { new_id: ID.newId }).then(function (r) {
        if (!r.ok || !r.data || !r.data.ok) {
          toast(apiError(r, '改号失败'), true);
          return;
        }
        idModal.hidden = true;
        var warn = (r.data.warnings || []).length;
        toast('已把《' + (r.data.title || '') + '》从 #' + r.data.old_id + ' 改为 #' + r.data.new_id + (warn ? ('，' + warn + ' 项数据未迁移，见操作日志') : ''));
        setTimeout(function () { window.location.reload(); }, 900);
      }).then(function () {
        ID.busy = false;
        idSave.textContent = '确认改号';
        idSave.disabled = !ID.newId || ID.occupied;
      });
    });
  }

  document.addEventListener('dblclick', function (e) {
    var cell = e.target.closest ? e.target.closest('.av2-pid') : null;
    if (!cell) return;
    openIdModal(parseInt(cell.getAttribute('data-id'), 10));
  });
  document.addEventListener('keydown', function (e) {
    var cell = e.target.closest ? e.target.closest('.av2-pid') : null;
    if (!cell) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openIdModal(parseInt(cell.getAttribute('data-id'), 10));
    }
  });

  /* ==================== 题面直改 ==================== */

  var pcModal = document.getElementById('av2PcModal');
  var pcTitle = document.getElementById('av2PcTitle');
  var pcSub = document.getElementById('av2PcSub');
  var pcName = document.getElementById('av2PcName');
  var pcDesc = document.getElementById('av2PcDesc');
  var pcIn = document.getElementById('av2PcIn');
  var pcOut = document.getElementById('av2PcOut');
  var pcEx = document.getElementById('av2PcEx');
  var pcHint = document.getElementById('av2PcHint');
  var pcNote = document.getElementById('av2PcNote');
  var pcSave = document.getElementById('av2PcSave');
  var PC = { id: 0, busy: false, loaded: false };

  function openPc(pid) {
    if (DEL.running) return;
    PC.id = pid; PC.busy = false; PC.loaded = false;
    pcTitle.textContent = '修改题目 #' + pid;
    pcSub.textContent = '加载中…';
    [pcName, pcDesc, pcIn, pcOut, pcEx, pcHint].forEach(function (el) { el.value = ''; });
    pcNote.innerHTML = '支持 Markdown。这里只改题面文字；<b>时间/内存限制、难度、标签、公开状态、测试数据</b>请在「编辑」「数据」里改。';
    pcSave.disabled = true;
    pcModal.hidden = false;

    request('GET', BASE + '/' + pid + '/content').then(function (r) {
      if (!r.ok || !r.data || !r.data.ok) {
        pcModal.hidden = true;
        toast(apiError(r, '读取题面失败'), true);
        return;
      }
      var d = r.data;
      pcName.value = d.title || '';
      pcDesc.value = d.description || '';
      pcIn.value = d.input_format || '';
      pcOut.value = d.output_format || '';
      pcEx.value = d.example || '';
      pcHint.value = d.limit_and_hint || '';
      pcSub.textContent = d.is_deleted ? '该题已删除' : '';
      if (d.external) {
        pcNote.innerHTML = '当前题面是一个外站链接（导入题）。直接保存会把链接替换成这里填写的正文。<br>支持 Markdown；<b>时间/内存限制、难度、标签、公开状态、测试数据</b>请在「编辑」「数据」里改。';
      }
      if (d.is_deleted) return;
      PC.loaded = true;
      pcSave.disabled = false;
      pcName.focus();
    });
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-pc]') : null;
    if (!b) return;
    closeOps();
    openPc(parseInt(b.getAttribute('data-pc'), 10));
  });

  if (pcSave) {
    pcSave.addEventListener('click', function () {
      if (PC.busy || !PC.loaded) return;
      if (!pcName.value.trim()) { pcName.focus(); toast('题目名称不能为空', true); return; }
      PC.busy = true;
      pcSave.disabled = true;
      pcSave.textContent = '保存中…';
      request('POST', BASE + '/' + PC.id + '/content', {
        title: pcName.value,
        description: pcDesc.value,
        input_format: pcIn.value,
        output_format: pcOut.value,
        example: pcEx.value,
        limit_and_hint: pcHint.value
      }).then(function (r) {
        if (!r.ok || !r.data || !r.data.ok) { toast(apiError(r, '保存失败'), true); return; }
        var cell = $('.av2-title-cell a[href$="/problem/' + PC.id + '"]');
        if (cell) { cell.textContent = r.data.title; cell.setAttribute('title', r.data.title); }
        var tr = $('tr[data-id="' + PC.id + '"] .av2-title');
        if (tr) { tr.textContent = r.data.title; tr.setAttribute('title', r.data.title); }
        pcModal.hidden = true;
        toast('题目 #' + PC.id + ' 的标题与题面已保存');
      }).then(function () {
        PC.busy = false;
        pcSave.textContent = '保存';
        pcSave.disabled = !PC.loaded;
      });
    });
  }

  /* ==================== 重判 / 删除（单题入口） ==================== */

  document.addEventListener('click', function (e) {
    var rj = e.target.closest ? e.target.closest('[data-rejudge]') : null;
    if (rj) {
      closeOps();
      var pid = parseInt(rj.getAttribute('data-rejudge'), 10);
      if (!window.confirm('重判题目 #' + pid + ' 的全部提交？提交多的题可能要几十秒。')) return;
      rj.disabled = true;
      request('POST', BASE + '/' + pid + '/rejudge').then(function (r) {
        if (!r.ok || !r.data || !r.data.ok) { toast(apiError(r, '重判失败'), true); return; }
        toast('已重新入队 ' + r.data.rejudged + ' 条提交（共 ' + r.data.total + ' 条）');
      }).then(function () { rj.disabled = false; });
      return;
    }
    var one = e.target.closest ? e.target.closest('[data-delone]') : null;
    if (one) {
      closeOps();
      startDelete([parseInt(one.getAttribute('data-delone'), 10)]);
    }
  });

  /* ==================== 批量操作 ==================== */

  function runBatch(action, value, ids, extra) {
    var body = { action: action, ids: ids };
    if (value !== undefined) body.value = value;
    if (extra) Object.keys(extra).forEach(function (k) { body[k] = extra[k]; });
    return request('POST', BASE + '/batch', body);
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-bulk]') : null;
    if (!b) return;
    var kind = b.getAttribute('data-bulk');
    if (kind === 'tags') return;                       // 标签走自己的弹层
    var ids = selectedIds();
    if (!ids.length) return;
    if (kind === 'delete') { startDelete(ids); return; }

    var text = {
      public: '确定公开选中的 ' + ids.length + ' 道题？',
      hide: '确定隐藏选中的 ' + ids.length + ' 道题？隐藏后学生不可见。',
      rejudge: '确定重判选中的 ' + ids.length + ' 道题？这些题目的全部提交将重新评测，可能耗时较久。'
    }[kind];
    if (text && !window.confirm(text)) return;

    b.disabled = true;
    runBatch(kind, undefined, ids).then(function (r) {
      if (!r.ok || !r.data || !r.data.ok) { toast(apiError(r, '批量操作失败'), true); return; }
      var ok = (r.data.success || []).length;
      var bad = (r.data.failed || []).length;
      var extra = kind === 'rejudge' ? ('，重新入队 ' + (r.data.rejudged || 0) + ' 条提交') : '';
      toast('已处理 ' + ok + ' 道题' + extra + (bad ? ('，失败 ' + bad + ' 道') : ''));
      if (bad) {
        console.warn('[problems] 批量失败明细', r.data.failed);
      }
      setTimeout(function () { window.location.reload(); }, 800);
    }).then(function () { b.disabled = false; syncSelection(); });
  });

  function applyBulkDiff(d) {
    var ids = selectedIds();
    if (!ids.length) { resetBulkDiff(); return; }
    if (!window.confirm('确定把选中的 ' + ids.length + ' 道题难度改为「' + (DIFFS[d] || d) + '」？')) {
      resetBulkDiff();
      return;
    }
    setBulkDiffDisabled(true);
    runBatch('set_difficulty', d, ids).then(function (r) {
      if (!r.ok || !r.data || !r.data.ok) { toast(apiError(r, '改难度失败'), true); return; }
      toast('已改难度：' + (r.data.success || []).length + ' 道题');
      setTimeout(function () { window.location.reload(); }, 700);
    }).then(function () {
      resetBulkDiff();
      setBulkDiffDisabled(selectedIds().length === 0);
    });
  }

  if (bulkDiff) {
    if (window.jQuery && window.jQuery.fn && window.jQuery.fn.dropdown) {
      $bulkDiff = window.jQuery('#av2BulkDiff');
      $bulkDiff.dropdown({
        onChange: function (value) {
          if (bulkDiffBusy) return;                 // 程序化重置触发的回调
          var d = parseInt(value, 10);
          if (!(d >= 0)) return;                    // 占位项「批量改难度」
          applyBulkDiff(d);
        }
      });
      $bulkDiffApi = $bulkDiff.closest('.ui.dropdown');
      if (!$bulkDiffApi.length) $bulkDiffApi = $bulkDiff;
      // 初始化时按当前原生 disabled 状态补一次类，保证没勾选时就是灰的、点不开
      setBulkDiffDisabled(bulkDiff.disabled);
    } else {
      bulkDiff.addEventListener('change', function () {
        var d = parseInt(bulkDiff.value, 10);
        if (d >= 0) applyBulkDiff(d);
      });
    }
  }

  /* ==================== 删除任务（队列 + 轮询进度） ==================== */

  var delModal = document.getElementById('av2DelModal');
  var delSub = document.getElementById('av2DelSub');
  var delTimer = document.getElementById('av2DelTimer');
  var delFill = document.getElementById('av2DelFill');
  var delDone = document.getElementById('av2DelDone');
  var delOk = document.getElementById('av2DelOk');
  var delFail = document.getElementById('av2DelFail');
  var delEta = document.getElementById('av2DelEta');
  var delCurrent = document.getElementById('av2DelCurrent');
  var delLog = document.getElementById('av2DelLog');
  var delResult = document.getElementById('av2DelResult');
  var delStop = document.getElementById('av2DelStop');
  var delClose = document.getElementById('av2DelClose');
  var delCopy = document.getElementById('av2DelCopy');
  var delX = document.getElementById('av2DelX');
  var delFailedList = [];

  function delRenderLog(recent) {
    if (!recent || !recent.length) {
      delLog.innerHTML = '<div class="av2-dim">等待第一条处理结果…</div>';
      return;
    }
    delLog.innerHTML = recent.slice().reverse().map(function (it) {
      return '<div class="row' + (it.ok ? '' : ' is-bad') + '">' +
        '<span class="id">#' + it.id + '</span>' +
        '<span class="ttl">' + esc(it.title || '') + '</span>' +
        '<span class="msg">' + (it.ok ? '已删除' : esc(it.reason || '失败')) + '</span></div>';
    }).join('');
    delLog.scrollTop = 0;
  }

  function delTick() {
    if (!DEL.running) return;
    var sec = (Date.now() - DEL.startAt) / 1000;
    delTimer.textContent = sec.toFixed(1) + ' 秒';
    if (DEL.done > 0) {
      var remain = DEL.total - DEL.done;
      var eta = (sec / DEL.done) * remain;
      delEta.textContent = remain <= 0 ? '0 秒' : (eta >= 60 ? Math.ceil(eta / 60) + ' 分' : Math.ceil(eta) + ' 秒');
    }
  }

  function delApply(job) {
    if (!job) return;
    DEL.total = job.total || 0;
    DEL.done = job.done || 0;
    DEL.ok = job.successCount || 0;
    DEL.fail = job.failedCount || 0;

    var pct = DEL.total ? Math.min(100, Math.round(DEL.done / DEL.total * 100)) : 0;
    delFill.style.width = pct + '%';
    delDone.textContent = DEL.done + ' / ' + DEL.total;
    delOk.textContent = DEL.ok;
    delFail.textContent = DEL.fail;
    delSub.textContent = job.status === 'running'
      ? '正在删除：题目、提交记录、讨论、题解、测试数据会一并抹掉，不可恢复。'
      : (job.status === 'stopped' ? '已中止剩余题目，已处理的保持删除状态。' : '删除任务已结束。');
    delCurrent.textContent = job.current
      ? ('正在处理 #' + job.current.id + (job.current.title ? ('《' + job.current.title + '》') : '') + '（第 ' + job.current.index + ' / ' + DEL.total + '）')
      : '';
    delRenderLog(job.recent);
    if (job.failed && job.failed.length) delFailedList = job.failed;

    if (job.status !== 'running') delFinish(job);
  }

  function delFinish(job) {
    if (DEL.finished) return;
    DEL.finished = true;
    DEL.running = false;
    clearInterval(DEL.tick);
    clearTimeout(DEL.poll);
    delFill.style.width = '100%';
    delTick();
    delCurrent.textContent = '';
    delStop.disabled = true;
    delStop.hidden = true;
    delClose.disabled = false;
    delClose.textContent = '关闭并刷新';
    delX.hidden = false;
    if (delCopy) delCopy.hidden = !(job.failed && job.failed.length);

    var good = DEL.ok > 0;
    var html = '<div class="head ' + (DEL.fail ? 'warn' : (good ? 'good' : 'warn')) + '">' +
      (DEL.fail ? ('完成，但有 ' + DEL.fail + ' 道题没删掉') : ('全部 ' + DEL.ok + ' 道题已删除')) + '</div>';
    if (DEL.fail) {
      html += '<ul>' + (job.failed || []).slice(0, 20).map(function (f) {
        return '<li>#' + f.id + (f.title ? ('《' + esc(f.title) + '》') : '') + '：' + esc(f.reason || '未知原因') + '</li>';
      }).join('') + '</ul>';
      if ((job.failed || []).length > 20) html += '<div class="av2-hint">只显示前 20 条，完整清单可「复制失败清单」。</div>';
    }
    delResult.innerHTML = html;
    delResult.hidden = false;
    syncSelection();
  }

  function delPollOnce() {
    if (!DEL.jobId) return;
    request('GET', BASE + '/delete-job/' + encodeURIComponent(DEL.jobId)).then(function (r) {
      if (!r.ok || !r.data || !r.data.ok) {
        // 任务记录只留 30 分钟，进程重启也会丢；连续失败就停下来，别一直转圈
        if (++DEL.pollFail >= 3) {
          DEL.running = false;
          clearInterval(DEL.tick);
          delSub.textContent = '进度查询失败，任务可能已结束或服务重启。请刷新页面确认。';
          delClose.disabled = false;
          delClose.textContent = '关闭并刷新';
          return;
        }
      } else {
        DEL.pollFail = 0;
        delApply(r.data.job);
      }
      if (DEL.running) DEL.poll = setTimeout(delPollOnce, 700);
    });
  }

  function startDelete(ids) {
    if (!ids.length || DEL.running) return;
    var tip = '确定彻底删除这 ' + ids.length + ' 道题？\n题目、提交记录、讨论、题解、测试数据会全部抹掉，不可恢复。';
    if (!window.confirm(tip)) return;

    DEL.running = true;
    DEL.finished = false;
    DEL.stopping = false;
    DEL.jobId = null;
    DEL.pollFail = 0;
    DEL.startAt = Date.now();
    DEL.total = ids.length;
    DEL.done = 0; DEL.ok = 0; DEL.fail = 0;
    delFailedList = [];

    delResult.hidden = true;
    delResult.innerHTML = '';
    delLog.innerHTML = '';
    delFill.style.width = '0%';
    delDone.textContent = '0 / ' + ids.length;
    delOk.textContent = '0';
    delFail.textContent = '0';
    delEta.textContent = '—';
    delSub.textContent = '正在准备任务…';
    delCurrent.textContent = '';
    delTimer.textContent = '0.0 秒';
    delStop.hidden = false;
    delStop.disabled = false;
    delClose.disabled = true;
    delClose.textContent = '请稍候…';
    delX.hidden = true;
    if (delCopy) delCopy.hidden = true;
    delModal.hidden = false;
    clearInterval(DEL.tick);
    DEL.tick = setInterval(delTick, 200);
    syncSelection();

    request('POST', BASE + '/delete-job', { ids: ids }).then(function (r) {
      var data = r.data || {};
      var job = data.job || null;
      // 正常返回是 { ok, job:{ id, ... } }；409 = 同一管理员已有任务在跑，
      // 后端把那个任务 { jobId, job } 交回来，接着显示它的进度即可，不重复删除。
      var jobId = (job && job.id) || data.jobId || null;
      if (jobId && (r.ok || r.status === 409)) {
        DEL.jobId = jobId;
        if (job) delApply(job);
        delPollOnce();
        return;
      }
      DEL.running = false;
      clearInterval(DEL.tick);
      delSub.textContent = apiError(r, '创建删除任务失败');
      delClose.disabled = false;
      delClose.textContent = '关闭';
      delX.hidden = false;
      syncSelection();
    });
  }

  if (delStop) {
    delStop.addEventListener('click', function () {
      if (!DEL.jobId || !DEL.running || DEL.stopping) return;
      DEL.stopping = true;
      delStop.disabled = true;
      delStop.textContent = '正在中止…';
      request('POST', BASE + '/delete-job/' + encodeURIComponent(DEL.jobId) + '/stop').then(function (r) {
        if (!r.ok || !r.data || !r.data.ok) toast(apiError(r, '中止失败'), true);
        else toast('已请求中止，已处理的题目保持删除');
      });
    });
  }

  if (delClose) {
    delClose.addEventListener('click', function () {
      if (DEL.running) return;
      window.location.reload();
    });
  }

  if (delCopy) {
    delCopy.addEventListener('click', function () {
      var text = delFailedList.map(function (f) {
        return '#' + f.id + '\t' + (f.title || '') + '\t' + (f.reason || '');
      }).join('\n');
      if (!text) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast('失败清单已复制'); }, function () { toast('复制失败，请手动选择', true); });
      } else {
        window.prompt('复制下面的失败清单：', text);
      }
    });
  }

  if (delX) {
    delX.addEventListener('click', function () {
      if (DEL.running) return;
      delModal.hidden = true;
      window.location.reload();
    });
  }

  // 删除进行中离开页面要拦一下：任务在服务端继续跑，但管理员会以为没删
  window.addEventListener('beforeunload', function (e) {
    if (!DEL.running) return;
    e.preventDefault();
    e.returnValue = '题目正在删除中，确定离开吗？';
    return e.returnValue;
  });

  /* ==================== 单题操作弹层 ==================== */
  // 行内下拉在 table-layout:fixed + 横向滚动容器里会被裁掉右半边，
  // 所以「编辑/数据/管理/改题面/重判/删除」统一收进一个居中弹层。
  var opsModal = document.getElementById('av2OpsModal');
  var opsSub = document.getElementById('av2OpsSub');
  var OPS = { id: 0, title: '' };

  function closeOps() {
    if (opsModal) opsModal.hidden = true;
  }

  function openOps(id, title) {
    if (!opsModal) return;
    OPS.id = id;
    OPS.title = title || ('#' + id);
    if (opsSub) {
      opsSub.textContent = '#' + id + ' · ' + OPS.title;
      opsSub.setAttribute('title', OPS.title);
    }
    var edit = document.getElementById('av2OpsEdit');
    var data = document.getElementById('av2OpsData');
    var manage = document.getElementById('av2OpsManage');
    if (edit) edit.href = CFG.problemUrl + id + '/edit';
    if (data) data.href = CFG.problemUrl + id + '/testdata';
    if (manage) manage.href = CFG.problemUrl + id + '/manage';
    opsModal.hidden = false;
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-ops]') : null;
    if (!b) return;
    openOps(parseInt(b.getAttribute('data-ops'), 10), b.getAttribute('data-title') || '');
  });

  var opsPc = document.getElementById('av2OpsPc');
  if (opsPc) opsPc.addEventListener('click', function () {
    var id = OPS.id;
    closeOps();
    openPc(id);
  });
  var opsRejudge = document.getElementById('av2OpsRejudge');
  if (opsRejudge) opsRejudge.addEventListener('click', function () {
    var id = OPS.id;
    closeOps();
    if (!window.confirm('重判题目 #' + id + ' 的全部提交？提交多的题可能要几十秒。')) return;
    request('POST', BASE + '/' + id + '/rejudge').then(function (r) {
      if (!r.ok || !r.data || !r.data.ok) { toast(apiError(r, '重判失败'), true); return; }
      toast('已重新入队 ' + r.data.rejudged + ' 条提交（共 ' + r.data.total + ' 条）');
    });
  });
  var opsDel = document.getElementById('av2OpsDelete');
  if (opsDel) opsDel.addEventListener('click', function () {
    var id = OPS.id;
    closeOps();
    startDelete([id]);
  });

  /* ==================== 页码跳转 ==================== */

  var jumpInput = document.getElementById('av2JumpPage');
  var jumpGo = document.getElementById('av2JumpGo');
  function doJump() {
    var n = parseInt(jumpInput.value, 10);
    var max = parseInt(jumpInput.getAttribute('max'), 10) || 1;
    if (!(n >= 1)) { jumpInput.value = 1; return; }
    if (n > max) { n = max; jumpInput.value = max; }
    var url = new URL(window.location.href);
    if (n > 1) url.searchParams.set('page', n);
    else url.searchParams.delete('page');
    window.location.href = url.toString();
  }
  if (jumpGo) jumpGo.addEventListener('click', doJump);
  if (jumpInput) {
    jumpInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); doJump(); }
    });
  }

  /* ==================== 筛选条：Semantic UI 原生组件 ==================== */

  // 与 v1 同一套交互：单选下拉改完立即提交（选「公开」立刻生效、选回「全部」立刻恢复），
  // 多选标签不自动提交——要多选几个再点「筛选」。
  if (window.jQuery && window.jQuery.fn && window.jQuery.fn.dropdown) {
    var $jq = window.jQuery;
    var $filterForm = $jq('#av2FilterForm');
    if ($filterForm.length) {
      var filterReady = false;
      $filterForm.find('select.ui.dropdown').not('#av2TagFilter').dropdown({
        onChange: function () {
          // 初始化阶段 SUI 会回调一次，忽略它，否则一进页面就自动提交
          if (!filterReady) return;
          if ($filterForm[0]) $filterForm[0].submit();
        }
      });
      // 标签下拉必须单独初始化：一旦被无参 dropdown() 扫过，再带 fullTextSearch 初始化会被吞掉，
      // 结果就是「只能选到当前选项、搜不到别的标签」
      $jq('#av2TagFilter').dropdown({ fullTextSearch: true, forceSelection: false });
      filterReady = true;
    }
  }
})();
