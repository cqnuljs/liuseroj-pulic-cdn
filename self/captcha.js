/* 图形验证码：按当前主题（浅色 / 暗色）取图，点击换一张。
   注册页与登录页共用；原来两个页面各自写的 updateCaptcha() 已移到这里。 */
(function () {
  var lastDark = null;

  function isDark() {
    try {
      if (document.documentElement.classList.contains('oj-dark')) return true;
      if (document.body && document.body.classList.contains('dark-mode')) return true;
      return localStorage.getItem('dark-mode') === '1';
    } catch (e) {
      return false;
    }
  }

  function captchaUrl() {
    return '/captcha?theme=' + (isDark() ? 'dark' : 'light') +
      '&_=' + Math.random().toString(36).slice(2);
  }

  function refresh() {
    lastDark = isDark();
    var imgs = document.querySelectorAll('img.img_captcha');
    for (var i = 0; i < imgs.length; i++) imgs[i].src = captchaUrl();
  }

  window.updateCaptcha = refresh;
  window.captchaUrl = captchaUrl;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', refresh);
  } else {
    refresh();
  }

  // 站点切主题时跟着换图，否则暗色卡片上会挂着一张白底图。
  if (window.MutationObserver) {
    new MutationObserver(function () {
      if (isDark() !== lastDark) refresh();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  }
})();
