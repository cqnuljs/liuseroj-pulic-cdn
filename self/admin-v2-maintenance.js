/* 后台 v2 · 维护工具页：启动任务 → 轮询进度 → 可取消。
 * 服务端：GET /admin/maintenance、POST /admin/maintenance/start、
 *         GET /admin/maintenance/job/:id、POST .../job/:id/cancel、
 *         POST /admin/maintenance/restart
 * 任务状态都在服务端内存（libs/maintenance.js），这里只负责显示与发起。 */
(function () {
  'use strict';

  var MT = window.AV2_MT || {};
  var BASE = MT.base || '/admin/maintenance';

  var box = document.getElementById('av2MtLive');
  var fill = document.getElementById('av2MtFill');
  var textEl = document.getElementById('av2MtText');
  var durEl = document.getElementById('av2MtDur');
  var idEl = document.getElementById('av2MtId');
  var errEl = document.getElementById('av2MtErr');
  var titleEl = document.getElementById('av2MtTitle');
  var metaEl = document.getElementById('av2MtMeta');
  var logEl = document.getElementById('av2MtLog');
  var cancelBtn = document.getElementById('av2MtCancel');
  var restartForm = document.getElementById('av2MtRestartForm');
  var toast = document.getElementById('av2Toast');

  if (!box) return;

  var timer = null;
  var jobId = null;
  var busy = false;
  var TERMINAL = { done: 1, cancelled: 1, error: 1 };
  var LABELS = {
    running: '正在重算…',
    cancelling: '正在停止…',
    done: '重算完成',
    cancelled: '已取消',
    error: '重算中断'
  };

  function fmtNum(n) {
    return String(Number(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function showToast(text, isError) {
    if (!toast) return;
    toast.textContent = text;
    toast.className = 'av2-toast' + (isError ? ' is-error' : '');
    toast.hidden = false;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(function () { toast.hidden = true; }, isError ? 5000 : 2800);
  }

  function durText(j) {
    if (!j.startedAt) return '';
    var end = j.finishedAt || Date.now();
    var sec = Math.max(0, Math.round((end - j.startedAt) / 1000));
    if (sec < 1) return '用时 不足 1 秒';
    if (sec < 60) return '用时 ' + sec + ' 秒';
    if (sec < 3600) return '用时 ' + Math.floor(sec / 60) + ' 分 ' + (sec % 60) + ' 秒';
    return '用时 ' + Math.floor(sec / 3600) + ' 小时 ' + Math.floor((sec % 3600) / 60) + ' 分';
  }

  function paintLog(lines) {
    if (!logEl) return;
    logEl.innerHTML = '';
    (lines || []).forEach(function (line) {
      var li = document.createElement('li');
      li.textContent = line;
      logEl.appendChild(li);
    });
    logEl.hidden = !(lines && lines.length);
  }

  function setBusy(state) {
    busy = !!state;
    var btns = document.querySelectorAll('.av2-mt-run');
    for (var i = 0; i < btns.length; i++) btns[i].disabled = busy;
  }

  function paint(j) {
    if (!j) return;
    box.hidden = false;
    if (j.id) jobId = j.id;

    var total = Number(j.total || 0);
    var done = Number(j.done || 0);
    var p = total ? Math.min(100, Math.round(done * 1000 / total) / 10) : 0;

    fill.style.width = p + '%';
    fill.className = (j.state === 'done') ? 'is-done'
      : (j.state === 'cancelled' || j.state === 'cancelling') ? 'is-warn'
      : (j.state === 'error') ? 'is-err' : '';

    textEl.textContent = fmtNum(done) + ' / ' + fmtNum(total) + '（' + p + '%）';
    durEl.textContent = durText(j);
    idEl.textContent = '任务 ' + (j.id || '');
    titleEl.textContent = (j.label || '维护任务') + (LABELS[j.state] ? ' · ' + LABELS[j.state] : '');
    metaEl.textContent = j.summary || (j.operator ? '由 ' + j.operator + ' 发起' : '');
    errEl.textContent = j.lastError ? ('失败原因：' + j.lastError) : '';
    paintLog(j.log);

    var running = (j.state === 'running' || j.state === 'cancelling');
    cancelBtn.hidden = !running;
    cancelBtn.disabled = (j.state === 'cancelling');
    setBusy(running);

    if (TERMINAL[j.state]) {
      stopPolling();
      if (j.state === 'done') showToast(j.summary || '重算完成。');
      else if (j.state === 'error') showToast('任务中断：' + (j.lastError || '未知错误'), true);
      else showToast('任务已取消。');
    }
    if (j.summary) metaEl.textContent = j.summary;
  }

  function stopPolling() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  function poll() {
    if (!jobId) return;
    fetch(BASE + '/job/' + encodeURIComponent(jobId), { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && j.ok) paint(j);
        else if (j && j.error) { errEl.textContent = j.error; stopPolling(); }
      })
      .catch(function () { /* 网络抖动就等下一次 */ });
  }

  function startPolling() {
    stopPolling();
    poll();
    timer = setInterval(poll, 1500);
  }

  function post(url, body) {
    return fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().then(function (j) { return { status: r.status, ok: r.ok, body: j }; });
    });
  }

  /* 任务按钮：二次确认 → 启动 → 进入轮询 */
  var runBtns = document.querySelectorAll('.av2-mt-run');
  Array.prototype.forEach.call(runBtns, function (btn) {
    btn.addEventListener('click', function () {
      if (busy) return;
      var kind = btn.getAttribute('data-kind');
      var label = btn.getAttribute('data-label') || '重算';
      var effect = btn.getAttribute('data-effect') || '0';
      var unit = btn.getAttribute('data-unit') || '行';

      var msg = '确认执行「' + label + '」吗？\n\n'
        + '· 影响 ' + effect + ' ' + unit + '，直接更新线上统计字段\n'
        + '· 任务在服务端分批跑，期间可以关掉页面\n'
        + '· 重复执行结果一样，中途取消可以重跑';
      if (!window.confirm(msg)) return;

      setBusy(true);
      showToast('正在启动任务…');
      post(BASE + '/start', { kind: kind }).then(function (r) {
        if (!r.ok || !r.body || r.body.ok !== true) {
          setBusy(false);
          showToast((r.body && r.body.error) || '启动失败。', true);
          return;
        }
        jobId = r.body.id;
        paint({
          id: r.body.id, kind: r.body.kind, label: r.body.label, state: 'running',
          total: r.body.total, done: 0, startedAt: Date.now(), log: ['任务已启动…']
        });
        startPolling();
        if (box.scrollIntoView) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }).catch(function (e) {
        setBusy(false);
        showToast('启动失败：' + ((e && e.message) || '网络错误'), true);
      });
    });
  });

  if (cancelBtn) {
    cancelBtn.addEventListener('click', function () {
      if (!jobId) return;
      if (!window.confirm('取消当前维护任务？已经处理的那几批不会回滚，重跑一次即可补齐。')) return;
      cancelBtn.disabled = true;
      post(BASE + '/job/' + encodeURIComponent(jobId) + '/cancel', {}).then(function (r) {
        if (r.body && r.body.ok) showToast('已请求取消，当前这批跑完就停。');
        poll();
      }).catch(function () {
        cancelBtn.disabled = false;
        showToast('取消失败，请刷新页面再看。', true);
      });
    });
  }

  if (restartForm) {
    restartForm.addEventListener('submit', function (ev) {
      if (!window.confirm('确认重启 Web 服务？\n\n· 页面会等待服务重新上线后自动跳回首页\n· 正在跑的评测不受影响，但维护任务记录会清空\n· 建议在没人提交的时段操作')) {
        ev.preventDefault();
      }
    });
  }

  /* 服务端渲染时的任务（?job=xxx 或当前在跑的任务）先画一次，再按需轮询 */
  if (MT.job) {
    paint(MT.job);
    if (MT.job.state === 'running' || MT.job.state === 'cancelling') startPolling();
  }
  if (MT.rejudgeBusy) setBusy(true);
})();
