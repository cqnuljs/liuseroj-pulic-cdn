/* =========================================================================
 * 选择题编辑页 · 专业编辑器  (2026-11-06)
 * 依赖：jQuery（站点全局）、/api/oj/exam-preview、/problem/:id/answer-sheet
 * 原则：纯文本 DSL 仍是唯一数据源，存量题目零迁移；这里只做编辑体验。
 * ========================================================================= */
(function () {
  'use strict';
  var $ = window.jQuery;
  var CFG = window.CE_CFG || {};
  if (!CFG.previewUrl) return;

  /* ---------------- 常量 ---------------- */
  var DEMO = [
    '一、单选题', '',
    '1. C++ 程序的入口函数是？（ ）',
    '   A. init()',
    '   B. main()',
    '   C. start()',
    '   D. begin()',
    '',
    '2. 表达式 $2^3+1$ 的值是？（ ）',
    '   ```cpp',
    '   cout << 2 * 2 * 2 + 1;',
    '   ```',
    '   A. 8',
    '   B. 9',
    '   C. 10',
    '',
    '3. （多选）以下哪些是**线性**数据结构？（ ）',
    '   - 栈',
    '   - 队列',
    '   - 二叉树',
    '   - 链表',
    '',
    '二、判断题', '',
    '4. 变量名可以以数字开头。（ ）',
    '',
    '三、填空题', '',
    '5. （填空）在 C++ 中，`sizeof(int)` 通常是 ____ 字节。'
  ].join('\n');

  var DEMO_Q = [
    '6. 以下代码输出 ==42== 吗？（ ）',
    '   ```cpp',
    '   cout << 6 * 7;',
    '   ```',
    '   A. 是',
    '   B. 否'
  ].join('\n');

  var TPL = {
    single: function (n) { return n + '. 在这里写题干？（ ）\nA. 选项一\nB. 选项二\nC. 选项三\nD. 选项四'; },
    multi:  function (n) { return n + '. （多选）在这里写题干？（ ）\n- 选项一\n- 选项二\n- 选项三\n- 选项四'; },
    judge:  function (n) { return n + '. 在这里写一句判断陈述。（ ）'; },
    fill:   function (n) { return n + '. （填空）在这里写题干，用 ____ 表示要填的空。（ ）'; },
    section: '一、单选题',
    code:    '```cpp\n// 在这里写代码\n```',
    image:   '![说明文字](图片地址 =300x200)',
    table:   '| 列一 | 列二 |\n| --- | --- |\n| 内容 | 内容 |'
  };

  var TYPE_TEXT = { single: '单选', multi: '多选', judge: '判断', fill: '填空' };
  var DRAFT_KEY = 'oj-choice-edit-' + (CFG.id || 'new');

  /* ---------------- DOM ---------------- */
  var $app, $ws, $ta, $hl, $gutter, $view, $outline, $stats, $status,
      $findInput, $findCount, $helpPop, $draftBar;
  var previewTimer = null, previewSeq = 0, draftTimer = null;
  var highlightOn = true, previewOn = true;
  var lastData = null;              // 最近一次预览返回
  var qTypes = [];                  // [{ no, type, line, section }]
  var asState = { filename: '1.out', items: [], status: 'na', customSpj: [], loaded: false, dirty: false };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function trim(s) { return String(s == null ? '' : s).trim(); }

  /* =====================================================================
   * 1. 源码着色 + 行号
   * ===================================================================== */
  function tokens(s) {
    return esc(s).replace(
      /(==[^=\n]+==|\*\*[^*\n]+\*\*|`[^`\n]+`|!\[[^\]\n]*\]\([^)\n]*\)|\$[^$\n]+\$)/g,
      function (m) {
        var cls = m.charAt(0) === '=' || m.charAt(0) === '*' ? 'b'
                : m.charAt(0) === '`' ? 'c'
                : m.charAt(0) === '!' ? 'img' : 'math';
        return '<i class="ce-k-' + cls + '">' + m + '</i>';
      });
  }

  function lineClassAndBody(raw, state) {
    var t = trim(raw);
    if (/^(`{3,}|~{3,})/.test(t)) {
      state.fence = !state.fence;
      return { cls: 'ce-l-fence', gut: '', body: tokens(raw) };
    }
    if (state.fence) return { cls: 'ce-l-code', gut: '', body: tokens(raw) };
    if (/^[一二三四五六七八九十百]+[、.．]\s*\S/.test(t) || /^第[一二三四五六七八九十\d]+[大题部分]\s*\S/.test(t)) {
      return { cls: 'ce-l-sec', gut: 'ce-g-sec', body: tokens(raw) };
    }
    var qm = raw.match(/^(\s*)(\d+\s*[.．、)）]|第\s*\d+\s*题[.．、)）]?)(\s*)([\s\S]*)$/);
    if (qm) {
      return {
        cls: '', gut: 'ce-g-q',
        body: esc(qm[1]) + '<i class="ce-k-num">' + esc(qm[2]) + '</i>' + esc(qm[3]) + tokens(qm[4])
      };
    }
    var om = raw.match(/^(\s*)([A-Za-z]\s*[.．、)）]|[-*+]\s+)(\s*)([\s\S]*)$/);
    if (om && !/^[-–—_=\s]{3,}$/.test(t)) {
      return {
        cls: '', gut: '',
        body: esc(om[1]) + '<i class="ce-k-opt">' + esc(om[2]) + '</i>' + esc(om[3]) + tokens(om[4])
      };
    }
    return { cls: '', gut: '', body: tokens(raw) };
  }

  function renderHighlight() {
    var src = $ta.val() || '';
    var lines = src.split('\n');
    var state = { fence: false };
    var html = [], gut = [];
    for (var i = 0; i < lines.length; i++) {
      var r = lineClassAndBody(lines[i], state);
      html.push('<span class="ce-hl-line ' + r.cls + '">' + (r.body || '') + '</span>');
      gut.push('<div class="' + r.gut + '">' + (i + 1) + '</div>');
    }
    // 纯文本模式下隐藏着色层，但行号仍然要跟着内容走。
    if (highlightOn) $hl.html(html.join(''));
    $gutter.html(gut.join(''));
    if (highlightOn) syncGutterHeights();
    syncScroll();
  }

  // 长行自动折行后，行号栏高度必须与实际折行高度一致，否则会整体错位。
  function syncGutterHeights() {
    var ls = $hl.children('.ce-hl-line');
    var gs = $gutter.children('div');
    var n = Math.min(ls.length, gs.length);
    for (var i = 0; i < n; i++) gs[i].style.height = ls[i].offsetHeight + 'px';
  }

  function syncScroll() {
    var t = $ta[0];
    $hl[0].scrollTop = t.scrollTop;
    $hl[0].scrollLeft = t.scrollLeft;
    $gutter[0].scrollTop = t.scrollTop;
  }

  function lineOffset(src, n) {
    var arr = src.split('\n'), off = 0;
    for (var i = 0; i < n && i < arr.length; i++) off += arr[i].length + 1;
    return off;
  }

  function activeLine() {
    var src = $ta.val() || '';
    var n = src.slice(0, $ta[0].selectionStart).split('\n').length - 1;
    $gutter.children('div').removeClass('ce-g-active');
    $gutter.children('div').eq(n).addClass('ce-g-active');
    var col = $ta[0].selectionStart - lineOffset(src, n) + 1;
    $('#ce-caret').text('行 ' + (n + 1) + '，列 ' + col);
  }

  function scrollToLine(n) {
    var el = $hl.children('.ce-hl-line')[n];
    if (!el) return;
    var target = highlightOn ? el.offsetTop : n * 22;
    $ta[0].scrollTop = Math.max(0, target - $ta[0].clientHeight / 3);
    syncScroll();
  }

  function gotoLine(n, flash) {
    if (n < 0) return;
    var src = $ta.val() || '';
    var off = lineOffset(src, n);
    $ta.focus();
    try { $ta[0].setSelectionRange(off, off); } catch (e) { /* ignore */ }
    scrollToLine(n);
    activeLine();
    if (flash) {
      var el = $hl.children('.ce-hl-line')[n];
      if (el) {
        $(el).addClass('ce-l-flash');
        setTimeout(function () { $(el).removeClass('ce-l-flash'); }, 900);
      }
    }
  }

  /* =====================================================================
   * 2. 预览（后端解析，与学生端同一套）
   * ===================================================================== */
  function typeOf(item, sec) {
    if (item.isFill || sec.type === 'fill') return 'fill';
    if (sec.type === 'judge') return 'judge';
    return item.isMultiple ? 'multi' : 'single';
  }

  function findSourceLine(item, qNo, srcLines) {
    var first = String(item.q || '').split('\n')[0] || '';
    var key = first.replace(/[*_`$=!\[\]()<>#]/g, '').replace(/\s+/g, '').slice(0, 14);
    if (key) {
      for (var i = 0; i < srcLines.length; i++) {
        if (srcLines[i].replace(/\s+/g, '').indexOf(key) >= 0) return i;
      }
    }
    var seen = 0;
    for (var j = 0; j < srcLines.length; j++) {
      if (/^\s*\d+\s*[.．、)）]/.test(srcLines[j])) {
        seen++;
        if (seen === qNo) return j;
      }
    }
    return -1;
  }

  function renderPreview(data) {
    lastData = data;
    qTypes = [];
    var srcLines = String($ta.val() || '').split('\n').map(function (l) { return l.trim(); });
    var qNo = 0;
    var $box = $('<div/>');

    (data.sections || []).forEach(function (sec) {
      if (sec.title) $box.append($('<div class="ce-section-title"/>').text(sec.title));
      (sec.items || []).forEach(function (item) {
        qNo++;
        var type = typeOf(item, sec);
        var line = findSourceLine(item, qNo, srcLines);
        qTypes.push({ no: qNo, type: type, line: line, section: sec.title || '' });

        var $q = $('<div class="ce-q"/>')
          .attr('data-qno', qNo).attr('data-line', line);
        var $head = $('<div class="ce-q-head"/>');
        $head.append($('<span class="ce-q-num"/>').text(qNo + '.'));
        $head.append($('<span class="ce-badge ' + (type === 'single' ? '' : type) + '"/>').text(TYPE_TEXT[type]));
        $head.append($('<span class="ce-q-body"/>').html(item.qHtml || ''));
        $q.append($head);

        var $area = $('<div class="ce-q-answer"/>');
        if (type === 'fill') {
          $area.append($('<input type="text" class="ce-fill-input" disabled/>').attr('placeholder', '学生在此输入答案'));
        } else {
          (item.options || []).forEach(function (opt, oi) {
            var $row = $('<label class="ce-opt-row"/>');
            $('<input/>', { type: type === 'multi' ? 'checkbox' : 'radio', disabled: true, name: 'ce_pv_' + qNo }).appendTo($row);
            if (type !== 'judge') $row.append($('<span class="ce-opt-letter"/>').text(String.fromCharCode(65 + oi) + '.'));
            $row.append($('<span class="ce-opt"/>').html((item.optionHtml && item.optionHtml[oi]) || ''));
            $area.append($row);
          });
        }
        $q.append($area);
        $box.append($q);
      });
    });

    // 用 append 而非 html：上面的「逐题体检」提醒已经先放进预览容器，不能被覆盖掉。
    $view.append($box);
    renderOutline();
    renderStats(data);
    syncAnswerHeader();
    ensureAnswerRows();
  }

  function renderStats(data) {
    var st = data.stats || {};
    var h = '<span class="ce-chip">共 ' + (st.total || 0) + ' 题</span>' +
      '<span class="ce-chip gray">单选 ' + (st.choice || 0) + '</span>' +
      '<span class="ce-chip gray">多选 ' + (st.multi || 0) + '</span>' +
      '<span class="ce-chip gray">判断 ' + (st.judge || 0) + '</span>' +
      '<span class="ce-chip gray">填空 ' + (st.fill || 0) + '</span>';
    if (data.warnings && data.warnings.length) h += '<span class="ce-chip warn">' + data.warnings.length + ' 处待检查</span>';
    $stats.html(h);
  }

  function renderOutline() {
    var h = qTypes.map(function (q) {
      return '<span class="ce-o-item ' + (q.type === 'single' ? '' : q.type) + '" data-qno="' + q.no + '" title="第 ' +
        q.no + ' 题 · ' + TYPE_TEXT[q.type] + '">' + q.no + '</span>';
    }).join('');
    $outline.html(h || '<span class="ce-note" style="margin:0">暂无题目</span>');
  }

  function requestPreview() {
    var src = $ta.val() || '';
    var my = ++previewSeq;
    if (previewTimer) clearTimeout(previewTimer);
    previewTimer = setTimeout(function () {
      if (!previewOn) return;
      $('#ce-sync').text('解析中…');
      $.ajax({ url: CFG.previewUrl, method: 'POST', data: { s: src }, dataType: 'json' })
        .done(function (d) {
          if (my !== previewSeq) return;
          $('#ce-sync').text('已同步');
          $view.empty();
          if (!d || !d.success) {
            $view.append($('<div class="ce-warn-box error"/>').text((d && d.message) || '预览失败，请稍后重试'));
            renderStats({ stats: {}, warnings: [] });
            return;
          }
          if (d.warnings && d.warnings.length) {
            $view.append($('<div class="ce-warn-box"/>').html(
              '<b>逐题体检 · ' + d.warnings.length + ' 处提醒</b><br>' + d.warnings.map(esc).join('<br>')));
          }
          var st = d.stats || {};
          if (!st.total) {
            $view.append('<div class="ce-empty">还没有识别到题目<br>按上方「格式帮助」里的示例录入，这里会实时显示学生看到的卷面</div>');
          }
          renderPreview(d);
          $view.prepend('<div class="ce-note">题号按全卷顺序（与答题卡、答案卷一致）；学生卷面在每个分组内重新从 1 编号。点击题目可跳回左侧源码对应行。</div>');
        })
        .fail(function (xhr) {
          if (my !== previewSeq) return;
          $('#ce-sync').text('同步失败');
          $view.html('<div class="ce-warn-box error">预览请求失败（HTTP ' + (xhr && xhr.status) + '）</div>');
        });
    }, 320);
  }

  /* =====================================================================
   * 3. 草稿
   * ===================================================================== */
  function collectAnswers() {
    var out = [];
    // 只收集真正的答案行：空状态占位 <tr> 没有 data-no，混进来会产生 NaN 题号。
    $('#ce-as-rows tr[data-no]').each(function () {
      var no = parseInt($(this).attr('data-no'), 10);
      if (!isFinite(no)) return;
      out.push({
        no: no,
        answer: $(this).find('.ce-ans-input').val(),
        score: $(this).find('.ce-score-input').val()
      });
    });
    return out;
  }

  function saveDraft() {
    if (draftTimer) clearTimeout(draftTimer);
    draftTimer = setTimeout(function () {
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify({
          ts: Date.now(),
          title: $('input[name=title]').val(),
          description: $ta.val(),
          answers: collectAnswers()
        }));
        $('#ce-draft-state').text('草稿已存本地 ' + new Date().toLocaleTimeString('zh-CN', { hour12: false }));
      } catch (e) { /* 隐私模式下忽略 */ }
    }, 700);
  }

  function applyDraft(d) {
    if (typeof d.description === 'string') $ta.val(d.description);
    if (typeof d.title === 'string') $('input[name=title]').val(d.title);
    if (d.answers && d.answers.length) {
      asState.items = d.answers.map(function (x) {
        return { no: x.no, answer: x.answer, score: x.score === '' || x.score == null ? null : parseFloat(x.score), explicit: x.score !== '' && x.score != null };
      });
      renderAnswerRows(true);
    }
    renderHighlight();
    requestPreview();
    $draftBar.removeClass('show');
  }

  function checkDraft() {
    var raw;
    try { raw = localStorage.getItem(DRAFT_KEY); } catch (e) { return; }
    if (!raw) return;
    var d;
    try { d = JSON.parse(raw); } catch (e) { return; }
    if (!d || typeof d.description !== 'string' || d.description === ($ta.val() || '')) return;
    $('#ce-draft-time').text(new Date(d.ts || Date.now()).toLocaleString('zh-CN', { hour12: false }));
    $draftBar.addClass('show').data('draft', d);
  }

  function dropDraft() {
    try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* ignore */ }
    $draftBar.removeClass('show').removeData('draft');
  }

  /* =====================================================================
   * 4. 答案卷面板
   * ===================================================================== */
  function answerByNo(no) {
    for (var i = 0; i < asState.items.length; i++) if (asState.items[i].no === no) return asState.items[i];
    return null;
  }

  function syncAnswerHeader() {
    var n = qTypes.length;
    var per = n ? (100 / n) : 0;
    $('#ce-as-qcount').text(n);
    $('#ce-as-per').text(n ? per.toFixed(2).replace(/\.00$/, '') : '—');
    var rows = $('#ce-as-rows tr[data-no]').length;
    $('#ce-as-mismatch').toggle(n > 0 && rows > 0 && rows !== n);
  }

  // 预览异步返回时，答案表行数要跟上卷面题目数，且保留老师已填的内容。
  function ensureAnswerRows() {
    if (!asState.loaded || !qTypes.length) return;
    var rows = $('#ce-as-rows tr[data-no]').length;
    if (rows !== qTypes.length) renderAnswerRows(true);
  }

  function statusPill() {
    var s = asState.status, cls = 'gray', txt = '尚未生成判题配置';
    if (asState.customSpj && asState.customSpj.length) {
      cls = 'orange'; txt = '自定义 Special Judge 已接管';
    } else if (s === 'auto' || asState.autoChecker) {
      cls = 'green'; txt = '默认判题已启用';
    } else if (s === 'ready') {
      cls = 'orange'; txt = '答案卷就绪，待生成配置';
    }
    $('#ce-as-status').attr('class', 'ce-pill ' + cls).text(txt);
  }

  function renderAnswerRows(keepValues) {
    var rows = [];
    if (keepValues) asState.items = collectAnswers().map(function (x) {
      return { no: x.no, answer: x.answer, score: x.score === '' || x.score == null ? null : parseFloat(x.score), explicit: x.score !== '' && x.score != null };
    });
    var map = {}, maxNo = 0;
    asState.items.forEach(function (it) {
      if (!isFinite(it.no)) return;
      map[it.no] = it;
      if (it.no > maxNo) maxNo = it.no;
    });
    var count = Math.max(qTypes.length, maxNo);
    var per = count ? 100 / count : 0;
    for (var no = 1; no <= count; no++) {
      var q = null;
      for (var i = 0; i < qTypes.length; i++) if (qTypes[i].no === no) { q = qTypes[i]; break; }
      var type = q ? q.type : 'single';
      var it = map[no] || { answer: '', score: null };
      var quick = type === 'judge'
        ? '<span class="ce-as-quick"><button type="button" data-val="T">T 正确</button><button type="button" data-val="F">F 错误</button></span>'
        : type === 'multi' ? '<span class="ce-hint">多个连写，如 ABC</span>'
        : type === 'fill' ? '<span class="ce-hint">忽略大小写</span>' : '';
      rows.push(
        '<tr data-no="' + no + '">' +
        '<td class="ce-no">' + no + '</td>' +
        '<td class="ce-type">' + TYPE_TEXT[type] + (q ? '' : ' <span class="ce-hint">(无题)</span>') + '</td>' +
        '<td><input type="text" class="ce-ans-input" value="' + esc(it.answer) + '" placeholder="必填">' + quick + '</td>' +
        '<td class="ce-score"><input type="text" class="ce-score-input" value="' +
          (it.score === null || it.score === undefined || isNaN(it.score) ? '' : it.score) +
          '" placeholder="=' + (per ? per.toFixed(2).replace(/\.00$/, '') : '') + '"></td>' +
        '<td><button type="button" class="ce-btn mini danger ce-as-del" title="删除本行">✕</button></td>' +
        '</tr>');
    }
    $('#ce-as-rows').html(rows.join('') || '<tr><td colspan="5" class="ce-empty" style="padding:24px">暂无题目，先在上方录入卷面</td></tr>');
    syncAnswerHeader();
    updateRaw();
    statusPill();
  }

  function updateRaw() {
    var lines = [], blank = 0;
    $('#ce-as-rows tr[data-no]').each(function () {
      var no = parseInt($(this).attr('data-no'), 10);
      var a = trim($(this).find('.ce-ans-input').val()).replace(/\s+/g, ' ');
      var s = trim($(this).find('.ce-score-input').val());
      if (!a) { blank++; return; }
      if (s && !/^\d+(?:\.\d+)?$/.test(s)) { s = ''; }
      lines.push(no + ' ' + a + (s ? ' ' + s : ''));
    });
    var text = lines.join('\n');
    $('#ce-as-raw-text').text(text || '（尚未填写答案）');
    $('#ce-as-blank').text(blank ? '还有 ' + blank + ' 题未填答案（这些行不会写入答案卷）' : '');
    var total = 0;
    $('#ce-as-rows tr[data-no]').each(function () {
      var a = trim($(this).find('.ce-ans-input').val());
      var s = trim($(this).find('.ce-score-input').val());
      if (!a) return;
      if (s && /^\d+(?:\.\d+)?$/.test(s)) total += parseFloat(s);
      else total += lines.length ? 100 / lines.length : 0;
    });
    $('#ce-as-total').text(lines.length ? total.toFixed(2).replace(/\.00$/, '') : '0');
    return text;
  }

  function loadAnswers() {
    $.ajax({ url: CFG.answerSheetUrl, method: 'GET', dataType: 'json' })
      .done(function (d) {
        if (!d || !d.success) {
          $('#ce-as-msg').addClass('err').text((d && d.message) || '答案卷读取失败');
          renderAnswerRows(false);
          return;
        }
        asState.filename = d.filename || '1.out';
        asState.status = d.status;
        asState.autoChecker = d.autoChecker;
        asState.customSpj = d.customSpj || [];
        asState.loaded = true;
        asState.items = (d.parsed && d.parsed.items) ? d.parsed.items.map(function (it) {
          return { no: it.no, answer: it.answer, score: it.score, explicit: it.explicit };
        }) : [];
        $('#ce-as-file, #ce-as-raw-file').text(asState.filename);
        renderAnswerRows(false);
        if (asState.customSpj.length) {
          $('#ce-as-msg').text('检测到自定义 SPJ：' + asState.customSpj.join('、') + '，答案卷内容由它自行解释。');
        }
      })
      .fail(function () {
        $('#ce-as-msg').addClass('err').text('答案卷接口不可用');
        asState.loaded = true;
        renderAnswerRows(false);
        ensureAnswerRows();
      });
  }

  function saveAnswers() {
    var text = updateRaw();
    if (!text) { setAsMsg('请至少填写一道题的答案', 'err'); return; }
    var $btn = $('#ce-as-save').prop('disabled', true).text('保存中…');
    $.ajax({
      url: CFG.answerSheetUrl, method: 'POST', dataType: 'json',
      data: { filename: asState.filename, content: text + '\n' }
    }).done(function (d) {
      if (!d || !d.success) { setAsMsg((d && d.message) || '保存失败', 'err'); return; }
      asState.filename = d.filename || asState.filename;
      asState.status = d.status;
      asState.autoChecker = d.autoChecker;
      asState.customSpj = d.customSpj || [];
      $('#ce-as-file, #ce-as-raw-file').text(asState.filename);
      statusPill();
      var extra = d.customSpj && d.customSpj.length ? '（自定义 SPJ 已接管，答案卷由它解释）' : '';
      setAsMsg('已写入 ' + asState.filename + '，' + (d.count || 0) + ' 题 · ' + (d.message || '判题配置已更新') + extra, 'ok');
      asState.dirty = false;
    }).fail(function (xhr) {
      setAsMsg('保存失败（HTTP ' + (xhr && xhr.status) + '）', 'err');
    }).always(function () {
      $btn.prop('disabled', false).text('保存答案卷并生成判题配置');
    });
  }

  function setAsMsg(msg, cls) {
    $('#ce-as-msg').attr('class', 'ce-as-msg ' + (cls || '')).text(msg);
  }

  /* =====================================================================
   * 5. 编辑操作
   * ===================================================================== */
  function nextQuestionNo() {
    var src = $ta.val() || '', max = 0, m;
    var re = /^\s*(\d+)\s*[.．、)）]/gm;
    while ((m = re.exec(src)) !== null) max = Math.max(max, parseInt(m[1], 10));
    return max + 1;
  }

  function insertText(txt) {
    var v = $ta.val() || '', el = $ta[0];
    var s = el.selectionStart, e = el.selectionEnd;
    var before = v.slice(0, s), after = v.slice(e);
    var pre = before ? (/\n$/.test(before) ? '\n' : '\n\n') : '';
    var post = after ? (/^\n/.test(after) ? '' : '\n\n') : '\n';
    var ins = pre + txt + post;
    $ta.val(before + ins + after);
    var caret = (before + ins).length;
    el.setSelectionRange(caret, caret);
    changed();
  }

  function changed() {
    renderHighlight();
    activeLine();
    requestPreview();
    saveDraft();
  }

  function doFind(dir) {
    var q = trim($findInput.val());
    if (!q) { $findCount.text(''); return; }
    var src = $ta.val() || '', low = src.toLowerCase(), needle = q.toLowerCase();
    var total = 0, p = 0;
    while ((p = low.indexOf(needle, p)) >= 0) { total++; p += needle.length; }
    $findCount.text(total ? total + ' 处' : '0');
    if (!total) return;
    var pos = $ta[0].selectionStart;
    var idx = dir > 0 ? low.indexOf(needle, pos + 1) : low.lastIndexOf(needle, pos - 1);
    if (idx < 0) idx = dir > 0 ? low.indexOf(needle) : low.lastIndexOf(needle);
    $ta.focus();
    $ta[0].setSelectionRange(idx, idx + q.length);
    var line = src.slice(0, idx).split('\n').length - 1;
    scrollToLine(line);
    activeLine();
    syncScroll();
  }

  /* =====================================================================
   * 6. 初始化
   * ===================================================================== */
  $(function () {
    $app = $('#ce-app'); $ws = $('#ce-workspace');
    $ta = $('#description'); $hl = $('#ce-highlight'); $gutter = $('#ce-gutter');
    $view = $('#render-view'); $outline = $('#ce-outline'); $stats = $('#ce-stats');
    $findInput = $('#ce-find-input'); $findCount = $('#ce-find-count');
    $helpPop = $('#ce-help-pop'); $draftBar = $('#ce-draft-bar');

    /* --- 编辑器 --- */
    $ta.on('input', changed);
    $ta.on('scroll', syncScroll);
    $ta.on('click keyup select', activeLine);
    $ta.on('keydown', function (e) {
      if (e.key === 'Tab') {
        e.preventDefault();
        var el = $ta[0], s = el.selectionStart;
        $ta.val($ta.val().slice(0, s) + '  ' + $ta.val().slice(el.selectionEnd));
        el.setSelectionRange(s + 2, s + 2);
        changed();
      }
    });
    $(window).on('resize', function () { if (highlightOn) syncGutterHeights(); });

    /* --- 工具栏 --- */
    $('[data-tpl]').on('click', function () {
      var k = $(this).attr('data-tpl');
      var t = TPL[k];
      insertText(typeof t === 'function' ? t(nextQuestionNo()) : t);
      $helpPop.removeClass('open');
    });
    $('#ce-toggle-preview').on('click', function () {
      previewOn = !previewOn;
      $ws.toggleClass('ce-no-preview', !previewOn);
      $(this).toggleClass('on', previewOn).text(previewOn ? '实时预览' : '预览已关');
      if (previewOn) requestPreview();
    });
    $('#ce-toggle-highlight').on('click', function () {
      highlightOn = !highlightOn;
      $('#ce-editor').toggleClass('ce-plain', !highlightOn);
      $(this).toggleClass('on', !highlightOn);
      renderHighlight();
    });
    $('#ce-toggle-fullscreen').on('click', function () {
      $app.toggleClass('ce-fullscreen');
      $('body').css('overflow', $app.hasClass('ce-fullscreen') ? 'hidden' : '');
      $(this).toggleClass('on', $app.hasClass('ce-fullscreen'));
      setTimeout(syncGutterHeights, 60);
    });
    $('#ce-help-btn').on('click', function (e) {
      e.stopPropagation(); $helpPop.toggleClass('open');
    });
    $(document).on('click', function (e) {
      if (!$helpPop.is(e.target) && !$helpPop.has(e.target).length && !$(e.target).closest('#ce-help-btn').length) {
        $helpPop.removeClass('open');
      }
    });
    $('#ce-load-demo').on('click', function () {
      if (trim($ta.val()) && !confirm('将替换当前录入内容，确定吗？')) return;
      $ta.val(DEMO); changed(); $helpPop.removeClass('open');
    });
    $('#ce-append-demo').on('click', function () {
      insertText(DEMO_Q); $helpPop.removeClass('open');
    });
    $findInput.on('input', function () { doFind(1); });
    $findInput.on('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); doFind(e.shiftKey ? -1 : 1); }
    });
    $('#ce-find-next').on('click', function () { doFind(1); });
    $('#ce-find-prev').on('click', function () { doFind(-1); });

    /* --- 预览交互 --- */
    $outline.on('click', '.ce-o-item', function () {
      var no = parseInt($(this).attr('data-qno'), 10);
      var $q = $view.find('.ce-q[data-qno="' + no + '"]');
      if ($q.length) {
        $view[0].scrollTop = $q[0].offsetTop - 20;
        $view.find('.ce-q').removeClass('active'); $q.addClass('active');
        $outline.find('.ce-o-item').removeClass('active'); $(this).addClass('active');
      }
      var q = qTypes[no - 1];
      if (q && q.line >= 0) gotoLine(q.line, true);
    });
    $view.on('click', '.ce-q', function () {
      var no = parseInt($(this).attr('data-qno'), 10);
      var line = parseInt($(this).attr('data-line'), 10);
      $view.find('.ce-q').removeClass('active'); $(this).addClass('active');
      $outline.find('.ce-o-item').removeClass('active')
        .filter('[data-qno="' + no + '"]').addClass('active');
      if (line >= 0) gotoLine(line, true);
    });

    /* --- 草稿 --- */
    $('#ce-draft-restore').on('click', function () {
      var d = $draftBar.data('draft'); if (d) applyDraft(d);
    });
    $('#ce-draft-discard').on('click', dropDraft);

    /* --- 答案卷 --- */
    $('#ce-as-collapse').on('click', function () {
      $('#ce-answers').toggleClass('collapsed');
      $(this).text($('#ce-answers').hasClass('collapsed') ? '展开' : '收起');
    });
    $('#ce-as-rebuild').on('click', function () {
      if (!qTypes.length) { setAsMsg('请先录入题目', 'err'); return; }
      renderAnswerRows(true);
      setAsMsg('已按当前 ' + qTypes.length + ' 题重建答案表，原有答案按题号保留', '');
    });
    $('#ce-as-clear').on('click', function () {
      $('#ce-as-rows .ce-ans-input, #ce-as-rows .ce-score-input').val('');
      updateRaw(); setAsMsg('已清空答案，保存前请重新填写', '');
    });
    $('#ce-as-reload').on('click', function () {
      loadAnswers(); setAsMsg('已重新载入服务器上的 ' + asState.filename, '');
    });
    $('#ce-as-rows').on('input', '.ce-ans-input, .ce-score-input', function () {
      asState.dirty = true; updateRaw(); saveDraft();
    });
    $('#ce-as-rows').on('click', '.ce-as-quick button', function () {
      $(this).closest('tr').find('.ce-ans-input').val($(this).attr('data-val'));
      asState.dirty = true; updateRaw(); saveDraft();
    });
    $('#ce-as-rows').on('click', '.ce-as-del', function () {
      $(this).closest('tr').remove();
      // 重新编号，保证题号连续（答案卷题号 = 学生提交第 N 行）
      $('#ce-as-rows tr[data-no]').each(function (i) { $(this).attr('data-no', i + 1).find('.ce-no').text(i + 1); });
      updateRaw(); saveDraft();
    });
    $('#ce-as-save').on('click', saveAnswers);

    /* --- 快捷键 --- */
    $(document).on('keydown', function (e) {
      var mod = e.ctrlKey || e.metaKey;
      if (mod && String(e.key).toLowerCase() === 's') {
        e.preventDefault(); $('#ce-form').trigger('submit');
      } else if (mod && String(e.key).toLowerCase() === 'f' &&
                 (document.activeElement === $ta[0] || document.activeElement === $findInput[0])) {
        e.preventDefault(); $findInput.focus().select();
      } else if (e.key === 'Escape') {
        $helpPop.removeClass('open');
        if ($app.hasClass('ce-fullscreen')) $('#ce-toggle-fullscreen').trigger('click');
      }
    });
    $('#ce-form').on('submit', function () { dropDraft(); });

    /* --- 启动 --- */
    renderHighlight();
    activeLine();
    requestPreview();
    loadAnswers();
    setTimeout(checkDraft, 600);
  });
})();
