/* 后台 v2 · 用户域（/admin/users?tab=award|classes|bulk）
 *
 * 列表页（tab=list）没有任何新逻辑 —— 那一页还是原来的服务端渲染 + 内联脚本。
 * 这个文件只处理三个页签的交互：
 *   award   —— CCF 奖项：钩子定级、通过、驳回、OIerDb 核对
 *   classes —— 新建 / 编辑班级、启停
 *   bulk    —— 按模板生成预览、导出名单、提交建号
 */
(function () {
  'use strict';

  var CFG = window.AV2_USERS || {};
  var BASE = CFG.base || '/admin/users';

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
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
    }).catch(function () {
      return { ok: false, status: 0, data: null };
    });
  }
  function apiError(r, fallback) {
    if (r.data && r.data.error) return r.data.error;
    if (r.status) return (fallback || '请求失败') + '：HTTP ' + r.status;
    return '网络请求失败，请检查连接';
  }

  /* ==================== CCF 奖项：钩子等级 / 通过 / 驳回 / OIerDb 核对 ==================== */
  // 口径：等级下拉选中即保存（后端 setCcf 在 level>0 时自动置 approved），
  // 所以「通过」按钮只做二次确认，不再单独发 approve——避免出现「通过了但没钩子」。

  var awardBusy = false;
  var awardSuppress = false;   // 程序化回退下拉值时挡住 onChange

  function awardPost(uid, payload) {
    return request('POST', BASE + '/award/' + uid, payload);
  }

  function levelSelectOf(uid) {
    return document.querySelector('.av2-award-level[data-uid="' + uid + '"]');
  }
  function levelOf(uid) {
    var el = levelSelectOf(uid);
    return el ? (parseInt(el.getAttribute('data-level'), 10) || 0) : 0;
  }
  function setLevelUi(uid, lv) {
    var el = levelSelectOf(uid);
    if (!el) return;
    el.setAttribute('data-level', String(lv));
    if (window.jQuery && window.jQuery.fn && window.jQuery.fn.dropdown) {
      awardSuppress = true;
      window.jQuery(el).dropdown('set selected', String(lv));
      awardSuppress = false;
    } else {
      el.value = String(lv);
    }
  }

  function saveLevel(uid, lv, $el, prev) {
    if (awardBusy) { if ($el) setLevelUi(uid, prev); return; }
    awardBusy = true;
    if ($el) $el.addClass('loading');
    awardPost(uid, { action: 'level', level: lv }).then(function (r) {
      awardBusy = false;
      if ($el) $el.removeClass('loading');
      if (!r.ok || !r.data || !r.data.ok) {
        toast(apiError(r, '设置钩子等级失败'), true);
        setLevelUi(uid, prev);
        return;
      }
      setLevelUi(uid, Number(r.data.ccf_level || lv));
      toast(lv > 0 ? ('已设为 Lv.' + lv + '，奖项自动通过') : '已改回「未评定」');
      setTimeout(function () { window.location.reload(); }, 600);
    });
  }

  // 每行一个 SUI 下拉；表格没有 overflow 容器，菜单不会被裁切
  function initAwardLevels() {
    var $ = window.jQuery;
    if (!$ || !$.fn || !$.fn.dropdown) return;
    $('.av2-award-level').each(function () {
      var el = this;
      var $el = $(el);
      var ready = false;
      $el.dropdown({
        onChange: function (value) {
          if (!ready || awardSuppress) return;
          var lv = parseInt(value, 10);
          if (!(lv >= 0)) return;
          var uid = parseInt(el.getAttribute('data-uid'), 10);
          var prev = parseInt(el.getAttribute('data-level'), 10) || 0;
          if (lv === prev) return;
          saveLevel(uid, lv, $el, prev);
        }
      });
      ready = true;
    });
  }

  /* ---------- OIerDb 核对弹层 ---------- */

  var lookupModal = null;

  function openLookup(uid, name) {
    if (!window.jQuery || !window.jQuery.fn || !window.jQuery.fn.modal) {
      window.open('https://oier.baoshuo.dev/oiers?query=' + encodeURIComponent(name), '_blank');
      return;
    }
    lookupModal = lookupModal || document.getElementById('av2AwardLookupModal');
    if (!lookupModal) return;
    document.getElementById('av2AwardLookupName').textContent = name || ('UID ' + uid);
    var tip = document.getElementById('av2AwardLookupTip');
    var list = document.getElementById('av2AwardLookupList');
    tip.hidden = false;
    tip.textContent = '正在按姓名「' + (name || '') + '」匹配 OIerDb……';
    list.innerHTML = '';
    window.jQuery(lookupModal).modal('show');

    request('GET', BASE + '/award/lookup?uid=' + uid).then(function (r) {
      if (!r.ok || !r.data || !r.data.ok) {
        tip.hidden = false;
        tip.textContent = (r.data && r.data.error) || apiError(r, '查询失败');
        return;
      }
      var d = r.data;
      if (!d.ready) {
        tip.hidden = false;
        tip.textContent = d.message || 'OIerDb 数据还没同步。';
        return;
      }
      var list2 = d.candidates || [];
      if (!list2.length) {
        tip.hidden = false;
        tip.textContent = 'OIerDb 里没有叫「' + d.name + '」的选手记录（可能没参加过 CCF 系列赛事，或名单里用的是曾用名）。';
        return;
      }
      tip.hidden = false;
      tip.textContent = '按姓名「' + d.name + '」匹配到 ' + d.total + ' 条' +
        (d.total > list2.length ? ('（显示前 ' + list2.length + ' 条）') : '') +
        '。同名时看分数与 UID 判断是不是本人。';

      list.innerHTML = list2.map(function (c) {
        var tone = c.level >= 8 ? 'gold' : (c.level >= 6 ? 'blue' : (c.level >= 3 ? 'green' : 'grey'));
        var schoolHtml = '';
        if (c.schoolMatch) {
          schoolHtml += '<span class="av2-tag av2-tag-green" title="获奖记录里的学校与本站资料一致">同校</span> ';
        }
        if (c.schools && c.schools.length) {
          schoolHtml += '<span class="av2-olk-school" title="' + c.schools.join(' / ') + '">' +
            c.schools.slice(0, 2).join(' / ') + (c.schools.length > 2 ? ' 等' : '') + '</span>';
        }
        return '<div class="av2-olk-row"' + (c.schoolMatch ? ' style="background:rgba(30,188,48,.08);"' : '') + '>' +
          '<span class="av2-award-hook av2-award-hook-' + tone + '">' + (c.level > 0 ? ('Lv.' + c.level) : '未评定') + '</span>' +
          '<span class="av2-olk-uid">OIerDb UID ' + c.uid + '</span>' +
          '<span class="av2-olk-score">CCF ' + (c.ccfScore || 0) + ' · 总分 ' + (c.oierdbScore || 0) + '</span>' +
          schoolHtml +
          '<span class="av2-olk-ops">' +
            '<button type="button" class="av2-btn is-sm is-ok" data-olk-apply="' + c.level + '" data-olk-uid="' + uid + '"' +
              (c.level > 0 ? '' : ' disabled title="OIerDb 里这人是 0 级，套用没有意义"') + '>用 Lv.' + c.level + '</button>' +
            '<a class="av2-btn is-sm" href="' + c.url + '" target="_blank" rel="noopener">看档案</a>' +
          '</span>' +
        '</div>';
      }).join('');
    });
  }

  /* ---------- 驳回弹层 ---------- */

  var rejectModal = null;
  var rejectUid = 0;
  var rejectKind = 'award';   // 驳回弹层由 CCF 奖项与 GESP 考级共用

  function openReject(uid, name, kind) {
    if (!window.jQuery || !window.jQuery.fn || !window.jQuery.fn.modal) {
      var reason = window.prompt('驳回「' + name + '」的原因（会展示给用户，可留空）：', '');
      if (reason === null) return;
      doReject(uid, reason, kind);
      return;
    }
    rejectModal = rejectModal || document.getElementById('av2AwardRejectModal');
    if (!rejectModal) return;
    rejectUid = uid;
    rejectKind = kind || 'award';
    document.getElementById('av2AwardRejectName').textContent = name || ('UID ' + uid);
    document.getElementById('av2AwardRejectReason').value = '';
    window.jQuery(rejectModal).modal('show');
  }

  function doReject(uid, reason, kind) {
    if (awardBusy) return;
    awardBusy = true;
    var url = kind === 'gesp' ? (BASE + '/gesp/' + uid) : (BASE + '/award/' + uid);
    request('POST', url, { action: 'reject', reason: reason || '' }).then(function (r) {
      awardBusy = false;
      if (!r.ok || !r.data || !r.data.ok) {
        toast(apiError(r, '驳回失败'), true);
        return;
      }
      toast('已驳回');
      setTimeout(function () { window.location.reload(); }, 500);
    });
  }

  /* ---------- 事件 ---------- */

  document.addEventListener('click', function (e) {
    var modalBtn = e.target.closest ? e.target.closest('[data-award-modal]') : null;
    if (modalBtn) {
      var kind = modalBtn.getAttribute('data-award-modal');
      if (kind === 'confirm') {
        var reason = (document.getElementById('av2AwardRejectReason') || {}).value || '';
        if (window.jQuery && rejectModal) window.jQuery(rejectModal).modal('hide');
        doReject(rejectUid, reason, rejectKind);
      } else if (window.jQuery && rejectModal) {
        window.jQuery(rejectModal).modal('hide');
      }
      return;
    }

    var applyBtn = e.target.closest ? e.target.closest('[data-olk-apply]') : null;
    if (applyBtn && !applyBtn.disabled) {
      var lv = parseInt(applyBtn.getAttribute('data-olk-apply'), 10);
      var targetUid = parseInt(applyBtn.getAttribute('data-olk-uid'), 10);
      if (window.jQuery && lookupModal) window.jQuery(lookupModal).modal('hide');
      saveLevel(targetUid, lv, null, levelOf(targetUid));
      return;
    }

    var b = e.target.closest ? e.target.closest('[data-award]') : null;
    if (!b || b.disabled) return;
    var act = b.getAttribute('data-award');
    var uid = parseInt(b.getAttribute('data-uid'), 10);
    var name = b.getAttribute('data-name') || ('UID ' + uid);
    if (!(uid > 0)) return;

    if (act === 'lookup') { openLookup(uid, name); return; }
    if (act === 'reject') { openReject(uid, name); return; }
    if (act === 'approve') {
      var cur = levelOf(uid);
      if (!cur) {
        toast('先在「钩子等级」里选一个等级——选级即通过。', true);
        return;
      }
      if (!window.confirm('确认通过「' + name + '」的奖项（钩子 Lv.' + cur + '）？')) return;
      awardPost(uid, { action: 'approve' }).then(function (r) {
        if (!r.ok || !r.data || !r.data.ok) { toast(apiError(r, '通过失败'), true); return; }
        toast('已通过');
        setTimeout(function () { window.location.reload(); }, 500);
      });
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAwardLevels);
  } else {
    initAwardLevels();
  }

  /* ==================== GESP 考级：最高等级 / 通过 / 驳回 ==================== */
  // 口径：等级下拉选中即保存（后端 setLevel 在 level>0 时自动置 approved），
  // 点「通过（N 级）」会把已认定等级抬到 max(原等级, N)，只升不降。

  var gespBusy = false;
  var gespSuppress = false;

  function gespPost(uid, payload) {
    return request('POST', BASE + '/gesp/' + uid, payload);
  }
  function gespSelectOf(uid) {
    return document.querySelector('.av2-gesp-level[data-uid="' + uid + '"]');
  }
  function gespLevelOf(uid) {
    var el = gespSelectOf(uid);
    return el ? (parseInt(el.getAttribute('data-level'), 10) || 0) : 0;
  }
  function setGespLevelUi(uid, lv) {
    var el = gespSelectOf(uid);
    if (!el) return;
    el.setAttribute('data-level', String(lv));
    if (window.jQuery && window.jQuery.fn && window.jQuery.fn.dropdown) {
      gespSuppress = true;
      window.jQuery(el).dropdown('set selected', String(lv));
      gespSuppress = false;
    } else {
      el.value = String(lv);
    }
  }
  function saveGespLevel(uid, lv, $el, prev) {
    if (gespBusy) { if ($el) setGespLevelUi(uid, prev); return; }
    gespBusy = true;
    if ($el) $el.addClass('loading');
    gespPost(uid, { action: 'level', level: lv }).then(function (r) {
      gespBusy = false;
      if ($el) $el.removeClass('loading');
      if (!r.ok || !r.data || !r.data.ok) {
        toast(apiError(r, '设置 GESP 等级失败'), true);
        setGespLevelUi(uid, prev);
        return;
      }
      setGespLevelUi(uid, Number(r.data.gesp_level || lv));
      toast(lv > 0 ? ('已认定为 ' + lv + ' 级，考级自动通过') : '已改回「未认定」');
      setTimeout(function () { window.location.reload(); }, 600);
    });
  }
  function initGespLevels() {
    var $ = window.jQuery;
    if (!$ || !$.fn || !$.fn.dropdown) return;
    $('.av2-gesp-level').each(function () {
      var el = this;
      var $el = $(el);
      var ready = false;
      $el.dropdown({
        onChange: function (value) {
          if (!ready || gespSuppress) return;
          var lv = parseInt(value, 10);
          if (!(lv >= 0)) return;
          var uid = parseInt(el.getAttribute('data-uid'), 10);
          var prev = parseInt(el.getAttribute('data-level'), 10) || 0;
          if (lv === prev) return;
          saveGespLevel(uid, lv, $el, prev);
        }
      });
      ready = true;
    });
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-gesp]') : null;
    if (!b || b.disabled) return;
    var act = b.getAttribute('data-gesp');
    var uid = parseInt(b.getAttribute('data-uid'), 10);
    var name = b.getAttribute('data-name') || ('UID ' + uid);
    if (!(uid > 0)) return;

    if (act === 'reject') { openReject(uid, name, 'gesp'); return; }
    if (act === 'approve') {
      var lv = parseInt(b.getAttribute('data-level'), 10) || 0;
      if (!(lv > 0)) {
        toast('这条申请没有等级，先在「最高等级」下拉里选。', true);
        return;
      }
      var cur = gespLevelOf(uid);
      var next = Math.max(cur, lv);
      if (!window.confirm('确认通过「' + name + '」的 GESP ' + lv + ' 级？\n\n已认定等级：' + (cur > 0 ? cur + ' 级' : '无') + ' → ' + next + ' 级（只升不降）。')) return;
      gespBusy = true;
      gespPost(uid, { action: 'approve' }).then(function (r) {
        gespBusy = false;
        if (!r.ok || !r.data || !r.data.ok) { toast(apiError(r, '通过失败'), true); return; }
        toast('已通过，最高等级 ' + next + ' 级');
        setTimeout(function () { window.location.reload(); }, 500);
      });
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initGespLevels);
  } else {
    initGespLevels();
  }

  /* ==================== 班级：新建 / 编辑 / 启停 ==================== */

  var clsModal = document.getElementById('av2ClassModal');
  var clsId = 0;

  function openClassModal(data) {
    if (!clsModal) return;
    clsId = data && data.id ? parseInt(data.id, 10) : 0;
    $('#av2ClassTitle').textContent = clsId ? '编辑班级' : '新建班级';
    $('#av2ClassSub').textContent = clsId ? ('ID ' + clsId) : '';
    $('#av2ClassName').value = (data && data.name) || '';
    $('#av2ClassTeacher').value = (data && data.teacher) || '';
    $('#av2ClassEnable').checked = data && data.enable !== undefined ? !!Number(data.enable) : true;
    clsModal.hidden = false;
    $('#av2ClassName').focus();
  }
  function closeClassModal() { if (clsModal) clsModal.hidden = true; }

  var newBtn = document.getElementById('av2ClassNew');
  if (newBtn) newBtn.addEventListener('click', function () { openClassModal(null); });

  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-class-edit]') : null;
    if (b) {
      openClassModal({
        id: b.getAttribute('data-class-edit'),
        name: b.getAttribute('data-name'),
        teacher: b.getAttribute('data-teacher'),
        enable: b.getAttribute('data-enable')
      });
      return;
    }
    var t = e.target.closest ? e.target.closest('[data-class-toggle]') : null;
    if (t) {
      var id = parseInt(t.getAttribute('data-class-toggle'), 10);
      var enable = Number(t.getAttribute('data-enable')) ? 1 : 0;
      var name = t.getAttribute('data-name') || ('班级 #' + id);
      if (!window.confirm((enable ? '启用' : '停用') + '「' + name + '」？' + (enable ? '' : '\n\n停用后该班级在站点侧不再可用，成员关系不变。'))) return;
      t.disabled = true;
      request('POST', BASE + '/classes/' + id + '/enable', { enable: enable }).then(function (r) {
        if (!r.ok || !r.data || !r.data.ok) { toast(apiError(r, '操作失败'), true); return; }
        toast('已' + (enable ? '启用' : '停用') + '「' + name + '」');
        setTimeout(function () { window.location.reload(); }, 400);
      }).then(function () { t.disabled = false; });
      return;
    }
    if (e.target.hasAttribute && e.target.hasAttribute('data-av2-close')) closeClassModal();
  });

  var clsSave = document.getElementById('av2ClassSave');
  if (clsSave) {
    clsSave.addEventListener('click', function () {
      var name = $('#av2ClassName').value.trim();
      if (!name) { $('#av2ClassName').focus(); toast('班级名不能为空', true); return; }
      if (/^[0-9]+$/.test(name)) { $('#av2ClassName').focus(); toast('班级名不能是纯数字', true); return; }
      clsSave.disabled = true;
      clsSave.textContent = '保存中…';
      request('POST', BASE + '/classes/save', {
        id: clsId || undefined,
        name: name,
        teacher: $('#av2ClassTeacher').value.trim(),
        enable: $('#av2ClassEnable').checked ? 1 : 0
      }).then(function (r) {
        if (!r.ok || !r.data || !r.data.ok) { toast(apiError(r, '保存失败'), true); return; }
        closeClassModal();
        toast(clsId ? '班级已更新' : '班级已创建');
        setTimeout(function () { window.location.reload(); }, 400);
      }).then(function () {
        clsSave.disabled = false;
        clsSave.textContent = '保存';
      });
    });
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && clsModal && !clsModal.hidden) closeClassModal();
  });

  /* ==================== 批量注册 ==================== */

  var bkPreview = document.getElementById('av2BkPreview');
  if (!bkPreview) return;   // 不是批量页，收工

  var data = [];
  var RANDOM_CHARSET = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  function randomChar() {
    return RANDOM_CHARSET.charAt(Math.floor(Math.random() * RANDOM_CHARSET.length));
  }

  function groupName(id) {
    var g = (CFG.groups || []).filter(function (x) { return Number(x.id) === Number(id); })[0];
    return g ? g.name : ('#' + id);
  }

  function build() {
    var usernameTpl = $('#av2BkUser').value.trim();
    var emailTpl = $('#av2BkMail').value.trim();
    var passTpl = $('#av2BkPass').value;
    var from = parseInt($('#av2BkFrom').value, 10);
    var to = parseInt($('#av2BkTo').value, 10);
    var len = parseInt($('#av2BkLen').value, 10);
    var gid = parseInt($('#av2BkClass').value, 10) || 0;
    var names = $('#av2BkRealnames').value.split('\n').map(function (s) { return s.trim(); });

    if (!usernameTpl || usernameTpl.indexOf('#') < 0) throw new Error('用户名模板必须包含 # （编号占位）');
    if (!emailTpl || emailTpl.indexOf('#') < 0) throw new Error('邮箱模板必须包含 # （编号占位）');
    if (!passTpl) throw new Error('密码模板不能为空');
    if (!(len >= 1 && len <= 8)) throw new Error('编号位数需要在 1~8 之间');
    if (isNaN(from) || isNaN(to) || from > to) throw new Error('编号范围有误');
    if (to - from + 1 > (CFG.maxBulk || 300)) throw new Error('单次最多 ' + (CFG.maxBulk || 300) + ' 个');
    if (!gid) throw new Error('请选择归属班级');

    var out = [];
    for (var i = from; i <= to; i++) {
      var num = String(i);
      while (num.length < len) num = '0' + num;
      out.push({
        username: usernameTpl.replace(/#/g, num),
        email: emailTpl.replace(/#/g, num),
        password: passTpl.replace(/#/g, num).replace(/\*/g, randomChar),
        realname: names[i - from] || '',
        from_group: gid
      });
    }
    return out;
  }

  function render() {
    var tbody = $('#av2BkRows');
    tbody.innerHTML = data.map(function (a, i) {
      return '<tr>'
        + '<td class="av2-dim av2-nowrap">' + (i + 1) + '</td>'
        + '<td>' + esc(a.username) + '</td>'
        + '<td class="av2-dim">' + esc(a.email) + '</td>'
        + '<td><code>' + esc(a.password) + '</code></td>'
        + '<td>' + (a.realname ? esc(a.realname) : '<span class="av2-dim">—</span>') + '</td>'
        + '<td class="av2-nowrap">' + esc(groupName(a.from_group)) + '</td>'
        + '</tr>';
    }).join('');
    $('#av2BkPreviewPanel').hidden = data.length === 0;
    $('#av2BkPreviewSub').textContent = '共 ' + data.length + ' 个账号 · 请先核对用户名与密码，提交后不可撤回';
    $('#av2BkSubmit').disabled = data.length === 0;
    $('#av2BkExport').disabled = data.length === 0;
  }

  bkPreview.addEventListener('click', function () {
    try {
      data = build();
      render();
      toast('已生成 ' + data.length + ' 个账号，核对无误后提交');
    } catch (e) {
      data = [];
      render();
      toast(e.message, true);
    }
  });

  var exportBtn = document.getElementById('av2BkExport');
  if (exportBtn) exportBtn.addEventListener('click', function () {
    if (!data.length) return;
    // 带 BOM 的 CSV：Excel 打开不乱码，也不需要再拼 HTML 表格
    var lines = ['用户名,姓名,邮箱,班级,密码'];
    data.forEach(function (a) {
      lines.push([a.username, a.realname, a.email, groupName(a.from_group), a.password].map(function (v) {
        var s = String(v == null ? '' : v);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(','));
    });
    var blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'users-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  });

  var submitBtn = document.getElementById('av2BkSubmit');
  if (submitBtn) submitBtn.addEventListener('click', function () {
    if (!data.length) return;
    if (!window.confirm('确认注册这 ' + data.length + ' 个账号？\n\n用户名已存在的会被跳过，其余照常创建。')) return;
    submitBtn.disabled = true;
    submitBtn.textContent = '提交中…';
    request('POST', BASE + '/bulk', { users: data }).then(function (r) {
      var panel = $('#av2BkResultPanel');
      panel.hidden = false;
      var box = $('#av2BkResult');
      if (r.status === 0 || (r.data && r.data.error)) {
        $('#av2BkResultSub').textContent = '提交失败';
        box.innerHTML = '<div class="head warn">' + esc(apiError(r, '批量注册失败')) + '</div>';
        return;
      }
      var created = (r.data && r.data.created) || [];
      var failed = (r.data && r.data.failed) || [];
      $('#av2BkResultSub').textContent = '成功 ' + created.length + ' 个，跳过 ' + failed.length + ' 个';
      var html = '<div class="head ' + (failed.length ? 'warn' : 'good') + '">'
        + '成功创建 ' + created.length + ' 个账号'
        + (failed.length ? ('，' + failed.length + ' 条被跳过') : '') + '</div>';
      if (failed.length) {
        html += '<ul>' + failed.map(function (f) {
          return '<li>' + esc(f.username) + '：' + esc(f.reason) + '</li>';
        }).join('') + '</ul>';
      }
      if (created.length) {
        html += '<p class="av2-dim" style="margin-top:8px">已创建：'
          + created.slice(0, 20).map(function (c) { return esc(c.username); }).join('、')
          + (created.length > 20 ? (' 等 ' + created.length + ' 个') : '') + '</p>';
      }
      box.innerHTML = html;
      if (created.length) {
        data = [];
        render();
        toast('已创建 ' + created.length + ' 个账号');
      }
    }).then(function () {
      submitBtn.disabled = data.length === 0;
      submitBtn.textContent = '确认批量注册';
    });
  });
})();
