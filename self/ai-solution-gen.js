/* AI 题解助手（题解投稿/编辑页）—— SSE 流式生成 + 可复制提示词
 * 仅老师/管理员可见（/api/ai/me 返回 role=teacher 时才显示卡片）
 * 依赖：/api/ai/solution/:pid/prompt、/api/ai/solution/:pid/generate
 * 生成内容首行强制带「> AI 生成，仅供参考」；填入编辑器前再兜底补一次标记。
 * 题面来源：服务端优先取精简题意，没有就先生成一次（前端会显示「正在精简题意」）。
 */
(function () {
  'use strict';

  var root = document.getElementById('aiSolGen');
  if (!root) return;
  var pid = Number(root.getAttribute('data-pid')) || 0;
  if (!pid) return;

  var els = {
    run: document.getElementById('aiSolRun'),
    promptBtn: document.getElementById('aiSolPrompt'),
    body: document.getElementById('aiSolBody'),
    status: document.getElementById('aiSolStatus'),
    answer: document.getElementById('aiSolAnswer'),
    foot: document.getElementById('aiSolFoot'),
    fillWrap: document.getElementById('aiSolActions'),
    fill: document.getElementById('aiSolFill'),
    promptBlock: document.getElementById('aiSolPromptBlock'),
    promptText: document.getElementById('aiSolPromptText'),
    copy: document.getElementById('aiSolCopy'),
    errBox: document.getElementById('aiSolError'),
    errMsg: document.getElementById('aiSolErrorMsg')
  };

  var running = false;
  var hasContent = false;
  var promptLoaded = false;
  var promptLoading = false;
  var rLen = 0;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function showError(msg) {
    els.errBox.style.display = 'block';
    els.errMsg.textContent = msg;
  }
  function clearError() {
    els.errBox.style.display = 'none';
    els.errMsg.textContent = '';
  }
  function setStatus(text) {
    els.status.textContent = text || '';
    els.status.style.display = text ? 'block' : 'none';
  }

  function loadMe() {
    fetch('/api/ai/me', { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d.ok || d.role !== 'teacher') return;
        root.style.display = '';
        els.promptBtn.style.display = '';
        if (!d.enabled) {
          els.run.disabled = true;
          showError('AI 功能已关闭。');
        }
      })
      .catch(function () { /* 忽略 */ });
  }

  function setRunBtn(text, icon) {
    els.run.innerHTML = '<i class="' + icon + ' icon"></i>' + text;
  }

  /* ---------------------------------------------------------- SSE 生成 */

  function handleEvent(evt, data) {
    if (evt === 'state') {
      if (data.phase === 'queued') setStatus('前面还有 ' + data.position + ' 个请求在排队…');
      else if (data.phase === 'preparing') setStatus('正在准备题面…');
      else if (data.phase === 'cached') setStatus('已命中精简题意缓存，正在准备题面…');
      else if (data.phase === 'summarizing') {
        els.body.hidden = false;
        setStatus('正在精简题意（这题还没精简过，首次约需几十秒）…');
      } else if (data.phase === 'generating') {
        rLen = 0;
        els.body.hidden = false;
        els.answer.style.display = '';
        els.answer.textContent = '';
        if (data.summarized) setStatus('题意已精简，正在生成题解…');
        else if (data.cached) setStatus('正在生成（已命中精简题意缓存，更快更省）…');
        else setStatus('正在生成（精简题意不可用，改用完整题面）…');
      }
      return;
    }
    if (evt === 'reasoning') {
      rLen += String(data.text || '').length;
      setStatus('模型推理中…（' + rLen + ' 字）');
      return;
    }
    if (evt === 'delta') {
      els.body.hidden = false;
      els.answer.style.display = '';
      els.answer.textContent += data.text || '';
      return;
    }
    if (evt === 'done') {
      els.answer.textContent = data.content || '';
      setStatus('');
      hasContent = true;
      setRunBtn('重新生成', 'magic');
      els.fillWrap.style.display = '';

      var bits = [];
      if (data.model) bits.push('<span class="ai-an-mono">' + esc(data.model) + '</span>');
      if (data.effort) bits.push('<span>' + esc(data.effort) + ' 档</span>');
      if (data.tokens) bits.push('<span>' + data.tokens.in + ' in / ' + data.tokens.out + ' out</span>');
      if (data.summarized) bits.push('<span>本次先精简了题意</span>');
      else if (data.cached) bits.push('<span>命中精简题意缓存</span>');
      bits.push('<span>本次消耗 ' + esc(data.costText) + '（不扣费）</span>');
      els.foot.innerHTML = bits.join('<i>·</i>');
      return;
    }
    if (evt === 'error') {
      setStatus('');
      showError(data.message || '生成失败，请稍后重试。');
      return;
    }
  }

  function run() {
    if (running) return;
    if (hasContent && !window.confirm('重新生成会再次调用模型（不扣你的额度，但计站点用量），并覆盖当前预览，继续？')) return;
    running = true;
    clearError();
    els.body.hidden = false;
    els.answer.textContent = '';
    els.foot.innerHTML = '';
    els.fillWrap.style.display = 'none';
    setStatus('正在连接…');
    els.run.disabled = true;
    setRunBtn('生成中', 'spinner loading');

    var ctrl = window.AbortController ? new AbortController() : null;

    fetch('/api/ai/solution/' + pid + '/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: '{}',
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (resp) {
      var ct = resp.headers.get('content-type') || '';
      if (!resp.ok || ct.indexOf('text/event-stream') < 0) {
        return resp.json().catch(function () { return { error: 'HTTP ' + resp.status }; })
          .then(function (d) { throw new Error(d.error || ('HTTP ' + resp.status)); });
      }
      var reader = resp.body.getReader();
      var decoder = new TextDecoder('utf-8');
      var buf = '';

      function pump() {
        return reader.read().then(function (r) {
          if (r.done) return;
          buf += decoder.decode(r.value, { stream: true });
          var idx;
          while ((idx = buf.indexOf('\n\n')) >= 0) {
            var chunk = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            var evt = 'message', dataLine = '';
            chunk.split('\n').forEach(function (ln) {
              if (ln.indexOf('event:') === 0) evt = ln.slice(6).trim();
              else if (ln.indexOf('data:') === 0) dataLine += ln.slice(5).trim();
            });
            if (!dataLine) continue;
            var payload = null;
            try { payload = JSON.parse(dataLine); } catch (e) { continue; }
            handleEvent(evt, payload);
          }
          return pump();
        });
      }
      return pump();
    }).catch(function (e) {
      if (e && e.name === 'AbortError') return;
      setStatus('');
      showError(e && e.message ? e.message : '生成失败，请稍后重试。');
    }).then(function () {
      running = false;
      els.run.disabled = false;
      if (els.run.innerHTML.indexOf('spinner') >= 0) {
        setRunBtn(hasContent ? '重新生成' : 'AI 生成题解', 'magic');
      }
      setStatus('');
    });
  }

  els.run.addEventListener('click', run);

  /* ------------------------------------------------------ 填入编辑器 */

  els.fill.addEventListener('click', function () {
    var ta = document.querySelector('form textarea[name="content"]');
    if (!ta) return;
    var text = els.answer.textContent || '';
    if (!text.trim()) return;
    if (ta.value.trim() && !window.confirm('编辑器里已有内容，填入会覆盖现有内容，继续？')) return;
    // 兜底：正文第一行必须是「> AI 生成，仅供参考」
    if (text.indexOf('AI 生成，仅供参考') < 0) {
      text = '> AI 生成，仅供参考\n\n' + text;
    }
    ta.value = text;
    try { ta.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { /* ignore */ }
    // 编辑器模式下 textarea 是隐藏的，取编辑器容器定位，否则会滚到页面顶部
    var box = document.getElementById('casket-editor') || ta;
    window.scrollTo({ top: box.getBoundingClientRect().top + window.pageYOffset - 80, behavior: 'smooth' });
  });

  /* ------------------------------------------------------ 提示词模板 */

  function setPromptBtn(text, icon) {
    els.promptBtn.innerHTML = '<i class="' + icon + ' icon"></i>' + text;
  }

  els.promptBtn.addEventListener('click', function () {
    if (!promptLoaded) {
      if (promptLoading) return;
      promptLoading = true;
      els.promptBtn.disabled = true;
      setPromptBtn('生成中', 'spinner loading');
      clearError();
      fetch('/api/ai/solution/' + pid + '/prompt', { credentials: 'same-origin' })
        .then(function (r) {
          return r.json().catch(function () { return { ok: false, error: 'HTTP ' + r.status }; })
            .then(function (d) { d._status = r.status; return d; });
        })
        .then(function (d) {
          if (!d.ok) throw new Error(d.error || 'HTTP ' + d._status);
          els.promptText.textContent = d.prompt;
          promptLoaded = true;
          els.promptBlock.style.display = '';
          if (els.copy) {
            els.copy.style.display = '';
            els.copy.textContent = '复制';
          }
          setPromptBtn('收起提示词', 'eye slash');
          if (d.note) { els.body.hidden = false; setStatus(d.note); }
        })
        .catch(function (e) {
          showError('生成提示词失败：' + (e && e.message ? e.message : '未知错误'));
          setPromptBtn('生成提示词', 'code');
        })
        .then(function () {
          promptLoading = false;
          els.promptBtn.disabled = false;
        });
      return;
    }
    var showing = els.promptBlock.style.display !== 'none';
    els.promptBlock.style.display = showing ? 'none' : '';
    setPromptBtn(showing ? '生成提示词' : '收起提示词', showing ? 'code' : 'eye slash');
  });

  /* ------------------------------------------------------ 复制提示词 */

  function legacyCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'readonly');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  function flashCopied(text) {
    if (!els.copy) return;
    els.copy.textContent = text;
    setTimeout(function () { if (els.copy) els.copy.textContent = '复制'; }, 1600);
  }

  if (els.copy) {
    els.copy.addEventListener('click', function () {
      var text = els.promptText ? (els.promptText.textContent || '') : '';
      if (!text.trim()) { flashCopied('没有内容'); return; }
      var done = function (ok) { flashCopied(ok ? '已复制' : '复制失败，请手动选中'); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { done(true); },
          function () { done(legacyCopy(text)); });
      } else {
        done(legacyCopy(text));
      }
    });
  }

  loadMe();
})();
