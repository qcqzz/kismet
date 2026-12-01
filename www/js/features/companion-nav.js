/* ============ 𝓚𝓲𝓼𝓶𝓮𝓽 · 陪伴全屏层级导航 ============
 * 陪伴的每一级（选梦角 / 陪伴主页 / 选场景 / 选时长 / 素材 / 日记 / 备注）
 * 都是独立的全屏界面，从右侧滑入，返回时滑出，不再使用弹窗。
 */
(function () {
  'use strict';

  var stack = [];
  var container = null;

  function ensureContainer() {
    if (container && container.isConnected) return container;
    container = document.getElementById('companion-screens');
    if (!container) {
      container = document.createElement('div');
      container.id = 'companion-screens';
      document.body.appendChild(container);
    }
    return container;
  }

  function shellHtml() {
    return '<header class="c-screen-head">' +
      '<button class="c-back" type="button" data-c-back aria-label="返回"><i class="fas fa-chevron-left"></i></button>' +
      '<div class="c-head-text"><div class="c-title"></div><div class="c-sub"></div></div>' +
      '<div class="c-head-actions"></div>' +
      '</header>' +
      '<div class="c-screen-body"></div>';
  }

  function setText(el, sel, txt) {
    var n = el.querySelector(sel);
    if (n) n.textContent = txt == null ? '' : String(txt);
  }

  function wire(el, opts) {
    var back = el.querySelector('[data-c-back]');
    if (back && !back.dataset.cWired) {
      back.dataset.cWired = '1';
      back.addEventListener('click', function () {
        if (typeof opts.onBack === 'function' && opts.onBack() === false) return;
        backScreen();
      });
    }
  }

  function open(id, opts) {
    opts = opts || {};
    ensureContainer();

    var el = document.getElementById(id);
    if (el && !container.contains(el)) container.appendChild(el);
    if (!el) {
      el = document.createElement('section');
      el.id = id;
      container.appendChild(el);
    }

    var custom = el.getAttribute('data-c-custom') === '1';
    if (!custom) {
      if (!el.querySelector('.c-screen-head')) el.innerHTML = shellHtml();
      setText(el, '.c-title', opts.title || '');
      setText(el, '.c-sub', opts.subtitle || '');
      var actions = el.querySelector('.c-head-actions');
      if (actions && opts.actions != null) actions.innerHTML = opts.actions;
      if (opts.html != null) {
        var body = el.querySelector('.c-screen-body');
        if (body) body.innerHTML = opts.html;
      }
      if (opts.className) {
        opts.className.split(/\s+/).forEach(function (c) { if (c) el.classList.add(c); });
      }
    } else if (opts.className) {
      opts.className.split(/\s+/).forEach(function (c) { if (c) el.classList.add(c); });
    }

    el.classList.add('c-screen');

    var top = stack[stack.length - 1];
    if (top && top.el === el) {
      top.opts = opts;
    } else {
      if (top) top.el.classList.add('c-screen-behind');
      stack.push({ el: el, opts: opts });
    }

    container.classList.add('on');

    // 重新触发入场动画。
    // 用一个递增 token 标记本次打开，关闭/收起时会让旧 rAF 回调失效，
    // 避免「刚打开就被程序关闭」时残留 c-screen-active 叠在最上层。
    var token = String((parseInt(el.dataset.cToken, 10) || 0) + 1);
    el.dataset.cToken = token;
    el.classList.remove('c-screen-active');
    void el.offsetWidth;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        if (el.dataset.cToken !== token) return;
        if (!stack.some(function (it) { return it.el === el; })) return;
        el.classList.add('c-screen-active');
      });
    });

    wire(el, opts);

    if (typeof opts.onMount === 'function') {
      try {
        opts.onMount(el, el.querySelector('.c-screen-body') || el);
      } catch (e) {
        console.warn('[companion-nav] onMount failed', e);
      }
    }
    return el;
  }

  function backScreen() {
    var top = stack.pop();
    if (!top) return;
    var el = top.el;
    el.dataset.cToken = String((parseInt(el.dataset.cToken, 10) || 0) + 1);
    el.classList.remove('c-screen-active');
    el.classList.remove('c-screen-behind');

    var prev = stack[stack.length - 1];
    if (prev) prev.el.classList.remove('c-screen-behind');
    else if (container) container.classList.remove('on');

    if (typeof top.opts.onClose === 'function') {
      try { top.opts.onClose(); } catch (e) {}
    }
  }

  function close(id) {
    for (var i = stack.length - 1; i >= 0; i--) {
      if (stack[i].el.id === id) {
        while (stack.length > i) backScreen();
        return true;
      }
    }
    return false;
  }

  function closeAll(immediate) {
    var items = stack.slice();
    stack.length = 0;
    items.forEach(function (it) {
      var el = it.el;
      el.dataset.cToken = String((parseInt(el.dataset.cToken, 10) || 0) + 1);
      if (immediate) el.style.transition = 'none';
      el.classList.remove('c-screen-active', 'c-screen-behind');
      if (immediate) {
        void el.offsetWidth;
        el.style.transition = '';
      }
    });
    if (container) container.classList.remove('on');
  }

  function isOpen(id) {
    return stack.some(function (it) { return it.el.id === id; });
  }

  function topId() {
    return stack.length ? stack[stack.length - 1].el.id : null;
  }

  // 页面里的静态层级（素材 / 日记 / 备注）在启动时搬进容器，
  // 这样它们的定位和动画都由同一套规则控制。
  function adoptStatic() {
    ensureContainer();
    var list = document.querySelectorAll('.c-screen[data-c-static="1"]');
    list.forEach(function (el) {
      if (!container.contains(el)) container.appendChild(el);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', adoptStatic);
  } else {
    setTimeout(adoptStatic, 0);
  }

  window.CompanionNav = {
    open: open,
    back: backScreen,
    close: close,
    closeAll: closeAll,
    isOpen: isOpen,
    topId: topId,
    container: ensureContainer
  };
})();
