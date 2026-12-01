/* Wiki 百科前端 · 迁移自 33OI
   frontend/content-enhancements.page.ts#mountContentToc   → 目录生成 / 显示开关
   templates/layout/oi33_wiki.html 底部脚本                 → 锚点滚动（兼容中文 id）
   templates/oi33_wiki_import.html                        → 选 .json 文件时读入文本框
*/
(function () {
  'use strict';

  /* ---------------- 目录 ---------------- */
  function headingId(text, index) {
    var slug = String(text).normalize ? text.normalize('NFKC').toLowerCase() : String(text).toLowerCase();
    slug = slug.replace(/[^\w\u3400-\u9fff-]+/g, '-').replace(/^-+|-+$/g, '');
    return 'wiki33-heading-' + (slug || index + 1);
  }

  function mountContentToc() {
    var roots = document.querySelectorAll('[data-content-toc]');
    Array.prototype.forEach.call(roots, function (root) {
      if (root.dataset.tocMounted) return;
      root.dataset.tocMounted = '1';
      var source = root.querySelector('[data-content-toc-source]');
      var layout = root.querySelector('[data-content-toc-layout]');
      var controls = root.querySelector('[data-content-toc-controls]');
      var toggle = root.querySelector('[data-content-toc-toggle]');
      var aside = root.querySelector('[data-content-toc-aside]');
      var list = root.querySelector('[data-content-toc-list]');
      if (!source || !layout || !controls || !toggle || !aside || !list) return;

      var headings = Array.prototype.filter.call(
        source.querySelectorAll('h1, h2, h3, h4, h5, h6'),
        function (h) { return !!(h.textContent || '').trim(); }
      );
      if (!headings.length) return;

      var usedIds = {};
      Array.prototype.forEach.call(document.querySelectorAll('[id]'), function (el) {
        if (headings.indexOf(el) === -1) usedIds[el.id] = 1;
      });
      var minLevel = 6;
      headings.forEach(function (h) {
        minLevel = Math.min(minLevel, Number(h.tagName.slice(1)));
      });
      headings.forEach(function (heading, index) {
        var text = (heading.textContent || '').trim();
        var id = heading.id || headingId(text, index);
        var base = id, suffix = 2;
        while (usedIds[id]) id = base + '-' + (suffix++);
        heading.id = id;
        usedIds[id] = 1;

        var item = document.createElement('li');
        var link = document.createElement('a');
        link.className = 'oi33-content-toc__link';
        link.href = '#' + encodeURIComponent(id);
        link.textContent = text;
        link.style.setProperty('--oi33-toc-depth', String(Number(heading.tagName.slice(1)) - minLevel));
        item.appendChild(link);
        list.appendChild(item);
      });

      var storageKey = 'wiki33.contentToc.visible';
      var visible = true;
      try {
        var saved = window.localStorage.getItem(storageKey);
        if (saved !== null) visible = saved === '1';
      } catch (e) { /* localStorage 可能不可用 */ }

      function update() {
        if (toggle.checked) layout.classList.add('is-toc-visible');
        else layout.classList.remove('is-toc-visible');
        aside.hidden = !toggle.checked;
        try { window.localStorage.setItem(storageKey, toggle.checked ? '1' : '0'); } catch (e) {}
      }
      toggle.checked = visible;
      controls.hidden = false;
      toggle.addEventListener('change', update);
      update();
    });
  }

  /* ---------------- 锚点滚动 ---------------- */
  function decodeHash(hash) {
    var raw = (hash || '').replace(/^#/, '');
    if (!raw) return [];
    try {
      var decoded = decodeURIComponent(raw);
      return decoded === raw ? [raw] : [raw, decoded];
    } catch (e) { return [raw]; }
  }
  function findHashTarget(hash) {
    var ids = decodeHash(hash);
    for (var i = 0; i < ids.length; i++) {
      var target = document.getElementById(ids[i]);
      if (target) return target;
    }
    return null;
  }
  function fixedHeaderOffset() {
    var offset = 0;
    var nav = document.querySelector('.oj-topbar');
    if (nav) {
      var style = window.getComputedStyle(nav);
      if (style.display !== 'none' && style.position === 'fixed') {
        offset = Math.max(offset, nav.getBoundingClientRect().height);
      }
    }
    return offset + 10;
  }
  function scrollToHash(hash) {
    var target = findHashTarget(hash || window.location.hash);
    if (!target) return false;
    var top = target.getBoundingClientRect().top + window.pageYOffset - fixedHeaderOffset();
    window.scrollTo(0, Math.max(0, top));
    return true;
  }
  function queueScrollToHash(hash) {
    scrollToHash(hash);
    [0, 120, 320, 700].forEach(function (ms) {
      setTimeout(function () { scrollToHash(hash); }, ms);
    });
  }

  document.addEventListener('click', function (event) {
    var link = event.target.closest && event.target.closest('.wiki33-prose a[href^="#"]');
    if (!link) return;
    var hash = link.getAttribute('href');
    if (!findHashTarget(hash)) return;
    event.preventDefault();
    if (window.location.hash !== hash) history.pushState(null, '', hash);
    queueScrollToHash(hash);
  }, true);

  if (window.location.hash) {
    queueScrollToHash(window.location.hash);
    window.addEventListener('load', function () { queueScrollToHash(window.location.hash); });
  }
  window.addEventListener('hashchange', function () { queueScrollToHash(window.location.hash); });

  /* ---------------- 导入页：选文件后读入文本框 ---------------- */
  var fileInput = document.getElementById('wiki33-file');
  var jsonArea = document.getElementById('wiki33-json');
  if (fileInput && jsonArea) {
    fileInput.addEventListener('change', function () {
      var f = fileInput.files && fileInput.files[0];
      if (!f || !window.FileReader) return;
      var reader = new FileReader();
      reader.onload = function () { jsonArea.value = String(reader.result || ''); };
      reader.readAsText(f, 'utf-8');
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountContentToc);
  else mountContentToc();
})();
