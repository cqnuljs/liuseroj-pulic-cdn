/* 后台 v2 · 文档编辑器：帮助中心与四份规则文档共用。
 * 服务端：modules/admin_v2.js 的 /admin/help/:slug* 路由；正文存 libs/site_doc.js 的 site_doc 表。
 * 预览走站内已有的 POST /api/markdown，渲染规则与前台完全一致。
 * 草稿：输入 1.5 秒后写进 localStorage（key = av2-doc-draft:<slug>），
 *       再次进入该篇时提示恢复；保存或回滚成功后自动清除。 */
(function () {
  'use strict';

  var CFG = window.__AV2_HELP || {};
  var slug = CFG.slug || '';
  var revision = Number(CFG.revision) || 1;
  var maxBytes = Number(CFG.maxBytes) || 200 * 1024;
  var draftKey = CFG.draftKey || ('av2-doc-draft:' + slug);
  var API = '/admin/help/' + encodeURIComponent(slug);

  var ta = document.getElementById('av2HelpContent');
  var previewBox = document.getElementById('av2HelpPreview');
  var statusEl = document.getElementById('av2HelpStatus');
  var countEl = document.getElementById('av2HelpCount');
  var saveBtn = document.getElementById('av2HelpSave');
  var resetBtn = document.getElementById('av2HelpReset');
  var titleInput = document.getElementById('av2DocTitle');
  var dateInput = document.getElementById('av2DocEffective');
  var toast = document.getElementById('av2Toast');
  if (!ta) return;

  var initialValue = ta.value;
  var initialTitle = titleInput ? titleInput.value : '';
  var initialDate = dateInput ? dateInput.value : '';
  var currentTab = 'edit';
  var saving = false;
  var restoring = false;
  var draftTimer = null;

  var modal = document.getElementById('av2HelpModal');
  var modalBody = document.getElementById('av2HelpModalBody');
  var modalMeta = document.getElementById('av2HelpModalMeta');
  var modalRestoreBtn = document.getElementById('av2HelpModalRestore');
  var modalHistoryId = null;

  /* ---------------------------------------------- 提示 */

  function showToast(text, isError) {
    if (!toast) return;
    toast.textContent = text;
    toast.className = 'av2-toast' + (isError ? ' is-error' : '');
    toast.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(function () { toast.hidden = true; }, 3200);
  }

  function setStatus(text, tone) {
    if (!statusEl) return;
    statusEl.textContent = text || '';
    statusEl.className = 'av2-help-status' + (tone ? ' is-' + tone : '');
  }

  function bytesOf(text) {
    if (window.TextEncoder) return new TextEncoder().encode(text).length;
    return unescape(encodeURIComponent(text)).length;
  }

  function isDirty() {
    if (ta.value !== initialValue) return true;
    if (titleInput && titleInput.value !== initialTitle) return true;
    if (dateInput && dateInput.value !== initialDate) return true;
    return false;
  }

  /* ---------------------------------------------- 字数 */

  function updateCount() {
    var text = ta.value;
    var bytes = bytesOf(text);
    var kb = (bytes / 1024).toFixed(1);
    if (countEl) {
      countEl.textContent = text.length + ' 字 · ' + kb + ' / ' + (maxBytes / 1024) + ' KiB';
      countEl.classList.toggle('is-over', bytes > maxBytes);
    }
  }

  function markDirty() {
    updateCount();
    if (bytesOf(ta.value) > maxBytes) {
      setStatus('超出大小上限，无法保存', 'error');
    } else {
      setStatus(isDirty() ? '有未保存的修改' : '已同步', isDirty() ? 'warn' : '');
    }
    scheduleDraft();
  }

  /* ---------------------------------------------- 草稿 */

  function writeDraft() {
    if (!isDirty()) return;
    try {
      localStorage.setItem(draftKey, JSON.stringify({
        content: ta.value,
        title: titleInput ? titleInput.value : '',
        effective_at: dateInput ? dateInput.value : '',
        at: Date.now(),
        revision: revision
      }));
    } catch (e) { /* 隐私模式或空间不足，忽略 */ }
  }

  function scheduleDraft() {
    if (draftTimer) clearTimeout(draftTimer);
    draftTimer = setTimeout(writeDraft, 1500);
  }

  function clearDraft() {
    try { localStorage.removeItem(draftKey); } catch (e) { /* ignore */ }
  }

  function readDraft() {
    try {
      var raw = localStorage.getItem(draftKey);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || typeof data.content !== 'string') return null;
      return data;
    } catch (e) { return null; }
  }

  function showDraftBanner(draft) {
    var host = document.querySelector('.av2-help-editor');
    if (!host || !host.parentNode) return;
    var bar = document.createElement('div');
    bar.className = 'av2-notice is-warn';
    bar.setAttribute('role', 'status');

    var title = document.createElement('strong');
    title.textContent = '发现未保存的草稿';
    var desc = document.createElement('span');
    desc.textContent = '上次编辑于 ' + new Date(Number(draft.at) || Date.now()).toLocaleString('zh-CN', { hour12: false }) +
      '，基于第 ' + (draft.revision || '?') + ' 版。恢复后会覆盖当前编辑框内容。';

    var actions = document.createElement('span');
    actions.className = 'av2-notice-actions';
    var restore = document.createElement('button');
    restore.type = 'button';
    restore.className = 'av2-btn is-sm is-primary';
    restore.textContent = '恢复草稿';
    var drop = document.createElement('button');
    drop.type = 'button';
    drop.className = 'av2-btn is-sm';
    drop.textContent = '丢弃草稿';

    restore.addEventListener('click', function () {
      ta.value = draft.content;
      if (titleInput && typeof draft.title === 'string') titleInput.value = draft.title;
      if (dateInput && typeof draft.effective_at === 'string') dateInput.value = draft.effective_at;
      bar.parentNode.removeChild(bar);
      updateCount();
      setStatus('已恢复草稿，记得保存', 'warn');
      ta.focus();
    });
    drop.addEventListener('click', function () {
      clearDraft();
      if (bar.parentNode) bar.parentNode.removeChild(bar);
      showToast('已丢弃草稿');
    });

    actions.appendChild(restore);
    actions.appendChild(drop);
    bar.appendChild(title);
    bar.appendChild(desc);
    bar.appendChild(actions);
    host.parentNode.insertBefore(bar, host);
  }

  /* ---------------------------------------------- 预览 */

  // 预览时把占位符换成真实值，避免看到 {{SITE}} 之类
  function previewText(text) {
    var site = CFG.siteName || '';
    return String(text)
      .replace(/\{\{SITE\}\}/g, site)
      .replace(/\{\{MAIL\}\}/g, CFG.mail || '（联系邮箱待设置）')
      .replace(/\{\{OPERATOR\}\}/g, CFG.operator || (site + ' 运营团队'))
      .replace(/\{\{YEAR\}\}/g, String(new Date().getFullYear()));
  }

  function renderMarkdown(text) {
    return fetch('/api/markdown', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      body: 's=' + encodeURIComponent(previewText(text))
    }).then(function (res) {
      if (!res.ok) throw new Error('预览渲染失败。');
      return res.text();
    });
  }

  function switchTab(tab) {
    currentTab = tab;
    document.querySelectorAll('[data-help-tab]').forEach(function (btn) {
      var active = btn.getAttribute('data-help-tab') === tab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    if (tab === 'preview') {
      ta.hidden = true;
      previewBox.hidden = false;
      previewBox.innerHTML = '<p class="av2-dim">正在渲染…</p>';
      renderMarkdown(ta.value).then(function (html) {
        previewBox.innerHTML = html || '<p class="av2-dim">（正文为空）</p>';
      }).catch(function (err) {
        previewBox.innerHTML = '<p class="av2-dim">' + (err.message || '渲染失败') + '</p>';
      });
    } else {
      previewBox.hidden = true;
      ta.hidden = false;
      ta.focus();
    }
  }

  /* ---------------------------------------------- 工具栏插入 */

  function insertAtCursor(text, wrap) {
    var start = ta.selectionStart;
    var end = ta.selectionEnd;
    var selected = ta.value.slice(start, end);
    var out;
    if (wrap) {
      out = wrap[0] + (selected || text) + wrap[1];
    } else {
      out = text + (selected || '');
    }
    ta.setRangeText(out, start, end, 'end');
    if (!selected && wrap) {
      var caret = start + wrap[0].length;
      ta.setSelectionRange(caret, caret + text.length);
    }
    ta.focus();
    markDirty();
  }

  document.querySelectorAll('[data-help-insert]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (currentTab === 'preview') switchTab('edit');
      var kind = btn.getAttribute('data-help-insert');
      var line = ta.value.slice(0, ta.selectionStart).split('\n').length;
      if (kind === 'h2') insertAtCursor('## 小节标题\n');
      else if (kind === 'h3') insertAtCursor('### 小节标题\n');
      else if (kind === 'ul') insertAtCursor('- 列表项\n');
      else if (kind === 'code') insertAtCursor('\n```text\n在这里贴代码或数据包结构\n```\n');
      else if (kind === 'link') insertAtCursor('链接文字', ['[', '](/path)']);
      else if (kind === 'site') insertAtCursor('{{SITE}}');
      else if (kind === 'mail') insertAtCursor('{{MAIL}}');
      else if (kind === 'operator') insertAtCursor('{{OPERATOR}}');
      else if (kind === 'rule') insertAtCursor('\n---\n');
      setStatus('已插入于第 ' + line + ' 行，注意检查空行', 'warn');
    });
  });

  /* ---------------------------------------------- 保存 */

  function save() {
    if (saving) return;
    var text = ta.value;
    if (!text.trim()) {
      showToast('正文不能为空。', true);
      ta.focus();
      return;
    }
    if (bytesOf(text) > maxBytes) {
      showToast('内容超过 ' + (maxBytes / 1024) + ' KiB，请精简后再保存。', true);
      return;
    }

    saving = true;
    saveBtn.disabled = true;
    setStatus('正在保存…');

    fetch(API, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: text,
        title: titleInput ? titleInput.value : undefined,
        effective_at: dateInput ? dateInput.value : undefined,
        revision: revision
      })
    }).then(function (res) {
      return res.json().then(function (data) { return { ok: res.ok, data: data }; });
    }).then(function (result) {
      var data = result.data || {};
      if (!result.ok || !data.ok) {
        if (data.code === 'CONFLICT') {
          showToast(data.message || '内容已被他人修改，请刷新后重试。', true);
          setStatus('保存冲突：当前线上是第 ' + (data.revision || '?') + ' 版', 'error');
          return;
        }
        throw new Error(data.message || '保存失败。');
      }
      revision = Number(data.revision) || revision + 1;
      initialValue = text;
      if (titleInput) initialTitle = titleInput.value;
      if (dateInput) initialDate = dateInput.value;
      clearDraft();
      setStatus('已保存为第 ' + revision + ' 版', 'ok');
      showToast('已保存第 ' + revision + ' 版，前台刷新即可看到');
      setTimeout(function () { window.location.reload(); }, 900);
    }).catch(function (err) {
      showToast(err.message || '保存失败。', true);
      setStatus('保存失败', 'error');
    }).then(function () {
      saving = false;
      saveBtn.disabled = false;
    });
  }

  saveBtn.addEventListener('click', save);
  ta.addEventListener('input', markDirty);
  if (titleInput) titleInput.addEventListener('input', markDirty);
  if (dateInput) dateInput.addEventListener('input', markDirty);

  // Ctrl/Cmd + S 保存
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 's') {
      e.preventDefault();
      save();
    }
  });

  resetBtn.addEventListener('click', function () {
    if (!isDirty()) {
      showToast('没有需要放弃的修改。');
      return;
    }
    if (!window.confirm('放弃当前所有未保存的修改？')) return;
    ta.value = initialValue;
    if (titleInput) titleInput.value = initialTitle;
    if (dateInput) dateInput.value = initialDate;
    clearDraft();
    if (currentTab === 'preview') switchTab('edit');
    markDirty();
    setStatus('已还原到上次保存的内容');
  });

  // 有未保存修改时离开页面先拦一下
  window.addEventListener('beforeunload', function (e) {
    if (!isDirty()) return;
    writeDraft();
    e.preventDefault();
    e.returnValue = '';
    return '';
  });

  /* ---------------------------------------------- 历史版本 */

  function openModal() {
    if (!modal) return;
    modal.hidden = false;
    document.body.classList.add('av2-modal-open');
  }

  function closeModal() {
    if (!modal) return;
    modal.hidden = true;
    document.body.classList.remove('av2-modal-open');
    modalHistoryId = null;
  }

  if (modal) {
    modal.querySelectorAll('[data-help-close]').forEach(function (el) {
      el.addEventListener('click', closeModal);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !modal.hidden) closeModal();
    });
  }

  function viewHistory(id) {
    modalHistoryId = String(id);
    modalMeta.textContent = '载入中…';
    modalBody.innerHTML = '<p class="av2-dim">正在载入…</p>';
    openModal();

    fetch(API + '/history/' + encodeURIComponent(id), { credentials: 'same-origin' })
      .then(function (res) { return res.json().then(function (d) { return { ok: res.ok, data: d }; }); })
      .then(function (result) {
        if (!result.ok || !result.data.ok) throw new Error((result.data && result.data.message) || '读取失败。');
        var snap = result.data;
        modalMeta.textContent = '原第 ' + snap.revision + ' 版 · 归档于 ' +
          new Date(Number(snap.archived_at) * 1000).toLocaleString('zh-CN', { hour12: false });
        return renderMarkdown(snap.content).then(function (html) {
          modalBody.innerHTML = html || '<p class="av2-dim">（该版本内容为空）</p>';
        });
      })
      .catch(function (err) {
        modalMeta.textContent = '读取失败';
        modalBody.innerHTML = '<p class="av2-dim">' + (err.message || '读取失败') + '</p>';
      });
  }

  function restoreHistory(id, rev) {
    if (restoring) return;
    if (!window.confirm('把第 ' + rev + ' 版的内容回滚为当前版本？\n\n当前内容会先归档进历史，回滚后生成第 ' + (revision + 1) + ' 版。')) return;

    restoring = true;
    if (modalRestoreBtn) modalRestoreBtn.disabled = true;
    fetch(API + '/restore/' + encodeURIComponent(id), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    }).then(function (res) { return res.json().then(function (d) { return { ok: res.ok, data: d }; }); })
      .then(function (result) {
        var data = result.data || {};
        if (!result.ok || !data.ok) throw new Error(data.message || '回滚失败。');
        clearDraft();
        showToast('已回滚，当前为第 ' + data.revision + ' 版');
        initialValue = ta.value;   // 避免 beforeunload 拦截
        setTimeout(function () { window.location.reload(); }, 800);
      })
      .catch(function (err) {
        showToast(err.message || '回滚失败。', true);
        restoring = false;
        if (modalRestoreBtn) modalRestoreBtn.disabled = false;
      });
  }

  document.querySelectorAll('[data-help-view]').forEach(function (btn) {
    btn.addEventListener('click', function () { viewHistory(btn.getAttribute('data-help-view')); });
  });

  document.querySelectorAll('[data-help-restore]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      restoreHistory(btn.getAttribute('data-help-restore'), btn.getAttribute('data-rev'));
    });
  });

  if (modalRestoreBtn) {
    modalRestoreBtn.addEventListener('click', function () {
      if (!modalHistoryId) return;
      var rev = (modalMeta.textContent.match(/第 (\d+) 版/) || [])[1] || '?';
      closeModal();
      restoreHistory(modalHistoryId, rev);
    });
  }

  /* ---------------------------------------------- 初始化 */

  document.querySelectorAll('[data-help-tab]').forEach(function (btn) {
    btn.addEventListener('click', function () { switchTab(btn.getAttribute('data-help-tab')); });
  });

  updateCount();
  setStatus(isDirty() ? '有未保存的修改' : '已同步');

  var draft = readDraft();
  if (draft && draft.content !== ta.value) showDraftBanner(draft);
})();
