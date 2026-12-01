/* 后台 v2 · 内容审核（/admin/content?tab=solutions|reports|aimod）
 *
 * 这个文件只负责「题解」与「举报工单」两个页签的行内动作：
 *   - 题解：通过直接执行；拒绝要先填原因（原因会原样发给作者）
 *   - 工单：回复（会发站内信）/ 关闭
 * AI 审核页签是 v1 内胆整段搬来的，交互全在模板自带的脚本里，这里不碰。
 *
 * 三个动作都打各自原有的接口，没有第二套写入逻辑：
 *   题解 → POST /admin/content/solutions/:id/decide（内部 reviewSolution）
 *   工单 → POST /admin/reports/:id/reply | /close
 */
(function () {
  'use strict';

  var CFG = window.AV2_CONTENT || {};
  var BASE = CFG.base || '/admin/content';

  function $(sel, root) { return (root || document).querySelector(sel); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var toastEl = document.getElementById('av2Toast');
  function toast(text, isError) {
    if (!toastEl) return;
    toastEl.textContent = text;
    toastEl.className = 'av2-toast' + (isError ? ' is-error' : '');
    toastEl.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { toastEl.hidden = true; }, isError ? 6000 : 3200);
  }

  function request(method, url, body) {
    var opt = { method: method, credentials: 'same-origin', headers: {} };
    if (body !== undefined) {
      opt.headers['Content-Type'] = 'application/json';
      opt.body = JSON.stringify(body);
    }
    return fetch(url, opt).then(function (r) {
      return r.text().then(function (text) {
        var data = null;
        try { data = JSON.parse(text); } catch (e) { data = null; }
        return { ok: r.ok, status: r.status, data: data };
      });
    }).catch(function () { return { ok: false, status: 0, data: null }; });
  }
  function apiError(r, fallback) {
    if (r.data && r.data.error) return r.data.error;
    if (r.status) return (fallback || '请求失败') + '：HTTP ' + r.status;
    return '网络请求失败，请检查连接';
  }

  /* ==================== 弹层 ==================== */

  function openModal(el) {
    if (!el) return;
    el.hidden = false;
    document.body.classList.add('av2-modal-open');
    var focusable = el.querySelector('textarea, input, button.is-primary, button.is-danger');
    if (focusable) setTimeout(function () { focusable.focus(); }, 30);
  }
  function closeModal(el) {
    if (!el) return;
    el.hidden = true;
    document.body.classList.remove('av2-modal-open');
  }
  document.addEventListener('click', function (e) {
    var closer = e.target.closest ? e.target.closest('[data-av2-close]') : null;
    if (closer) {
      var modal = closer.closest('.av2-modal');
      closeModal(modal);
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var open = document.querySelector('.av2-modal:not([hidden])');
    if (open) closeModal(open);
  });

  /* 字数统计（两个弹层都有上限，超了服务端也会拒，这里提前给个反馈） */
  function bindCounter(inputId, countId) {
    var input = document.getElementById(inputId);
    var out = document.getElementById(countId);
    if (!input || !out) return;
    var sync = function () { out.textContent = String(input.value.length); };
    input.addEventListener('input', sync);
    sync();
  }
  bindCounter('av2SolRejectReason', 'av2SolRejectCount');
  bindCounter('av2RepReplyText', 'av2RepReplyCount');

  /* ==================== 题解裁决 ==================== */

  var rejectModal = document.getElementById('av2SolReject');
  var rejectId = 0;
  var solBusy = false;

  function decideSolution(id, action, reason, btn) {
    if (solBusy) return Promise.resolve();
    solBusy = true;
    if (btn) { btn.disabled = true; btn.dataset.oldText = btn.textContent; btn.textContent = '处理中…'; }
    return request('POST', BASE + '/solutions/' + id + '/decide', { action: action, reason: reason || '' })
      .then(function (r) {
        if (!r.ok || !r.data || r.data.ok !== true) {
          toast(apiError(r, '裁决失败'), true);
          return false;
        }
        toast(action === 'reject' ? '已拒绝，作者会收到通知' : '已通过，作者会收到通知');
        // 就地更新这一行，不整页刷新：列表里通常连着处理好几条
        var tr = document.querySelector('tr[data-sol-id="' + id + '"]');
        if (tr && action === 'approve') tr.remove();
        return true;
      })
      .then(function (ok) {
        solBusy = false;
        if (btn) { btn.disabled = false; btn.textContent = btn.dataset.oldText || '通过'; }
        return ok;
      });
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-sol-act]') : null;
    if (!b) return;
    var id = parseInt(b.getAttribute('data-id'), 10);
    if (!id) return;
    var act = b.getAttribute('data-sol-act');

    if (act === 'approve') {
      if (!window.confirm('通过这条题解？通过后所有同学都能看到，作者会收到站内通知。')) return;
      decideSolution(id, 'approve', '', b);
      return;
    }

    rejectId = id;
    var sub = document.getElementById('av2SolRejectSub');
    var title = b.getAttribute('data-title') || '';
    if (sub) sub.textContent = '#' + id + (title ? ' · ' + title : '');
    var ta = document.getElementById('av2SolRejectReason');
    if (ta) ta.value = '';
    var cnt = document.getElementById('av2SolRejectCount');
    if (cnt) cnt.textContent = '0';
    openModal(rejectModal);
  });

  var rejectGo = document.getElementById('av2SolRejectGo');
  if (rejectGo) {
    rejectGo.addEventListener('click', function () {
      if (!rejectId) return;
      var ta = document.getElementById('av2SolRejectReason');
      var reason = ta ? ta.value.trim() : '';
      if (!reason) {
        // 留空会用默认文案，这里先问一句，避免手滑发出「未提供原因」
        if (!window.confirm('没有填写拒绝原因，将使用默认文案「管理员未通过此题解，未提供原因」。继续？')) return;
      }
      decideSolution(rejectId, 'reject', reason, rejectGo).then(function (ok) {
        if (ok) { closeModal(rejectModal); rejectId = 0; }
      });
    });
  }

  /* ==================== 举报工单 ==================== */

  var repModal = document.getElementById('av2RepReply');
  var repId = 0;
  var repBusy = false;

  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-rep-act]') : null;
    if (!b) return;
    var id = parseInt(b.getAttribute('data-id'), 10);
    if (!id) return;

    if (b.getAttribute('data-rep-act') === 'close') {
      if (!window.confirm('关闭这张工单？关闭后不会通知提交人，之后仍可在「已关闭」里查看。')) return;
      if (repBusy) return;
      repBusy = true;
      b.disabled = true;
      request('POST', '/admin/content/reports/' + id + '/close')
        .then(function (r) {
          repBusy = false;
          b.disabled = false;
          if (!r.ok || !r.data || r.data.ok !== true) { toast(apiError(r, '关闭失败'), true); return; }
          toast('工单已关闭');
          var tr = b.closest('tr');
          if (tr) tr.remove();
        });
      return;
    }

    // 回复：弹层里先摆出原举报内容，避免管理员来回翻页
    repId = id;
    var sub = document.getElementById('av2RepReplySub');
    if (sub) {
      sub.textContent = '#' + id + ' · ' + (b.getAttribute('data-user') || '') +
        (b.getAttribute('data-target') ? ' 举报 ' + b.getAttribute('data-target') : '');
    }
    var quote = document.getElementById('av2RepQuote');
    if (quote) {
      var desc = b.getAttribute('data-desc') || '';
      quote.innerHTML = '<div class="av2-rep-quote-head"><span class="av2-tag av2-tag-grey">' +
        esc(b.getAttribute('data-reason') || '未分类') + '</span></div>' +
        '<div class="av2-rep-quote-body">' + esc(desc) + '</div>';
    }
    var ta = document.getElementById('av2RepReplyText');
    if (ta) ta.value = b.getAttribute('data-reply') || '';
    var cnt = document.getElementById('av2RepReplyCount');
    if (cnt && ta) cnt.textContent = String(ta.value.length);
    openModal(repModal);
  });

  var repGo = document.getElementById('av2RepReplyGo');
  if (repGo) {
    repGo.addEventListener('click', function () {
      if (!repId || repBusy) return;
      var ta = document.getElementById('av2RepReplyText');
      var text = ta ? ta.value.trim() : '';
      if (text.length < 2) { toast('回复内容太短（至少 2 个字）', true); return; }
      repBusy = true;
      repGo.disabled = true;
      request('POST', '/admin/content/reports/' + repId + '/reply', { reply: text })
        .then(function (r) {
          repBusy = false;
          repGo.disabled = false;
          if (!r.ok || !r.data || r.data.ok !== true) { toast(apiError(r, '回复失败'), true); return; }
          toast('已回复，提交人会收到站内信');
          closeModal(repModal);
          repId = 0;
          // 回复会改变状态与计数，整页重载最省事（列表最多 200 条）
          setTimeout(function () { location.reload(); }, 600);
        });
    });
  }
})();
