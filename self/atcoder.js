(function () {
  'use strict';
  // 登记表单：URL 粘贴解析 / 最近比赛一键填入 / 提交后 busy 防重复
  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }
  ready(function () {
    var form = document.getElementById('ac-reg-form');
    var btn = document.getElementById('ac-reg-btn');
    var input = document.getElementById('ac-reg-contest');
    if (!form || !btn || !input) return;

    // 支持粘贴 https://atcoder.jp/contests/abc280/tasks/... 或 abc280
    function normalize(v) {
      var x = String(v || '').trim();
      var m = x.match(/atcoder\.jp\/contests\/([A-Za-z0-9_]+)/i);
      if (m) return m[1].toLowerCase();
      return x.replace(/[\s/]+$/, '');
    }

    function fill(id, focus) {
      input.value = normalize(id);
      if (focus) {
        form.scrollIntoView({ block: 'center', behavior: 'smooth' });
        try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
      }
    }

    document.addEventListener('click', function (ev) {
      var el = ev.target;
      while (el && el !== document.body && !(el.getAttribute && el.getAttribute('data-fill-contest'))) {
        el = el.parentNode;
      }
      if (!el || !el.getAttribute || !el.getAttribute('data-fill-contest')) return;
      ev.preventDefault();
      fill(el.getAttribute('data-fill-contest'), el.hasAttribute('data-focus-reg'));
    });

    form.addEventListener('submit', function () {
      input.value = normalize(input.value);
      btn.disabled = true;
      btn.textContent = '登记中…';
      // 网络卡住时给出可重试的兜底
      setTimeout(function () {
        if (!btn.disabled) return;
        btn.disabled = false;
        btn.textContent = '重试';
      }, 20000);
    });
  });
})();
