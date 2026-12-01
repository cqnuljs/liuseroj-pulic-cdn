/*!
 * lg-alert.js —— 洛谷风弹框 + 轻提示 通用模块（零依赖，需要页面里有 jQuery）
 *
 * 用法（全局函数，任何页面引入后直接调）：
 *   lgAlert({ type: 'error',   title: '提交失败', html: '请先<b>选择赛制</b>。' });
 *   lgAlert({ type: 'warning', text: '纯文本内容' });
 *   closeAlert();
 *   showToast('已复制', 'success', 3000);   // type: info / success / warning / error
 *   hideToast();
 *   const r = await lgConfirm({ title: '还有未保存的修改', okText: '保存并关闭', cancelText: '继续编辑' });
 *   // r: 'ok' | 'cancel' | 'extra'（传 extraText 才有第三个按钮）
 *
 * type: error / warning / success / info（默认 error）
 *
 * 暗色模式：自动探测，无需配置 ——
 *   1) html/body 上有 .dark / .dark-theme / .theme-dark 类；
 *   2) html/body 的 data-theme（或 data-bs-theme）= dark；
 *   3) body 背景色亮度低于阈值（dark.css 换过背景就能被识别）；
 *   4) 系统级 prefers-color-scheme: dark。
 *   配色在下方 CSS 变量里，如果和站点 dark.css 色值不一致，改「暗色配色」那段即可。
 */
(function (window, document) {
  'use strict';

  /* ---------------- 配色变量 ---------------- */

  var CSS = [
    /* 亮色配色 */
    ':root{',
      '--lga-mask:rgba(0,0,0,.4);',
      '--lga-box-bg:#fff;',
      '--lga-text:#545454;',
      '--lga-code-bg:#f3f4f6;',
      '--lga-code-text:#c7254e;',
      '--lga-btn-bg:#2185d0;',
      '--lga-btn-hover:#1678c2;',
      '--lga-shadow:0 12px 40px rgba(0,0,0,.25);',
      '--lga-toast-bg:rgba(0,0,0,.8);',
      '--lga-toast-text:#fff;',
      '--lga-success-title:#333;',
      '--lga-success-sub:#9a9a9a;',
    '}',

    /* 暗色配色（对齐常见 OJ dark.css：深灰卡片 + 浅灰正文，颜色不满意改这里） */
    'html.lg-dark{',
      '--lga-mask:rgba(0,0,0,.6);',
      '--lga-box-bg:#2b2b2b;',
      '--lga-text:#d4d4d4;',
      '--lga-code-bg:#3a3a3a;',
      '--lga-code-text:#e06c75;',
      '--lga-btn-bg:#2185d0;',
      '--lga-btn-hover:#3ba1e8;',
      '--lga-shadow:0 12px 40px rgba(0,0,0,.65);',
      '--lga-toast-bg:rgba(58,58,58,.95);',
      '--lga-toast-text:#d4d4d4;',
      '--lga-success-title:#e8e8e8;',
      '--lga-success-sub:#8b8b8b;',
    '}',

    /* ============ 弹框 ============ */
    '.lg-alert{position:fixed;top:0;right:0;bottom:0;left:0;z-index:2000;display:none;',
      'align-items:center;justify-content:center;padding:16px;',
      'background:var(--lga-mask);overflow-y:auto}',

    '.lg-alert.visible{display:flex}',

    '.lg-alert-box{width:32em;max-width:100%;background:var(--lga-box-bg);border-radius:5px;',
      'box-shadow:var(--lga-shadow);text-align:center;padding:0 0 1.4em;',
      'animation:lg-alert-in .26s ease-out}',

    '@keyframes lg-alert-in{from{opacity:0;transform:scale(.92)}to{opacity:1;transform:scale(1)}}',

    '.lg-alert-icon{width:74px;height:74px;margin:30px auto 12px;border:4px solid currentColor;',
      'border-radius:50%;display:flex;align-items:center;justify-content:center}',

    '.lg-alert-icon > i.icon{font-size:36px !important;margin:0 !important;width:auto;height:auto}',

    '.lg-alert-box.lg-error .lg-alert-icon{color:#f27474}',
    '.lg-alert-box.lg-warning .lg-alert-icon{color:#f0a44a}',
    '.lg-alert-box.lg-success .lg-alert-icon{color:#7fc46b}',
    '.lg-alert-box.lg-info .lg-alert-icon{color:#6cc4e8}',

    '.lg-alert-title{margin:0;padding:0 24px;font-size:26px;line-height:1.3;font-weight:600;color:var(--lga-text)}',

    '.lg-alert-body{margin:14px 28px 0;font-size:15px;line-height:1.75;color:var(--lga-text);',
      'word-break:break-word;text-align:center}',

    '.lg-alert-body p{margin:0 0 8px}',
    '.lg-alert-body p:last-child{margin-bottom:0}',
    '.lg-alert-body small{font-size:12px;opacity:.65}',

    '.lg-alert-body b{color:#c0392b;font-weight:600}',
    'html.lg-dark .lg-alert-body b{color:#ff7b72}',
    '.lg-alert-body b.ok{color:#2b8a3e}',
    'html.lg-dark .lg-alert-body b.ok{color:#7ee787}',

    '.lg-alert-body code{display:inline-block;margin:2px 2px 0;padding:1px 7px;border-radius:3px;',
      'background:var(--lga-code-bg);color:var(--lga-code-text);',
      'font-family:Menlo,Consolas,monospace;font-size:13px}',

    '.lg-alert-actions{margin-top:22px;display:flex;gap:12px;justify-content:center;flex-wrap:wrap}',

    '.lg-alert-ok{border:0;border-radius:4px;padding:10px 36px;background:var(--lga-btn-bg);',
      'color:#fff;font-size:15px;line-height:1.4;cursor:pointer;outline:none;',
      'transition:background .15s}',

    '.lg-alert-ok:hover{background:var(--lga-btn-hover)}',

    /* 确认框的第二 / 第三个按钮 */
    '.lg-alert-cancel{border:1px solid #d4d4d5;border-radius:4px;padding:10px 26px;',
      'background:transparent;color:var(--lga-text);font-size:15px;line-height:1.4;',
      'cursor:pointer;outline:none;transition:border-color .15s,background .15s}',
    '.lg-alert-cancel:hover{border-color:#b8b8b9;background:rgba(0,0,0,.03)}',
    'html.lg-dark .lg-alert-cancel{border-color:#4a4a4a}',
    'html.lg-dark .lg-alert-cancel:hover{border-color:#6a6a6a;background:rgba(255,255,255,.04)}',

    '.lg-alert-extra{border:0;border-radius:4px;padding:10px 18px;background:transparent;',
      'color:var(--lga-text);opacity:.72;font-size:15px;line-height:1.4;cursor:pointer;outline:none;',
      'text-decoration:underline;text-underline-offset:3px}',
    '.lg-alert-extra:hover{opacity:1;}',

    'body.lg-alert-lock{overflow:hidden}',

    /* ============ 轻量 toast（固定在视口底部） ============ */
    '.lg-toast{position:fixed;left:50%;bottom:32px;z-index:2100;max-width:80vw;padding:10px 18px;',
      'border-radius:4px;background:var(--lga-toast-bg);color:var(--lga-toast-text);',
      'font-size:14px;line-height:1.5;opacity:0;transform:translate(-50%,12px);',
      'transition:opacity .2s ease,transform .2s ease;pointer-events:none}',

    '.lg-toast.visible{opacity:1;transform:translate(-50%,0)}',
    '.lg-toast.error{background:rgba(192,57,43,.95);color:#fff}',
    '.lg-toast.success{background:rgba(43,138,62,.95);color:#fff}',
    '.lg-toast.warning{background:rgba(196,131,32,.95);color:#fff}',

    /* ============ 洛谷风「提交成功」居中弹框（更像洛谷原生，醒目、无按钮） ============ */
    '.lg-success-mask{position:fixed;top:0;right:0;bottom:0;left:0;z-index:2200;display:none;',
      'align-items:center;justify-content:center;padding:16px;background:rgba(0,0,0,.45)}',
    '.lg-success-mask.visible{display:flex}',
    '.lg-success-box{width:30em;max-width:100%;background:var(--lga-box-bg);border-radius:8px;',
      'box-shadow:var(--lga-shadow);padding:34px 24px 30px;text-align:center;',
      'animation:lg-success-in .22s ease-out}',
    '@keyframes lg-success-in{from{opacity:0;transform:scale(.9)}to{opacity:1;transform:scale(1)}}',
    '.lg-success-icon{width:104px;height:104px;margin:0 auto 20px;display:flex;',
      'align-items:center;justify-content:center}',
    '.lg-success-icon svg{width:100%;height:100%;display:block}',
    '.lg-success-title{font-size:26px;line-height:1.3;font-weight:700;letter-spacing:1px;',
      'color:var(--lga-success-title)}',
    '.lg-success-sub{margin-top:10px;font-size:14px;line-height:1.5;color:var(--lga-success-sub)}'
  ].join('');

  function injectCSS() {
    if (document.getElementById('lg-alert-style')) return;
    var style = document.createElement('style');
    style.id = 'lg-alert-style';
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  /* ---------------- 暗色模式探测 ---------------- */

  function isDarkElement(el) {
    if (!el || !el.classList) return false;
    return el.classList.contains('dark') ||
      el.classList.contains('dark-theme') ||
      el.classList.contains('theme-dark') ||
      el.classList.contains('dark-mode');   // 本站（liuseroj）暗色开关用的就是它
  }

  function isDarkTheme() {
    var root = document.documentElement;
    var body = document.body;

    // 1) 显式类名
    if (isDarkElement(root) || isDarkElement(body)) return true;

    // 2) 本站（liuseroj）：暗色是 header 里的开关控制的（body.dark-mode + 动态注入的
    //    <style id="dark-mode">）。走到这里说明没有暗色类 = 站点明确处于浅色。
    //    必须在这里定论：本站 body 背景本身就是深色（白色只是 #main-container 这张卡片），
    //    下面的「背景亮度」和「系统偏好」都会把它误判成暗色，弹出一个和内容区不搭的黑框。
    if (document.getElementById('main-container')) return false;

    // 3) data-theme / data-bs-theme 属性
    var t = ((root.getAttribute('data-theme') || root.getAttribute('data-bs-theme') ||
      (body && body.getAttribute('data-theme')) || '') + '').toLowerCase();
    if (t === 'dark') return true;

    // 4) body 实际背景亮度（dark.css 无论怎么换背景都能被识别）
    try {
      var bg = getComputedStyle(body || root).backgroundColor.match(/\d+/g);
      if (bg && bg.length >= 3) {
        var lum = 0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2];
        var alpha = bg.length >= 4 ? parseFloat(bg[3]) : 1;
        if (alpha > 0.5 && lum < 100) return true;
      }
    } catch (e) { /* ignore */ }

    // 5) 系统级暗色
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) return true;

    return false;
  }

  function syncTheme() {
    var dark = isDarkTheme();
    if (dark) document.documentElement.classList.add('lg-dark');
    else document.documentElement.classList.remove('lg-dark');
    return dark;
  }

  // 跟随系统主题切换
  if (window.matchMedia) {
    try {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncTheme);
    } catch (e) {
      // 老 API 兜底
      try { window.matchMedia('(prefers-color-scheme: dark)').addListener(syncTheme); } catch (e2) { /* ignore */ }
    }
  }

  /* ---------------- 弹框 ---------------- */

  var ALERT_TITLES = { error: '提交失败', warning: '注意', success: '完成', info: '提示' };
  var ALERT_ICONS = {
    error: '<i class="times icon"></i>',
    warning: '<i class="exclamation icon"></i>',
    success: '<i class="check icon"></i>',
    info: '<i class="info icon"></i>'
  };

  function ensureMask($) {
    var $mask = $('#lg-alert');
    if ($mask.length) return $mask;

    $mask = $(
      '<div id="lg-alert" class="lg-alert">' +
        '<div class="lg-alert-box" role="alertdialog" aria-modal="true">' +
          '<div class="lg-alert-icon"></div>' +
          '<h2 class="lg-alert-title"></h2>' +
          '<div class="lg-alert-body"></div>' +
          '<div class="lg-alert-actions"><button type="button" class="lg-alert-ok">确定</button></div>' +
        '</div>' +
      '</div>'
    ).appendTo('body');

    $mask.on('click', function (e) {
      if (e.target === this || $(e.target).closest('.lg-alert-ok').length) closeAlert();
    });
    $(document).on('keydown.lgAlert', function (e) {
      if ((e.key === 'Escape' || e.keyCode === 27) && $('#lg-alert').hasClass('visible')) {
        e.preventDefault();
        closeAlert();
      }
    });
    return $mask;
  }

  // 弹框浮在视口中央，不受页面滚动位置影响
  function lgAlert(options) {
    var opts = options || {};
    var type = opts.type || 'error';
    injectCSS();
    syncTheme();

    var $ = window.jQuery;
    var $mask = ensureMask($);

    $mask.find('.lg-alert-box').attr('class', 'lg-alert-box lg-' + (ALERT_ICONS[type] ? type : 'info'));
    $mask.find('.lg-alert-icon').html(ALERT_ICONS[type] || ALERT_ICONS.info);
    $mask.find('.lg-alert-title').text(opts.title || ALERT_TITLES[type] || ALERT_TITLES.info);

    var $body = $mask.find('.lg-alert-body').empty();
    if (opts.html) $body.html(opts.html);
    else $body.text(opts.text || '');

    $mask.addClass('visible');
    $('body').addClass('lg-alert-lock');

    setTimeout(function () {
      if ($mask.hasClass('visible')) $mask.find('.lg-alert-ok').trigger('focus');
    }, 30);
  }

  function closeAlert() {
    $('#lg-alert').removeClass('visible');
    $('body').removeClass('lg-alert-lock');
  }

  /* ---------------- toast ---------------- */

  var toastTimer = null;

  function showToast(message, type, duration) {
    injectCSS();
    syncTheme();

    var $ = window.jQuery;
    var $toast = $('#lg-toast');
    if (!$toast.length) $toast = $('<div id="lg-toast" class="lg-toast"></div>').appendTo('body');

    $toast.attr('class', 'lg-toast visible ' + (type || 'info')).text(message);
    clearTimeout(toastTimer);
    if (duration !== 0) {
      toastTimer = setTimeout(function () { $toast.removeClass('visible'); }, duration || 2200);
    }
  }

  function hideToast() {
    clearTimeout(toastTimer);
    $('#lg-toast').removeClass('visible');
  }

  /* ---------------- 洛谷风「提交成功」弹框 ---------------- */

  // 圆环 + 对勾，配色取自洛谷的成功提示
  var SUCCESS_SVG =
    '<svg viewBox="0 0 104 104" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
    '<circle cx="52" cy="52" r="44" fill="none" stroke="#b7e2b0" stroke-width="6"/>' +
    '<path d="M32 53 L46 67 L73 38" fill="none" stroke="#5cb85c" stroke-width="8" ' +
    'stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>';

  var successTimer = null;

  /**
   * lgSuccess('提交成功') / lgSuccess({ title, subtitle, duration, onClose })
   * 居中白卡 + 大号绿色对勾，默认 1.2s 后自动消失并回调 onClose（用于跳转）。
   */
  function lgSuccess(options) {
    injectCSS();
    syncTheme();

    var opt = (typeof options === 'string') ? { title: options } : (options || {});
    var $ = window.jQuery;
    var duration = (opt.duration === undefined) ? 1000 : opt.duration;

    clearTimeout(successTimer);
    $('#lg-success').remove();

    var $mask = $(
      '<div id="lg-success" class="lg-success-mask">' +
      '<div class="lg-success-box">' +
      '<div class="lg-success-icon">' + SUCCESS_SVG + '</div>' +
      '<div class="lg-success-title"></div>' +
      (opt.subtitle ? '<div class="lg-success-sub"></div>' : '') +
      '</div></div>'
    );
    $mask.find('.lg-success-title').text(opt.title || '提交成功');
    if (opt.subtitle) $mask.find('.lg-success-sub').text(opt.subtitle);

    $('body').append($mask).addClass('lg-alert-lock');
    // 下一帧挂 visible，保证缩放动画生效
    setTimeout(function () { $mask.addClass('visible'); }, 16);

    var closed = false;
    function close() {
      if (closed) return;
      closed = true;
      clearTimeout(successTimer);
      $mask.removeClass('visible');
      $('body').removeClass('lg-alert-lock');
      setTimeout(function () { $mask.remove(); }, 200);
      if (typeof opt.onClose === 'function') opt.onClose();
    }

    if (duration > 0) successTimer = setTimeout(close, duration);

    // 点遮罩/卡片也能立刻关闭（避免用户觉得卡住）
    $mask.on('click', close);

    return { el: $mask, close: close };
  }

  /* ---------------- 确认框（复用同一套弹窗样式，最多三个按钮） ---------------- */

  /**
   * lgConfirm({ type, title, html|text, okText, cancelText, extraText }) -> Promise<'ok'|'cancel'|'extra'>
   *   点「确定」= 'ok'；点「取消」/ 遮罩 / Esc = 'cancel'；传了 extraText 才有第三个弱化按钮 = 'extra'。
   *   用法：
   *     const r = await lgConfirm({ type:'warning', title:'还有未保存的修改',
   *                                 okText:'保存并关闭', extraText:'先关闭', cancelText:'继续编辑' });
   */
  function lgConfirm(options) {
    var opts = options || {};
    var type = opts.type || 'warning';
    injectCSS();
    syncTheme();

    var $ = window.jQuery;
    var $mask = ensureMask($);

    $mask.find('.lg-alert-box').attr('class', 'lg-alert-box lg-' + (ALERT_ICONS[type] ? type : 'warning'));
    $mask.find('.lg-alert-icon').html(ALERT_ICONS[type] || ALERT_ICONS.warning);
    $mask.find('.lg-alert-title').text(opts.title || '请确认');

    var $body = $mask.find('.lg-alert-body').empty();
    if (opts.html) $body.html(opts.html); else $body.text(opts.text || '');

    var $actions = $mask.find('.lg-alert-actions').empty();
    if (opts.extraText) $actions.append($('<button type="button" class="lg-alert-extra"></button>').text(opts.extraText));
    var $cancel = $('<button type="button" class="lg-alert-cancel"></button>').text(opts.cancelText || '取消');
    var $ok = $('<button type="button" class="lg-alert-ok"></button>').text(opts.okText || '确定');
    $actions.append($cancel, $ok);

    $mask.addClass('visible');
    $('body').addClass('lg-alert-lock');

    return new Promise(function (resolve) {
      var finished = false;
      function finish(value) {
        if (finished) return;
        finished = true;
        $mask.off('.lgConfirm');
        $(document).off('keydown.lgConfirm');
        $mask.removeClass('visible');
        $('body').removeClass('lg-alert-lock');
        // 还原成普通 lgAlert 的单按钮，避免影响后续提示
        $actions.empty().append('<button type="button" class="lg-alert-ok">确定</button>');
        resolve(value);
      }
      $ok.on('click.lgConfirm', function () { finish('ok'); });
      $cancel.on('click.lgConfirm', function () { finish('cancel'); });
      $actions.find('.lg-alert-extra').on('click.lgConfirm', function () { finish('extra'); });
      $mask.on('click.lgConfirm', function (e) { if (e.target === this) finish('cancel'); });
      $(document).on('keydown.lgConfirm', function (e) {
        if (e.key === 'Escape' || e.keyCode === 27) { e.preventDefault(); finish('cancel'); }
      });
      setTimeout(function () { if (!finished) $ok.trigger('focus'); }, 30);
    });
  }

  /* ---------------- 导出 ---------------- */

  window.lgAlert = lgAlert;
  window.lgConfirm = lgConfirm;
  window.closeAlert = closeAlert;
  window.showToast = showToast;
  window.hideToast = hideToast;
  window.lgSuccess = lgSuccess;

  // 也挂一个命名空间，方便不知道全局函数名的代码调用
  window.LgAlert = {
    alert: lgAlert,
    confirm: lgConfirm,
    close: closeAlert,
    toast: showToast,
    hideToast: hideToast,
    success: lgSuccess
  };
})(window, document);
