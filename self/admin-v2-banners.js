/* 后台 v2 · 首页轮播页：上传（拖拽 + 预览）、编辑弹窗、上下线、排序、删除。
 * 服务端：modules/admin_v2.js 的 /admin/banners* 路由；
 * 图片与数据与旧后台 /admin/banners 共用 homepage_banner 表 + static/banner 目录。 */
(function () {
  'use strict';

  var CFG = window.AV2_BANNERS || {};
  var listUrl = CFG.listUrl || '/admin/banners';
  var maxBytes = CFG.maxBytes || 5 * 1024 * 1024;
  var MAX_MB = Math.round(maxBytes / 1024 / 1024);

  var toast = document.getElementById('av2Toast');

  function showToast(text, isError) {
    if (!toast) return;
    toast.textContent = text;
    toast.className = 'av2-toast' + (isError ? ' is-error' : '');
    toast.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(function () { toast.hidden = true; }, 2800);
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
        throw new Error((result.data && result.data.message) || '操作失败。');
      }
      return result.data;
    });
  }

  /* ---------------------------------------------- 上传 */

  var form = document.getElementById('av2BannerUpload');
  var drop = document.getElementById('av2DropZone');
  var dropInner = document.getElementById('av2DropInner');
  var preview = document.getElementById('av2DropPreview');
  var fileInput = form && form.querySelector('input[type="file"]');
  var submitBtn = document.getElementById('av2BannerSubmit');

  function validateFile(file) {
    if (!file) return '请选择要上传的图片。';
    if (!/^image\/(jpeg|png|webp|gif)$/i.test(file.type)) return '仅支持 JPG / PNG / WebP / GIF 格式。';
    if (file.size > maxBytes) return '图片不能超过 ' + MAX_MB + ' MB（当前 ' + (file.size / 1024 / 1024).toFixed(1) + ' MB）。';
    return '';
  }

  function useFile(file) {
    var error = validateFile(file);
    if (error) {
      showToast(error, true);
      if (fileInput) fileInput.value = '';
      return false;
    }
    if (preview) {
      if (preview.dataset.url) URL.revokeObjectURL(preview.dataset.url);
      var url = URL.createObjectURL(file);
      preview.dataset.url = url;
      preview.src = url;
      preview.hidden = false;
    }
    if (dropInner) dropInner.hidden = true;
    if (drop) drop.classList.add('has-file');
    return true;
  }

  if (form && drop && fileInput) {
    fileInput.addEventListener('change', function () {
      if (fileInput.files && fileInput.files[0]) useFile(fileInput.files[0]);
    });

    ['dragenter', 'dragover'].forEach(function (name) {
      drop.addEventListener(name, function (event) {
        event.preventDefault();
        drop.classList.add('is-over');
      });
    });
    ['dragleave', 'dragend'].forEach(function (name) {
      drop.addEventListener(name, function () { drop.classList.remove('is-over'); });
    });
    drop.addEventListener('drop', function (event) {
      event.preventDefault();
      drop.classList.remove('is-over');
      var file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      if (!file) return;
      try {
        var dt = new DataTransfer();
        dt.items.add(file);
        fileInput.files = dt.files;
      } catch (e) { /* 个别浏览器不允许赋值，直接放弃这次拖拽 */ }
      useFile(file);
    });

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var file = fileInput.files && fileInput.files[0];
      var error = validateFile(file);
      if (error) return showToast(error, true);

      var data = new FormData(form);
      var activeBox = form.querySelector('input[name="is_active"]');
      if (activeBox && !activeBox.checked) data.delete('is_active');

      if (submitBtn) submitBtn.disabled = true;
      fetch(listUrl, { method: 'POST', credentials: 'same-origin', body: data })
        .then(function (res) {
          return res.json().then(function (body) { return { ok: res.ok, data: body }; });
        })
        .then(function (result) {
          if (!result.ok || !result.data || !result.data.ok) {
            throw new Error((result.data && result.data.message) || '上传失败。');
          }
          showToast('已上传，正在刷新…');
          setTimeout(function () { location.reload(); }, 600);
        })
        .catch(function (err) {
          if (submitBtn) submitBtn.disabled = false;
          showToast(err.message || '上传失败。', true);
        });
    });
  }

  /* ---------------------------------------------- 编辑弹窗 */

  var modal = document.getElementById('av2BannerModal');
  var editForm = document.getElementById('av2BannerEditForm');
  var editImage = document.getElementById('av2BannerEditImage');
  var editError = document.getElementById('av2BannerError');
  var editSubmit = document.getElementById('av2BannerEditSubmit');
  var editId = null;

  function openEdit(btn) {
    if (!modal || !editForm) return;
    editId = btn.getAttribute('data-id');
    editForm.elements.title.value = btn.getAttribute('data-title') || '';
    editForm.elements.link_url.value = btn.getAttribute('data-link') || '';
    editForm.elements.sort_order.value = btn.getAttribute('data-sort') || '0';
    editForm.elements.start_time.value = btn.getAttribute('data-start') || '';
    editForm.elements.end_time.value = btn.getAttribute('data-end') || '';
    var active = editForm.elements.is_active;
    if (active) active.checked = btn.getAttribute('data-active') === '1';
    if (editImage) {
      editImage.src = btn.getAttribute('data-image') || '';
      editImage.alt = btn.getAttribute('data-title') || '当前图片';
    }
    var fileField = editForm.querySelector('input[type="file"]');
    if (fileField) fileField.value = '';
    if (editError) { editError.hidden = true; editError.textContent = ''; }
    modal.hidden = false;
    document.body.classList.add('av2-modal-open');
    setTimeout(function () { try { editForm.elements.title.focus(); } catch (e) { /* ignore */ } }, 30);
  }

  function closeModal() {
    if (!modal) return;
    modal.hidden = true;
    document.body.classList.remove('av2-modal-open');
    editId = null;
  }

  if (editForm) {
    // 换图时本地预览，避免用户在保存前不知道选中了哪张
    var editFile = editForm.querySelector('input[type="file"]');
    if (editFile) {
      editFile.addEventListener('change', function () {
        var file = editFile.files && editFile.files[0];
        if (!file) return;
        var error = validateFile(file);
        if (error) {
          showToast(error, true);
          editFile.value = '';
          return;
        }
        if (editImage) editImage.src = URL.createObjectURL(file);
      });
    }

    editForm.addEventListener('submit', function (event) {
      event.preventDefault();
      if (!editId) return;
      var title = String(editForm.elements.title.value || '').trim();
      if (!title) {
        if (editError) { editError.hidden = false; editError.innerHTML = '<span>标题不能为空。</span>'; }
        return;
      }

      var data = new FormData(editForm);
      var active = editForm.elements.is_active;
      if (active && !active.checked) data.delete('is_active');
      else data.set('is_active', '1');

      var changed = editFile && editFile.files && editFile.files[0];
      if (changed) {
        var error = validateFile(changed);
        if (error) {
          if (editError) { editError.hidden = false; editError.innerHTML = '<span>' + error + '</span>'; }
          return;
        }
      }

      if (editSubmit) editSubmit.disabled = true;
      fetch(listUrl + '/' + encodeURIComponent(editId) + '/update', {
        method: 'POST', credentials: 'same-origin', body: data
      }).then(function (res) {
        return res.json().then(function (body) { return { ok: res.ok, data: body }; });
      }).then(function (result) {
        if (!result.ok || !result.data || !result.data.ok) {
          throw new Error((result.data && result.data.message) || '保存失败。');
        }
        showToast('已保存，正在刷新…');
        setTimeout(function () { location.reload(); }, 600);
      }).catch(function (err) {
        if (editSubmit) editSubmit.disabled = false;
        if (editError) {
          editError.hidden = false;
          editError.innerHTML = '<span>' + String(err.message || '保存失败。') + '</span>';
        }
      });
    });
  }

  /* ---------------------------------------------- 列表操作（事件委托） */

  document.addEventListener('click', function (event) {
    var target = event.target;
    if (!target || !target.closest) return;

    if (target.closest('[data-banner-close]')) {
      event.preventDefault();
      closeModal();
      return;
    }

    var editBtn = target.closest('[data-banner-edit]');
    if (editBtn) {
      event.preventDefault();
      openEdit(editBtn);
      return;
    }

    var moveBtn = target.closest('[data-banner-move]');
    if (moveBtn) {
      event.preventDefault();
      moveBtn.disabled = true;
      postJson(listUrl + '/' + encodeURIComponent(moveBtn.getAttribute('data-id')) + '/move', {
        dir: moveBtn.getAttribute('data-banner-move')
      }).then(function (data) {
        showToast(data.message || '已调整顺序，正在刷新…');
        setTimeout(function () { location.reload(); }, 500);
      }).catch(function (err) {
        moveBtn.disabled = false;
        showToast(err.message, true);
      });
      return;
    }

    var toggleBtn = target.closest('[data-banner-toggle]');
    if (toggleBtn) {
      event.preventDefault();
      var next = toggleBtn.getAttribute('data-next') === '1';
      var name = toggleBtn.getAttribute('data-title') || '这张轮播图';
      if (!window.confirm(next ? ('上线「' + name + '」？首页会立即显示。') : ('下线「' + name + '」？首页会立即隐藏。'))) return;
      toggleBtn.disabled = true;
      postJson(listUrl + '/' + encodeURIComponent(toggleBtn.getAttribute('data-banner-toggle')) + '/toggle', {})
        .then(function (data) {
          showToast(data.message || '已切换，正在刷新…');
          setTimeout(function () { location.reload(); }, 500);
        }).catch(function (err) {
          toggleBtn.disabled = false;
          showToast(err.message, true);
        });
      return;
    }

    var delBtn = target.closest('[data-banner-delete]');
    if (delBtn) {
      event.preventDefault();
      var title = delBtn.getAttribute('data-title') || '这张轮播图';
      if (!window.confirm('删除「' + title + '」？图片文件会一起删掉，且不可恢复。')) return;
      delBtn.disabled = true;
      postJson(listUrl + '/' + encodeURIComponent(delBtn.getAttribute('data-banner-delete')) + '/delete', {})
        .then(function (data) {
          showToast(data.message || '已删除，正在刷新…');
          setTimeout(function () { location.reload(); }, 500);
        }).catch(function (err) {
          delBtn.disabled = false;
          showToast(err.message, true);
        });
    }
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && modal && !modal.hidden) closeModal();
  });
})();
