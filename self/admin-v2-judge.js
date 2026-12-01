/*
 * 后台 v2 · 评测服务页
 *  - 告警配置的保存 / 立即检查 / 测试推送 / 推送当前状态
 *  - 最近评测的单条重测
 * 所有请求都走 /admin/*，服务端已做 is_admin 校验与审计。
 */
(function () {
  'use strict';

  var form = document.getElementById('av2JudgeMonitor');
  var msg = document.getElementById('av2JudgeMsg');

  function esc(text) {
    return String(text == null ? '' : text)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // .av2-hint 是 flex 容器，直接塞多个文本节点会竖排，统一包一层 span。
  function say(text, ok) {
    if (!msg) return;
    msg.className = 'av2-hint' + (ok === true ? ' is-ok' : (ok === false ? ' is-danger' : ''));
    msg.innerHTML = '<span>' + esc(text) + '</span>';
  }

  function post(url, data) {
    var body = new URLSearchParams();
    Object.keys(data || {}).forEach(function (k) { body.append(k, data[k]); });
    return fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: body.toString()
    }).then(function (res) {
      return res.json().catch(function () { throw new Error('服务返回异常（HTTP ' + res.status + '）'); });
    }).then(function (data) {
      if (!data.ok) throw new Error(data.message || '操作失败');
      return data;
    });
  }

  if (form && msg) {
    var monitorUrl = form.getAttribute('data-monitor-url');
    var enabled = document.getElementById('av2JudgeEnabled');
    var webhook = document.getElementById('av2JudgeWebhook');

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var submit = form.querySelector('button[type="submit"]');
      var label = submit.textContent;
      submit.disabled = true;
      submit.textContent = '保存中…';
      say('正在保存配置…', null);
      post(monitorUrl, {
        action: 'save',
        enabled: enabled && enabled.checked ? '1' : '0',
        webhook: webhook ? webhook.value.trim() : ''
      }).then(function (data) {
        say(data.message || '配置已保存。', true);
      }).catch(function (err) {
        say(err.message || '保存失败', false);
      }).then(function () {
        submit.disabled = false;
        submit.textContent = label;
      });
    });

    Array.prototype.forEach.call(form.querySelectorAll('[data-judge-action]'), function (btn) {
      btn.addEventListener('click', function () {
        var action = btn.getAttribute('data-judge-action');
        var label = btn.textContent;
        btn.disabled = true;
        btn.textContent = '处理中…';
        say('正在执行「' + label + '」…', null);
        post(monitorUrl, { action: action }).then(function (data) {
          say(data.message || '完成。', true);
        }).catch(function (err) {
          say(err.message || '操作失败', false);
        }).then(function () {
          btn.disabled = false;
          btn.textContent = label;
        });
      });
    });
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-rejudge-url]'), function (btn) {
    btn.addEventListener('click', function () {
      if (!window.confirm('重测会清空这条提交的原有结果并重新入队，确定继续？')) return;
      var url = btn.getAttribute('data-rejudge-url');
      btn.disabled = true;
      btn.textContent = '入队中…';
      post(url, {}).then(function () {
        btn.textContent = '已入队';
        var row = btn.closest('tr');
        var tag = row && row.querySelector('.av2-tag');
        if (tag) {
          tag.className = 'av2-tag av2-tag-grey';
          tag.textContent = '排队中';
        }
      }).catch(function (err) {
        btn.disabled = false;
        btn.textContent = '重测';
        window.alert(err.message || '重测失败');
      });
    });
  });
})();
