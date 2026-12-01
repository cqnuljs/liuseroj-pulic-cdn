/* 后台 v2 · 帮助与规则：文档列表页的「文档设置」表单。
 * 只处理运营主体与联系邮箱，保存后刷新页面让占位符提示同步更新。 */
(function () {
  'use strict';

  var form = document.getElementById('av2DocMetaForm');
  var toast = document.getElementById('av2Toast');
  if (!form) return;

  function showToast(text, isError) {
    if (!toast) return;
    toast.textContent = text;
    toast.className = 'av2-toast' + (isError ? ' is-error' : '');
    toast.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(function () { toast.hidden = true; }, 3200);
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var btn = form.querySelector('button[type="submit"]');
    var mail = (form.querySelector('[name="contact_email"]') || {}).value || '';
    var operator = (form.querySelector('[name="operator_name"]') || {}).value || '';

    if (btn) btn.disabled = true;
    fetch('/admin/help/meta', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contact_email: mail, operator_name: operator })
    }).then(function (res) {
      return res.json().then(function (data) { return { ok: res.ok, data: data }; });
    }).then(function (result) {
      var data = result.data || {};
      if (!result.ok || !data.ok) throw new Error(data.message || '保存失败。');
      showToast('设置已保存，前台刷新即可看到');
      setTimeout(function () { window.location.reload(); }, 800);
    }).catch(function (err) {
      showToast(err.message || '保存失败。', true);
      if (btn) btn.disabled = false;
    });
  });
})();
