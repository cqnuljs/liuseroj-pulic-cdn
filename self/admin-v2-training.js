/* 后台 v2 · 训练管理页
 * 数据源：training.json（分类 + 训练 + 章节题号），服务端接口见 modules/admin_v2.js「训练管理」段。
 * 编辑全部在内存里做，点「保存训练配置」才整份提交；服务端会再校验一遍结构、题号存在性与重复。
 * 前端校验只是为了少一次往返，最终以服务端返回为准（服务端可能去重后回传清洗过的数据）。 */
(function () {
  'use strict';

  var CFG = window.AV2_TRAIN || {};
  var L = CFG.limits || {};
  var LIM = {
    title: L.titleMax || 80,
    desc: L.descMax || 300,
    sec: L.secMax || 100,
    cat: L.catMax || 40,
    img: L.imgMax || 120
  };

  function clone(v) { return JSON.parse(JSON.stringify(v)); }

  var T = clone(CFG.data || {});
  if (!T || typeof T !== 'object') T = {};
  if (!Array.isArray(T.items)) T.items = [];
  if (!Array.isArray(T.categories)) T.categories = [];

  var original = JSON.stringify(T);
  var baseMtime = Number(CFG.mtime || 0);
  var editIdx = -1;
  var tab = 'manage';
  var saving = false;

  function qs(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  var toastEl = qs('trToast');
  function toast(text, isError) {
    if (!toastEl) return;
    toastEl.textContent = text;
    toastEl.className = 'av2-toast' + (isError ? ' is-error' : '');
    toastEl.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { toastEl.hidden = true; }, isError ? 6500 : 3600);
  }

  /* ---------------------------- 数据工具 ---------------------------- */
  function catById(id) {
    for (var i = 0; i < T.categories.length; i++) {
      if (Number(T.categories[i].id) === Number(id)) return T.categories[i];
    }
    return null;
  }
  function catName(id) { var c = catById(id); return c ? c.name : '(未知分类 #' + id + ')'; }
  function itemImg(it) { return it.img || (catById(it.type) || {}).img || 'none.jpg'; }
  function itemProbCount(it) {
    return (it['class'] || []).reduce(function (s, x) { return s + ((x && x.task) || []).length; }, 0);
  }
  function parseIds(str) {
    return String(str || '').split(/[,，;；\s]+/).map(function (x) { return parseInt(x, 10); })
      .filter(function (x) { return Number.isInteger(x) && x > 0; });
  }

  function computeStats() {
    var st = { items: T.items.length, cats: T.categories.length, refs: 0, unique: 0, secs: 0, emptyItems: 0, emptySecs: 0 };
    var set = {};
    T.items.forEach(function (it) {
      var n = 0;
      (it['class'] || []).forEach(function (sec) {
        st.secs++;
        var task = (sec && sec.task) || [];
        if (!task.length) st.emptySecs++;
        n += task.length;
        task.forEach(function (pid) { st.refs++; set[pid] = 1; });
      });
      if (!n) st.emptyItems++;
    });
    st.unique = Object.keys(set).length;
    return st;
  }

  function isDirty() { return JSON.stringify(T) !== original; }

  function refreshDirty() {
    var dirty = isDirty();
    var bar = qs('trSaveBar');
    if (bar) bar.hidden = !dirty;
    var mark = qs('trDirty');
    if (mark) mark.hidden = !dirty;
    var mMark = qs('trModalDirty');
    if (mMark) mMark.hidden = !dirty;
    var saveBtn = qs('trSave');
    if (saveBtn) saveBtn.disabled = !dirty || saving;

    var st = computeStats();
    qs('trStatItems').textContent = fmt(st.items);
    qs('trStatCats').textContent = fmt(st.cats);
    qs('trStatRefs').textContent = fmt(st.refs);
    qs('trStatUnique').textContent = fmt(st.unique);
  }

  /* ---------------------------- 分类 ---------------------------- */
  var ICON_UP = '<svg class="av2-ic" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 7-7 7 7"/><path d="M12 19V5"/></svg>';
  var ICON_DOWN = '<svg class="av2-ic" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>';
  var ICON_TRASH = '<svg class="av2-ic" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
  var ICON_EDIT = '<svg class="av2-ic" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';

  function opBtns(scope, i, extra) {
    var h = '<span class="av2-tr-ops">';
    if (extra) h += extra;
    h += '<button type="button" class="av2-iconbtn is-sm" data-act="' + scope + '-up" data-i="' + i + '" title="上移" aria-label="上移">' + ICON_UP + '</button>';
    h += '<button type="button" class="av2-iconbtn is-sm" data-act="' + scope + '-down" data-i="' + i + '" title="下移" aria-label="下移">' + ICON_DOWN + '</button>';
    h += '<button type="button" class="av2-iconbtn is-sm is-danger" data-act="' + scope + '-del" data-i="' + i + '" title="删除" aria-label="删除">' + ICON_TRASH + '</button>';
    h += '</span>';
    return h;
  }

  function renderCats() {
    var tb = qs('trCatsBody');
    if (!tb) return;
    tb.innerHTML = '';
    T.categories.forEach(function (c, i) {
      var used = T.items.filter(function (it) { return Number(it.type) === Number(c.id); }).length;
      var tr = document.createElement('tr');
      tr.setAttribute('data-i', String(i));
      tr.innerHTML =
        '<td class="av2-num-col"><b>' + esc(c.id) + '</b></td>' +
        '<td><input class="av2-input av2-tr-cell" data-field="name" maxlength="' + LIM.cat + '" value="' + esc(c.name) + '"></td>' +
        '<td><input class="av2-input av2-tr-cell" data-field="img" maxlength="' + LIM.img + '" value="' + esc(c.img || '') + '" placeholder="none.jpg"></td>' +
        '<td class="right av2-dim">' + used + '</td>' +
        '<td class="center"><input type="checkbox" class="av2-check" data-field="hidden"' + (c.hidden ? ' checked' : '') + ' aria-label="隐藏该分类"></td>' +
        '<td class="right">' + opBtns('cat', i) + '</td>';
      tb.appendChild(tr);
    });
  }

  qs('trCatsBody').addEventListener('input', function (ev) {
    var el = ev.target;
    if (!el || el.tagName !== 'INPUT' || !el.getAttribute('data-field')) return;
    var tr = el.closest ? el.closest('tr') : null;
    var i = Number(tr && tr.getAttribute('data-i'));
    var c = T.categories[i];
    if (!c) return;
    var field = el.getAttribute('data-field');
    if (field === 'hidden') c.hidden = !!el.checked;
    else c[field] = el.value;
    refreshDirty();
  });

  qs('trCatsBody').addEventListener('change', function (ev) {
    var el = ev.target;
    if (!el || !el.getAttribute) return;
    var field = el.getAttribute('data-field');
    var tr = el.closest ? el.closest('tr') : null;
    var i = Number(tr && tr.getAttribute('data-i'));
    var c = T.categories[i];
    if (c && field === 'hidden') c.hidden = !!el.checked;
    if (field === 'name') renderCatFilter();
  });

  qs('trCatsBody').addEventListener('click', function (ev) {
    var btn = ev.target.closest ? ev.target.closest('[data-act]') : null;
    if (!btn) return;
    var i = Number(btn.getAttribute('data-i'));
    var act = btn.getAttribute('data-act');
    var c = T.categories[i];
    if (!c) return;

    if (act === 'cat-up' || act === 'cat-down') {
      var j = act === 'cat-up' ? i - 1 : i + 1;
      if (j < 0 || j >= T.categories.length) return;
      var t = T.categories[i]; T.categories[i] = T.categories[j]; T.categories[j] = t;
      renderCats(); renderCatFilter(); renderItems(); refreshDirty();
      return;
    }

    if (act === 'cat-del') {
      var used = T.items.filter(function (it) { return Number(it.type) === Number(c.id); }).length;
      if (used) {
        toast('分类「' + c.name + '」下还有 ' + used + ' 个训练，请先移动或删除这些训练。', true);
        return;
      }
      if (!window.confirm('确认删除分类「' + c.name + '」？点保存后才真正写入文件。')) return;
      T.categories.splice(i, 1);
      if (editIdx >= 0) renderCatSelect();
      renderCats(); renderCatFilter(); renderItems(); refreshDirty();
    }
  });

  qs('trCatAdd').addEventListener('click', function () {
    var nameEl = qs('trCatName');
    var imgEl = qs('trCatImg');
    var name = String(nameEl.value || '').trim();
    if (!name) { toast('请填写分类名称。', true); nameEl.focus(); return; }
    if (name.length > LIM.cat) { toast('分类名称最多 ' + LIM.cat + ' 字。', true); return; }
    var maxId = T.categories.reduce(function (m, c) { return Math.max(m, Number(c.id) || 0); }, -1);
    var picked = { hidden: false, restricted: false, img: String(imgEl.value || '').trim() || 'none.jpg', id: maxId + 1, name: name };
    T.categories.push(picked);
    nameEl.value = ''; imgEl.value = '';
    renderCats(); renderCatFilter(); renderItems(); refreshDirty();
    toast('已添加分类「' + name + '」（id ' + picked.id + '），点保存后生效。');
  });

  function renderCatFilter() {
    var sel = qs('trFilterCat');
    if (!sel) return;
    var keep = sel.value || 'all';
    var h = '<option value="all">全部分类</option>';
    T.categories.forEach(function (c) {
      var n = T.items.filter(function (it) { return Number(it.type) === Number(c.id); }).length;
      h += '<option value="' + esc(c.id) + '">' + esc(c.name) + '（' + n + '）</option>';
    });
    sel.innerHTML = h;
    sel.value = keep;
    if (!sel.value) sel.value = 'all';
  }

  function renderCatSelect() {
    var sel = qs('trFCat');
    if (!sel) return;
    var keep = sel.value;
    var h = '';
    T.categories.forEach(function (c) {
      h += '<option value="' + esc(c.id) + '">' + esc(c.name) + '（#' + esc(c.id) + '）</option>';
    });
    sel.innerHTML = h;
    if (keep !== '' && keep !== null && keep !== undefined) sel.value = keep;
  }

  /* ---------------------------- 训练列表 ---------------------------- */
  function renderItems() {
    var tb = qs('trItemsBody');
    if (!tb) return;
    var fc = qs('trFilterCat').value;
    var fq = String(qs('trFilterQ').value || '').trim().toLowerCase();
    tb.innerHTML = '';
    var shown = 0;

    T.items.forEach(function (it, i) {
      if (fc !== 'all' && String(it.type) !== String(fc)) return;
      var hay = ((it.title || '') + ' ' + (it.desc || '')).toLowerCase();
      if (fq && hay.indexOf(fq) < 0) return;
      shown++;

      var secs = (it['class'] || []).length;
      var probs = itemProbCount(it);
      var tr = document.createElement('tr');
      tr.setAttribute('data-i', String(i));
      tr.innerHTML =
        '<td class="av2-num-col"><b>' + esc(it.id) + '</b></td>' +
        '<td class="av2-tr-title"><span>' + esc(it.title || '(无标题)') + '</span>' +
          (it.desc ? '<em>' + esc(it.desc) + '</em>' : '') + '</td>' +
        '<td><span class="av2-tr-cat">' + esc(catName(it.type)) + '</span></td>' +
        '<td class="center"><img class="av2-tr-cover" src="/img/' + esc(encodeURIComponent(itemImg(it))) + '" alt="" loading="lazy" title="' + esc(itemImg(it)) + '"></td>' +
        '<td class="right av2-dim">' + secs + '</td>' +
        '<td class="right av2-dim">' + probs + '</td>' +
        '<td class="right">' + opBtns('item', i,
          '<button type="button" class="av2-iconbtn is-sm" data-act="item-edit" data-i="' + i + '" title="编辑" aria-label="编辑">' + ICON_EDIT + '</button>') + '</td>';
      tb.appendChild(tr);
    });

    qs('trItemsEmpty').hidden = shown > 0;
    qs('trListCount').textContent = fq || fc !== 'all'
      ? '显示 ' + shown + ' / ' + T.items.length + ' 个训练'
      : '共 ' + T.items.length + ' 个训练';
  }

  qs('trFilterQ').addEventListener('input', renderItems);
  qs('trFilterCat').addEventListener('change', renderItems);

  qs('trItemsBody').addEventListener('click', function (ev) {
    var btn = ev.target.closest ? ev.target.closest('[data-act]') : null;
    if (!btn) return;
    var i = Number(btn.getAttribute('data-i'));
    var act = btn.getAttribute('data-act');
    var it = T.items[i];
    if (!it) return;

    if (act === 'item-edit') { openEdit(i); return; }

    if (act === 'item-up' || act === 'item-down') {
      var j = act === 'item-up' ? i - 1 : i + 1;
      if (j < 0 || j >= T.items.length) return;
      var t = T.items[i]; T.items[i] = T.items[j]; T.items[j] = t;
      if (editIdx === i) editIdx = j; else if (editIdx === j) editIdx = i;
      renderItems(); renderCats(); refreshDirty();
      return;
    }

    if (act === 'item-del') {
      if (!window.confirm('确认删除训练「' + (it.title || '#' + it.id) + '」？\n保存前会自动备份原文件；其余训练 id 保持不变。')) return;
      T.items.splice(i, 1);
      if (editIdx === i) closeEdit(true); else if (editIdx > i) editIdx--;
      renderItems(); renderCats(); renderCatFilter(); refreshDirty();
    }
  });

  qs('trAdd').addEventListener('click', function () {
    if (T.items.length >= (L.itemsMax || 300)) {
      toast('最多 ' + (L.itemsMax || 300) + ' 个训练。', true);
      return;
    }
    var def = catById(0) || T.categories[0] || null;
    var maxId = T.items.reduce(function (m, it) { return Math.max(m, Number(it.id) || 0); }, -1);
    var fresh = { id: maxId + 1, title: '新训练', desc: '', type: def ? Number(def.id) : 0 };
    fresh['class'] = [{ name: '第一章', task: [] }];
    T.items.push(fresh);
    renderItems(); renderCats(); renderCatFilter(); refreshDirty();
    openEdit(T.items.length - 1);
    var input = qs('trFTitle');
    if (input) { input.focus(); input.select(); }
  });

  /* ---------------------------- 编辑弹层 ---------------------------- */
  function updateImgPreview() {
    var img = qs('trFImgPreview');
    if (!img) return;
    var v = String(qs('trFImg').value || '').trim();
    if (!v && editIdx >= 0) v = (catById(T.items[editIdx].type) || {}).img || '';
    if (v) { img.src = '/img/' + encodeURIComponent(v); img.hidden = false; }
    else { img.removeAttribute('src'); img.hidden = true; }
  }

  function openEdit(i) {
    var it = T.items[i];
    if (!it) return;
    editIdx = i;
    qs('trModalTitle').textContent = '编辑训练 #' + it.id;
    qs('trModalSub').textContent = it.title || '';
    qs('trFTitle').value = it.title || '';
    qs('trFDesc').value = it.desc || '';
    qs('trFImg').value = it.img || '';
    renderCatSelect();
    qs('trFCat').value = String(it.type);
    qs('trCheckResult').textContent = '';
    qs('trCheckResult').className = 'av2-tr-checkres';
    renderSections();
    updateImgPreview();
    qs('trModal').hidden = false;
    document.body.classList.add('av2-modal-open');
    refreshDirty();
    var scroller = qs('trModal').querySelector('.av2-tr-modal-body');
    if (scroller) scroller.scrollTop = 0;
  }

  function closeEdit(force) {
    if (editIdx < 0) return;
    if (!force && isDirty() && !window.confirm('改动还留在本页（没有写入文件），刷新或关闭浏览器会丢失。\n现在关闭编辑窗口继续改别的地方吗？')) return;
    editIdx = -1;
    qs('trModal').hidden = true;
    document.body.classList.remove('av2-modal-open');
    refreshDirty();
  }

  Array.prototype.forEach.call(document.querySelectorAll('#trModal [data-close]'), function (el) {
    el.addEventListener('click', function () { closeEdit(false); });
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && editIdx >= 0) closeEdit(false);
  });

  qs('trFTitle').addEventListener('input', function () {
    if (editIdx < 0) return;
    T.items[editIdx].title = this.value;
    qs('trModalSub').textContent = this.value;
    renderItems(); refreshDirty();
  });
  qs('trFDesc').addEventListener('input', function () {
    if (editIdx < 0) return;
    T.items[editIdx].desc = this.value;
    refreshDirty();
  });
  qs('trFImg').addEventListener('input', function () {
    if (editIdx < 0) return;
    T.items[editIdx].img = String(this.value || '').trim();
    updateImgPreview();
    renderItems(); refreshDirty();
  });
  qs('trFCat').addEventListener('change', function () {
    if (editIdx < 0) return;
    T.items[editIdx].type = parseInt(this.value, 10);
    if (isNaN(T.items[editIdx].type)) T.items[editIdx].type = 0;
    renderItems(); renderCats(); renderCatFilter(); refreshDirty();
  });

  function renderSections() {
    var box = qs('trSections');
    box.innerHTML = '';
    if (editIdx < 0) return;
    var secs = T.items[editIdx]['class'] || [];
    secs.forEach(function (sec, si) {
      var row = document.createElement('div');
      row.className = 'av2-tr-sec';
      row.setAttribute('data-si', String(si));
      row.innerHTML =
        '<input class="av2-input av2-tr-secname" data-field="name" maxlength="' + LIM.sec + '" placeholder="章节名称" value="' + esc(sec.name || '') + '">' +
        '<input class="av2-input av2-tr-sectask" data-field="task" placeholder="题号，逗号或空格分隔，如 1, 2, 10" value="' + esc((sec.task || []).join(', ')) + '">' +
        '<span class="av2-tr-secprob">' + ((sec.task || []).length) + ' 题</span>' +
        '<span class="av2-tr-secops">' +
          '<button type="button" class="av2-iconbtn is-sm" data-act="sec-up" data-si="' + si + '" title="上移" aria-label="上移">' + ICON_UP + '</button>' +
          '<button type="button" class="av2-iconbtn is-sm" data-act="sec-down" data-si="' + si + '" title="下移" aria-label="下移">' + ICON_DOWN + '</button>' +
          '<button type="button" class="av2-iconbtn is-sm is-danger" data-act="sec-del" data-si="' + si + '" title="删除章节" aria-label="删除章节">' + ICON_TRASH + '</button>' +
        '</span>';
      box.appendChild(row);
    });
    if (!secs.length) {
      box.innerHTML = '<div class="av2-tr-secempty">还没有章节，点下面的「添加章节」开始。</div>';
    }
    updateSecSum();
  }

  function updateSecSum() {
    var el = qs('trSecSum');
    if (!el || editIdx < 0) return;
    var it = T.items[editIdx];
    var secs = it['class'] || [];
    el.textContent = secs.length + ' 章 · ' + itemProbCount(it) + ' 题';
  }

  qs('trSections').addEventListener('input', function (ev) {
    var el = ev.target;
    if (!el || !el.getAttribute || editIdx < 0) return;
    var row = el.closest ? el.closest('.av2-tr-sec') : null;
    if (!row) return;
    var si = Number(row.getAttribute('data-si'));
    var sec = (T.items[editIdx]['class'] || [])[si];
    if (!sec) return;
    var field = el.getAttribute('data-field');

    if (field === 'name') {
      sec.name = el.value;
      refreshDirty();
      return;
    }
    if (field === 'task') {
      // 输入过程中不写数组（会把 "1, " 这种中间态吃掉），只更新题数提示
      var n = parseIds(el.value).length;
      var badge = row.querySelector('.av2-tr-secprob');
      if (badge) badge.textContent = n + ' 题';
    }
  });

  qs('trSections').addEventListener('change', function (ev) {
    var el = ev.target;
    if (!el || !el.getAttribute || editIdx < 0) return;
    if (el.getAttribute('data-field') !== 'task') return;
    var row = el.closest ? el.closest('.av2-tr-sec') : null;
    if (!row) return;
    var si = Number(row.getAttribute('data-si'));
    var secs = T.items[editIdx]['class'] || [];
    if (!secs[si]) return;
    secs[si].task = parseIds(el.value);
    var badge = row.querySelector('.av2-tr-secprob');
    if (badge) badge.textContent = secs[si].task.length + ' 题';
    renderItems(); refreshDirty(); updateSecSum();
  });

  qs('trSections').addEventListener('click', function (ev) {
    var btn = ev.target.closest ? ev.target.closest('[data-act]') : null;
    if (!btn || editIdx < 0) return;
    var si = Number(btn.getAttribute('data-si'));
    var act = btn.getAttribute('data-act');
    var secs = T.items[editIdx]['class'] || [];

    if (act === 'sec-up' || act === 'sec-down') {
      var sj = act === 'sec-up' ? si - 1 : si + 1;
      if (sj < 0 || sj >= secs.length) return;
      var t = secs[si]; secs[si] = secs[sj]; secs[sj] = t;
      renderSections(); renderItems(); refreshDirty();
      return;
    }
    if (act === 'sec-del') {
      if (!window.confirm('删除章节「' + (secs[si].name || '未命名') + '」？（保存后才写入文件）')) return;
      secs.splice(si, 1);
      renderSections(); renderItems(); renderCats(); refreshDirty();
    }
  });

  function addSection(atTop) {
    if (editIdx < 0) return;
    var it = T.items[editIdx];
    if (!Array.isArray(it['class'])) it['class'] = [];
    var idx = atTop ? 0 : it['class'].length;
    it['class'].splice(idx, 0, { name: '', task: [] });
    renderSections(); renderItems(); refreshDirty();
    var rows = qs('trSections').querySelectorAll('.av2-tr-sec');
    var row = rows[idx];
    if (!row) return;
    row.classList.add('is-new');
    var input = row.querySelector('.av2-tr-secname');
    if (input) {
      try { input.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { /* 老浏览器忽略 */ }
      input.focus();
    }
    setTimeout(function () { row.classList.remove('is-new'); }, 1100);
  }
  qs('trAddSec').addEventListener('click', function () { addSection(false); });
  qs('trAddSecTop').addEventListener('click', function () { addSection(true); });

  qs('trCheckBtn').addEventListener('click', function () {
    if (editIdx < 0) return;
    var ids = [];
    (T.items[editIdx]['class'] || []).forEach(function (sec) {
      (sec.task || []).forEach(function (p) { ids.push(p); });
    });
    var uniq = Array.from(new Set(ids));
    var out = qs('trCheckResult');
    if (!uniq.length) {
      out.className = 'av2-tr-checkres';
      out.textContent = '当前训练没有题号';
      return;
    }
    var btn = this;
    btn.disabled = true;
    out.className = 'av2-tr-checkres';
    out.textContent = '校验中…';
    fetch(CFG.checkUrl + '?ids=' + encodeURIComponent(uniq.join(',')), { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (r) {
        if (!r || !r.ok) throw new Error((r && r.error) || '校验失败');
        if (!r.missing || !r.missing.length) {
          out.className = 'av2-tr-checkres is-ok';
          out.textContent = r.checked + ' 个题号全部存在';
        } else {
          out.className = 'av2-tr-checkres is-err';
          out.textContent = r.missing.length + ' 个不存在：' + r.missing.join(', ') +
            '（其余 ' + (r.checked - r.missing.length) + ' 个正常）';
        }
      })
      .catch(function (err) {
        out.className = 'av2-tr-checkres is-err';
        out.textContent = (err && err.message) || '校验请求失败';
      })
      .then(function () { btn.disabled = false; });
  });

  /* ---------------------------- 页签 ---------------------------- */
  function switchTab(name) {
    if (name === tab) return;
    if (name === 'manage') {
      // 切回可视化：先把 textarea 的 JSON 解回来，解析失败就停在 JSON 页签
      if (!syncJsonToData(false)) return;
    } else {
      qs('trJson').value = JSON.stringify(T, null, 2);
      setJsonState('已载入当前编辑内容（未保存的改动也在里面）', '');
    }
    tab = name;
    Array.prototype.forEach.call(document.querySelectorAll('.av2-tr-tab'), function (b) {
      var on = b.getAttribute('data-tab') === name;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-panel]'), function (p) {
      p.hidden = p.getAttribute('data-panel') !== name;
    });
  }
  Array.prototype.forEach.call(document.querySelectorAll('.av2-tr-tab'), function (b) {
    b.addEventListener('click', function () { switchTab(b.getAttribute('data-tab')); });
  });

  function setJsonState(text, cls) {
    var el = qs('trJsonState');
    el.textContent = text;
    el.className = 'av2-tr-jsonstate' + (cls ? ' ' + cls : '');
  }

  function syncJsonToData(quiet) {
    var raw = qs('trJson').value;
    var obj;
    try {
      obj = JSON.parse(raw);
    } catch (e) {
      if (!quiet) setJsonState('解析失败：' + e.message, 'is-err');
      return false;
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      if (!quiet) setJsonState('顶层必须是对象 { items: [...], categories: [...] }', 'is-err');
      return false;
    }
    if (!Array.isArray(obj.items)) {
      if (!quiet) setJsonState('缺少 items 数组', 'is-err');
      return false;
    }
    if (!Array.isArray(obj.categories)) obj.categories = T.categories;
    T = obj;
    if (!quiet) {
      setJsonState('已同步到可视化管理', 'is-ok');
      renderCats(); renderCatFilter(); renderItems(); refreshDirty();
    } else {
      refreshDirty();
    }
    return true;
  }

  qs('trJson').addEventListener('input', function () {
    if (syncJsonToData(true)) setJsonState('JSON 有效，已同步', 'is-ok');
    else setJsonState('JSON 有语法错误（暂未同步）', 'is-err');
  });

  qs('trJsonFormat').addEventListener('click', function () {
    var obj;
    try { obj = JSON.parse(qs('trJson').value); }
    catch (e) { setJsonState('格式化失败：' + e.message, 'is-err'); return; }
    qs('trJson').value = JSON.stringify(obj, null, 2);
    syncJsonToData(true);
    setJsonState('已格式化', 'is-ok');
  });

  qs('trJsonReload').addEventListener('click', function () {
    if (!window.confirm('丢弃当前所有改动，重新载入服务器上的 training.json？')) return;
    location.reload();
  });

  /* ---------------------------- 保存 / 放弃 ---------------------------- */
  function doSave() {
    if (saving) return;
    if (tab === 'json' && !syncJsonToData(false)) {
      toast('JSON 有语法错误，先修正再保存。', true);
      return;
    }

    var st = computeStats();
    if (!st.items && !window.confirm('当前配置里没有任何训练，前台训练列表会是空的。\n确认继续保存？')) return;
    if (isDirty() && !window.confirm('即将把整份训练配置写入 training.json。\n' +
      st.items + ' 个训练 / ' + st.cats + ' 个分类 / ' + st.refs + ' 个题号引用。\n保存前会自动备份，确认保存？')) return;

    saving = true;
    var saveBtn = qs('trSave');
    saveBtn.disabled = true;
    saveBtn.textContent = '保存中…';

    fetch(CFG.saveUrl, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: T, baseMtime: baseMtime })
    }).then(function (r) {
      return r.json().then(function (j) { return { status: r.status, body: j }; });
    }).then(function (res) {
      var b = res.body || {};
      if (!b.ok) {
        if (b.stale) {
          if (window.confirm(b.error + '\n\n现在刷新页面载入最新内容？（本页未保存的改动会丢失）')) location.reload();
          return;
        }
        throw new Error(b.error || '保存失败。');
      }
      if (b.data) T = b.data;
      original = JSON.stringify(T);
      baseMtime = Number(b.mtime || baseMtime);
      renderCats(); renderCatFilter(); renderItems();
      if (editIdx >= 0) {
        var it = T.items[editIdx];
        if (it) {
          qs('trFCat').value = String(it.type);
          renderSections();
        }
      }
      refreshDirty();
      if (tab === 'json') qs('trJson').value = JSON.stringify(T, null, 2);
      toast(b.message || '已保存。', false);
    }).catch(function (err) {
      toast((err && err.message) || '保存失败。', true);
    }).then(function () {
      saving = false;
      saveBtn.textContent = '保存训练配置';
      refreshDirty();
    });
  }

  qs('trSave').addEventListener('click', doSave);
  qs('trModalSave').addEventListener('click', doSave);

  qs('trReset').addEventListener('click', function () {
    if (!isDirty()) return;
    if (!window.confirm('放弃本页所有未保存的改动？\n（配置只存在内存里，恢复成服务器上的 training.json，不可恢复）')) return;
    location.reload();
  });

  window.addEventListener('beforeunload', function (ev) {
    if (!isDirty()) return undefined;
    ev.preventDefault();
    ev.returnValue = '';
    return '';
  });

  /* ---------------------------- 配置体检 ---------------------------- */
  function healthRow(icon, tone, text) {
    return '<div class="av2-tr-hrow is-' + tone + '">' + icon + '<span>' + text + '</span></div>';
  }

  function runAudit() {
    var btn = qs('trHealthBtn');
    var box = qs('trHealthBody');
    var sum = qs('trHealthSummary');
    btn.disabled = true;
    btn.textContent = '检查中…';
    sum.textContent = '正在核对题号与结构…';

    fetch(CFG.auditUrl, { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (r) {
        if (!r || !r.ok) throw new Error((r && r.error) || '检查失败');
        box.hidden = false;
        var st = r.stats || {};
        var bad = [];
        if (r.missingCount) bad.push(r.missingCount + ' 个题号不存在');
        if (r.dupRefs) bad.push(r.dupRefs + ' 处章节内重复');
        if (st.emptyItems) bad.push(st.emptyItems + ' 个空训练');
        if (r.emptySecCount) bad.push(r.emptySecCount + ' 个空章节');
        if ((r.unknownCat || []).length) bad.push((r.unknownCat || []).length + ' 个训练分类无效');

        sum.textContent = bad.length
          ? '发现 ' + bad.join('、') + '（' + st.items + ' 个训练 / ' + fmt(st.refs) + ' 个题号引用）'
          : '全部正常：' + st.items + ' 个训练、' + st.cats + ' 个分类、' + fmt(st.unique) + ' 个不同题号，题号全部存在';

        var h = '';
        var warnIcon = '<svg class="av2-ic" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>';
        var okIcon = '<svg class="av2-ic" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';

        if (r.missingCount) {
          h += '<div class="av2-tr-hgroup"><strong>题号不存在（前台打开这些训练会报错）</strong>';
          r.missing.forEach(function (m) {
            var refs = (m.refs || []).slice(0, 3).map(function (x) {
              return '<button type="button" class="av2-tr-hlink" data-tid="' + esc(x.training_id) + '">' +
                esc(x.training) + ' · ' + esc(x.section) + '</button>';
            }).join('、');
            h += healthRow(warnIcon, 'err', '<b>#' + esc(m.pid) + '</b> 出现在 ' + refs +
              ((m.refs || []).length > 3 ? ' 等 ' + m.refs.length + ' 处' : ''));
          });
          if (r.missingCount > r.missing.length) h += healthRow(warnIcon, 'err', '还有 ' + (r.missingCount - r.missing.length) + ' 个未列出');
          h += '</div>';
        }
        if (r.dupRefs) {
          h += '<div class="av2-tr-hgroup"><strong>章节内重复题号（会让题数与排行榜口径对不上，保存时会自动去重）</strong>';
          r.dup.slice(0, 20).forEach(function (d) {
            h += healthRow(warnIcon, 'warn', '<button type="button" class="av2-tr-hlink" data-tid="' + esc(d.training_id) + '">' +
              esc(d.training) + '</button> · ' + esc(d.section) + '：' + d.pids.map(function (p) { return '#' + p; }).join(', '));
          });
          h += '</div>';
        }
        if (st.emptyItems || r.emptySecCount || (r.unknownCat || []).length) {
          h += '<div class="av2-tr-hgroup"><strong>结构与分类</strong>';
          (r.emptyItems || []).forEach(function (it) {
            h += healthRow(warnIcon, 'warn', '训练 <button type="button" class="av2-tr-hlink" data-tid="' + esc(it.id) + '">' +
              esc(it.title || '#' + it.id) + '</button> 没有任何题目');
          });
          (r.emptySecs || []).slice(0, 10).forEach(function (s) {
            h += healthRow(warnIcon, 'dim', '「' + esc(s.training) + '」的章节「' + esc(s.section) + '」没有题号');
          });
          (r.unknownCat || []).forEach(function (it) {
            h += healthRow(warnIcon, 'err', '训练 <button type="button" class="av2-tr-hlink" data-tid="' + esc(it.id) + '">' +
              esc(it.title || '#' + it.id) + '</button> 的分类 #' + esc(it.type) + ' 不在分类表里');
          });
          h += '</div>';
        }
        if (!bad.length) h = healthRow(okIcon, 'ok', '没发现问题，可以放心保存。');
        box.innerHTML = h;
      })
      .catch(function (err) {
        box.hidden = false;
        box.innerHTML = '<div class="av2-tr-hrow is-err">' + esc((err && err.message) || '检查失败') + '</div>';
        sum.textContent = '检查失败';
      })
      .then(function () {
        btn.disabled = false;
        btn.textContent = '重新检查';
      });
  }
  qs('trHealthBtn').addEventListener('click', runAudit);

  qs('trHealthBody').addEventListener('click', function (ev) {
    var btn = ev.target.closest ? ev.target.closest('[data-tid]') : null;
    if (!btn) return;
    var tid = Number(btn.getAttribute('data-tid'));
    for (var i = 0; i < T.items.length; i++) {
      if (Number(T.items[i].id) === tid) {
        // 体检结果里点训练名：先清掉筛选，否则列表里可能根本看不到它
        qs('trFilterQ').value = '';
        qs('trFilterCat').value = 'all';
        renderItems();
        openEdit(i);
        return;
      }
    }
  });

  /* ---------------------------- 初始渲染 ---------------------------- */
  renderCats();
  renderCatFilter();
  renderItems();
  refreshDirty();
})();
