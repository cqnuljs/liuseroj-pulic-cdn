/* 访问流量页（/admin/traffic）—— 从 v1 admin_traffic.ejs 整段搬来，
   只改了两处：数据接口指向 /admin/traffic/data；注释里的旧路径。 */
(function () {
  var state = { minutes: 60, timer: null, live: true, last: null, hover: -1 };

  function $(id) { return document.getElementById(id); }

  function fmt(n) {
    n = Number(n || 0);
    if (!isFinite(n)) return '0';
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function pct(v, digits) {
    v = Number(v || 0);
    return (v * 100).toFixed(digits === undefined ? 1 : digits) + '%';
  }
  function hm(ts) {
    var d = new Date(ts);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function bytes(n) {
    if (!n) return '0 B';
    var u = ['B', 'KB', 'MB', 'GB'], i = 0, v = n;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return v.toFixed(v >= 100 || i === 0 ? 0 : 1) + ' ' + u[i];
  }

  /* 把最大值抬到「好读」的刻度：1/1.2/1.5/2/2.5/3/4/5/6/8 × 10^n */
  function niceMax(v) {
    if (v <= 4) return 4;
    var exp = Math.pow(10, Math.floor(Math.log10(v)));
    var f = v / exp;
    var steps = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
    for (var i = 0; i < steps.length; i++) {
      if (f <= steps[i] + 1e-9) return steps[i] * exp;
    }
    return 10 * exp;
  }

  /* ---------- 折线/柱状图 ---------- */
  var NS = 'http://www.w3.org/2000/svg';

  function el(name, attrs) {
    var n = document.createElementNS(NS, name);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }

  function drawChart(series) {
    var svg = $('chart');
    var box = $('chartBox');
    var W = box.clientWidth || 640;
    var H = box.clientHeight || 250;

    while (svg.firstChild) svg.removeChild(svg.firstChild);
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);

    if (!series || !series.length) {
      $('chartEmpty').style.display = '';
      return;
    }
    $('chartEmpty').style.display = 'none';

    var P = { l: 46, r: 8, t: 10, b: 24 };
    var iw = Math.max(10, W - P.l - P.r);
    var ih = Math.max(10, H - P.t - P.b);
    var n = series.length;
    var bw = iw / n;
    var gap = bw > 8 ? 2 : (bw > 4 ? 1 : 0);

    var maxV = 0;
    for (var i = 0; i < n; i++) if (series[i].n > maxV) maxV = series[i].n;
    maxV = niceMax(maxV);

    /* 横向网格 + y 轴刻度 */
    var rows = 4;
    for (var r = 0; r <= rows; r++) {
      var y = P.t + ih - (ih * r / rows);
      svg.appendChild(el('line', {
        x1: P.l, y1: y, x2: W - P.r, y2: y,
        stroke: 'var(--c-grid)', 'stroke-width': 1
      }));
      var t = document.createElementNS(NS, 'text');
      t.setAttribute('x', P.l - 7);
      t.setAttribute('y', y + 3.5);
      t.setAttribute('text-anchor', 'end');
      t.setAttribute('font-size', '10');
      t.setAttribute('fill', 'var(--c-tx3)');
      t.textContent = fmt(Math.round(maxV * r / rows));
      svg.appendChild(t);
    }

    /* 柱子：从下往上堆 2xx → 3xx → 4xx → 5xx */
    var keys = ['s2', 's3', 's4', 's5'];
    var cols = ['var(--c-2xx)', 'var(--c-3xx)', 'var(--c-4xx)', 'var(--c-5xx)'];
    var lastIdx = n - 1;

    for (var j = 0; j < n; j++) {
      var d = series[j];
      var x = P.l + bw * j + gap / 2;
      var w = Math.max(0.8, bw - gap);
      var base = P.t + ih;
      for (var s = 0; s < keys.length; s++) {
        var v = d[keys[s]] || 0;
        if (!v) continue;
        var h = v / maxV * ih;
        var rect = el('rect', {
          x: x, y: base - h, width: w, height: Math.max(0.6, h),
          fill: cols[s],
          opacity: (j === lastIdx ? 0.55 : 1)
        });
        if (s === 0) rect.setAttribute('rx', Math.min(1.5, w / 3));
        svg.appendChild(rect);
        base -= h;
      }
    }

    /* x 轴时间标签 */
    var step = Math.ceil(n / 7);
    for (var k = 0; k < n; k += step) {
      var tx = document.createElementNS(NS, 'text');
      tx.setAttribute('x', P.l + bw * k + bw / 2);
      tx.setAttribute('y', H - 7);
      tx.setAttribute('text-anchor', 'middle');
      tx.setAttribute('font-size', '10');
      tx.setAttribute('fill', 'var(--c-tx3)');
      tx.textContent = hm(series[k].t);
      svg.appendChild(tx);
    }

    /* 悬停命中层 */
    var hit = el('rect', {
      x: P.l, y: P.t, width: iw, height: ih,
      fill: 'transparent', style: 'cursor:crosshair'
    });
    hit.addEventListener('mousemove', function (ev) {
      var box2 = svg.getBoundingClientRect();
      var rx = (ev.clientX - box2.left) * (W / box2.width);
      var idx = Math.floor((rx - P.l) / bw);
      if (idx < 0) idx = 0;
      if (idx > lastIdx) idx = lastIdx;
      showTip(idx, series[idx], P.l + bw * idx + bw / 2, box, W, ev.clientY - box2.top);
    });
    hit.addEventListener('mouseleave', function () {
      $('tip').style.opacity = 0;
    });
    svg.appendChild(hit);
  }

  function showTip(idx, d, x, box, W, cy) {
    var tip = $('tip');
    var html = '<div style="opacity:.75">' + hm(d.t) + ' – ' + hm(d.t + 60000) + '</div>'
      + '<div><b>' + fmt(d.n) + '</b> 次</div>';
    if (d.s4) html += '<div class="r">4xx <b>' + fmt(d.s4) + '</b></div>';
    if (d.s5) html += '<div class="r">5xx <b>' + fmt(d.s5) + '</b></div>';
    if (d.ip) html += '<div style="opacity:.75">独立 IP ' + fmt(d.ip) + '</div>';
    tip.innerHTML = html;
    tip.style.opacity = 1;

    var bwRatio = box.clientWidth / W;
    var left = x * bwRatio;
    var half = tip.offsetWidth / 2;
    if (left < half + 4) left = half + 4;
    if (left > box.clientWidth - half - 4) left = box.clientWidth - half - 4;
    tip.style.left = left + 'px';

    /* 跟着鼠标走，贴近柱子顶部；太靠上就翻到鼠标下面，别被裁掉 */
    var top = (cy || 24) - tip.offsetHeight - 12;
    if (top < 2) top = (cy || 24) + 16;
    tip.style.top = top + 'px';
  }

  /* ---------- 分布列表 ---------- */
  function renderStatus(s) {
    var names = ['1xx', '2xx', '3xx', '4xx', '5xx'];
    var colors = ['var(--c-1xx)', 'var(--c-2xx)', 'var(--c-3xx)', 'var(--c-4xx)', 'var(--c-5xx)'];
    var total = 0;
    for (var i = 0; i < s.length; i++) total += s[i] || 0;
    var html = '';
    for (var j = 0; j < 5; j++) {
      var v = s[j] || 0;
      var p = total ? v / total : 0;
      html += '<div class="tv-drow">'
        + '<div class="lab"><span>' + names[j] + '</span><b>' + fmt(v)
        + ' <span style="font-weight:400;color:var(--c-tx3)">' + pct(p) + '</span></b></div>'
        + '<div class="tv-bar-t"><i style="width:' + (p * 100).toFixed(1) + '%;background:' + colors[j] + '"></i></div>'
        + '</div>';
    }
    $('statusList').innerHTML = html;
  }

  function renderUa(list) {
    var total = 0, i;
    for (i = 0; i < list.length; i++) total += list[i].n;
    var html = '';
    for (i = 0; i < list.length; i++) {
      var o = list[i];
      var p = total ? o.n / total : 0;
      var isBot = /爬虫|脚本/.test(o.name);
      html += '<div class="tv-drow">'
        + '<div class="lab"><span>' + esc(o.name) + '</span><b>' + fmt(o.n) + '</b></div>'
        + '<div class="tv-bar-t"><i style="width:' + Math.max(0.6, p * 100).toFixed(1)
        + '%;background:' + (isBot ? 'var(--c-4xx)' : 'var(--c-2xx)') + '"></i></div>'
        + '</div>';
    }
    $('uaList').innerHTML = html || '<div style="color:var(--c-tx3);font-size:12px">暂无</div>';
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ---------- 表格 ---------- */
  function renderTables(data) {
    var totalReq = data.stat.total || 1;
    var maxPath = 1, maxIp = 1, i;

    for (i = 0; i < data.topPaths.length; i++) {
      if (data.topPaths[i].n > maxPath) maxPath = data.topPaths[i].n;
    }
    for (i = 0; i < data.topIps.length; i++) {
      if (data.topIps[i].n > maxIp) maxIp = data.topIps[i].n;
    }

    var h = '';
    for (i = 0; i < data.topPaths.length; i++) {
      var p = data.topPaths[i];
      h += '<tr>'
        + '<td class="path">' + esc(p.path)
        + (p.err ? '<span class="tv-err">' + fmt(p.err) + ' err</span>' : '') + '</td>'
        + '<td class="num">' + fmt(p.n) + '</td>'
        + '<td class="num dim">' + pct(p.n / totalReq, 1) + '</td>'
        + '</tr>';
    }
    $('pathBody').innerHTML = h
      || '<tr><td colspan="3" style="color:var(--c-tx3);padding:18px 6px">暂无数据</td></tr>';

    h = '';
    for (i = 0; i < data.topIps.length; i++) {
      var o = data.topIps[i];
      h += '<tr>'
        + '<td class="ip">' + esc(o.ip) + '</td>'
        + '<td class="num">' + fmt(o.n) + '</td>'
        + '<td class="num dim">' + pct(o.n / totalReq, 1) + '</td>'
        + '</tr>';
    }
    $('ipBody').innerHTML = h
      || '<tr><td colspan="3" style="color:var(--c-tx3);padding:18px 6px">暂无数据</td></tr>';
  }

  /* ---------- 概览 ---------- */
  function renderHead(data) {
    var s = data.stat;
    $('kNow').textContent = s.last5.toFixed(s.last5 >= 100 ? 0 : 1);
    $('kPeak').textContent = fmt(s.peak);
    $('kIps').textContent = fmt(s.ips);
    $('kErr').textContent = fmt(s.err);
    $('kErrRate').textContent = s.total ? pct(s.errRate) : '';
    $('kSta').textContent = s.total ? pct(s.sta / s.total, 0) : '–';

    var span = data.minutes >= 60
      ? (data.minutes / 60) + ' 小时'
      : data.minutes + ' 分钟';
    var hint = ' · 近 ' + span + '共 ' + fmt(s.total) + ' 次';
    /* 日志零点才轮转，刚过 0 点看 3 小时窗口，左边一大段本来是空的 */
    var m0 = data.meta || {};
    if (m0.dataFrom && data.series.length && m0.dataFrom > data.series[0].t + 60000) {
      hint += '（日志自 ' + hm(m0.dataFrom) + ' 起）';
    }
    $('chartHint').textContent = hint;

    $('pathHint').textContent = '近 ' + data.minutes + ' 分钟 · 不含静态资源';

    var t = data.today;
    $('footToday').innerHTML = '今日累计 <b style="color:var(--c-tx)">' + fmt(t.total)
      + '</b> 次 · 独立 IP ' + fmt(t.ips) + ' · 爬虫/脚本 ' + fmt(t.bot)
      + (t.day ? '（' + t.day.slice(0, 4) + '-' + t.day.slice(4, 6) + '-' + t.day.slice(6) + '）' : '');

    var m = data.meta;
    var bits = ['日志 ' + m.logPath, '内存桶 ' + m.bucketCount + ' 个'];
    if (m.lastLines) bits.push('本次解析 ' + m.lastLines + ' 行 / ' + m.lastMs + 'ms');
    $('footMeta').textContent = bits.join(' · ');
    if (m.error) {
      $('footMeta').innerHTML += ' <span class="e">· ' + esc(m.error) + '</span>';
    }
  }

  /* ---------- 拉数据 ---------- */
  function render(data) {
    state.last = data;
    renderHead(data);
    renderStatus(data.stat.s);
    renderUa(data.topUas || []);
    renderTables(data);
    drawChart(data.series);
  }

  function fail(msg) {
    $('footMeta').innerHTML = '<span class="e">加载失败：' + esc(msg) + '</span>';
  }

  function load() {
    var url = '/admin/traffic/data?minutes=' + state.minutes + '&_=' + Date.now();
    fetch(url, { credentials: 'same-origin' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (d) {
        if (!d || d.ok === false) throw new Error((d && d.error) || '返回异常');
        render(d);
      })
      .catch(function (e) { fail(e.message || String(e)); });
  }

  /* ---------- 交互 ---------- */
  $('seg').addEventListener('click', function (ev) {
    var b = ev.target.closest('button');
    if (!b) return;
    var btns = this.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) btns[i].classList.remove('on');
    b.classList.add('on');
    state.minutes = +b.getAttribute('data-m');
    load();
  });

  $('liveBtn').addEventListener('click', function () {
    state.live = !state.live;
    this.classList.toggle('off', !state.live);
    this.innerHTML = state.live
      ? '<span class="dot">●</span> 实时'
      : '<span class="dot">●</span> 已暂停';
    if (state.live) load();
  });

  var rt = null;
  window.addEventListener('resize', function () {
    clearTimeout(rt);
    rt = setTimeout(function () {
      if (state.last) drawChart(state.last.series);
    }, 150);
  });

  load();

  state.timer = setInterval(function () {
    if (!state.live) return;
    if (document.hidden) return;      /* 切到别的标签页就不拉了，省彼此的流量 */
    load();
  }, 5000);
})();
