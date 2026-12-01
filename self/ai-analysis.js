/* AI 代码解析（提交详情页）—— SSE 流式 + 余额 + 上次结果
 * 依赖：/api/ai/me、/api/ai/analysis/:rid、/api/ai/analysis/:rid/stream
 */
(function () {
  'use strict';

  var root = document.getElementById('aiAnalysis');
  if (!root) return;
  // 优先用服务端写入的 data-rid（不依赖 URL 形态），URL 兜底
  var rid = Number(root.getAttribute('data-rid')) || 0;
  if (!rid) {
    var m = location.pathname.match(/\/submission\/(\d+)/);
    rid = m ? Number(m[1]) : 0;
  }
  if (!rid) return;

  var els = {
    quota: document.getElementById('aiAnQuota'),
    run: document.getElementById('aiAnRun'),
    clear: document.getElementById('aiAnClear'),
    promptBtn: document.getElementById('aiAnPrompt'),
    promptBlock: document.getElementById('aiAnPromptBlock'),
    promptText: document.getElementById('aiAnPromptText'),
    body: document.getElementById('aiAnBody'),
    status: document.getElementById('aiAnStatus'),
    answer: document.getElementById('aiAnAnswer'),
    foot: document.getElementById('aiAnFoot'),
    errBox: document.getElementById('aiAnError'),
    errMsg: document.getElementById('aiAnErrorMsg')
  };

  var me = null;
  var running = false;
  var hasAnswer = false;

  /* ---------------------------------------------------------- 工具 */

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // 轻量 LaTeX → 纯文本（AI 输出常带 \(...\) / $...$，页面没加载 MathJax）
  var TEX_SYMBOLS = {
    le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', equiv: '≡',
    times: '×', cdot: '·', div: '÷', pm: '±', ast: '*',
    sum: '∑', prod: '∏', infty: '∞', to: '→', rightarrow: '→', Rightarrow: '⇒', implies: '⇒',
    sqrt: '√', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉',
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', theta: 'θ', lambda: 'λ',
    mu: 'μ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', omega: 'ω', Delta: 'Δ',
    log: 'log', ln: 'ln', exp: 'exp', max: 'max', min: 'min', gcd: 'gcd', lcm: 'lcm',
    left: '', right: '', quad: ' ', qquad: '  '
  };
  function tex(text) {
    var out = String(text);
    out = out.replace(/\\([a-zA-Z]+)/g, function (_m, name) {
      return Object.prototype.hasOwnProperty.call(TEX_SYMBOLS, name) ? TEX_SYMBOLS[name] : name;
    });
    out = out.replace(/\\[,;:! ]/g, ' ').replace(/[{}]/g, '');
    return out.replace(/\s+/g, ' ').trim();
  }

  function inline(s) {
    s = esc(s);
    s = s.replace(/\\\(([\s\S]*?)\\\)/g, function (_m, body) { return '<code>' + tex(body) + '</code>'; });
    s = s.replace(/\$\$([\s\S]*?)\$\$/g, function (_m, body) { return '<code>' + tex(body) + '</code>'; });
    s = s.replace(/\$([^$\n]+)\$/g, function (_m, body) { return '<code>' + tex(body) + '</code>'; });
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    return s;
  }

  function renderBlocks(text) {
    var lines = String(text).replace(/\r\n/g, '\n').split('\n');
    var out = [];
    var buf = [];
    var listType = null;
    var listItems = [];

    function flushPara() {
      if (buf.length) { out.push('<p>' + inline(buf.join(' ')) + '</p>'); buf = []; }
    }
    function flushList() {
      if (listType) {
        out.push('<' + listType + '>' + listItems.map(function (x) { return '<li>' + inline(x) + '</li>'; }).join('') + '</' + listType + '>');
        listType = null; listItems = [];
      }
    }

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (/^\s*$/.test(line)) { flushPara(); flushList(); continue; }

      var h = line.match(/^(#{1,6})\s+(.*)$/);
      if (h) {
        flushPara(); flushList();
        var lv = Math.min(h[1].length + 2, 6);
        out.push('<h' + lv + '>' + inline(h[2]) + '</h' + lv + '>');
        continue;
      }
      if (/^\s*(?:[-*_]\s*){3,}$/.test(line)) { flushPara(); flushList(); out.push('<hr>'); continue; }

      var ul = line.match(/^\s*[-*+]\s+(.*)$/);
      if (ul) {
        flushPara();
        if (listType !== 'ul') { flushList(); listType = 'ul'; }
        listItems.push(ul[1]);
        continue;
      }
      var ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
      if (ol) {
        flushPara();
        if (listType !== 'ol') { flushList(); listType = 'ol'; }
        listItems.push(ol[1]);
        continue;
      }
      var q = line.match(/^>\s?(.*)$/);
      if (q) { flushPara(); flushList(); out.push('<blockquote>' + inline(q[1]) + '</blockquote>'); continue; }

      flushList();
      buf.push(line.trim());
    }
    flushPara(); flushList();
    return out.join('');
  }

  function renderMd(src) {
    var parts = String(src).split(/```/);
    var html = '';
    for (var i = 0; i < parts.length; i++) {
      if (i % 2 === 1) {
        var raw = parts[i].replace(/^\n/, '').replace(/\n$/, '');
        var lines = raw.split('\n');
        var first = (lines[0] || '').trim();
        // 剥掉围栏语言标注（```cpp 的第一行）
        if (/^[a-zA-Z0-9+#._-]{1,16}$/.test(first)) lines.shift();
        html += '<pre class="ai-an-code"><code>' + esc(lines.join('\n')) + '</code></pre>';
      } else {
        html += renderBlocks(parts[i]);
      }
    }
    return html;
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

  function applyRole(q) {
    if (!q || q.role !== 'teacher') return;
    // 老师/管理员才出现「生成提示词」（与 33oi aiPrompt 仅教师可见一致）
    if (els.promptBtn) els.promptBtn.style.display = '';
  }

  function setQuota(q) {
    if (!q) return;
    applyRole(q);
    if (q.unlimited) {
      var unlimLabel = q.role === 'teacher' ? '老师 · 不扣费'
        : (q.unlimitedBy === 'ai_debug' ? 'AI 调试 · 不扣费' : '不限额度');
      els.quota.innerHTML = '<span class="ai-an-pill' + (q.role === 'teacher' ? ' teacher' : '') + '">' +
        unlimLabel + '</span>';
      els.clear.style.display = '';
    } else {
      var goldHint = (q.balance <= 0 && q.aiPrice > 0 && q.gold >= q.aiPrice)
        ? ' · 扣 ' + q.aiPrice + ' 金币' : '';
      els.quota.innerHTML = '<span class="ai-an-pill' + (q.balance > 0 ? '' : ' zero') + '">余额 ' + esc(q.balanceText) + goldHint + '</span>';
      els.clear.style.display = 'none';
    }
    if (!q.unlimited && q.balance <= 0) {
      var canGold = q.aiPrice > 0 && q.gold >= q.aiPrice;
      if (!canGold) {
        els.run.disabled = true;
        els.run.title = '额度不足';
      } else {
        els.run.title = '本次将扣 ' + q.aiPrice + ' 金币';
      }
    }
  }

  function renderSaved(a) {
    if (!a) return;
    hasAnswer = true;
    els.body.hidden = false;
    els.answer.className = 'ai-an-answer';
    els.answer.innerHTML = renderMd(a.content || '');
    var bits = [];
    bits.push('<span>上次解析 ' + esc(a.createdAt) + '</span>');
    bits.push('<span>' + (a.role === 'teacher' ? '老师口径' : '学生口径') + '</span>');
    if (a.model) bits.push('<span class="ai-an-mono">' + esc(a.model) + '</span>');
    if (a.effort) bits.push('<span>' + esc(a.effort) + ' 档</span>');
    if (a.cacheHit) bits.push('<span>命中题目缓存</span>');
    els.foot.innerHTML = bits.join('<i>·</i>');
    els.run.innerHTML = '<i class="bolt icon"></i>重新分析';
  }

  /* ---------------------------------------------------------- 数据 */

  function loadMe() {
    fetch('/api/ai/me', { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d.ok) return;
        me = d;
        setQuota(d);
        if (!d.enabled) {
          els.run.disabled = true;
          showError('AI 解析功能已关闭。');
        } else if (!d.unlimited && d.balance <= 0) {
          showError((q.aiPrice > 0 && q.gold >= q.aiPrice)
            ? '你的 AI 解析额度已用完，本次解析将扣 ' + q.aiPrice + ' 金币。'
            : '你的 AI 解析额度已用完。做对题目可以赚金币，或用金币继续解析。');
        }
      })
      .catch(function () { /* 忽略 */ });
  }

  function loadSaved() {
    fetch('/api/ai/analysis/' + rid, { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d.ok) return;
        if (d.quota) { me = d.quota; setQuota(d.quota); }
        if (d.analysis) renderSaved(d.analysis);
      })
      .catch(function () { /* 忽略 */ });
  }

  /* ---------------------------------------------------------- SSE */

  function handleEvent(evt, data) {
    if (evt === 'state') {
      if (data.phase === 'queued') setStatus('前面还有 ' + data.position + ' 个请求在排队…');
      else if (data.phase === 'analyzing') {
        setStatus(data.cached ? '正在分析（已命中题目缓存，更快更省）…' : '正在分析…');
        if (data.quota) setQuota(data.quota);
      }
      return;
    }
    if (evt === 'reasoning') {
      var n = (els.answer.getAttribute('data-rlen') | 0) + String(data.text || '').length;
      els.answer.setAttribute('data-rlen', n);
      setStatus('模型推理中…（' + n + ' 字）');
      return;
    }
    if (evt === 'delta') {
      if (els.answer.className.indexOf('streaming') < 0) els.answer.className = 'ai-an-answer streaming';
      els.answer.textContent += data.text || '';
      return;
    }
    if (evt === 'done') {
      var text = els.answer.textContent || '';
      els.answer.className = 'ai-an-answer';
      els.answer.removeAttribute('data-rlen');
      els.answer.innerHTML = renderMd(text);
      setStatus('');
      hasAnswer = true;
      els.run.innerHTML = '<i class="bolt icon"></i>重新分析';

      var bits = [];
      if (data.model) bits.push('<span class="ai-an-mono">' + esc(data.model) + '</span>');
      if (data.effort) bits.push('<span>' + esc(data.effort) + ' 档</span>');
      if (data.tokens) bits.push('<span>' + data.tokens.in + ' in / ' + data.tokens.out + ' out</span>');
      if (data.cached) bits.push('<span>命中题目缓存</span>');
      // 不扣费也要显示实际成本：后端无论扣不扣额度都会记 cost
      if (data.unlimited) bits.push('<span>本次消耗 ' + esc(data.costText) + '（不扣费）</span>');
      else if (data.deducted) bits.push('<span>本次消耗 ' + esc(data.costText) + '，余额 ' + esc(data.balanceText) + '</span>');
      else bits.push('<span>本次消耗 ' + esc(data.costText) + '</span>');
      els.foot.innerHTML = bits.join('<i>·</i>');

      if (data.unlimited) {
        els.quota.innerHTML = '<span class="ai-an-pill teacher">' +
          (data.unlimitedBy === 'ai_debug' ? 'AI 调试 · 不扣费' : '老师 · 不扣费') + '</span>';
      } else {
        els.quota.innerHTML = '<span class="ai-an-pill' + (data.balance > 0 ? '' : ' zero') + '">余额 ' + esc(data.balanceText) + '</span>';
        if (data.balance <= 0) {
          els.run.disabled = true;
          showError('额度已用完，本次解析后余额为 0，请联系老师充值。');
        }
      }
      return;
    }
    if (evt === 'error') {
      setStatus('');
      showError(data.message || '解析失败，请稍后重试。');
      return;
    }
  }

  function run() {
    if (running) return;
    running = true;
    clearError();
    els.body.hidden = false;
    els.answer.className = 'ai-an-answer streaming';
    els.answer.textContent = '';
    els.answer.removeAttribute('data-rlen');
    els.foot.innerHTML = '';
    setStatus('正在连接…');
    els.run.disabled = true;
    els.run.innerHTML = '<i class="spinner loading icon"></i>解析中';

    var ctrl = window.AbortController ? new AbortController() : null;

    fetch('/api/ai/analysis/' + rid + '/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: '{}',
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (resp) {
      var ct = resp.headers.get('content-type') || '';
      if (!resp.ok || ct.indexOf('text/event-stream') < 0) {
        return resp.json().catch(function () { return { error: 'HTTP ' + resp.status }; })
          .then(function (d) {
            var e = new Error(d.error || ('HTTP ' + resp.status));
            e.code = d.code;
            throw e;
          });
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
      var msg = e && e.message ? e.message : '解析失败，请稍后重试。';
      if (e && e.code === 'no_quota') msg = 'AI 解析额度已用完。做对题目可以赚金币，或用金币继续解析。';
      if (e && e.code === 'low_quota') msg = e.message;
      showError(msg);
    }).then(function () {
      running = false;
      els.run.disabled = false;
      if (els.run.innerHTML.indexOf('spinner') >= 0) {
        els.run.innerHTML = '<i class="bolt icon"></i>' + (hasAnswer ? '重新分析' : '分析这份代码');
      }
      setStatus('');
    });
  }

  els.run.addEventListener('click', function () {
    if (hasAnswer && !window.confirm('重新解析会再次调用模型并按实际用量扣费，继续？')) return;
    run();
  });

  els.clear.addEventListener('click', function () {
    if (!window.confirm('清除这条提交的所有 AI 解析记录？学生下次会重新解析（仍会扣费）。')) return;
    fetch('/api/ai/analysis/' + rid + '/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: '{}'
    }).then(function (r) { return r.json(); }).then(function (d) {
      if (!d.ok) { showError(d.error || '清除失败'); return; }
      hasAnswer = false;
      els.body.hidden = true;
      els.answer.innerHTML = '';
      els.foot.innerHTML = '';
      els.run.innerHTML = '<i class="bolt icon"></i>分析这份代码';
    }).catch(function () { showError('清除失败'); });
  });

  /* -------- 生成提示词（老师/管理员）：对齐 33oi「复制给 AI 的完整内容」 -------- */

  var promptLoaded = false;
  var promptLoading = false;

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
      fetch('/api/ai/analysis/' + rid + '/prompt', { credentials: 'same-origin' })
        .then(function (r) {
          return r.json().catch(function () { return { ok: false, error: 'HTTP ' + r.status }; })
            .then(function (d) { d._status = r.status; return d; });
        })
        .then(function (d) {
          if (!d.ok) throw new Error(d.error || 'HTTP ' + d._status);
          els.promptText.textContent = d.prompt;
          promptLoaded = true;
          els.promptBlock.style.display = '';
          setPromptBtn('收起提示词', 'eye slash');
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
    // 已生成过：显示/隐藏切换
    var showing = els.promptBlock.style.display !== 'none';
    els.promptBlock.style.display = showing ? 'none' : '';
    setPromptBtn(showing ? '生成提示词' : '收起提示词', showing ? 'code' : 'eye slash');
  });

  loadMe();
  loadSaved();
})();
