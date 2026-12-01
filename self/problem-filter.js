/* 题库页筛选条的少量交互。
 * 刻意把「哪些是筛选状态」全部交给服务端渲染成 href：
 * 难度 chips、标签、排序、已选条件的链接都是算好的完整 URL，
 * JS 只负责「标签面板开合 / 标签搜索过滤」和「显示分类标签」这两件纯前端的事。
 * 这样即使 JS 挂了（或被浏览器插件拦了），筛选照样能用。
 */
(function () {
  'use strict';

  /* ---------- 标签面板（对齐 LibreOJ /p 的标签逻辑） ----------
   * 打开：点「选择标签」展开面板，再点收起，Esc 也能收起。
   * 选择：点面板里的标签＝直接加入筛选（整页按新 URL 重取数据），不做 toggle；
   *       已加入的标签在面板里置灰不可点，取消只能点行内 chip 上的 ×。
   * 因为点标签会整页刷新，所以把开合状态记在 sessionStorage，刷新后自动恢复，
   * 这样能连着点好几个标签（洛谷在 SPA 里天然保持展开）。
   */
  function initTagPanel() {
    var btn = document.getElementById('pf-tagopen');
    var panel = document.getElementById('pf-tagpanel');
    if (!btn || !panel) return;

    var KEY = 'pf_tagpanel_open';
    var input = document.getElementById('pf-tagq');
    var items = [].slice.call(document.querySelectorAll('#pf-taggroups .pf-tglabel'));
    var groups = [].slice.call(document.querySelectorAll('#pf-taggroups .pf-taggroup'));
    var empty = document.getElementById('pf-tag-empty');
    var timer = null;

    function setOpen(open, remember) {
      panel.classList.toggle('is-closed', !open);
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.title = open ? '收起标签面板' : '点开标签面板，点标签即加入筛选';
      if (open) setTimeout(function () { if (input) input.focus(); }, 30);
      if (remember) {
        try { sessionStorage.setItem(KEY, open ? '1' : '0'); } catch (e) {}
      }
    }

    function apply() {
      var q = (input && input.value || '').trim().toLowerCase();
      var shown = 0;
      items.forEach(function (el) {
        var hit = !q || (el.getAttribute('data-name') || '').indexOf(q) >= 0;
        el.classList.toggle('is-hidden', !hit);
        if (hit) shown++;
      });
      /* 整组都没命中就整段隐藏，免得留下一排空行 */
      groups.forEach(function (g) {
        g.style.display = g.querySelector('.pf-tglabel:not(.is-hidden)') ? '' : 'none';
      });
      if (empty) empty.style.display = shown ? 'none' : 'block';
    }

    btn.addEventListener('click', function () {
      setOpen(panel.classList.contains('is-closed'), true);
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !panel.classList.contains('is-closed')) setOpen(false, true);
    });

    if (input) {
      input.addEventListener('input', function () {
        clearTimeout(timer);
        timer = setTimeout(apply, 120);
      });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); apply(); }
      });
    }

    var wantOpen = false;
    try { wantOpen = sessionStorage.getItem(KEY) === '1'; } catch (e) {}
    if (wantOpen) setOpen(true, false);
  }

  /* ---------- 显示 / 隐藏题目标签（localStorage 记忆）
   * 开关在难度行右端，文案随状态切换：显示标签 / 隐藏标签
   */
  function initTagToggle() {
    var btn = document.getElementById('show_tag');
    if (!btn) return;
    var txt = btn.querySelector('.pf-tagswitch-text');
    var on = false;
    try { on = localStorage.getItem('show_tag') === '1'; } catch (e) {}

    function paint() {
      document.documentElement.classList.toggle('oj-show-tags', on);
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
      btn.title = on ? '收起题目名后面的标签（本机记住选择）' : '在题目名后面显示标签（本机记住选择）';
      if (txt) txt.textContent = on ? '隐藏标签' : '显示标签';
    }
    paint();

    btn.addEventListener('click', function (e) {
      e.preventDefault();
      on = !on;
      try { localStorage.setItem('show_tag', on ? '1' : '0'); } catch (err) {}
      paint();
    });
  }

  /* ---------- 搜索框：恢复旧版行为 ----------
   * 旧版就是一句 Semantic search：输入即出候选，点候选直接进题目页，
   * 直接按回车则提交表单走搜索。
   * 千万不要给第一条候选自动加 .active —— Semantic 的回车分支是
   * 「有 .active 就选中它并 preventDefault」，一旦默认点亮第一条，
   * 回车就变成跳题目、不再搜索了。
   */
  function initSuggest() {
    var $ = window.jQuery;
    var box = document.getElementById('pf-suggest');
    if (!box || !$ || !$.fn || !$.fn.search) return;

    $(box).search({
      apiSettings: {
        url: '/api/v2/search/problems/{query}',
        cache: false
      },
      fields: { title: 'name' }
    });
  }

  /* ---------- 搜索框的清除按钮 ----------
     有 JS 时就地清空输入、不刷新页面（href 仍是「清关键词」的完整地址，无 JS 也能用） */
  function initClear() {
    var a = document.getElementById('pf-clear');
    var input = document.getElementById('pf-keyword');
    if (!a || !input) return;

    function paint() { a.style.display = input.value.trim() ? '' : 'none'; }
    paint();
    input.addEventListener('input', paint);
    a.addEventListener('click', function (e) {
      e.preventDefault();
      input.value = '';
      paint();
      input.focus();
    });
  }

  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }
  ready(function () {
    initTagPanel();
    initTagToggle();
    initClear();
    initSuggest();
  });
})();
