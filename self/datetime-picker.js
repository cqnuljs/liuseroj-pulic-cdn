/*!
 * syzoj date picker —— 参考 Hydro (hydro-dev/Hydro) 的
 * packages/ui-default/components/datepicker/datepicker.page.tsx 移植
 *
 * 只负责「日期」：点击输入框弹出月历（替代 Fomantic 的 $().calendar()）。
 * 「时间」改用 Semantic-UI 的 dropdown（页面里实现），不再需要滚动列表。
 *
 * 用法：
 *   SyzojDateTime.date(document.getElementById('start_date'));
 *   SyzojDateTime.parseDate('2026-10-22');   // -> Date | null
 *   SyzojDateTime.parseClock('23:59');       // -> {h:23, m:59} | null
 *
 * 纯 DOM 实现，不依赖 jQuery / Semantic 的 JS 模块。
 */
(function (window, document) {
  'use strict';

  var WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日'];

  /* ---------------- 基础工具 ---------------- */

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function toISODate(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function sameDay(a, b) {
    return !!a && !!b &&
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate();
  }
  function startOfMonth(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }

  // 'YYYY-MM-DD' / 'YYYY/M/D' / 'YYYY.M.D' -> Date（非法返回 null，含 2 月 30 日这类）
  function parseISODate(str) {
    var m = String(str == null ? '' : str).trim().match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    var date = new Date(y, mo - 1, d);
    if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
    return date;
  }

  // '9:5' / '09:05' / '0905' -> {h, m}
  function parseClock(str) {
    var m = String(str == null ? '' : str).trim().match(/^(\d{1,2})\s*[:：]?\s*(\d{1,2})$/);
    if (!m) return null;
    var h = +m[1], mi = +m[2];
    if (h > 23 || mi > 59) return null;
    return { h: h, m: mi };
  }

  // 月视图的 42 个格子，周一为每周第一天（Hydro / 中文习惯）
  function buildMonthGrid(year, month) {
    var first = new Date(year, month, 1);
    var offset = (first.getDay() + 6) % 7; // 周一 -> 0
    var cells = [];
    for (var i = 0; i < 42; i++) {
      cells.push(new Date(year, month, 1 - offset + i));
    }
    return cells;
  }

  /* ---------------- 样式（只注入一次） ---------------- */

  var CSS = [
    '.sdt-popup{position:absolute;z-index:1200;background:#fff;border:1px solid rgba(34,36,38,.15);',
    'border-radius:.28571429rem;box-shadow:0 2px 12px rgba(34,36,38,.16);font-size:13px;color:#333;',
    'user-select:none;opacity:0;transform:translateY(-4px);transition:opacity .15s ease,transform .15s ease;',
    'pointer-events:none;box-sizing:border-box}',
    '.sdt-popup.visible{opacity:1;transform:none;pointer-events:auto}',

    '.sdt-calendar{width:264px;padding:8px}',
    '.sdt-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px}',
    '.sdt-title{font-weight:600;font-size:13px}',
    '.sdt-nav{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;',
    'border-radius:3px;cursor:pointer;color:#666;font-size:16px;line-height:1}',
    '.sdt-nav:hover{background:#f0f0f0;color:#222}',
    '.sdt-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:2px}',
    '.sdt-wd{text-align:center;color:#999;font-size:11px;padding:2px 0 4px}',
    '.sdt-day{display:flex;align-items:center;justify-content:center;height:28px;border-radius:3px;',
    'cursor:pointer;color:#333}',
    '.sdt-day:hover{background:#e8f0fe}',
    '.sdt-day.muted{color:#c9c9c9}',
    '.sdt-day.today{box-shadow:inset 0 0 0 1px #2185d0}',
    '.sdt-day.active{background:#2185d0;color:#fff;font-weight:600}',
    '.sdt-foot{display:flex;justify-content:space-between;margin-top:8px;padding-top:6px;',
    'border-top:1px solid #f0f0f0}',
    '.sdt-act{cursor:pointer;color:#2185d0;padding:2px 4px;border-radius:3px}',
    '.sdt-act:hover{background:#e8f0fe}'
  ].join('');

  function injectCSS() {
    if (document.getElementById('sdt-style')) return;
    var style = document.createElement('style');
    style.id = 'sdt-style';
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  /* ---------------- 弹层管理（同一时刻只开一个） ---------------- */

  var current = null;
  var globalBound = false;

  function openPopup(entry) {
    if (current && current.popup !== entry.popup) current.close();
    entry.wrap = entry.input.parentElement;
    current = entry;
    entry.popup.classList.add('visible');
  }

  function closeCurrent() {
    if (!current) return;
    var entry = current;
    current = null;
    entry.close();
  }

  function bindGlobal() {
    if (globalBound) return;
    globalBound = true;

    // 点击弹层与输入框之外的地方关闭
    document.addEventListener('mousedown', function (e) {
      if (!current) return;
      if (current.popup.contains(e.target)) return;
      if (current.input === e.target || current.input.contains(e.target)) return;
      // 输入框外层 .ui.input 里的图标也算「自己人」
      if (current.wrap && current.wrap.contains(e.target)) return;
      closeCurrent();
    }, true);

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' || e.keyCode === 27) closeCurrent();
    });

    // 页面滚动 / 尺寸变化时关闭，避免弹层飘走；
    // 但要放过弹层内部（时间列表）自身的滚动
    window.addEventListener('scroll', function (e) {
      if (!current) return;
      var t = e.target;
      if (t && t.nodeType === 1 && current.popup.contains(t)) return;
      closeCurrent();
    }, true);
    window.addEventListener('resize', closeCurrent);
  }

  // 点击 .ui.input 左侧的日历 / 时钟图标时，也让它聚焦并展开弹层
  function bindIconFocus(input) {
    var wrap = input.parentElement;
    if (!wrap) return;
    wrap.addEventListener('click', function (e) {
      if (e.target === input) return;
      if (e.target.tagName === 'I') input.focus();
    });
  }

  /* ---------------- 定位 ---------------- */
  function place(popup, input, minWidth) {
    var r = input.getBoundingClientRect();
    var viewW = document.documentElement.clientWidth;
    var viewH = document.documentElement.clientHeight;
    var width = Math.max(Math.round(r.width), minWidth || 0);
    var height = popup.offsetHeight;

    popup.style.width = width + 'px';

    var left = r.left + window.pageXOffset;
    if (left + width > window.pageXOffset + viewW - 8) {
      left = window.pageXOffset + viewW - 8 - width;
    }
    if (left < window.pageXOffset + 8) left = window.pageXOffset + 8;

    var top = r.bottom + window.pageYOffset + 2;
    if (r.bottom + height > viewH - 8 && r.top - height - 2 > 0) {
      top = r.top + window.pageYOffset - height - 2; // 下方放不下就翻到上方
    }

    popup.style.left = left + 'px';
    popup.style.top = top + 'px';
  }

  function fireChange(input) {
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /* ---------------- 日期选择 ---------------- */

  function attachDate(input) {
    if (!input || input.__sdtDate) return;
    input.__sdtDate = true;
    injectCSS();
    bindGlobal();

    input.setAttribute('autocomplete', 'off');
    input.setAttribute('placeholder', input.getAttribute('placeholder') || 'YYYY-MM-DD');
    input.maxLength = 10;

    var popup = document.createElement('div');
    popup.className = 'sdt-popup sdt-calendar';
    document.body.appendChild(popup);

    var view = startOfMonth(new Date());
    var selected = null;

    function render() {
      var today = new Date();
      var cells = buildMonthGrid(view.getFullYear(), view.getMonth());
      var html = '';

      html += '<div class="sdt-head">' +
        '<a class="sdt-nav" data-nav="-1" title="上个月">&#8249;</a>' +
        '<span class="sdt-title">' + view.getFullYear() + '年' + (view.getMonth() + 1) + '月</span>' +
        '<a class="sdt-nav" data-nav="1" title="下个月">&#8250;</a>' +
        '</div>';

      html += '<div class="sdt-grid">';
      for (var i = 0; i < 7; i++) html += '<span class="sdt-wd">' + WEEK_LABELS[i] + '</span>';
      for (var j = 0; j < cells.length; j++) {
        var d = cells[j];
        var cls = 'sdt-day';
        if (d.getMonth() !== view.getMonth()) cls += ' muted';
        if (sameDay(d, today)) cls += ' today';
        if (sameDay(d, selected)) cls += ' active';
        html += '<a class="' + cls + '" data-date="' + toISODate(d) + '">' + d.getDate() + '</a>';
      }
      html += '</div>';

      html += '<div class="sdt-foot">' +
        '<a class="sdt-act" data-act="today">今天</a>' +
        '<a class="sdt-act" data-act="clear">清空</a>' +
        '</div>';

      popup.innerHTML = html;
    }

    function pick(date) {
      selected = date;
      view = startOfMonth(date);
      input.value = toISODate(date);
      close();
      fireChange(input);
    }

    function open() {
      selected = parseISODate(input.value);
      view = selected ? startOfMonth(selected) : startOfMonth(new Date());
      render();
      openPopup({ popup: popup, input: input, close: close });
      place(popup, input, 264);
    }

    function close() {
      popup.classList.remove('visible');
      if (current && current.popup === popup) current = null;
    }

    popup.addEventListener('click', function (e) {
      var t = e.target;
      if (t.dataset && t.dataset.nav) {
        view = new Date(view.getFullYear(), view.getMonth() + Number(t.dataset.nav), 1);
        render();
        return;
      }
      if (t.dataset && t.dataset.date) {
        var d = parseISODate(t.dataset.date);
        if (d) pick(d);
        return;
      }
      if (t.dataset && t.dataset.act === 'today') {
        pick(new Date());
        return;
      }
      if (t.dataset && t.dataset.act === 'clear') {
        selected = null;
        input.value = '';
        close();
        fireChange(input);
      }
    });

    bindIconFocus(input);
    input.addEventListener('focus', open);
    input.addEventListener('click', function () {
      if (!popup.classList.contains('visible')) open();
    });

    input.addEventListener('blur', function () {
      var normalized = parseISODate(input.value);
      input.value = normalized ? toISODate(normalized) : input.value.trim();
    });

    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.keyCode === 13) {
        var d = parseISODate(input.value);
        if (d) { input.value = toISODate(d); fireChange(input); }
        close();
        e.preventDefault();
      }
    });
  }

  window.SyzojDateTime = {
    date: attachDate,
    parseDate: parseISODate,
    parseClock: parseClock,
    buildMonthGrid: buildMonthGrid, // 暴露出来方便单测
    formatDate: function (d) { return d ? toISODate(d) : ''; },
    pad2: pad2
  };
})(window, document);
