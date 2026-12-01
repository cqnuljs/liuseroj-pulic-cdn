/*!
 * Markdown 编辑器容器（CasketStar）通用挂载器
 * 供 views/partials/md_editor.ejs 使用；粘贴板、题解等投稿页共用。
 *
 * 编辑器 bundle 有几个硬约定，页面模板不该重复踩：
 *   1. 只认 id="content" 的 textarea 作为取值 / 回写目标；
 *   2. 挂载点 id 固定为 "casket-editor"；
 *   3. 自动保存的 localStorage key 取自 input[name="pasteid"]。
 * 本文件负责把这些约定补齐，并在编辑器加载失败时回退成原生 textarea。
 */
(function () {
  'use strict';

  var BUNDLE = '/casket-paste/assets/paste-editor.js?v=20261123d';
  var booted = false;

  function showNative(root) {
    var ta = root.querySelector('textarea[data-md-input]');
    root.classList.add('md-editor--native');
    if (ta) ta.style.display = 'block';
  }

  /* 自动保存 key：页面已有 pasteid 字段（粘贴板页）就沿用，否则放一个不参与提交的占位 */
  function ensureAutosaveKey(root) {
    if (document.querySelector('input[name="pasteid"]')) return;
    var key = root.getAttribute('data-md-key') || (location.pathname + location.search);
    var holder = document.createElement('input');
    holder.type = 'hidden';
    holder.name = 'pasteid';
    holder.value = key;
    holder.setAttribute('data-md-autosave-key', '1');
    // 故意挂在 form 之外：只给编辑器读，不随表单提交
    document.body.appendChild(holder);
  }

  function initRoot(root) {
    if (root.getAttribute('data-md-ready') === '1') return;
    var ta = root.querySelector('textarea[data-md-input]');
    var mountEl = root.querySelector('[data-md-mount]');
    if (!ta || !mountEl) return;

    // 页面里已有别的 #content，说明存在冲突的第二个编辑器，安全起见不接管
    var occupied = document.getElementById('content');
    if (occupied && occupied !== ta) {
      showNative(root);
      return;
    }
    ta.id = 'content';
    mountEl.id = 'casket-editor';
    root.setAttribute('data-md-ready', '1');
    ensureAutosaveKey(root);

    // 必填校验：textarea 被隐藏时原生 required 无法聚焦，会静默拦截提交
    if (root.getAttribute('data-md-required') === '1') {
      var form = ta.closest('form');
      if (form && !form.getAttribute('data-md-required-bound')) {
        form.setAttribute('data-md-required-bound', '1');
        form.addEventListener('submit', function (ev) {
          if ((ta.value || '').trim()) return;
          ev.preventDefault();
          var cm = root.querySelector('.cm-content');
          if (cm) cm.focus();
          window.alert('请先填写内容');
        });
      }
    }

    if (booted) return;
    booted = true;

    var script = document.createElement('script');
    script.src = BUNDLE;
    script.defer = true;
    script.onerror = function () { showNative(root); };
    script.onload = function () {
      // bundle 是异步挂载 Vue，给一点时间再判断是否需要回退
      window.setTimeout(function () {
        if (!document.querySelector('#casket-editor .cm-editor')) showNative(root);
      }, 1500);
    };
    document.body.appendChild(script);
  }

  function init() {
    var roots = document.querySelectorAll('[data-md-editor]');
    for (var i = 0; i < roots.length; i++) initRoot(roots[i]);
  }

  /* 对外 API：给 AI 填充、工具按钮等外部逻辑用，避免直接摸 textarea 导致编辑器不同步 */
  window.OJMDEditor = {
    getValue: function () {
      var ta = document.getElementById('content');
      return ta ? ta.value : '';
    },
    setValue: function (text) {
      var ta = document.getElementById('content');
      if (!ta) return false;
      ta.value = text == null ? '' : String(text);
      try { ta.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { /* ignore */ }
      return true;
    },
    focus: function () {
      var cm = document.querySelector('#casket-editor .cm-content');
      if (cm) { cm.focus(); return true; }
      return false;
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
