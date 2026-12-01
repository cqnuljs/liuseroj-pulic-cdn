/**
 * 重判耗时估算（业务逻辑，**不含任何 UI**）
 *
 * 弹窗本身完全交给 lg-alert.js 的 lgConfirm：样式、暗色、按钮、动画都在那边，
 * 这里只负责「条数 → 时长」的换算和一句提醒文案。别在这里加 CSS——
 * 一旦开始自定义样式，就会长成第二套弹窗，和站点其它弹框不一致。
 *
 * 为什么强调时长：一次 rejudge 不是简单入队，它还要刷新该用户的全站统计、
 * 该题的提交数、以及 (user, problem) 的最优记录（三类，各带一次 Redis 锁）。
 * 单条大约 20–200ms，一道题几千条提交就是几分钟起步。
 *
 * PER_MIN / PER_MAX 是保守估计。**宁可把上限说大**：报小了用户以为一分钟、
 * 实际跑十分钟，比不提醒更糟。以后审计里记了真实耗时（elapsed_ms），
 * 可以拿实际分布回来修这两个常数。
 */
(function () {
  'use strict';

  var PER_MIN = 0.02;   // 秒/条，乐观
  var PER_MAX = 0.2;    // 秒/条，悲观
  var HEAVY = 5000;     // ≥ 这个数：明显会拖慢站点
  var MEDIUM = 500;     // ≥ 这个数：值得提一句

  function fmtNum(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function fmtSec(sec) {
    if (sec < 1) return '不到 1 秒';
    if (sec < 60) return Math.round(sec) + ' 秒';
    if (sec < 3600) return Math.round(sec / 60) + ' 分钟';
    var h = sec / 3600;
    return (h < 10 ? h.toFixed(1) : String(Math.round(h))) + ' 小时';
  }

  /**
   * 估算重判代价。
   * @param {number} count 提交条数
   * @returns {{count:number, lo:number, hi:number, text:string, level:'light'|'medium'|'heavy'}}
   */
  function rejudgeEta(count) {
    var n = parseInt(count, 10);
    if (isNaN(n) || n < 0) n = 0;
    var lo = n * PER_MIN;
    var hi = n * PER_MAX;
    var text;
    if (n === 0) text = '—';
    // 一两条时区间退化（"不到 1 秒–不到 1 秒"），直接说「几秒」更好读
    else if (hi < 5) text = '几秒';
    else text = '约 ' + fmtSec(lo) + '–' + fmtSec(hi);
    return {
      count: n,
      lo: lo,
      hi: hi,
      text: text,
      level: n >= HEAVY ? 'heavy' : (n >= MEDIUM ? 'medium' : 'light')
    };
  }

  /**
   * 弹出确认框。返回 Promise<boolean>：true 才真正提交。
   * @param {number} count        预计重判的提交条数
   * @param {number} [problemNum] 涉及题目数（批量时用，单题可不传）
   */
  function rejudgeConfirm(count, problemNum) {
    var eta = rejudgeEta(count);
    var n = eta.count;

    if (!n) {
      if (window.lgAlert) {
        window.lgAlert({
          type: 'info',
          title: '没有可重判的提交',
          html: '这道题（或选中的题目）还没有任何提交记录，无需重判。'
        });
      }
      return Promise.resolve(false);
    }

    var scope = n + ' 条提交' + (problemNum > 1 ? '（' + problemNum + ' 道题目）' : '');

    // 只拼正文，不碰样式：<p> 分段、<b> 强调，全部沿用 .lg-alert-body 的既有约定
    var html =
      '<p>本次将重判 <b>' + fmtNum(n) + '</b> 条提交' +
      (problemNum > 1 ? '，涉及 <b>' + problemNum + '</b> 道题目' : '') + '。</p>' +
      '<p>预计耗时 <b>' + eta.text + '</b><br>' +
      '<small>按每条 20–200ms 估算</small></p>' +
      '<p>重判会占用判题资源，期间其他人的提交、榜单刷新都会排队变慢。</p>' +
      '<p>建议在 <b class="ok">OJ 空闲时段</b>（夜间、无比赛时）操作。' +
      (eta.level === 'heavy' ? '本次数量较大，影响会比较明显。' : '') + '</p>' +
      '<p>原有评测结果会被覆盖，重判本身无法撤销。</p>';

    if (!window.lgConfirm) {
      // lg-alert.js 没加载成功时的兜底：功能不能因为样式脚本挂了就不可用
      return Promise.resolve(window.confirm(
        '重判 ' + scope + '，预计 ' + eta.text + '。\n' +
        '建议在 OJ 空闲时段操作。确定继续？'
      ));
    }

    return window.lgConfirm({
      type: eta.level === 'light' ? 'info' : 'warning',
      title: '确认重判',
      html: html,
      okText: '仍要重判',
      cancelText: '取消'
    }).then(function (r) { return r === 'ok'; });
  }

  window.rejudgeEta = rejudgeEta;
  window.rejudgeConfirm = rejudgeConfirm;
})();
