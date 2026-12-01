/* 后台 v2 · 系统配置页：只提交改动过的键，服务端再做一遍白名单与范围校验。
 * 服务端：GET/POST /admin/config（modules/admin_v2.js 的「系统配置」段）。
 * 与 v1 的区别：v1 整表提交、且 `if (req.body[i])` 让 0 / 空串永远存不进去，
 * 这里改成按改动 diff 提交，0 和空串都能正常落盘。 */
(function () {
  'use strict';

  var CFG = window.AV2_CONFIG || {};
  var fields = [];
  (CFG.items || []).forEach(function (g) {
    (g.items || []).forEach(function (it) { fields.push(it); });
  });

  var form = document.getElementById('av2CfgForm');
  var bar = document.getElementById('av2SaveBar');
  var barText = document.getElementById('av2SaveText');
  var saveBtn = document.getElementById('av2Save');
  var resetBtn = document.getElementById('av2Reset');
  var toast = document.getElementById('av2Toast');

  var GA_RE = /^(UA-[A-Za-z0-9]{4,20}-[A-Za-z0-9]{1,4}|G-[A-Z0-9]{4,24}|GTM-[A-Z0-9]{4,12})$/i;
  var inputs = Object.create(null);
  var originals = Object.create(null);
  var errors = Object.create(null);

  function showToast(text, isError) {
    if (!toast) return;
    toast.textContent = text;
    toast.className = 'av2-toast' + (isError ? ' is-error' : '');
    toast.hidden = false;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(function () { toast.hidden = true; }, isError ? 5600 : 3000);
  }

  function fmtBytes(n) {
    var v = Number(n);
    if (!isFinite(v) || v <= 0) return '';
    if (v >= 1073741824) return '≈ ' + (Math.round(v / 107374182.4) / 10) + ' GB';
    if (v >= 1048576) return '≈ ' + (Math.round(v / 10485.76) / 100) + ' MiB';
    if (v >= 1024) return '≈ ' + (Math.round(v / 102.4) / 10) + ' KiB';
    return v + ' B';
  }

  fields.forEach(function (it) {
    var el = form ? form.querySelector('[data-key="' + it.key + '"]') : null;
    if (!el) return;
    inputs[it.key] = el;
    originals[it.key] = it.type === 'bool' ? !!it.value : String(it.value === undefined || it.value === null ? '' : it.value);
    el.addEventListener('input', onChanged);
    el.addEventListener('change', onChanged);
  });

  function readRaw(it) {
    var el = inputs[it.key];
    if (!el) return '';
    return it.type === 'bool' ? !!el.checked : String(el.value);
  }

  function normalized(it) {
    var raw = readRaw(it);
    if (it.type === 'bool') return raw;
    var s = String(raw).trim();
    return it.type === 'int' ? (s === '' ? '' : String(Number(s))) : s;
  }

  function sameAsOriginal(it) {
    /* normalized() 对 bool 返回布尔值，直接和 String(originals) 比永远不相等，
       于是每个开关都被当成「已改动」：保存条一直显示、离开页面必弹确认框 */
    return String(normalized(it)) === String(originals[it.key]);
  }

  function itemBox(it) {
    return form ? form.querySelector('[data-item="' + it.key + '"]') : null;
  }

  function setError(it, msg) {
    var box = itemBox(it);
    if (!box) return;
    var el = inputs[it.key];
    if (el) el.classList.toggle('is-error', !!msg);
    var tip = box.querySelector('.av2-cfg-err');
    if (!tip) {
      tip = document.createElement('p');
      tip.className = 'av2-cfg-err';
      tip.hidden = true;
      box.appendChild(tip);
    }
    tip.textContent = msg || '';
    tip.hidden = !msg;
    if (msg) errors[it.key] = msg; else delete errors[it.key];
  }

  function validateField(it) {
    if (it.type === 'bool') return '';
    var raw = String(readRaw(it)).trim();
    if (it.type === 'int') {
      if (!/^-?\d+$/.test(raw)) return '必须是整数';
      var n = Number(raw);
      if (it.min !== undefined && n < it.min) return '不能小于 ' + it.min + (it.unit || '');
      if (it.max !== undefined && n > it.max) return '不能大于 ' + it.max + (it.unit || '');
      return '';
    }
    if (it.required && !raw) return '不能为空';
    if (it.max && raw.length > it.max) return '不能超过 ' + it.max + ' 个字符';
    if (it.key === 'google_analytics' && raw && !GA_RE.test(raw)) return '格式应形如 UA-123456-1 / G-XXXXXXX / GTM-XXXX';
    return '';
  }

  /* 跨字段：默认值不能超过上限。两侧都标红，改哪边都能消除 */
  function validateCross() {
    var pairs = [
      ['default.problem.time_limit', 'limit.time_limit', 'ms'],
      ['default.problem.memory_limit', 'limit.memory_limit', 'MiB']
    ];
    pairs.forEach(function (p) {
      var a = inputs[p[0]], b = inputs[p[1]];
      if (!a || !b) return;
      if (errors[p[0]] || errors[p[1]]) return;
      var av = Number(String(a.value).trim()), bv = Number(String(b.value).trim());
      if (!isFinite(av) || !isFinite(bv)) return;
      if (av > bv) {
        var msg = '不能大于最大' + (p[2] === 'ms' ? '时间' : '空间') + '限制（' + bv + ' ' + p[2] + '）';
        setError(fields.filter(function (f) { return f.key === p[0]; })[0], msg);
      }
    });
  }

  function refreshBytes() {
    fields.forEach(function (it) {
      if (!it.bytes) return;
      var span = form ? form.querySelector('[data-bytes-of="' + it.key + '"]') : null;
      if (!span) return;
      span.textContent = fmtBytes(readRaw(it));
    });
  }

  function changedMap() {
    var out = {};
    fields.forEach(function (it) {
      if (sameAsOriginal(it)) return;
      out[it.key] = it.type === 'bool' ? !!readRaw(it) : normalized(it);
    });
    return out;
  }

  function refreshBar() {
    var n = Object.keys(changedMap()).length;
    if (bar) bar.hidden = n === 0;
    if (saveBtn) saveBtn.disabled = n === 0;
    if (barText) barText.textContent = '有 ' + n + ' 项未保存的改动';
  }

  /* 整体重算：28 个字段的量级，比维护「哪个错误依赖哪个值」可靠得多 */
  function revalidate() {
    errors = {};
    fields.forEach(function (it) { setError(it, validateField(it)); });
    validateCross();
    return errors;
  }

  function onChanged() {
    revalidate();
    refreshBytes();
    refreshBar();
  }

  function validateAll() {
    var map = revalidate();
    var keys = Object.keys(map);
    return keys.length ? { key: keys[0], msg: map[keys[0]] } : null;
  }

  if (form) form.addEventListener('submit', function (ev) { ev.preventDefault(); });

  if (resetBtn) {
    resetBtn.addEventListener('click', function () {
      fields.forEach(function (it) {
        var el = inputs[it.key];
        if (!el) return;
        if (it.type === 'bool') el.checked = !!originals[it.key];
        else el.value = originals[it.key];
        setError(it, '');
      });
      revalidate();
      refreshBytes();
      refreshBar();
      showToast('已恢复成当前生效的配置。');
    });
  }

  if (saveBtn) {
    saveBtn.addEventListener('click', function () {
      var bad = validateAll();
      if (bad) {
        var it = fields.filter(function (f) { return f.key === bad.key; })[0];
        var box = it ? itemBox(it) : null;
        if (box && box.scrollIntoView) box.scrollIntoView({ block: 'center', behavior: 'smooth' });
        if (it && inputs[it.key]) inputs[it.key].focus();
        showToast('「' + (it ? it.label : bad.key) + '」' + bad.msg, true);
        return;
      }

      var values = changedMap();
      if (!Object.keys(values).length) {
        showToast('没有改动。');
        refreshBar();
        return;
      }

      saveBtn.disabled = true;
      fetch(CFG.baseUrl || '/admin/config', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: values })
      }).then(function (r) {
        return r.json().then(function (data) { return { ok: r.ok, data: data }; });
      }).then(function (res) {
        if (!res.ok || !res.data || res.data.ok !== true) {
          throw new Error((res.data && res.data.error) || '保存失败。');
        }
        /* 保存成功 = 这些键的「当前值」就是新值，重置基准点，避免再点一次又提交 */
        Object.keys(values).forEach(function (k) {
          var it = fields.filter(function (f) { return f.key === k; })[0];
          if (!it) return;
          originals[k] = it.type === 'bool' ? !!values[k] : String(values[k]);
        });
        errors = {};
        fields.forEach(function (it) { setError(it, ''); });
        refreshBar();
        showToast(res.data.message || '已保存。');
      }).catch(function (err) {
        showToast((err && err.message) || '保存失败。', true);
        saveBtn.disabled = false;
      });
    });
  }

  /* 只有「常用配置」页签才渲染表单；别的页签没有这些输入框，
     不判断一下会把「空输入框」当成「每项都改了」，一离开页面就弹确认框 */
  if (form) {
    window.addEventListener('beforeunload', function (ev) {
      /* 小黑板 / 原文页签保存成功后会主动跳转，这时不能拦（见 AV2_CFG_ALLOW_LEAVE） */
      if (window.AV2_CFG_ALLOW_LEAVE) return undefined;
      if (!Object.keys(changedMap()).length) return undefined;
      ev.preventDefault();
      ev.returnValue = '';
      return '';
    });
  }

  refreshBytes();
  refreshBar();

  /* ==================== 小黑板 ==================== */
  var bb = document.getElementById('bbText');
  if (bb) {
    var bbCount = document.getElementById('bbCount');
    var bbState = document.getElementById('bbState');
    var bbSave = document.getElementById('bbSave');
    var bbPreview = document.getElementById('bbPreview');
    var bbRevert = document.getElementById('bbRevert');
    var bbBox = document.getElementById('bbPreviewBox');
    /* 浏览器把 textarea 里的换行统一成 LF（HTML 解析时 CRLF -> LF），
       而配置里可能是 v1 时代留下的 CRLF；基准不归一就会一进页面就显示「有未保存的改动」 */
    var bbOrigin = String(CFG.blackboard || '').replace(/\r\n/g, '\n');
    var previewTimer = null;

    function bbPainted() {
      var dirty = bb.value !== bbOrigin;
      if (bbCount) bbCount.textContent = bb.value.length + ' / ' + (CFG.blackboardMax || 20000) + ' 字符';
      if (bbState) {
        bbState.textContent = dirty ? '有未保存的改动' : '与已保存内容一致';
        bbState.className = 'av2-dim' + (dirty ? ' is-warn' : '');
      }
      return dirty;
    }

    function renderPreview() {
      if (!bbBox) return;
      if (!bb.value.trim()) {
        bbBox.innerHTML = '<p class="av2-dim">内容为空，首页不会显示小黑板区块。</p>';
        return;
      }
      bbBox.innerHTML = '<p class="av2-dim">渲染中…</p>';
      fetch(CFG.baseUrl + '/blackboard/preview', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: bb.value })
      }).then(function (r) {
        return r.json().then(function (data) { return { ok: r.ok, data: data }; });
      }).then(function (res) {
        if (!res.ok || !res.data || res.data.ok !== true) {
          throw new Error((res.data && res.data.error) || '预览失败。');
        }
        bbBox.innerHTML = res.data.html || '<p class="av2-dim">渲染结果为空。</p>';
      }).catch(function (err) {
        bbBox.innerHTML = '';
        var p = document.createElement('p');
        p.className = 'av2-dim is-warn';
        p.textContent = (err && err.message) || '预览失败。';
        bbBox.appendChild(p);
      });
    }

    function schedulePreview() {
      clearTimeout(previewTimer);
      previewTimer = setTimeout(renderPreview, 700);
    }

    bb.addEventListener('input', function () {
      bbPainted();
      schedulePreview();
    });

    if (bbPreview) bbPreview.addEventListener('click', renderPreview);

    if (bbRevert) {
      bbRevert.addEventListener('click', function () {
        bb.value = bbOrigin;
        bbPainted();
        renderPreview();
        showToast('已恢复成已保存的内容。');
      });
    }

    if (bbSave) {
      bbSave.addEventListener('click', function () {
        if (!bbPainted()) { showToast('内容没有变化。'); return; }
        bbSave.disabled = true;
        fetch(CFG.baseUrl + '/blackboard', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: bb.value })
        }).then(function (r) {
          return r.json().then(function (data) { return { ok: r.ok, data: data }; });
        }).then(function (res) {
          if (!res.ok || !res.data || res.data.ok !== true) {
            throw new Error((res.data && res.data.error) || '保存失败。');
          }
          window.AV2_CFG_ALLOW_LEAVE = true;
          bbOrigin = bb.value;
          showToast(res.data.message || '已保存。');
          /* 刷新一次，让顶部「文件大小 / 最近修改」跟上 */
          setTimeout(function () { location.href = CFG.baseUrl + '?tab=blackboard'; }, 800);
        }).catch(function (err) {
          showToast((err && err.message) || '保存失败。', true);
          bbSave.disabled = false;
        });
      });
    }

    window.addEventListener('beforeunload', function (ev) {
      if (window.AV2_CFG_ALLOW_LEAVE) return undefined;
      if (bb.value === bbOrigin) return undefined;
      ev.preventDefault();
      ev.returnValue = '';
      return '';
    });

    bbPainted();
    renderPreview();
  }

  /* ==================== 配置文件原文 ==================== */
  var raw = document.getElementById('rawText');
  if (raw) {
    var rawState = document.getElementById('rawState');
    var rawDiff = document.getElementById('rawDiff');
    var rawSave = document.getElementById('rawSave');
    var rawFormat = document.getElementById('rawFormat');
    var rawRevert = document.getElementById('rawRevert');
    var rawOrigin = String(CFG.rawText || '');
    var protectedKeys = CFG.protectedKeys || [];

    /* 解析并且算出「改了哪些顶层键」。返回值 { ok, error, changed } */
    function inspectRaw(text) {
      var obj;
      try {
        obj = JSON.parse(text);
      } catch (e) {
        var msg = String((e && e.message) || e);
        var at = /position (\d+)/.exec(msg);
        return { ok: false, error: 'JSON 语法错误' + (at ? '（第 ' + at[1] + ' 个字符附近）' : '') };
      }
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        return { ok: false, error: '顶层必须是一个 JSON 对象' };
      }

      var old = {};
      try { old = JSON.parse(rawOrigin) || {}; } catch (e) { old = {}; }

      var seen = {};
      Object.keys(old).forEach(function (k) { seen[k] = 1; });
      Object.keys(obj).forEach(function (k) { seen[k] = 1; });
      var changed = Object.keys(seen).filter(function (k) {
        return JSON.stringify(old[k]) !== JSON.stringify(obj[k]);
      });

      var blocked = protectedKeys.filter(function (k) {
        return JSON.stringify(old[k]) !== JSON.stringify(obj[k]);
      });
      return { ok: true, changed: changed, blocked: blocked };
    }

    function rawPainted() {
      if (rawState) rawState.textContent = raw.value.split('\n').length + ' 行 · ' + raw.value.length + ' 字符';
      var r = inspectRaw(raw.value);
      if (!rawDiff) return r;
      if (!r.ok) {
        rawDiff.textContent = r.error;
        rawDiff.className = 'av2-dim is-err';
        return r;
      }
      if (r.blocked && r.blocked.length) {
        rawDiff.textContent = '这些键不许在这里改：' + r.blocked.join('、');
        rawDiff.className = 'av2-dim is-err';
        return r;
      }
      if (!r.changed.length) {
        rawDiff.textContent = '与当前文件一致';
        rawDiff.className = 'av2-dim';
        return r;
      }
      rawDiff.textContent = '改动 ' + r.changed.length + ' 个顶层键：' + r.changed.join('、');
      rawDiff.className = 'av2-dim is-warn';
      return r;
    }

    raw.addEventListener('input', rawPainted);

    if (rawFormat) {
      rawFormat.addEventListener('click', function () {
        var r = inspectRaw(raw.value);
        if (!r.ok) { showToast(r.error + '，无法重新缩进。', true); return; }
        raw.value = JSON.stringify(JSON.parse(raw.value), null, 2);
        rawPainted();
        showToast('已按 2 空格缩进重排，记得保存。');
      });
    }

    if (rawRevert) {
      rawRevert.addEventListener('click', function () {
        raw.value = rawOrigin;
        rawPainted();
        showToast('已恢复成当前文件内容。');
      });
    }

    if (rawSave) {
      rawSave.addEventListener('click', function () {
        var r = inspectRaw(raw.value);
        if (!r.ok) { showToast(r.error + '，文件没有被改动。', true); return; }
        if (r.blocked && r.blocked.length) {
          showToast('这些键不允许在这里修改：' + r.blocked.join('、'), true);
          return;
        }
        if (!r.changed.length) { showToast('内容与当前文件一致，没有改动。'); return; }

        var tip = '将改动 ' + r.changed.length + ' 个顶层键：\n  ' + r.changed.join('、')
          + '\n\n保存前会自动备份，写入走临时文件 + rename。确认保存？';
        if (!window.confirm(tip)) return;

        rawSave.disabled = true;
        fetch(CFG.baseUrl + '/raw', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: raw.value })
        }).then(function (resp) {
          return resp.json().then(function (data) { return { ok: resp.ok, data: data }; });
        }).then(function (res) {
          if (!res.ok || !res.data || res.data.ok !== true) {
            throw new Error((res.data && res.data.error) || '保存失败。');
          }
          window.AV2_CFG_ALLOW_LEAVE = true;
          showToast(res.data.message || '已保存。');
          setTimeout(function () { location.href = CFG.baseUrl + '?tab=raw'; }, 900);
        }).catch(function (err) {
          showToast((err && err.message) || '保存失败。', true);
          rawSave.disabled = false;
        });
      });
    }

    window.addEventListener('beforeunload', function (ev) {
      if (window.AV2_CFG_ALLOW_LEAVE) return undefined;
      if (raw.value === rawOrigin) return undefined;
      ev.preventDefault();
      ev.returnValue = '';
      return '';
    });

    rawPainted();
  }
})();
