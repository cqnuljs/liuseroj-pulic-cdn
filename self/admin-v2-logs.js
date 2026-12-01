/* 后台 v2 · 操作日志页（归档页签里的两个按钮）
 * 列表与删除清单是纯服务端渲染，这里只管「保存保留天数」和「立即清理」。
 * 清理在后端是先归档后删表，写盘失败会中止，所以这里不做二次警告，
 * 只把返回的归档条数如实显示出来。 */
(function () {
  'use strict';

  var CFG = window.AV2_LOGS || {};
  var daysInput = document.getElementById('lgDays');
  var saveBtn = document.getElementById('lgSaveDays');
  var pruneBtn = document.getElementById('lgPrune');
  var meta = document.getElementById('lgRetMeta');
  var toast = document.getElementById('av2Toast');

  function showToast(text, isError) {
    if (!toast) return;
    toast.textContent = text;
    toast.className = 'av2-toast' + (isError ? ' is-error' : '');
    toast.hidden = false;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(function () { toast.hidden = true; }, isError ? 6200 : 3600);
  }

  function readDays() {
    var n = parseInt(daysInput ? daysInput.value : '', 10);
    if (isNaN(n)) return null;
    if (n < (CFG.minDays || 7) || n > (CFG.maxDays || 3650)) return null;
    return n;
  }

  function post(url, body) {
    return fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().then(function (data) { return { ok: r.ok, data: data }; });
    });
  }

  if (saveBtn) {
    saveBtn.addEventListener('click', function () {
      var days = readDays();
      if (days === null) {
        showToast('保留天数需在 ' + (CFG.minDays || 7) + ' 到 ' + (CFG.maxDays || 3650) + ' 之间。', true);
        if (daysInput) daysInput.focus();
        return;
      }
      saveBtn.disabled = true;
      post(CFG.base + '/retention', { retain_days: days }).then(function (res) {
        if (!res.ok || !res.data || res.data.ok !== true) {
          throw new Error((res.data && res.data.error) || '保存失败。');
        }
        showToast(res.data.message || '已保存。');
        if (!res.data.unchanged) {
          setTimeout(function () { location.href = CFG.base + '?tab=archive'; }, 700);
        }
      }).catch(function (err) {
        showToast((err && err.message) || '保存失败。', true);
      }).then(function () { saveBtn.disabled = false; });
    });
  }

  if (pruneBtn) {
    pruneBtn.addEventListener('click', function () {
      var days = readDays();
      if (days === null) {
        showToast('保留天数需在 ' + (CFG.minDays || 7) + ' 到 ' + (CFG.maxDays || 3650) + ' 之间。', true);
        return;
      }
      if (!window.confirm('按「保留最近 ' + days + ' 天」清理一次？\n更早的记录会先写成 jsonl 归档文件（可在下方下载），成功之后才从表里删除。')) return;

      pruneBtn.disabled = true;
      pruneBtn.textContent = '正在清理…';
      post(CFG.base + '/prune', { retain_days: days }).then(function (res) {
        if (!res.ok || !res.data || res.data.ok !== true) {
          throw new Error((res.data && res.data.error) || '清理失败。');
        }
        var j = res.data;
        if (!j.archived) {
          showToast('没有超过 ' + j.retainDays + ' 天的记录，无需清理。');
        } else {
          showToast('已归档 ' + j.archived + ' 条，保留最近 ' + j.retainDays + ' 天。'
            + (j.remaining ? ' 还有 ' + j.remaining + ' 条留待下次清理。' : ''));
        }
        setTimeout(function () { location.href = CFG.base + '?tab=archive'; }, 900);
      }).catch(function (err) {
        showToast((err && err.message) || '清理失败。', true);
        pruneBtn.disabled = false;
        pruneBtn.textContent = '立即归档并清理';
      });
    });
  }

  /* 列表页的详情用 <details> 展开，键盘可达，不需要额外脚本 */
  if (meta && daysInput) {
    daysInput.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        if (saveBtn) saveBtn.click();
      }
    });
  }
})();
