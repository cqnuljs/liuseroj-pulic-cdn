/* 站点连接状态提醒（顶部浮动 + Semantic UI message 风格）
 *
 * 行为约定（对齐 NWPUOJ 的做法，但更克制）：
 *   1) 在线且通道正常 → 一条提示都不出现；恢复时提示直接消失，绝不弹"已恢复"绿条；
 *   2) 真断线（websocket 断开 / 连不上）先宽限 4s，宽限内恢复就完全无感知；
 *   3) 翻页、bfcache 往返、切后台一律静默，回来后静默重连（8s 静默期）；
 *   4) 显示前复核：调用方传 check()，真没恢复才画出来；
 *   5) 单次请求失败不提示——那不算断线，页面还是好的。
 *
 * 对外 API：quiet / quieting / clear / restored / reconnecting / down / offline / wsDegraded / serverDown
 */
(function () {
  if (window.connBanner) return;

  var GRACE_WS = 4000;        // 断链后多久才出提示（期间恢复 = 无感知）
  var GRACE_PAGE = 8000;      // 从 bfcache / 后台标签页回来后的静默期（cpolar 隧道握手偏慢）

  var CSS = [
    /* 站点 #page-header 是 fixed、高 49px，提示条挂在它下方，不遮挡导航 */
    '#connMsgWrap{position:fixed;top:57px;left:50%;transform:translateX(-50%);z-index:10001;',
    'width:calc(100% - 40px);max-width:640px;display:none;}',
    '#connMsgWrap.is-visible{display:block;animation:connDrop .22s ease;}',
    '@keyframes connDrop{from{opacity:0;transform:translateX(-50%) translateY(-8px);}to{opacity:1;transform:translateX(-50%) translateY(0);}}',
    '.conn-message{position:relative;display:flex;align-items:flex-start;gap:10px;padding:.86em 1.1em .86em 1.25em;',
    'border-radius:.28571429rem;line-height:1.45;font-size:14px;text-align:left;',
    'box-shadow:0 0 0 1px #C9BA9B inset,0 2px 4px 0 rgba(34,36,38,.12),0 2px 10px 0 rgba(34,36,38,.08);}',
    '.conn-message .conn-text{flex:1;min-width:0;}',
    '.conn-message .conn-dot{flex:none;width:9px;height:9px;border-radius:50%;margin-top:5px;background:#f2711c;animation:connBlink 1.2s infinite;}',
    '.conn-message .conn-btn{flex:none;background:transparent;border:1px solid currentColor;color:inherit;',
    'border-radius:.28571429rem;padding:.36em .9em;font-size:12px;cursor:pointer;align-self:center;white-space:nowrap;}',
    '.conn-message .conn-btn:hover{opacity:.75;}',
    '.conn-message .conn-close{flex:none;cursor:pointer;opacity:.4;font-size:1.15em;line-height:1;padding:0 2px;align-self:flex-start;}',
    '.conn-message .conn-close:hover{opacity:1;}',
    '.conn-message.is-error{background:#FFF6F6;color:#9F3A38;box-shadow:0 0 0 1px #E0B4B4 inset,0 2px 4px 0 rgba(34,36,38,.12);}',
    '.conn-message.is-error .conn-dot{background:#db2828;}',
    '.conn-message.is-warning{background:#FFFAF3;color:#573A08;box-shadow:0 0 0 1px #C9BA9B inset,0 2px 4px 0 rgba(34,36,38,.12);}',
    '.conn-message.is-warning .conn-dot{background:#f2711c;}',
    '@keyframes connBlink{0%,100%{opacity:1}50%{opacity:.25}}',
    'body.dark-mode .conn-message.is-error{background:#3d2422;color:#f0a6a4;box-shadow:0 0 0 1px #6e3532 inset,0 2px 8px rgba(0,0,0,.35);}',
    'body.dark-mode .conn-message.is-warning{background:#3a3220;color:#e8d48b;box-shadow:0 0 0 1px #6b5a26 inset,0 2px 8px rgba(0,0,0,.35);}',
    'body.dark-mode .conn-message .conn-btn,body.dark-mode .conn-message .conn-close{border-color:currentColor;}'
  ].join('\n');

  var style = document.createElement('style');
  style.textContent = CSS;
  (document.head || document.documentElement).appendChild(style);

  var wrap = null, box = null, dot = null, text = null, btn = null;
  var visible = false, curLevel = null;
  var showTimer = null;
  var pending = null;        // 待显示内容（静默期/后台时暂存）
  var quietUntil = 0;        // 静默截止时间戳

  function ensureBox() {
    if (wrap) return;
    wrap = document.createElement('div');
    wrap.id = 'connMsgWrap';
    wrap.setAttribute('role', 'alert');
    box = document.createElement('div');
    box.className = 'conn-message';
    dot = document.createElement('span'); dot.className = 'conn-dot';
    text = document.createElement('span'); text.className = 'conn-text';
    btn = document.createElement('button');
    btn.className = 'conn-btn'; btn.type = 'button'; btn.textContent = '刷新页面';
    btn.addEventListener('click', function () { window.location.reload(); });
    var close = document.createElement('span');
    close.className = 'conn-close'; close.innerHTML = '&times;';
    close.title = '关闭提醒';
    close.addEventListener('click', function () { clearAll(); });
    box.appendChild(dot); box.appendChild(text); box.appendChild(btn); box.appendChild(close);
    wrap.appendChild(box);
    (document.body || document.documentElement).appendChild(wrap);
  }

  /* 静默条件：被显式静默（bfcache/后台/刚回来）或页面不可见 */
  function isQuiet() { return Date.now() < quietUntil || window.__ojPageQuiet === true; }
  function isHidden() { return document.visibilityState === 'hidden'; }

  function paint(msg, level) {
    ensureBox();
    if (curLevel !== level) {
      box.classList.remove('is-error', 'is-warning');
      box.classList.add(level);
      curLevel = level;
    }
    text.textContent = msg;
    if (!visible) { wrap.classList.add('is-visible'); visible = true; }
  }

  function flush() {
    if (!pending) return;
    if (isQuiet() || isHidden()) return;   // 留在 pending，等解除静默/回到前台再出
    // 显示前再核一次真实状态：已经连上了就没必要吓人一跳
    if (pending.check && !pending.check()) { pending = null; return; }
    var p = pending;
    pending = null;
    paint(p.msg, p.level);
  }

  /* 排队显示：delay 内若恢复（restored/clear）就彻底不出现 */
  function queue(msg, level, delay, check) {
    pending = { msg: msg, level: level, check: check || null };
    if (showTimer) { window.clearTimeout(showTimer); showTimer = null; }
    if (delay && delay > 0) {
      showTimer = window.setTimeout(function () { showTimer = null; flush(); }, delay);
    } else {
      flush();
    }
  }

  function clearAll() {
    if (showTimer) { window.clearTimeout(showTimer); showTimer = null; }
    pending = null;
    if (wrap) wrap.classList.remove('is-visible');
    visible = false; curLevel = null;
  }

  window.connBanner = {
    /* 静默一段时间（毫秒），期间不弹任何提醒 */
    quiet: function (ms) { quietUntil = Math.max(quietUntil, Date.now() + (ms || 0)); },
    /* 当前是否处于静默期（页面生命周期/后台）——调用方据此决定要不要累计失败次数 */
    quieting: function () { return isQuiet() || isHidden(); },
    /* 静默清空：翻页/进 bfcache 时收起现有提示 */
    clear: clearAll,
    /* 连接恢复 = 直接消失，不显示"已恢复" */
    restored: clearAll,
    /* 真断网（浏览器 offline）——立刻红条 */
    offline: function () {
      queue('网络连接已中断，页面内容已保留，恢复网络后会自动继续。', 'is-error', 0);
    },
    /* 长期连不上服务器——红条；check 用于显示前复核是否已恢复 */
    down: function (check) {
      queue('服务器暂时无法连接，正在自动重连，恢复后无需刷新页面。', 'is-error', 0, check);
    },
    /* 实时通道断开——宽限后黄条（瞬时抖动不会出现）
       delay 可显式指定（0 = 立刻，已由调用方等待过），check 同上 */
    reconnecting: function (msg, delay, check) {
      queue(msg || '实时连接中断，正在自动重连…', 'is-warning',
        (delay === undefined || delay === null) ? GRACE_WS : delay, check);
    },
    /* 仅消息/通知通道断开 */
    wsDegraded: function (msg, check) {
      queue(msg || '消息提醒通道已断开，正在自动重连，页面仍可正常浏览。', 'is-warning', GRACE_WS, check);
    },
    /* 兼容旧调用：waiting=true 表示服务端故障（宽限后黄条），false 表示直接红条 */
    serverDown: function (waiting, check) {
      if (waiting) queue('服务器暂时无法连接，正在自动重连，请稍候…', 'is-warning', GRACE_WS, check);
      else queue('网络连接已中断，页面内容已保留，恢复后可继续操作。', 'is-error', GRACE_WS, check);
    },
    /* 单次请求失败：不算断线，不提示（保留空实现避免调用方报错） */
    requestFailed: function () { }
  };

  /* 从 bfcache 回来：先静默一段，重连成功就完全无感（首次加载不静默，别拖慢真实报错） */
  window.addEventListener('pageshow', function (e) {
    if (e && e.persisted) quietUntil = Math.max(quietUntil, Date.now() + GRACE_PAGE);
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') {
      quietUntil = Math.max(quietUntil, Date.now() + 1200);
      flush();
    }
  });

  /* 浏览器在线状态：断网才提示，网络一回来提示立刻消失 */
  if (navigator.onLine === false) window.connBanner.offline();
  window.addEventListener('offline', function () { window.connBanner.offline(); });
  window.addEventListener('online', function () {
    quietUntil = Date.now() + 1200;
    clearAll();
  });
})();
