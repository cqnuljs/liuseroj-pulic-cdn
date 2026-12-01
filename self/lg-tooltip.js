/*!
 * lg-tooltip.js —— 极简悬浮气泡（给 [data-lg-tip] 元素用）
 *
 * 为什么自定义属性、不复用 data-tooltip：
 *   本站除了 semantic-ui 2.5.0（js 里没有 tooltip）还加载了 fomantic-ui 2.9.4 的 CSS，
 *   里面有一条纯 CSS 规则 `[data-tooltip]::after { content: attr(data-tooltip) }`，
 *   会自己弹一个白色气泡。若这里也认 data-tooltip，同一个按钮就会同时出现白、深两个气泡。
 *   所以本脚本只认 data-lg-tip（fomantic 不认识这个属性），互不干扰。
 *
 * 用法：<a data-lg-tip="文案" data-position="bottom center">…</a>
 *      data-position 只看第一个词：top / bottom（默认 bottom，放不下会自动翻转）
 *      data-lg-tip 为空 → 不显示
 *
 * 只在题目页（problem / problem_choice）引入。要撤掉：删掉本文件 + 两个页面里的
 * 一行 <script>，页面没有其它依赖。
 */
(function (window, document) {
  'use strict';

  if (window.lgTooltip) return;

  var CSS = [
    '#lg-tip{position:fixed;z-index:99999;left:0;top:0;display:block;visibility:hidden;',
    'max-width:320px;padding:7px 11px;border-radius:7px;background:#2c3138;color:#f3f5f8;',
    'font-size:12.5px;line-height:1.55;text-align:left;white-space:normal;pointer-events:none;',
    'box-shadow:0 6px 22px rgba(0,0,0,.22);opacity:0;transform:translateY(-3px);',
    'transition:opacity .13s ease,transform .13s ease;font-family:inherit;}',
    '#lg-tip.lg-on{visibility:visible;opacity:1;transform:translateY(0);}',
    '#lg-tip::after{content:"";position:absolute;width:8px;height:8px;background:inherit;transform:rotate(45deg);}',
    '#lg-tip.lg-arrow-top::after{top:-4px;left:50%;margin-left:-4px;}',
    '#lg-tip.lg-arrow-bottom::after{bottom:-4px;left:50%;margin-left:-4px;}',
    'body.dark-mode #lg-tip,body:has(#dark-mode) #lg-tip{background:#3d434d;color:#eef1f5;',
    'box-shadow:0 6px 22px rgba(0,0,0,.5);}'
  ].join('');

  var tip = null;
  var curEl = null;
  var showTimer = null;
  var hideTimer = null;

  function ensureTip() {
    if (tip) return tip;
    var style = document.createElement('style');
    style.id = 'lg-tip-style';
    style.textContent = CSS;
    (document.head || document.documentElement).appendChild(style);

    tip = document.createElement('div');
    tip.id = 'lg-tip';
    tip.setAttribute('role', 'tooltip');
    document.body.appendChild(tip);
    return tip;
  }

  function textOf(el) {
    var t = el.getAttribute('data-lg-tip');
    return t ? String(t).replace(/\s+/g, ' ').trim() : '';
  }

  function isTop(el) {
    var p = (el.getAttribute('data-position') || '').toLowerCase();
    return p.indexOf('top') === 0;
  }

  function place(el) {
    var rect = el.getBoundingClientRect();
    var w = tip.offsetWidth;
    var h = tip.offsetHeight;
    var vw = window.innerWidth || document.documentElement.clientWidth;
    var vh = window.innerHeight || document.documentElement.clientHeight;
    var gap = 9;
    var top = isTop(el) ? rect.top - h - gap : rect.bottom + gap;

    // 贴边自动翻转：下方放不下就翻到上方，反之亦然
    if (!isTop(el) && top + h > vh - 6) top = rect.top - h - gap;
    if (isTop(el) && top < 6) top = rect.bottom + gap;

    var left = rect.left + rect.width / 2 - w / 2;
    left = Math.max(8, Math.min(left, vw - w - 8));
    top = Math.max(6, Math.min(top, vh - h - 6));

    tip.style.left = Math.round(left) + 'px';
    tip.style.top = Math.round(top) + 'px';
    // 气泡在元素上方 → 箭头朝下；反之朝上
    tip.className = 'lg-on ' + (top < rect.top ? 'lg-arrow-bottom' : 'lg-arrow-top');
  }

  function show(el) {
    var txt = textOf(el);
    if (!txt) return;
    ensureTip();
    curEl = el;
    tip.textContent = txt;
    // 先用隐藏态量出尺寸，再定位，避免第一帧出现在左上角
    tip.className = '';
    tip.style.visibility = 'hidden';
    void tip.offsetWidth;
    place(el);
    tip.style.visibility = '';
  }

  function hide() {
    clearTimeout(showTimer);
    showTimer = null;
    curEl = null;
    if (tip) tip.className = '';
  }

  function closestTipEl(node) {
    if (!node || node.nodeType !== 1) return null;
    return node.closest ? node.closest('[data-lg-tip]') : null;
  }

  function onOver(e) {
    var el = closestTipEl(e.target);
    if (!el || el === curEl || !textOf(el)) return;
    clearTimeout(hideTimer);
    clearTimeout(showTimer);
    showTimer = setTimeout(function () { show(el); }, 110);
  }

  function onOut(e) {
    var el = closestTipEl(e.target);
    if (!el) return;
    // 移到按钮内部的图标上不算移出
    if (e.relatedTarget && el.contains(e.relatedTarget)) return;
    clearTimeout(showTimer);
    hideTimer = setTimeout(hide, 30);
  }

  function onFocusIn(e) {
    var el = closestTipEl(e.target);
    if (el && textOf(el)) show(el);
  }

  function onFocusOut() {
    hide();
  }

  // 鼠标 hover 才绑鼠标事件；触屏设备上 hover 不可用，绑了只会闪一下
  var canHover = !window.matchMedia || window.matchMedia('(hover: hover)').matches;
  if (canHover) {
    document.addEventListener('mouseover', onOver, true);
    document.addEventListener('mouseout', onOut, true);
    document.addEventListener('click', hide, true);
  }
  document.addEventListener('focusin', onFocusIn, true);
  document.addEventListener('focusout', onFocusOut, true);
  window.addEventListener('scroll', hide, true);
  window.addEventListener('resize', hide);

  window.lgTooltip = { show: show, hide: hide };
})(window, document);
