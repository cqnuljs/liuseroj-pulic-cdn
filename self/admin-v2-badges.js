/* 后台 v2 · 用户名牌页：发放 / 编辑 / 停用 / 恢复 / 移除，以及待审申请的通过、驳回。
 * 服务端：modules/admin_v2.js 的 /admin/badges* 路由；
 * 数据与全站牌子共用 user_tag / user_tag_apply 两张表，写完后服务端会刷新渲染缓存。 */
(function () {
  'use strict';

  var CFG = window.AV2_BADGES || {};
  var baseUrl = CFG.baseUrl || '/admin/badges';
  var grantUrl = CFG.grantUrl || '/admin/badges/grant';

  var toast = document.getElementById('av2Toast');

  function showToast(text, isError) {
    if (!toast) return;
    toast.textContent = text;
    toast.className = 'av2-toast' + (isError ? ' is-error' : '');
    toast.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(function () { toast.hidden = true; }, 3000);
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
        throw new Error((result.data && (result.data.error || result.data.message)) || '操作失败。');
      }
      return result.data;
    });
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------------------------------------------- 弹窗：发放 / 编辑 */

  var modal = document.getElementById('av2BadgeModal');
  var titleEl = document.getElementById('av2BadgeTitle');
  var whoEl = document.getElementById('av2BadgeWho');
  var userRow = document.getElementById('av2BadgeUserRow');
  var userInput = document.getElementById('av2BadgeUser');
  var textInput = document.getElementById('av2BadgeText');
  var countEl = document.getElementById('av2BadgeCount');
  var tierBtns = document.querySelectorAll('#av2BadgeTier [data-tier]');
  var normalFields = document.getElementById('av2BadgeNormalFields');
  var highFields = document.getElementById('av2BadgeHighFields');
  var colorBoxes = document.querySelectorAll('#av2BadgeColors input[name="badgeColor"]');
  var iconSelect = document.getElementById('av2BadgeIcon');
  var styleSelect = document.getElementById('av2BadgeStyle');
  var previewBox = document.getElementById('av2BadgePreview');
  var saveBtn = document.getElementById('av2BadgeSave');

  var mode = 'grant';
  var targetUid = 0;
  var tier = 'normal';

  function currentColor() {
    var picked = 'green';
    Array.prototype.forEach.call(colorBoxes, function (cb) { if (cb.checked) picked = cb.value; });
    return picked;
  }

  function currentIcon() {
    return iconSelect ? iconSelect.value : '';
  }

  function currentStyle() {
    return styleSelect ? (Number(styleSelect.value) || 1) : 1;
  }

  function buildPreviewHtml() {
    var text = (textInput && textInput.value || '').trim();
    if (!text) return '<span class="av2-dim">输入文字后这里显示效果</span>';
    if (tier === 'high') {
      return '<span class="user-tag-high uth-s' + currentStyle() + '">' + esc(text) + '</span>';
    }
    var icon = currentIcon();
    var iconHtml = icon ? '<i class="' + esc(icon) + ' icon"></i>' : '';
    return '<span class="ui mini ' + esc(currentColor()) + ' label">' + iconHtml + esc(text) + '</span>';
  }

  function refreshPreview() {
    if (textInput && countEl) countEl.textContent = Array.from(textInput.value).length;
    if (previewBox) previewBox.innerHTML = buildPreviewHtml();
  }

  function setTier(next) {
    tier = next === 'high' ? 'high' : 'normal';
    Array.prototype.forEach.call(tierBtns, function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-tier') === tier);
    });
    if (normalFields) normalFields.hidden = tier === 'high';
    if (highFields) highFields.hidden = tier !== 'high';
    refreshPreview();
  }

  function openModal(kind, data) {
    mode = kind;
    targetUid = data && data.uid ? Number(data.uid) : 0;

    if (titleEl) titleEl.textContent = kind === 'edit' ? '编辑牌子' : '发放牌子';
    if (whoEl) whoEl.textContent = kind === 'edit' ? ('· ' + (data.name || '')) : '';
    if (userRow) userRow.hidden = kind === 'edit';
    if (userInput) {
      userInput.value = kind === 'edit' ? (data.name || '') : '';
      userInput.readOnly = kind === 'edit';
    }
    if (textInput) textInput.value = (data && data.text) || '';

    if (data && data.color) {
      Array.prototype.forEach.call(colorBoxes, function (cb) {
        cb.checked = cb.value === data.color;
      });
    } else {
      Array.prototype.forEach.call(colorBoxes, function (cb) {
        cb.checked = cb.value === 'green';
      });
    }
    if (iconSelect) iconSelect.value = (data && data.icon) || '';
    if (styleSelect) styleSelect.value = String((data && data.style) || 1);

    setTier((data && data.tier) || 'normal');
    if (modal) modal.hidden = false;
    document.body.classList.add('av2-modal-open');
    if (kind === 'grant' && userInput) setTimeout(function () { userInput.focus(); }, 30);
    else if (textInput) setTimeout(function () { textInput.focus(); }, 30);
  }

  function closeModal() {
    if (modal) modal.hidden = true;
    document.body.classList.remove('av2-modal-open');
  }

  if (textInput) textInput.addEventListener('input', refreshPreview);
  if (iconSelect) iconSelect.addEventListener('change', refreshPreview);
  if (styleSelect) styleSelect.addEventListener('change', refreshPreview);
  Array.prototype.forEach.call(colorBoxes, function (cb) {
    cb.addEventListener('change', refreshPreview);
  });
  Array.prototype.forEach.call(tierBtns, function (btn) {
    btn.addEventListener('click', function () { setTier(btn.getAttribute('data-tier')); });
  });

  if (saveBtn) {
    saveBtn.addEventListener('click', function () {
      var text = (textInput && textInput.value || '').trim();
      if (!text) { showToast('牌子文字不能为空。', true); return; }
      if (Array.from(text).length > 12) { showToast('牌子文字最多 12 个字。', true); return; }

      var payload = { text: text, tier: tier };
      if (tier === 'high') {
        payload.style = currentStyle();
      } else {
        payload.color = currentColor();
        payload.icon = currentIcon();
      }

      var url = grantUrl;
      if (mode === 'edit') {
        url = baseUrl + '/' + targetUid + '/update';
      } else {
        payload.user = (userInput && userInput.value || '').trim();
        if (!payload.user) { showToast('请填写用户名或 UID。', true); return; }
      }

      saveBtn.disabled = true;
      postJson(url, payload).then(function (data) {
        showToast(data.message || '已保存。');
        setTimeout(function () { window.location.reload(); }, 550);
      }).catch(function (err) {
        saveBtn.disabled = false;
        showToast(err.message || '保存失败。', true);
      });
    });
  }

  /* ---------------------------------------------- 停用 */

  var disableModal = document.getElementById('av2BadgeDisableModal');
  var disableWho = document.getElementById('av2BadgeDisableWho');
  var reasonInput = document.getElementById('av2BadgeReason');
  var disableSave = document.getElementById('av2BadgeDisableSave');
  var disableUid = 0;

  function openDisable(uid, name) {
    disableUid = uid;
    if (disableWho) disableWho.textContent = '· ' + (name || ('UID ' + uid));
    if (reasonInput) reasonInput.value = '';
    if (disableModal) disableModal.hidden = false;
    document.body.classList.add('av2-modal-open');
    if (reasonInput) setTimeout(function () { reasonInput.focus(); }, 30);
  }

  function closeDisable() {
    if (disableModal) disableModal.hidden = true;
    document.body.classList.remove('av2-modal-open');
  }

  if (disableSave) {
    disableSave.addEventListener('click', function () {
      if (!disableUid) return;
      disableSave.disabled = true;
      postJson(baseUrl + '/' + disableUid + '/disable', { reason: (reasonInput && reasonInput.value) || '' })
        .then(function (data) {
          showToast(data.message || '已停用。');
          setTimeout(function () { window.location.reload(); }, 500);
        })
        .catch(function (err) {
          disableSave.disabled = false;
          showToast(err.message || '停用失败。', true);
        });
    });
  }

  /* ---------------------------------------------- 列表按钮 */

  document.addEventListener('click', function (event) {
    var grantBtn = event.target.closest('#av2BadgeGrant');
    if (grantBtn) { openModal('grant', null); return; }

    var editBtn = event.target.closest('[data-av2-badge-edit]');
    if (editBtn) {
      openModal('edit', {
        uid: editBtn.getAttribute('data-av2-badge-edit'),
        name: editBtn.getAttribute('data-name'),
        text: editBtn.getAttribute('data-text'),
        tier: editBtn.getAttribute('data-tier'),
        color: editBtn.getAttribute('data-color'),
        icon: editBtn.getAttribute('data-icon'),
        style: editBtn.getAttribute('data-style')
      });
      return;
    }

    var disableBtn = event.target.closest('[data-av2-badge-disable]');
    if (disableBtn) {
      openDisable(Number(disableBtn.getAttribute('data-av2-badge-disable')), disableBtn.getAttribute('data-name'));
      return;
    }

    var enableBtn = event.target.closest('[data-av2-badge-enable]');
    if (enableBtn) {
      var uid = Number(enableBtn.getAttribute('data-av2-badge-enable'));
      if (!window.confirm('恢复这个牌子？全站会重新显示。')) return;
      enableBtn.disabled = true;
      postJson(baseUrl + '/' + uid + '/enable', {}).then(function (data) {
        showToast(data.message || '已恢复。');
        setTimeout(function () { window.location.reload(); }, 500);
      }).catch(function (err) {
        enableBtn.disabled = false;
        showToast(err.message || '恢复失败。', true);
      });
      return;
    }

    var deleteBtn = event.target.closest('[data-av2-badge-delete]');
    if (deleteBtn) {
      var delUid = Number(deleteBtn.getAttribute('data-av2-badge-delete'));
      var who = deleteBtn.getAttribute('data-name') || ('UID ' + delUid);
      if (!window.confirm('移除 ' + who + ' 的牌子？\n记录会被删除，旧版 HTML 牌子也会一起消失，只能重新发放。')) return;
      deleteBtn.disabled = true;
      postJson(baseUrl + '/' + delUid + '/delete', {}).then(function (data) {
        showToast(data.message || '已移除。');
        setTimeout(function () { window.location.reload(); }, 500);
      }).catch(function (err) {
        deleteBtn.disabled = false;
        showToast(err.message || '移除失败。', true);
      });
      return;
    }

    var approveBtn = event.target.closest('[data-av2-apply-approve]');
    if (approveBtn) {
      var applyId = approveBtn.getAttribute('data-av2-apply-approve');
      if (!window.confirm('通过这条申请？该用户当前牌子会被覆盖。')) return;
      approveBtn.disabled = true;
      postJson(baseUrl + '/apply/' + applyId + '/approve', {}).then(function (data) {
        showToast(data.message || '已通过。');
        setTimeout(function () { window.location.reload(); }, 500);
      }).catch(function (err) {
        approveBtn.disabled = false;
        showToast(err.message || '操作失败。', true);
      });
      return;
    }

    var rejectBtn = event.target.closest('[data-av2-apply-reject]');
    if (rejectBtn) {
      var rejectId = rejectBtn.getAttribute('data-av2-apply-reject');
      if (!window.confirm('驳回这条申请？')) return;
      rejectBtn.disabled = true;
      postJson(baseUrl + '/apply/' + rejectId + '/reject', {}).then(function (data) {
        showToast(data.message || '已驳回。');
        setTimeout(function () { window.location.reload(); }, 500);
      }).catch(function (err) {
        rejectBtn.disabled = false;
        showToast(err.message || '操作失败。', true);
      });
      return;
    }

    if (event.target.closest('[data-av2-close]')) {
      if (modal && !modal.hidden) closeModal();
      if (disableModal && !disableModal.hidden) closeDisable();
    }
  });

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    if (modal && !modal.hidden) closeModal();
    if (disableModal && !disableModal.hidden) closeDisable();
  });

  refreshPreview();
})();
