/* 后台 v2 · Rating 页：预演 → 确认写入、查看明细、删除并回滚。
 * 服务端：modules/admin_v2.js 的 /admin/rating* 路由；
 * 算法复用 libs/rating.js（Codeforces 式 Elo），前端只负责展示，不参与计算。 */
(function () {
  'use strict';

  var CFG = window.AV2_RATING || {};
  var baseUrl = CFG.baseUrl || '/admin/rating';

  var toast = document.getElementById('av2Toast');
  var previewModal = document.getElementById('av2RatePreviewModal');
  var previewSub = document.getElementById('av2RatePreviewSub');
  var previewSummary = document.getElementById('av2RatePreviewSummary');
  var previewBody = document.getElementById('av2RatePreviewBody');
  var confirmBtn = document.getElementById('av2RateConfirm');
  var detailModal = document.getElementById('av2RateDetailModal');
  var detailSub = document.getElementById('av2RateDetailSub');
  var detailBody = document.getElementById('av2RateDetailBody');
  var contestSelect = document.getElementById('av2RatingContest');
  var previewBtn = document.getElementById('av2RatingPreview');
  var pendingContest = 0;

  function showToast(text, isError) {
    if (!toast) return;
    toast.textContent = text;
    toast.className = 'av2-toast' + (isError ? ' is-error' : '');
    toast.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(function () { toast.hidden = true; }, 3200);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function deltaText(d) {
    return d > 0 ? '+' + d : String(d);
  }

  function rowHtml(r, idx) {
    var cls = r.delta > 0 ? 'is-up' : (r.delta < 0 ? 'is-down' : '');
    return '<tr>'
      + '<td class="av2-num-col">' + (r.rank || idx + 1) + '</td>'
      + '<td><a href="/user/' + r.user_id + '">' + esc(r.username) + '</a>'
      + (r.realname ? '<div class="av2-sub">' + esc(r.realname) + '</div>' : '') + '</td>'
      + '<td class="av2-num-col">' + r.before + '</td>'
      + '<td class="av2-num-col"><b>' + r.after + '</b></td>'
      + '<td class="av2-num-col ' + cls + '">' + deltaText(r.delta) + '</td>'
      + '</tr>';
  }

  function openPreview(data) {
    pendingContest = Number(data.contest.id);
    if (previewSub) previewSub.textContent = '· ' + data.contest.title;
    if (previewSummary) {
      var s = data.summary;
      previewSummary.innerHTML = ''
        + '<span>参赛 <b>' + s.players + '</b> 人</span>'
        + '<span class="is-up">涨分 <b>' + s.up + '</b> 人</span>'
        + '<span class="is-down">掉分 <b>' + s.down + '</b> 人</span>'
        + '<span>最大 <b class="is-up">' + deltaText(s.maxDelta) + '</b></span>'
        + '<span>最小 <b class="is-down">' + deltaText(s.minDelta) + '</b></span>';
    }
    if (previewBody) {
      previewBody.innerHTML = data.rows.map(rowHtml).join('');
    }
    if (confirmBtn) confirmBtn.disabled = false;
    if (previewModal) previewModal.hidden = false;
    document.body.classList.add('av2-modal-open');
  }

  function closePreview() {
    if (previewModal) previewModal.hidden = true;
    document.body.classList.remove('av2-modal-open');
  }

  function closeDetail() {
    if (detailModal) detailModal.hidden = true;
    document.body.classList.remove('av2-modal-open');
  }

  function getJson(url) {
    return fetch(url, { credentials: 'same-origin' }).then(function (res) {
      return res.json().then(function (data) { return { ok: res.ok, data: data }; });
    }).then(function (result) {
      if (!result.ok || !result.data || !result.data.ok) {
        throw new Error((result.data && result.data.error) || '读取失败。');
      }
      return result.data;
    });
  }

  function postJson(url, body) {
    return fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    }).then(function (res) {
      return res.json().then(function (data) { return { ok: res.ok, data: data }; });
    }).then(function (result) {
      if (!result.ok || !result.data || !result.data.ok) {
        throw new Error((result.data && result.data.error) || '操作失败。');
      }
      return result.data;
    });
  }

  if (previewBtn) {
    previewBtn.addEventListener('click', function () {
      if (!contestSelect || !contestSelect.value) { showToast('请先选择比赛。', true); return; }
      previewBtn.disabled = true;
      getJson(baseUrl + '/preview/' + contestSelect.value).then(function (data) {
        previewBtn.disabled = false;
        openPreview(data);
      }).catch(function (err) {
        previewBtn.disabled = false;
        showToast(err.message || '预演失败。', true);
      });
    });
  }

  if (confirmBtn) {
    confirmBtn.addEventListener('click', function () {
      if (!pendingContest) return;
      if (!window.confirm('确认写入这场比赛积分？写库后要撤销只能删除该次计算。')) return;
      confirmBtn.disabled = true;
      postJson(baseUrl + '/calc', { contest_id: pendingContest }).then(function (data) {
        showToast(data.message || '已写入。');
        setTimeout(function () { window.location.reload(); }, 650);
      }).catch(function (err) {
        confirmBtn.disabled = false;
        showToast(err.message || '写入失败。', true);
      });
    });
  }

  document.addEventListener('click', function (event) {
    var viewBtn = event.target.closest('[data-av2-calc-view]');
    if (viewBtn) {
      var id = viewBtn.getAttribute('data-av2-calc-view');
      viewBtn.disabled = true;
      getJson(baseUrl + '/calc/' + id).then(function (data) {
        viewBtn.disabled = false;
        if (detailSub) detailSub.textContent = '· ' + data.contest.title + ' · ' + data.rows.length + ' 人';
        if (detailBody) detailBody.innerHTML = data.rows.map(rowHtml).join('');
        if (detailModal) detailModal.hidden = false;
        document.body.classList.add('av2-modal-open');
      }).catch(function (err) {
        viewBtn.disabled = false;
        showToast(err.message || '读取明细失败。', true);
      });
      return;
    }

    var delBtn = event.target.closest('[data-av2-calc-delete]');
    if (delBtn) {
      var calcId = delBtn.getAttribute('data-av2-calc-delete');
      var title = delBtn.getAttribute('data-title') || ('计算 #' + calcId);
      var players = delBtn.getAttribute('data-players') || '0';
      var ok = window.confirm(
        '删除「' + title + '」的积分计算？\n\n' +
        '将回滚 ' + players + ' 名选手在这场的增减，并删除这次的历史记录。\n' +
        '此操作不可撤销，需要重算只能重新预演一次。'
      );
      if (!ok) return;
      delBtn.disabled = true;
      postJson(baseUrl + '/calc/' + calcId + '/delete', {}).then(function (data) {
        showToast(data.message || '已删除。');
        setTimeout(function () { window.location.reload(); }, 650);
      }).catch(function (err) {
        delBtn.disabled = false;
        showToast(err.message || '删除失败。', true);
      });
      return;
    }

    if (event.target.closest('[data-av2-close]')) {
      if (previewModal && !previewModal.hidden) closePreview();
      if (detailModal && !detailModal.hidden) closeDetail();
    }
  });

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    if (previewModal && !previewModal.hidden) closePreview();
    if (detailModal && !detailModal.hidden) closeDetail();
  });
})();
