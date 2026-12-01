/* 后台 v2 · 友链页：编辑 web.json 的 links 数组（顺序即首页展示顺序）。
 * 服务端：GET/POST /admin/links（modules/admin_v2.js 的「站点配置底座」段）。
 * 校验两边各做一遍：这里只是为了少一次往返，最终以服务端为准。 */
(function () {
  'use strict';

  var CFG = window.AV2_LINKS || {};
  var state = (CFG.links || []).map(function (l) {
    return { title: String((l && l.title) || ''), url: String((l && l.url) || '') };
  });
  var original = JSON.stringify(state);

  var body = document.getElementById('av2LinksBody');
  var table = document.getElementById('av2LinksTable');
  var empty = document.getElementById('av2LinksEmpty');
  var countEl = document.getElementById('av2LinkCount');
  var bar = document.getElementById('av2SaveBar');
  var barText = document.getElementById('av2SaveText');
  var saveBtn = document.getElementById('av2Save');
  var resetBtn = document.getElementById('av2Reset');
  var addBtn = document.getElementById('av2LinksAdd');
  var toast = document.getElementById('av2Toast');

  var TITLE_MAX = CFG.titleMax || 40;
  var URL_MAX = CFG.urlMax || 300;
  var LINK_MAX = CFG.linkMax || 30;

  function showToast(text, isError) {
    if (!toast) return;
    toast.textContent = text;
    toast.className = 'av2-toast' + (isError ? ' is-error' : '');
    toast.hidden = false;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(function () { toast.hidden = true; }, isError ? 5200 : 3000);
  }

  /* 与服务端同规则：缺协议补 https://，必须能解析成带点的主机名 */
  function normalizeUrl(raw) {
    var url = String(raw || '').trim();
    if (!url) return { url: '', ok: false };
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    var parsed = null;
    try { parsed = new URL(url); } catch (e) { parsed = null; }
    var ok = !!(parsed && /^https?:$/.test(parsed.protocol) && parsed.hostname && parsed.hostname.indexOf('.') > 0);
    return { url: url, ok: ok };
  }

  function rowError(row) {
    var title = String(row.title || '').trim();
    var url = String(row.url || '').trim();
    if (!title && !url) return '';
    if (!title) return '缺少名称';
    if (title.length > TITLE_MAX) return '名称超过 ' + TITLE_MAX + ' 字';
    if (!url) return '缺少链接';
    if (String(row.url).trim().length > URL_MAX) return '链接超过 ' + URL_MAX + ' 字符';
    if (!normalizeUrl(url).ok) return '链接不是有效的 http/https 地址';
    return '';
  }

  function dirtyInfo() {
    var base = JSON.parse(original);
    var changed = 0;
    var max = Math.max(base.length, state.length);
    for (var i = 0; i < max; i++) {
      var a = base[i] || { title: '', url: '' };
      var b = state[i] || { title: '', url: '' };
      if (a.title !== b.title || a.url !== b.url) changed++;
    }
    return { dirty: changed > 0, changed: changed };
  }

  function refreshBar() {
    var info = dirtyInfo();
    if (bar) bar.hidden = !info.dirty;
    if (saveBtn) saveBtn.disabled = !info.dirty;
    if (barText) barText.textContent = '有 ' + info.changed + ' 处未保存的改动';
    if (countEl) countEl.textContent = String(state.filter(function (r) {
      return String(r.title).trim() || String(r.url).trim();
    }).length);
  }

  function buildCell(input, extra) {
    var td = document.createElement('td');
    td.appendChild(input);
    if (extra) td.appendChild(extra);
    return td;
  }

  function iconBtn(act, title, iconSvg, cls) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'av2-iconbtn is-sm' + (cls ? ' ' + cls : '');
    b.setAttribute('data-act', act);
    b.title = title;
    b.setAttribute('aria-label', title);
    b.innerHTML = iconSvg;
    return b;
  }

  var ICON_UP = '<svg class="av2-ic" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 7-7 7 7"/><path d="M12 19V5"/></svg>';
  var ICON_DOWN = '<svg class="av2-ic" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>';
  var ICON_TRASH = '<svg class="av2-ic" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';

  function render() {
    if (!body) return;
    body.innerHTML = '';

    state.forEach(function (row, i) {
      var tr = document.createElement('tr');
      tr.setAttribute('data-row', String(i));

      var tdNo = document.createElement('td');
      tdNo.className = 'av2-num-col';
      tdNo.textContent = String(i + 1);
      tr.appendChild(tdNo);

      var titleInput = document.createElement('input');
      titleInput.className = 'av2-input av2-links-title';
      titleInput.type = 'text';
      titleInput.maxLength = TITLE_MAX;
      titleInput.value = row.title;
      titleInput.placeholder = '例如：LibreOJ';
      titleInput.setAttribute('data-field', 'title');
      tr.appendChild(buildCell(titleInput));

      var urlInput = document.createElement('input');
      urlInput.className = 'av2-input av2-links-url';
      urlInput.type = 'text';
      urlInput.maxLength = URL_MAX;
      urlInput.value = row.url;
      urlInput.placeholder = 'https://example.com/';
      urlInput.setAttribute('data-field', 'url');

      var open = document.createElement('a');
      open.className = 'av2-link av2-links-open';
      open.target = '_blank';
      open.rel = 'noopener noreferrer';
      open.textContent = '打开';
      var norm = normalizeUrl(row.url);
      if (norm.ok) open.href = norm.url;
      else open.setAttribute('hidden', 'hidden');

      var urlWrap = document.createElement('div');
      urlWrap.className = 'av2-links-cell';
      urlWrap.appendChild(urlInput);
      urlWrap.appendChild(open);
      var urlCell = document.createElement('td');
      urlCell.appendChild(urlWrap);
      tr.appendChild(urlCell);

      var actions = document.createElement('td');
      actions.className = 'right av2-nowrap';
      var wrap = document.createElement('span');
      wrap.className = 'av2-row-actions';
      wrap.appendChild(iconBtn('up', '上移', ICON_UP));
      wrap.appendChild(iconBtn('down', '下移', ICON_DOWN));
      wrap.appendChild(iconBtn('del', '删除', ICON_TRASH, 'is-danger'));
      actions.appendChild(wrap);
      tr.appendChild(actions);

      body.appendChild(tr);
    });

    var has = state.length > 0;
    if (table) table.hidden = !has;
    if (empty) empty.hidden = has;
    refreshBar();
  }

  /* 行内错误提示：直接标在输入框上，避免只弹一个看不出是哪行的 toast */
  function markRow(tr, message) {
    if (!tr) return;
    Array.prototype.forEach.call(tr.querySelectorAll('.av2-input'), function (el) {
      el.classList.toggle('is-error', !!message);
      if (message) el.title = message; else el.removeAttribute('title');
    });
  }

  if (body) {
    body.addEventListener('input', function (ev) {
      var el = ev.target;
      if (!el || !el.getAttribute) return;
      var field = el.getAttribute('data-field');
      if (!field) return;
      var tr = el.closest('tr');
      var idx = Number(tr && tr.getAttribute('data-row'));
      if (!(idx >= 0) || !state[idx]) return;

      state[idx][field] = el.value;
      markRow(tr, rowError(state[idx]));

      if (field === 'url') {
        var norm = normalizeUrl(el.value);
        var open = tr.querySelector('.av2-links-open');
        if (open) {
          if (norm.ok) { open.href = norm.url; open.removeAttribute('hidden'); }
          else { open.removeAttribute('href'); open.setAttribute('hidden', 'hidden'); }
        }
      }
      refreshBar();
    });

    body.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('[data-act]') : null;
      if (!btn) return;
      var tr = btn.closest('tr');
      var idx = Number(tr && tr.getAttribute('data-row'));
      if (!(idx >= 0) || !state[idx]) return;
      var act = btn.getAttribute('data-act');

      if (act === 'del') {
        if (!window.confirm('删除「' + (state[idx].title || '未命名') + '」？保存后才真正生效。')) return;
        state.splice(idx, 1);
      } else if (act === 'up' && idx > 0) {
        var t = state[idx - 1]; state[idx - 1] = state[idx]; state[idx] = t;
      } else if (act === 'down' && idx < state.length - 1) {
        var d = state[idx + 1]; state[idx + 1] = state[idx]; state[idx] = d;
      } else {
        return;
      }
      render();
    });
  }

  if (addBtn) {
    addBtn.addEventListener('click', function () {
      if (state.length >= LINK_MAX) {
        showToast('最多 ' + LINK_MAX + ' 条友链，先删掉不用的。', true);
        return;
      }
      state.push({ title: '', url: '' });
      render();
      var last = body.querySelector('tr[data-row="' + (state.length - 1) + '"] .av2-links-title');
      if (last) last.focus();
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener('click', function () {
      if (!dirtyInfo().dirty) return;
      state = JSON.parse(original);
      render();
      showToast('已放弃未保存的改动。');
    });
  }

  if (saveBtn) {
    saveBtn.addEventListener('click', function () {
      var payload = [];
      var firstBad = null;
      for (var i = 0; i < state.length; i++) {
        var row = state[i];
        var err = rowError(row);
        var tr = body.querySelector('tr[data-row="' + i + '"]');
        markRow(tr, err);
        if (err && !firstBad) firstBad = { tr: tr, err: err };
        payload.push({ title: String(row.title || '').trim(), url: normalizeUrl(row.url).url });
      }
      if (firstBad) {
        showToast('第 ' + (Array.prototype.indexOf.call(body.children, firstBad.tr) + 1) + ' 行：' + firstBad.err, true);
        var input = firstBad.tr && firstBad.tr.querySelector('.av2-input');
        if (input) input.focus();
        return;
      }

      saveBtn.disabled = true;
      fetch(CFG.baseUrl || '/admin/links', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ links: payload })
      }).then(function (r) {
        return r.json().then(function (data) { return { ok: r.ok, data: data }; });
      }).then(function (res) {
        if (!res.ok || !res.data || res.data.ok !== true) {
          throw new Error((res.data && res.data.error) || '保存失败。');
        }
        if (res.data.links) {
          state = res.data.links.map(function (l) { return { title: l.title, url: l.url }; });
          original = JSON.stringify(state);
        }
        render();
        showToast(res.data.message || '已保存。');
      }).catch(function (err) {
        showToast((err && err.message) || '保存失败。', true);
        saveBtn.disabled = false;
      });
    });
  }

  window.addEventListener('beforeunload', function (ev) {
    if (!dirtyInfo().dirty) return undefined;
    ev.preventDefault();
    ev.returnValue = '';
    return '';
  });

  render();
})();
