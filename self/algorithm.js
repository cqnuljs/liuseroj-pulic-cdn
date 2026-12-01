/**
 * 算法掌握【评定页】交互（照 33OI frontend/algorithm-mastery.page.ts 迁移）
 * ---------------------------------------------------------------------------
 * 每行一组四档单选框，改完后一次提交整份面板。脚本负责四件事：
 *   1. 实时预览统计（总分 / 级别 / 难度 / 板块 / 子板块）
 *   2. 按评价 + 关键词筛选
 *   3. 未保存改动计数，没有改动时禁用提交按钮
 *   4. 提交前确认与离开提醒
 * 展示页没有编辑器外壳，脚本自然空转。
 */
(function () {
  'use strict';

  function editorOf(el) {
    return el && el.closest ? el.closest('.oi33-alg-editor') : null;
  }

  function maxLevelOf(editor) {
    var value = Number(editor.getAttribute('data-alg-max-level'));
    return isFinite(value) && value > 0 ? value : 3;
  }

  function setText(root, selector, value) {
    var el = root.querySelector(selector);
    if (el) el.textContent = value;
  }

  function scoreOf(sum, total, maxLevel) {
    return total && maxLevel ? Math.round((sum * 100) / (maxLevel * total)) : 0;
  }

  function bucketOf(map, key) {
    var bucket = map.get(key);
    if (!bucket) {
      bucket = { total: 0, sum: 0, counts: [0, 0, 0, 0] };
      map.set(key, bucket);
    }
    return bucket;
  }

  function addTo(bucket, level) {
    bucket.total++;
    bucket.sum += level;
    bucket.counts[level] = (bucket.counts[level] || 0) + 1;
  }

  function rowLevel(row) {
    var checked = row.querySelector('input.oi33-alg-radio:checked');
    return checked ? Number(checked.value) : 0;
  }

  function rowsOf(editor) {
    return Array.prototype.slice.call(editor.querySelectorAll('.oi33-alg-item'));
  }

  function closestData(row, selector, key) {
    var node = row.closest(selector);
    return node ? (node.getAttribute(key) || '') : '';
  }

  function recompute(editor) {
    var maxLevel = maxLevelOf(editor);
    var rows = rowsOf(editor);
    var counts = [0, 0, 0, 0];
    var byGroup = new Map();
    var bySection = new Map();
    var bySubsection = new Map();
    var byDifficulty = new Map();
    var sum = 0;

    rows.forEach(function (row) {
      var level = rowLevel(row);
      counts[level] = (counts[level] || 0) + 1;
      sum += level;
      addTo(bucketOf(byGroup, closestData(row, '[data-alg-group]', 'data-alg-group')), level);
      addTo(bucketOf(bySection, closestData(row, '[data-alg-section]', 'data-alg-section')), level);
      addTo(bucketOf(bySubsection, closestData(row, '[data-alg-subsection]', 'data-alg-subsection')), level);
      addTo(bucketOf(byDifficulty, row.getAttribute('data-alg-difficulty') || '0'), level);
    });

    var total = rows.length;
    var score = scoreOf(sum, total, maxLevel);
    setText(editor, '[data-alg-stat="score"]', String(score));
    setText(editor, '[data-alg-stat="total"]', String(total));
    for (var level = 0; level < counts.length; level++) {
      setText(editor, '[data-alg-stat="count-' + level + '"]', String(counts[level] || 0));
    }
    var bar = editor.querySelector('[data-alg-stat-bar]');
    if (bar) bar.style.width = score + '%';

    function paintMini(el, bucket, barSelector, textSelector) {
      if (!bucket || !bucket.total) return;
      var value = scoreOf(bucket.sum, bucket.total, maxLevel);
      var miniBar = el.querySelector(barSelector);
      if (miniBar) miniBar.style.width = value + '%';
      var miniText = el.querySelector(textSelector);
      if (miniText) miniText.textContent = value + '%';
    }
    Array.prototype.forEach.call(editor.querySelectorAll('.oi33-alg-mini[data-alg-level]'), function (mini) {
      paintMini(mini, byGroup.get(mini.getAttribute('data-alg-level') || ''),
        '[data-alg-level-bar]', '[data-alg-level-score]');
    });
    Array.prototype.forEach.call(editor.querySelectorAll('.oi33-alg-mini[data-alg-difficulty]'), function (mini) {
      paintMini(mini, byDifficulty.get(mini.getAttribute('data-alg-difficulty') || ''),
        '[data-alg-difficulty-bar]', '[data-alg-difficulty-score]');
    });

    function paintStats(node, bucket) {
      if (!bucket || !bucket.total || !node) return;
      node.textContent = (bucket.counts[3] || 0) + '/' + bucket.total + ' · ' +
        scoreOf(bucket.sum, bucket.total, maxLevel) + '%';
    }
    Array.prototype.forEach.call(editor.querySelectorAll('details[data-alg-group]'), function (node) {
      paintStats(node.querySelector('[data-alg-group-stats]'),
        byGroup.get(node.getAttribute('data-alg-group') || ''));
    });
    Array.prototype.forEach.call(editor.querySelectorAll('details[data-alg-section]'), function (node) {
      paintStats(node.querySelector('[data-alg-section-stats]'),
        bySection.get(node.getAttribute('data-alg-section') || ''));
    });
    Array.prototype.forEach.call(editor.querySelectorAll('details[data-alg-subsection]'), function (node) {
      paintStats(node.querySelector('[data-alg-subsection-stats]'),
        bySubsection.get(node.getAttribute('data-alg-subsection') || ''));
    });
  }

  function dirtyRows(editor) {
    return rowsOf(editor).filter(function (row) {
      return rowLevel(row) !== Number(row.getAttribute('data-alg-orig'));
    });
  }

  function refreshDirty(editor) {
    var dirty = dirtyRows(editor);
    rowsOf(editor).forEach(function (row) {
      var changed = rowLevel(row) !== Number(row.getAttribute('data-alg-orig'));
      row.classList.toggle('oi33-alg-item--dirty', changed);
    });
    var label = editor.querySelector('[data-alg-dirty]');
    if (label) {
      label.hidden = dirty.length === 0;
      label.textContent = dirty.length + ' 处未保存改动';
    }
    var submit = editor.querySelector('[data-alg-submit]');
    if (submit) submit.disabled = dirty.length === 0;
    editor.setAttribute('data-alg-dirty', dirty.length ? '1' : '0');
  }

  function applyFilter(editor) {
    var search = editor.querySelector('input.oi33-alg-search');
    var needle = (search && search.value ? search.value : '').trim().toLowerCase();
    var rating = editor.getAttribute('data-alg-rating') || 'all';
    function isVisible(el) { return el.style.display !== 'none'; }

    rowsOf(editor).forEach(function (row) {
      var textOk = !needle || (row.getAttribute('data-alg-text') || '').toLowerCase().indexOf(needle) >= 0;
      var ratingOk = rating === 'all' || String(rowLevel(row)) === rating;
      row.style.display = textOk && ratingOk ? '' : 'none';
    });
    Array.prototype.forEach.call(editor.querySelectorAll('details[data-alg-subsection]'), function (node) {
      var any = Array.prototype.slice.call(node.querySelectorAll('.oi33-alg-item')).some(isVisible);
      node.style.display = any ? '' : 'none';
    });
    Array.prototype.forEach.call(editor.querySelectorAll('details[data-alg-section]'), function (node) {
      var any = Array.prototype.slice.call(node.querySelectorAll('.oi33-alg-item')).some(isVisible);
      node.style.display = any ? '' : 'none';
    });
    Array.prototype.forEach.call(editor.querySelectorAll('details[data-alg-group]'), function (node) {
      var any = Array.prototype.slice.call(node.querySelectorAll('.oi33-alg-item')).some(isVisible);
      node.style.display = any ? '' : 'none';
      if (needle && any) node.open = true;
    });
  }

  function refreshPanel(editor) {
    recompute(editor);
    refreshDirty(editor);
    applyFilter(editor);
  }

  function syncFilterButtons(editor) {
    var rating = editor.getAttribute('data-alg-rating') || 'all';
    Array.prototype.forEach.call(editor.querySelectorAll('.oi33-alg-filter'), function (button) {
      button.classList.toggle('oi33-alg-filter--on',
        (button.getAttribute('data-alg-filter') || 'all') === rating);
    });
  }

  function toggleAll(editor, open) {
    if (!editor) return;
    Array.prototype.forEach.call(editor.querySelectorAll('.oi33-alg-tree details'), function (node) {
      node.open = open;
    });
  }

  function init() {
    if (document._algorithmBound) return;
    document._algorithmBound = true;

    // 首屏：服务端渲染的统计已经正确，但没有改动时提交按钮应为禁用
    Array.prototype.forEach.call(document.querySelectorAll('.oi33-alg-editor'), function (editor) {
      if (editor.getAttribute('data-alg-can-edit') !== '1') return;
      syncFilterButtons(editor);
      refreshPanel(editor);
    });

    document.addEventListener('change', function (ev) {
      var radio = ev.target && ev.target.closest ? ev.target.closest('input.oi33-alg-radio') : null;
      if (!radio) return;
      var editor = editorOf(radio);
      if (editor && editor.getAttribute('data-alg-can-edit') === '1') refreshPanel(editor);
    });

    document.addEventListener('click', function (ev) {
      var target = ev.target;
      if (!target || !target.closest) return;
      var filter = target.closest('.oi33-alg-filter');
      if (filter) {
        ev.preventDefault();
        var editor = editorOf(filter);
        if (editor) {
          editor.setAttribute('data-alg-rating', filter.getAttribute('data-alg-filter') || 'all');
          syncFilterButtons(editor);
          applyFilter(editor);
        }
        return;
      }
      if (target.closest('.oi33-alg-expand')) {
        ev.preventDefault();
        toggleAll(editorOf(target), true);
        return;
      }
      if (target.closest('.oi33-alg-collapse')) {
        ev.preventDefault();
        toggleAll(editorOf(target), false);
      }
    });

    document.addEventListener('input', function (ev) {
      var search = ev.target && ev.target.closest ? ev.target.closest('input.oi33-alg-search') : null;
      if (!search) return;
      var editor = editorOf(search);
      if (editor) applyFilter(editor);
    });

    document.addEventListener('submit', function (ev) {
      var form = ev.target;
      if (!form || form.id !== 'alg-form') return;
      var editor = editorOf(form) || document.querySelector('.oi33-alg-editor');
      if (!editor) return;
      if (dirtyRows(editor).length === 0) {
        ev.preventDefault();
        return;
      }
      // 学生本月只有一次自评机会，提交前先确认
      if (editor.getAttribute('data-alg-quota') === '1'
        && !window.confirm('提交后本月将不能再修改自评，确定提交吗？')) {
        ev.preventDefault();
        return;
      }
      rowsOf(editor).forEach(function (row) { row.classList.remove('oi33-alg-item--dirty'); });
      editor.setAttribute('data-alg-dirty', '0');
    });

    window.addEventListener('beforeunload', function (ev) {
      var dirty = Array.prototype.slice.call(document.querySelectorAll('.oi33-alg-editor'))
        .some(function (editor) { return editor.getAttribute('data-alg-dirty') === '1'; });
      if (!dirty) return;
      ev.preventDefault();
      ev.returnValue = '';
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
