/* 后台 v2 · 权限页：按组勾选某个账号的权限点，整份覆盖保存。
 * 服务端：modules/admin_v2.js 的 POST /admin/perms/users/:id；
 * 定义与合并规则复用 libs/permission.js，不接受页面传来的未知权限点。 */
(function () {
  'use strict';

  var CFG = window.AV2_PERMS || {};
  var baseUrl = CFG.baseUrl || '/admin/perms';

  var toast = document.getElementById('av2Toast');
  var modal = document.getElementById('av2PermModal');
  var who = document.getElementById('av2PermWho');
  var intro = document.getElementById('av2PermIntro');
  var body = document.getElementById('av2PermBody');
  var note = document.getElementById('av2PermNote');
  var count = document.getElementById('av2PermCount');
  var saveBtn = document.getElementById('av2PermSave');
  var targetUid = 0;
  var isAdmin = false;

  function showToast(text, isError) {
    if (!toast) return;
    toast.textContent = text;
    toast.className = 'av2-toast' + (isError ? ' is-error' : '');
    toast.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(function () { toast.hidden = true; }, 3000);
  }

  function boxes() {
    return body ? body.querySelectorAll('.av2-perm-cb') : [];
  }

  function refreshCount() {
    if (!count) return;
    var n = 0;
    Array.prototype.forEach.call(boxes(), function (cb) { if (cb.checked) n++; });
    count.textContent = '已勾选 ' + n + ' 项';
  }

  function openModal(uid, name, keys, admin) {
    targetUid = Number(uid);
    isAdmin = !!admin;
    if (who) who.textContent = '· ' + name + (isAdmin ? '（管理员）' : '');
    if (intro) {
      intro.textContent = isAdmin
        ? '管理员隐式拥有全部权限点，这里不显示勾选结果；如需限制请先把该账号的管理员身份去掉。'
        : '保存后按勾选结果整份覆盖该账号的权限点。旧权限串会自动映射，封禁等非权限项原样保留。';
    }
    var set = {};
    String(keys || '').split(',').forEach(function (k) { if (k) set[k] = true; });
    Array.prototype.forEach.call(boxes(), function (cb) {
      cb.checked = !!set[cb.value];
      cb.disabled = isAdmin;
    });
    if (note) {
      note.hidden = !isAdmin;
      note.textContent = isAdmin ? '管理员默认拥有全部权限，保存按钮已禁用。' : '';
    }
    if (saveBtn) saveBtn.disabled = isAdmin;
    refreshCount();
    if (modal) modal.hidden = false;
    document.body.classList.add('av2-modal-open');
  }

  function closeModal() {
    if (modal) modal.hidden = true;
    document.body.classList.remove('av2-modal-open');
  }

  document.addEventListener('change', function (event) {
    if (event.target.classList && event.target.classList.contains('av2-perm-cb')) refreshCount();
  });

  document.addEventListener('click', function (event) {
    var btn = event.target.closest('[data-av2-perm-user]');
    if (btn) {
      openModal(
        btn.getAttribute('data-av2-perm-user'),
        btn.getAttribute('data-name'),
        btn.getAttribute('data-keys'),
        btn.getAttribute('data-admin') === '1'
      );
      return;
    }

    var allBtn = event.target.closest('[data-perm-all]');
    if (allBtn) {
      var on = allBtn.getAttribute('data-perm-all') === '1';
      Array.prototype.forEach.call(boxes(), function (cb) { if (!cb.disabled) cb.checked = on; });
      refreshCount();
      return;
    }

    if (event.target.closest('[data-av2-close]')) {
      if (modal && !modal.hidden) closeModal();
      return;
    }
  });

  if (saveBtn) {
    saveBtn.addEventListener('click', function () {
      if (!targetUid || isAdmin) return;
      var keys = [];
      Array.prototype.forEach.call(boxes(), function (cb) { if (cb.checked) keys.push(cb.value); });

      saveBtn.disabled = true;
      fetch(baseUrl + '/users/' + targetUid, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keys: keys })
      }).then(function (res) {
        return res.json().then(function (data) { return { ok: res.ok, data: data }; });
      }).then(function (result) {
        if (!result.ok || !result.data || !result.data.ok) {
          throw new Error((result.data && result.data.error) || '保存失败。');
        }
        showToast(result.data.message || '已保存。');
        setTimeout(function () { window.location.reload(); }, 550);
      }).catch(function (err) {
        saveBtn.disabled = false;
        showToast(err.message || '保存失败。', true);
      });
    });
  }

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && modal && !modal.hidden) closeModal();
  });
})();
