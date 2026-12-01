/**
 * admin-danger.js — 后台危险操作统一二次确认
 *
 * 用法：
 *   dangerConfirm({
 *     title: '永久删除题目 #123',              // 弹窗标题
 *     message: '题目、提交记录……无法恢复。',     // 详情说明（支持 \n 换行）
 *     keyword: 'DELETE',                      // 需要输入的确认词（可选，默认无）
 *     okText: '永久删除',                      // 确认按钮文字（默认「确认执行」）
 *     onOk: function () { ... }               // 确认后回调
 *   });
 *
 * 环境无 Semantic UI modal 时自动降级为原生 confirm。
 * 深色模式通过 html.dark-mode / body.dark-mode 自适应。
 */
(function () {
  if (window.dangerConfirm) return;

  var curOnOk = null;

  function isDark() {
    var root = document.documentElement;
    return root.classList.contains('dark-mode') ||
      (document.body && document.body.classList.contains('dark-mode')) ||
      (root.getAttribute('data-theme') === 'dark');
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function buildModal(opts) {
    var keyword = opts.keyword || '';
    var okText = opts.okText || '确认执行';
    var dark = isDark();
    var html = '' +
      '<div class="ui danger-confirm modal" id="dangerConfirmModal" style="z-index:10001;">' +
      '  <div class="header" style="background:#db2828;color:#fff;border-radius:.2857rem .2857rem 0 0;">' +
      '    <i class="warning sign icon"></i> ' + esc(opts.title || '危险操作') +
      '  </div>' +
      '  <div class="content" style="background:' + (dark ? '#1b1c1d;color:#ddd;' : '#fffdf7;color:#222;') + '">' +
      '    <p style="white-space:pre-line;line-height:1.7;">' + esc(opts.message || '') + '</p>' +
      (keyword ?
      '    <div class="ui small negative message" style="background:' + (dark ? '#2a1214;color:#e8b4b4;' : '#fff6f6;color:#9f3a38;') + '">' +
      '      此操作<strong>不可撤销</strong>。输入 <code style="font-weight:700;padding:1px 6px;border:1px solid currentColor;border-radius:3px;">' + esc(keyword) + '</code> 以确认：' +
      '    </div>' +
      '    <div class="ui fluid input">' +
      '      <input type="text" id="dangerConfirmKeyword" autocomplete="off" placeholder="输入 ' + esc(keyword) + ' 后确认按钮才可用">' +
      '    </div>' : '') +
      '  </div>' +
      '  <div class="actions" style="background:' + (dark ? '#1b1c1d;' : '#f4f4f5;') + '">' +
      '    <div class="ui cancel button">取消</div>' +
      '    <div class="ui red button' + (keyword ? ' disabled' : '') + '" id="dangerConfirmOk"><i class="check icon"></i>' + esc(okText) + '</div>' +
      '  </div>' +
      '</div>';
    $('#dangerConfirmModal').remove();
    $('body').append(html);

    var $ok = $('#dangerConfirmOk');
    if (keyword) {
      $('#dangerConfirmKeyword').on('input', function () {
        $ok.toggleClass('disabled', $.trim($(this).val()) !== keyword);
      });
    }
    curOnOk = opts.onOk || null;
    $ok.on('click', function () {
      if (keyword && $.trim($('#dangerConfirmKeyword').val()) !== keyword) return;
      var fn = curOnOk; curOnOk = null;
      $('#dangerConfirmModal').modal('hide');
      if (fn) fn();
    });
    $('#dangerConfirmModal').modal({
      closable: false,
      onHidden: function () { $('#dangerConfirmModal').remove(); }
    }).modal('show');
    if (keyword) setTimeout(function () { $('#dangerConfirmKeyword').focus(); }, 350);
  }

  window.dangerConfirm = function (opts) {
    opts = opts || {};
    if (window.$ && $.fn && $.fn.modal) {
      try { buildModal(opts); return; } catch (e) { /* fall through */ }
    }
    // 降级：原生 confirm（带关键词校验）
    var keyword = opts.keyword || '';
    if (keyword) {
      var ans = window.prompt(opts.title + '\n\n' + (opts.message || '') +
        '\n\n输入 ' + keyword + ' 以确认：');
      if (ans !== null && $.trim(ans) === keyword && opts.onOk) opts.onOk();
    } else {
      if (window.confirm(opts.title + '\n\n' + (opts.message || '')) && opts.onOk) opts.onOk();
    }
  };
})();
