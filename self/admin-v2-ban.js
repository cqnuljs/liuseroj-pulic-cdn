/* 新增封禁弹层：封禁管理页 / IP 管理页共用
 * 依赖页面上已有的 #av2BanModal 与 #av2Toast，以及 window.AV2Ban.onDone 回调。 */
(function () {
  'use strict';

  var modal = document.getElementById('av2BanModal');
  if (!modal) return;

  var lookupUrl = modal.getAttribute('data-lookup-url');
  var createUrl = modal.getAttribute('data-create-url');
  var updateUrl = modal.getAttribute('data-update-url');
  var impactUrl = modal.getAttribute('data-impact-url');
  var isOwner = modal.getAttribute('data-is-owner') === '1';

  var typeBox = document.getElementById('av2BanType');
  var userField = document.getElementById('av2BanUserField');
  var ipField = document.getElementById('av2BanIpField');
  var userInput = document.getElementById('av2BanUser');
  var lookupBtn = document.getElementById('av2BanLookup');
  var ipList = document.getElementById('av2BanIpList');
  var ipInput = document.getElementById('av2BanIpInput');
  var targetBox = document.getElementById('av2BanTarget');
  var durationSel = document.getElementById('av2BanDuration');
  var expiryField = document.getElementById('av2BanExpiryField');
  var expiryInput = document.getElementById('av2BanExpiry');
  var reasonInput = document.getElementById('av2BanReason');
  var reasonCount = document.getElementById('av2BanReasonCount');
  var errorBox = document.getElementById('av2BanError');
  var impactBox = document.getElementById('av2BanImpact');
  var submitBtn = document.getElementById('av2BanSubmit');
  var toast = document.getElementById('av2Toast');
  var titleEl = document.getElementById('av2BanTitle');
  var prevInfo = document.getElementById('av2BanPrev');

  var state = {
    type: 'account',
    user: null,
    ips: [],
    ipUsers: 0,
    editId: 0,
    busy: false
  };
  var impactTimer = null;

  function el(id) { return document.getElementById(id); }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function fmtTime(ts) {
    if (!ts) return '—';
    var d = new Date(Number(ts) * 1000);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function showToast(text, isError) {
    if (!toast) return;
    toast.textContent = text;
    toast.className = 'av2-toast' + (isError ? ' is-error' : '');
    toast.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(function () { toast.hidden = true; }, 2600);
  }

  function showError(message) {
    if (!errorBox) return;
    // .av2-alert 是 flex 容器：文本必须包一层，否则每个文本节点都会变成 flex item 被压成竖排
    errorBox.innerHTML = '<span>' + esc(message) + '</span>';
    errorBox.hidden = false;
  }

  function clearError() {
    if (errorBox) {
      errorBox.hidden = true;
      errorBox.textContent = '';
    }
  }

  function clearImpact() {
    if (impactBox) {
      impactBox.hidden = true;
      impactBox.textContent = '';
    }
  }

  function currentType() {
    var checked = typeBox ? typeBox.querySelector('input:checked') : null;
    return checked && checked.value === 'ip' ? 'ip' : 'account';
  }

  function applyType() {
    state.type = currentType();
    if (userField) userField.hidden = state.type !== 'account';
    if (ipField) ipField.hidden = state.type !== 'ip';
    if (state.type === 'ip') {
      loadImpactSoon();
    } else {
      clearImpact();
    }
  }

  function renderTarget() {
    if (!targetBox) return;
    var user = state.user;
    if (!user) {
      targetBox.hidden = true;
      targetBox.innerHTML = '';
      return;
    }
    var tags = [];
    if (user.isAdmin) tags.push('<span class="av2-tag av2-tag-blue">管理员</span>');
    if (user.banned) tags.push('<span class="av2-tag av2-tag-red">已封禁</span>');
    var activeBans = (user.bans || []).filter(function (b) { return b.active; });
    targetBox.hidden = false;
    targetBox.innerHTML =
      '<div class="av2-ban-target-main">' +
        '<a class="av2-link" href="/user/' + user.id + '" target="_blank" rel="noopener">' + esc(user.username) + '</a>' +
        '<span class="av2-sub">#' + user.id + (user.realname ? ' · ' + esc(user.realname) : '') + '</span>' +
        tags.join('') +
      '</div>' +
      '<div class="av2-sub">' +
        (user.loginIp ? ('最近登录 ' + esc(user.loginIp) + (user.loginLocation ? '（' + esc(user.loginLocation) + '）' : '')) : '没有登录记录') +
        (user.lastActivity ? ' · ' + fmtTime(user.lastActivity) : '') +
        (activeBans.length ? (' · 生效中的封禁 ' + activeBans.length + ' 条') : '') +
      '</div>';
  }

  function renderIpList() {
    if (!ipList) return;
    var ips = (state.user && state.user.ips) || [];
    if (state.type !== 'ip' || !ips.length) {
      ipList.hidden = true;
      ipList.innerHTML = '';
      return;
    }
    var html = '<div class="av2-ban-ips-head"><span>该账号的登录 IP（可多选）</span><span class="av2-sub">共 ' + ips.length + ' 个</span></div>' +
      '<div class="av2-ban-ips-body">';
    ips.forEach(function (item) {
      var checked = state.ips.indexOf(item.ip) >= 0 ? ' checked' : '';
      html += '<label class="av2-ban-ip-item">' +
        '<input type="checkbox" class="av2-check" value="' + esc(item.ip) + '"' + checked + '>' +
        '<span class="av2-ip">' + esc(item.ip) + '</span>' +
        '<span class="av2-sub">' + esc(item.location || '未知') + ' · ' + fmtTime(item.lastSeen) + '</span>' +
        '</label>';
    });
    html += '</div>';
    ipList.innerHTML = html;
    ipList.hidden = false;

    Array.prototype.forEach.call(ipList.querySelectorAll('input[type=checkbox]'), function (cb) {
      cb.addEventListener('change', function () {
        var ip = cb.value;
        if (cb.checked) {
          if (state.ips.indexOf(ip) < 0) state.ips.push(ip);
        } else {
          state.ips = state.ips.filter(function (x) { return x !== ip; });
        }
        loadImpactSoon();
      });
    });
  }

  function collectIps() {
    var raw = ipInput ? ipInput.value : '';
    var fromText = raw.split(/[\s,，;；]+/).map(function (x) { return x.trim(); }).filter(Boolean);
    var fromCheck = [];
    if (ipList && !ipList.hidden) {
      Array.prototype.forEach.call(ipList.querySelectorAll('input[type=checkbox]:checked'), function (cb) {
        fromCheck.push(cb.value);
      });
    }
    var all = fromCheck.concat(fromText);
    var seen = {};
    return all.filter(function (ip) {
      if (seen[ip]) return false;
      seen[ip] = true;
      return true;
    });
  }

  function loadImpactSoon() {
    clearTimeout(impactTimer);
    impactTimer = setTimeout(loadImpact, 260);
  }

  function loadImpact() {
    if (state.type !== 'ip' || !impactBox || !impactUrl) return;
    var ips = collectIps();
    if (!ips.length) {
      clearImpact();
      return;
    }
    fetch(impactUrl + '?ips=' + encodeURIComponent(ips.join(',')), {
      credentials: 'same-origin',
      headers: { 'Accept': 'application/json' }
    }).then(function (r) { return r.json(); }).then(function (data) {
      if (!data || !data.ok) return;
      var total = 0;
      var names = [];
      (data.items || []).forEach(function (item) {
        total += Number(item.users || 0);
        (item.names || []).forEach(function (name) { if (names.indexOf(name) < 0) names.push(name); });
      });
      var html = '将影响 <b>' + total + '</b> 个账号的访问';
      if (names.length) {
        html += '：' + names.slice(0, 6).map(esc).join('、') + (total > 6 ? ' 等' : '');
      }
      if (total >= 10) {
        html += '<br><b>该地址下账号较多，可能是学校 / 机房 / 单位的公共出口，请确认后再封禁。</b>';
      }
      impactBox.innerHTML = '<span>' + html + '</span>';
      impactBox.hidden = false;
    }).catch(function () { /* 预览失败不打断填写 */ });
  }

  function lookup() {
    if (!userInput) return;
    var q = userInput.value.trim();
    if (!q) {
      showError('请输入用户名或 UID。');
      return;
    }
    clearError();
    lookupBtn.disabled = true;
    lookupBtn.textContent = '查询中';
    fetch(lookupUrl + '?q=' + encodeURIComponent(q), {
      credentials: 'same-origin',
      headers: { 'Accept': 'application/json' }
    }).then(function (r) { return r.json(); }).then(function (data) {
      if (!data.ok) throw new Error(data.error || '查询失败');
      if (!data.user) {
        state.user = null;
        renderTarget();
        renderIpList();
        showError('没有找到这个用户，请检查用户名或 UID。');
        return;
      }
      state.user = data.user;
      state.user.ips = data.ips || [];
      state.user.bans = data.bans || [];
      renderTarget();
      renderIpList();
      loadImpactSoon();
    }).catch(function (err) {
      showError(err.message || '查询失败');
    }).then(function () {
      lookupBtn.disabled = false;
      lookupBtn.textContent = '查询';
    });
  }

  function defaultExpiry() {
    var d = new Date(Date.now() + 24 * 3600 * 1000);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function applyDuration() {
    var value = durationSel ? durationSel.value : '24';
    if (expiryField) {
      var custom = value === 'custom';
      expiryField.hidden = !custom;
      if (custom && expiryInput && !expiryInput.value) expiryInput.value = defaultExpiry();
    }
  }

  function syncReasonCount() {
    if (!reasonCount) return;
    var len = reasonInput && reasonInput.value ? reasonInput.value.length : 0;
    reasonCount.textContent = len + ' / 500';
    reasonCount.classList.toggle('is-near', len >= 450);
  }
  if (reasonInput) {
    reasonInput.addEventListener('input', syncReasonCount);
    syncReasonCount();
  }

  function fmtBanTime(ts) {
    var d = new Date(Number(ts) * 1000 + 8 * 3600 * 1000);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) +
      'T' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
  }

  function reset() {
    state.editId = 0;
    if (titleEl) titleEl.textContent = '新增封禁';
    if (submitBtn) submitBtn.textContent = '确认封禁';
    state.user = null;
    state.ips = [];
    state.ipUsers = 0;
    clearError();
    clearImpact();
    if (userInput) userInput.value = '';
    if (ipInput) ipInput.value = '';
    if (reasonInput) reasonInput.value = '';
    if (prevInfo) { prevInfo.hidden = true; prevInfo.textContent = ''; }
    syncReasonCount();
    if (durationSel) durationSel.value = '24';
    if (expiryInput) expiryInput.value = '';
    if (ipList) { ipList.hidden = true; ipList.innerHTML = ''; }
    if (targetBox) { targetBox.hidden = true; targetBox.innerHTML = ''; }
    renderTarget();
    applyDuration();
  }

  function setType(type) {
    if (!typeBox) return;
    Array.prototype.forEach.call(typeBox.querySelectorAll('input[type=radio]'), function (cb) {
      cb.checked = cb.value === type;
    });
    applyType();
  }

  function open(options) {
    options = options || {};
    reset();
    if (options.banId) {
      state.editId = Number(options.banId) || 0;
      if (titleEl) titleEl.textContent = '更新封禁';
      if (submitBtn) submitBtn.textContent = '保存更新';
      if (options.ip) {
        if (ipInput) ipInput.value = options.ip;
        state.ips = [options.ip];
      }
      var prevReason = options.reason || '未填写原因';
      var prevExpiry = Number(options.expiresAt) || 0;
      var prevCreated = Number(options.createdAt) || 0;
      if (reasonInput) { reasonInput.value = prevReason; syncReasonCount(); }
      if (durationSel) {
        durationSel.value = prevExpiry > 0 ? 'custom' : 'permanent';
        if (prevExpiry > 0 && expiryInput) expiryInput.value = fmtBanTime(prevExpiry);
      }
      if (prevInfo) {
        var days = prevExpiry > 0 && prevCreated > 0
          ? (Math.round((prevExpiry - prevCreated) / 864) / 100) + ' 天' : '—';
        prevInfo.textContent = '原封禁：原因：' + prevReason +
          ' · 原时长：' + days +
          ' · 到期：' + (prevExpiry > 0 ? fmtBanTime(prevExpiry).replace('T', ' ') : '永久');
        prevInfo.hidden = false;
      }
      applyDuration();
    }
    setType(options.type === 'ip' ? 'ip' : 'account');
    if (options.userId || options.username) {
      if (userInput) userInput.value = options.userId || options.username;
      lookup();
    }
    if (options.ips && options.ips.length) {
      if (ipInput) ipInput.value = options.ips.join('\n');
      state.ips = options.ips.slice();
      loadImpactSoon();
    }
    if (options.ipUsers) state.ipUsers = Number(options.ipUsers);
    modal.hidden = false;
    document.body.classList.add('av2-modal-open');
    setTimeout(function () {
      if (state.type === 'account' && userInput) userInput.focus();
      else if (ipInput) ipInput.focus();
    }, 30);
  }

  function close() {
    modal.hidden = true;
    document.body.classList.remove('av2-modal-open');
    state.busy = false;
    submitBtn.disabled = false;
    submitBtn.textContent = '确认封禁';
  }

  function submit() {
    if (state.busy) return;
    clearError();
    if (state.editId) {
      var editPayload = {
        reason: reasonInput ? reasonInput.value.trim() : '',
        duration: durationSel ? durationSel.value : '24',
        expires_at: expiryInput ? expiryInput.value : ''
      };
      if (editPayload.duration === 'custom' && !editPayload.expires_at) {
        showError('请选择解封时间。'); return;
      }
      state.busy = true;
      submitBtn.disabled = true;
      submitBtn.textContent = '保存中…';
      fetch(updateUrl + '/' + state.editId + '/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(editPayload)
      }).then(function (r) { return r.json().then(function (d) { return { status: r.status, data: d }; }); })
        .then(function (result) {
          if (!result.data || !result.data.ok) throw new Error((result.data && result.data.error) || '更新失败');
          state.busy = false; submitBtn.disabled = false; submitBtn.textContent = '保存更新';
          close();
          if (typeof window.AV2Ban.onDone === 'function') window.AV2Ban.onDone(result.data);
          else showToast('封禁已更新');
        }).catch(function (err) {
          state.busy = false; submitBtn.disabled = false; submitBtn.textContent = '保存更新';
          showError(err.message || '更新失败');
        });
      return;
    }
    var type = currentType();
    var payload = {
      type: type,
      duration: durationSel ? durationSel.value : '24',
      expires_at: expiryInput ? expiryInput.value : '',
      reason: reasonInput ? reasonInput.value.trim() : ''
    };

    if (payload.duration === 'custom' && !payload.expires_at) {
      showError('请选择解封时间。');
      return;
    }

    if (type === 'account') {
      var q = userInput ? userInput.value.trim() : '';
      if (!q) { showError('请输入用户名或 UID。'); return; }
      var matched = state.user && (String(state.user.id) === q || state.user.username === q);
      if (matched) payload.user_id = state.user.id;
      else payload.username = q;
      if (matched && state.user.isAdmin && !isOwner) {
        showError('只有站长可以封禁管理员账号。');
        return;
      }
    } else {
      var ips = collectIps();
      if (!ips.length) { showError('请填写或勾选至少一个 IP。'); return; }
      payload.ips = ips;
      if (state.user) payload.user_id = state.user.id;
    }

    state.busy = true;
    submitBtn.disabled = true;
    submitBtn.textContent = '提交中…';

    fetch(createUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload)
    }).then(function (r) { return r.json().then(function (d) { return { status: r.status, data: d }; }); })
      .then(function (result) {
        if (!result.data || !result.data.ok) throw new Error((result.data && result.data.error) || '封禁失败');
        state.busy = false;
        submitBtn.disabled = false;
        submitBtn.textContent = '确认封禁';
        close();
        if (typeof window.AV2Ban.onDone === 'function') window.AV2Ban.onDone(result.data);
        else showToast('封禁已生效');
      })
      .catch(function (err) {
        state.busy = false;
        submitBtn.disabled = false;
        submitBtn.textContent = '确认封禁';
        showError(err.message || '封禁失败');
      });
  }

  if (typeBox) {
    typeBox.addEventListener('change', function () {
      applyType();
      clearError();
    });
  }
  if (lookupBtn) lookupBtn.addEventListener('click', lookup);
  if (userInput) {
    userInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); lookup(); }
    });
  }
  if (ipInput) ipInput.addEventListener('input', loadImpactSoon);
  if (durationSel) durationSel.addEventListener('change', applyDuration);
  if (submitBtn) submitBtn.addEventListener('click', submit);

  Array.prototype.forEach.call(modal.querySelectorAll('[data-av2-close]'), function (node) {
    node.addEventListener('click', close);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !modal.hidden) close();
  });

  window.AV2Ban = { open: open, close: close };
})();
