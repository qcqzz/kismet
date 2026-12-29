/* ============ 字卡传讯 · 主页（头像交错 / 重要日轮换 / 方图 / 双展示栏 / 大方框） ============ */

var _selAnniv = 0;            // 当前展示的重要日下标
var _annivRotateTimer = null; // 10s 自动轮换
var _boxPressTimer = null;    // 方框长按计时器
var _boxLongPressed = false;  // 本次按压是否已触发长按

function initHome() {
  _resetDreamSign();
  renderHome();
  initWeather();

  var box = document.getElementById('home-scroll');
  if (!box || box.dataset.bound) return;
  box.dataset.bound = '1';

  // 点击委托（重渲染后不用重复绑定）
  box.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]');
    if (!el) return;
    var act = el.dataset.act;

    if (act === 'profile') openProfileSheet();
    else if (act === 'p2sheet') openP2Sheet();
    else if (act === 'weather') refreshWeather(true);
    else if (act === 'anniv') openAnnivSheet();
    else if (act === 'annivNext') { _selAnniv = (_selAnniv + 1) % anniversaries.length; renderHome(); }
    else if (act === 'photo') openPhotoSheet(Number(el.dataset.idx));
    else if (act === 'scDream') {
      var hc = getHomeContact();
      if (hc) openChat(hc.id); else toast('去消息页点右上角＋新建梦角');
    }
    else if (act === 'scMe') openProfileSheet();
    else if (act === 'box') {
      // 长按刚触发过 → 忽略这次 click
      if (_boxLongPressed) { _boxLongPressed = false; return; }
    }
    else if (act === 'app') {
      var name = el.dataset.app;
      if (name === 'companion') {
        if (typeof openCompanionEntry === 'function') openCompanionEntry();
      } else if (name === 'cinema' || name === 'music') {
        if (window.EntertainmentApp && EntertainmentApp.open) EntertainmentApp.open(name);
        else showView('entertainment');
      } else if (name) showView(name);
    }
    else if (act === 'cap') editP2Cap(Number(el.dataset.cap));
    else if (act === 'p2cover') openP2CoverSheet();
    else if (act === 'p3app') {
      var p3 = el.dataset.p3;
      if (p3 === 'study') showView('study');
      else if (p3 === 'realm') toast((el.dataset.name || '这个入口') + '正在筹备中，敬请期待');
      else toast('这个位置还在等你来定');
    }
    else if (act === 'p3edit') editHomeP3Field(el.dataset.field);
    else if (act === 'p3avatar') openHomeP3AvatarSheet();
    else if (act === 'p3img') openHomeP3ImgSheet(el.dataset.slot);
    else if (act === 'p3deco') toast((el.dataset.label || '这个') + '按钮仅作装饰');
  });

  // 方框长按 → 编辑背景图
  box.addEventListener('pointerdown', function (e) {
    var el = e.target.closest('.home-box');
    if (!el) return;
    _boxLongPressed = false;
    clearTimeout(_boxPressTimer);
    _boxPressTimer = setTimeout(function () {
      _boxLongPressed = true;
      openBoxBgSheet();
    }, 550);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) {
    box.addEventListener(ev, function () {
      clearTimeout(_boxPressTimer);
      // 长按触发的点击在松手后立刻补发，这里等它过去再清标记
      setTimeout(function () { _boxLongPressed = false; }, 350);
    });
  });
  box.addEventListener('pointermove', function () { clearTimeout(_boxPressTimer); });
}

// ---------- 渲染 ----------
// 主页骨架只建一次：横向三页 + 底部圆点。之后 renderHome 只重填三页内容，
// 这样每 10 秒的重要日轮换不会把用户翻到的后两页弹回第一页。
function _ensureHomePager() {
  var box = document.getElementById('home-scroll');
  if (!box) return null;
  var pager = document.getElementById('home-pager');
  if (pager) return pager;

  box.innerHTML =
    '<div class="home-pager" id="home-pager">' +
      '<section class="home-page" data-page="0">' +
        '<div class="home-fit" id="home-fit-0"></div>' +
      '</section>' +
      '<section class="home-page" data-page="1">' +
        '<div class="home-fit home-fit-apps" id="home-fit-1"></div>' +
      '</section>' +
      '<section class="home-page" data-page="2">' +
        '<div class="home-fit home-fit-p3" id="home-fit-2"></div>' +
      '</section>' +
    '</div>' +
    '<div class="home-dots" id="home-dots">' +
      '<button class="home-dot on" type="button" aria-label="第一页"></button>' +
      '<button class="home-dot" type="button" aria-label="第二页"></button>' +
      '<button class="home-dot" type="button" aria-label="第三页"></button>' +
    '</div>';

  var pg = document.getElementById('home-pager');

  var dots = document.getElementById('home-dots');
  if (dots) {
    dots.querySelectorAll('.home-dot').forEach(function (d, i) {
      d.addEventListener('click', function () { goHomePage(i, true); });
    });
  }

  pg.addEventListener('scroll', _syncHomeDots, { passive: true });
  _bindHomeDrag(pg);
  return pg;
}

function goHomePage(i, smooth) {
  var pager = document.getElementById('home-pager');
  if (!pager) return;
  var w = pager.clientWidth || 1;
  var pages = pager.querySelectorAll('.home-page').length || 1;
  var idx = Math.max(0, Math.min(pages - 1, Number(i) || 0));
  var left = idx * w;
  _homePage = idx;
  if (smooth && pager.scrollTo) pager.scrollTo({ left: left, behavior: 'smooth' });
  else pager.scrollLeft = left;
  _syncHomeDots();
}

function _syncHomeDots() {
  var pager = document.getElementById('home-pager');
  if (!pager) return;
  var w = pager.clientWidth || 1;
  var pages = pager.querySelectorAll('.home-page').length || 1;

  // 宽度变了说明正在转屏 / 改窗口：此时的 scroll 事件是浏览器在重新吸附，
  // 不能拿来改页号，否则后面的页会被自己的 0 位置冲掉。
  if (!_homePagerW || Math.abs(w - _homePagerW) < 1) {
    _homePage = Math.max(0, Math.min(pages - 1, Math.round(pager.scrollLeft / w)));
  }
  var idx = _homePage;

  document.querySelectorAll('#home-dots .home-dot').forEach(function (d, i) {
    d.classList.toggle('on', i === idx);
  });
}

// 桌面鼠标拖拽翻页；触屏交给原生 scroll-snap，这里只管 pointerType=mouse。
var _homeDrag = null;
var _homeSuppressClick = false;
// 当前页号自己记，不完全信 scrollLeft：转屏 / 改窗口大小时 scroll-snap 会先
// 把 scrollLeft 吸回 0，再触发 resize，等我们量完就来不及救了。
var _homePage = 0;
var _homePagerW = 0;

function _bindHomeDrag(pager) {
  pager.addEventListener('pointerdown', function (e) {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    _homeDrag = { x: e.clientX, left: pager.scrollLeft, moved: false };
  });
  window.addEventListener('pointermove', function (e) {
    if (!_homeDrag) return;
    var dx = e.clientX - _homeDrag.x;
    if (!_homeDrag.moved && Math.abs(dx) < 6) return;
    _homeDrag.moved = true;
    pager.classList.add('dragging');
    pager.scrollLeft = _homeDrag.left - dx;
  });
  window.addEventListener('pointerup', function () {
    if (!_homeDrag) return;
    var moved = _homeDrag.moved;
    _homeDrag = null;
    if (!moved) return;
    pager.classList.remove('dragging');
    _homeSuppressClick = true;
    var w = pager.clientWidth || 1;
    goHomePage(Math.round(pager.scrollLeft / w), true);
    setTimeout(function () { _homeSuppressClick = false; }, 80);
  });
  // 拖完松手会补一个 click，别让它触发卡片点击
  pager.addEventListener('click', function (e) {
    if (!_homeSuppressClick) return;
    e.preventDefault();
    e.stopPropagation();
    _homeSuppressClick = false;
  }, true);
}

// 第二页：桌面背景 + 资料卡（上封面 / 下白底 / 底部渐隐）+ 胶囊与入口
// 图标统一用导航栏那套线条 SVG：fill:none + stroke:currentColor + 1.7 描边。
function renderHomePage2() {
  var fit = document.getElementById('home-fit-1');
  if (!fit) return;
  var p = homeProfile || {};
  var face = myAvatar();
  // 第一个胶囊配首页展示的梦角，第二个配用户自己
  var dream = getHomeContact();
  var dreamFace = contactAvatar(dream);
  var handle = p.handle || p.name || '我';
  var dreamHandle = dream ? (dream.handle || dream.name) : '';
  var dreamName = dream ? dream.name : '还没有梦角';
  var capA = settings.homeP2CapA || '点这里写一句';
  var capB = settings.homeP2CapB || '点这里写一句';
  var cover = settings.homeP2Cover || '';

  fit.innerHTML =
    '<div class="home-p2">' +
      '<div class="p2-hero">' +
        '<div class="p2-card">' +
          '<button class="p2-cover" type="button" data-act="p2cover" aria-label="更换封面图"' +
            (cover ? ' style="background-image:url(' + escapeHtml(cover) + ')"' : '') + '>' +
          '</button>' +
          '<div class="p2-body" data-act="p2sheet">' +
            // 两个头像边缘叠一点：左边用户、右边主页梦角
            '<div class="p2-faces">' +
              '<div class="p2-ava p2-ava-me" data-act="profile">' + avatarHtml(face) + '</div>' +
              '<div class="p2-ava p2-ava-dream' + (dream ? '' : ' empty') + '" data-act="scDream">' +
                avatarHtml(dreamFace) + '</div>' +
            '</div>' +
            // 名字和 @ 左右两栏并排
            '<div class="p2-top">' +
              '<div class="p2-col">' +
                '<div class="p2-name">' + escapeHtml(p.name || '我') + '</div>' +
                '<div class="p2-handle">@' + escapeHtml(handle) + '</div>' +
              '</div>' +
              '<div class="p2-col' + (dream ? '' : ' p2-col-empty') + '" data-act="scDream">' +
                '<div class="p2-name">' + escapeHtml(dreamName) + '</div>' +
                '<div class="p2-handle">' +
                  (dream ? '@' + escapeHtml(dreamHandle) : '点这里选一位') + '</div>' +
              '</div>' +
            '</div>' +
            '<div class="p2-fade">' +
              '<div class="p2-sign">' + escapeHtml(p.signature || '写一句喜欢的话') + '</div>' +
              '<div class="p2-loc"><i class="fas fa-location-dot"></i> ' +
                escapeHtml(p.location || '点这里设置位置') + '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="p2-lower">' +
        '<div class="p2-caps">' +
          '<button class="p2-cap" type="button" data-act="cap" data-cap="0">' +
            '<span class="p2-cap-ava">' + avatarHtml(dreamFace) + '</span>' +
            '<span class="p2-cap-t">' + escapeHtml(capA) + '</span>' +
          '</button>' +
          '<button class="p2-cap rev" type="button" data-act="cap" data-cap="1">' +
            '<span class="p2-cap-t">' + escapeHtml(capB) + '</span>' +
            '<span class="p2-cap-ava">' + avatarHtml(face) + '</span>' +
          '</button>' +
        '</div>' +
        '<div class="p2-grid">' +
          p2AppHtml('companion', '陪伴',
            '<path d="M12 20.3s-7.3-4.6-7.3-9.6A4.3 4.3 0 0 1 12 7.9a4.3 4.3 0 0 1 7.3 2.8c0 5-7.3 9.6-7.3 9.6z"/>') +
          p2AppHtml('cinema', '电影院',
            '<rect x="3" y="5" width="18" height="13" rx="2.2"/><path d="M10 9.3l4.2 2.7-4.2 2.7z"/><path d="M8 21h8"/>') +
          p2AppHtml('music', '音乐厅',
            '<path d="M9 18V5.6l10-1.8V15"/><circle cx="6.4" cy="18" r="2.6"/><circle cx="16.4" cy="15" r="2.6"/>') +
          p2AppHtml('period', '经期',
            '<path d="M12 3.5c3.4 4.2 5.5 7 5.5 9.7a5.5 5.5 0 0 1-11 0C6.5 10.5 8.6 7.7 12 3.5z"/>') +
          p2AppHtml('schedule', '日程',
            '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17M8 3.5v3M16 3.5v3M9 14.5l2 2 4-4"/>') +
          p2AppHtml('games', '游戏室',
            '<rect x="2.5" y="7.5" width="19" height="9" rx="4.5"/><path d="M7.5 10.5v3M6 12h3"/><circle cx="15.4" cy="11" r="1.05" fill="currentColor" stroke="none"/><circle cx="17.6" cy="13.2" r="1.05" fill="currentColor" stroke="none"/>') +
        '</div>' +
      '</div>' +
    '</div>';
}

function p2AppHtml(app, name, svg) {
  return '<button class="p2-app" type="button" data-act="app" data-app="' + app + '">' +
    '<span class="p2-app-ico"><svg viewBox="0 0 24 24">' + svg + '</svg></span>' +
    '<span class="p2-app-name">' + name + '</span>' +
  '</button>';
}

// 第三页：卡片组件替换原来的「栖心小筑」（工具栏 / 标题数据 / 视频与侧栏缩略图 / 互动 / 评论区）
// 卡片里的文字都能点开改；图标按钮仅作装饰；下方四个功能入口保持不变
var _P3_ICON = {
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.6" y="5" width="3.8" height="14" rx="1.2"/><rect x="13.6" y="5" width="3.8" height="14" rx="1.2"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.2 5.8v12.4a.7.7 0 0 0 1.1.6l8.6-6.2a.7.7 0 0 0 0-1.2L7.3 5.2a.7.7 0 0 0-1.1.6z"/><rect x="17" y="5" width="2.4" height="14" rx="1"/></svg>',
  volume: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.6h3.1L12 5.8v12.4l-4.9-3.8H4z"/><path d="M15.2 8.6a5 5 0 0 1 0 6.8M17.8 6.2a8.4 8.4 0 0 1 0 11.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  cc: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.2" y="4.6" width="19.6" height="14.8" rx="3.2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M10.4 9.6a2.8 2.8 0 1 0 0 4.8M16.4 9.6a2.8 2.8 0 1 0 0 4.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.1" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  pip: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.6" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="11.5" y="11.5" width="7" height="4.8" rx="1.2"/></svg>',
  full: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.2 9.2V4.2h5M14.8 4.2h5v5M19.8 14.8v5h-5M9.2 19.8h-5v-5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>',
  share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 9V5l7 7-7 7v-4.1c-5 0-8.5 1.6-11 5.1 1-5 4-10 11-11z"/></svg>',
  more: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5.6" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="12" cy="18.4" r="1.9"/></svg>',
  sort: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M7 12h10M10 17h4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  user: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.2" r="3.6"/><path d="M4.8 19.6c.9-3.6 3.6-5.5 7.2-5.5s6.3 1.9 7.2 5.5z"/></svg>',
  // 视频区 / 两张缩略图未设图时的占位图标
  image: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.2" y="4.4" width="17.6" height="15.2" rx="3" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="8.6" cy="9.6" r="1.6" fill="currentColor"/><path d="M4.7 17.1l4.8-4.3 3.4 3 2.6-2.2 4 3.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};

function _p3Ctrl(label, icon) {
  return '<button class="p3-ctl" type="button" data-act="p3deco" data-label="' + label + '" aria-label="' + label + '">' + icon + '</button>';
}

// 第三页底部四个功能入口（沿用第二页卡片下的图标风格；书房 / 灵境先占位，另外两个待定）
var _P3_ICON_PLUS = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7.2"/><path d="M12 8.6v6.8M8.6 12h6.8"/></svg>';
var HOME_P3_APPS = [
  {
    id: 'study', name: '书房',
    icon: '<svg viewBox="0 0 24 24"><path d="M12 6.4C10.4 5.2 8.3 4.6 5.5 4.8a.8.8 0 0 0-.7.8v11.6c0 .5.4.8.9.8 2.6-.2 4.6.4 6 1.5 1.4-1.1 3.4-1.7 6-1.5.5 0 .9-.3.9-.8V5.6a.8.8 0 0 0-.7-.8c-2.8-.2-4.9.4-6.5 1.6z"/><path d="M12 6.4v13"/><path d="M8.2 9.2h1.4M8.2 12h1.4M14.4 9.2h1.4M14.4 12h1.4"/></svg>'
  },
  {
    id: 'realm', name: '灵境',
    icon: '<svg viewBox="0 0 24 24"><path d="M19.6 14.5A8 8 0 0 1 9.5 4.4a8 8 0 1 0 10.1 10.1z"/><path d="M17.4 4.2l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/><path d="M6.3 15.6l.5 1.2 1.2.5-1.2.5-.5 1.2-.5-1.2-1.2-.5 1.2-.5z"/></svg>'
  },
  { id: 'tbd1', name: '待定', pending: true, icon: _P3_ICON_PLUS },
  { id: 'tbd2', name: '待定', pending: true, icon: _P3_ICON_PLUS }
];

function _p3AppHtml(app) {
  return '<button class="p3-app' + (app.pending ? ' p3-app-pending' : '') + '" type="button"' +
    ' data-act="p3app" data-p3="' + escapeHtml(app.id) + '" data-name="' + escapeHtml(app.name) + '">' +
    '<span class="p3-app-ico">' + app.icon + '</span>' +
    '<span class="p3-app-name">' + escapeHtml(app.name) + '</span>' +
  '</button>';
}

function renderHomePage3() {
  var fit = document.getElementById('home-fit-2');
  if (!fit) return;
  var q = _p3Text('search'), ti = _p3Text('title'), ch = _p3Text('channel'), sb = _p3Text('subs');
  var vw = _p3Text('views'), cm = _p3Text('comments'), tm = _p3Text('time');
  var lk = _p3Text('likes'), sh = _p3Text('shares'), sub = _p3Text('subscribe');
  var chd = _p3Text('commentsHead'), srt = _p3Text('sort'), ctp = _p3Text('commentTip');
  var avatar = settings.homeP3Avatar || '';
  var videoImg = settings.homeP3VideoImg || '';
  var thumbAImg = settings.homeP3ThumbAImg || '';
  var thumbBImg = settings.homeP3ThumbBImg || '';
  var apps = HOME_P3_APPS.map(_p3AppHtml).join('');
  fit.innerHTML =
    '<div class="home-p3">' +
      '<div class="p3-hero">' +
      '<div class="p3-card">' +
        '<div class="p3-bar">' +
          '<button class="p3-bar-ico" type="button" data-act="p3deco" data-label="菜单" aria-label="菜单">' +
            '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>' +
          '</button>' +
          '<span class="p3-logo" aria-hidden="true">' +
            '<svg viewBox="0 0 28 20"><rect x="1" y="1" width="26" height="18" rx="5.5"/><path d="M11.4 6.2l6.6 3.8-6.6 3.8z"/></svg>' +
          '</span>' +
          '<button class="p3-search' + (q.ph ? ' is-ph' : '') + '" type="button" data-act="p3edit" data-field="search">' +
            '<span class="p3-search-t">' + q.t + '</span>' +
            '<span class="p3-search-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.6"/><path d="M16 16l4.4 4.4"/></svg></span>' +
          '</button>' +
          '<button class="p3-bar-ico" type="button" data-act="p3deco" data-label="麦克风" aria-label="麦克风">' +
            '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3.2" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0"/><path d="M12 18v3"/></svg>' +
          '</button>' +
        '</div>' +
        '<div class="p3-info">' +
          '<div class="p3-main">' +
            '<button class="p3-title' + (ti.ph ? ' is-ph' : '') + '" type="button" data-act="p3edit" data-field="title">' + ti.t + '</button>' +
            '<div class="p3-chan">' +
              '<button class="p3-chan-ava' + (avatar ? '' : ' is-empty') + '" type="button" data-act="p3avatar" aria-label="编辑频道头像">' +
                (avatar
                  ? '<img src="' + escapeHtml(avatar) + '" alt="">'
                  : '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.4" r="3.4"/><path d="M5.2 19.4c1-3.5 3.6-5.3 6.8-5.3s5.8 1.8 6.8 5.3"/></svg>') +
              '</button>' +
              '<div class="p3-chan-meta">' +
                '<button class="p3-chan-name' + (ch.ph ? ' is-ph' : '') + '" type="button" data-act="p3edit" data-field="channel">' + ch.t + '</button>' +
                '<button class="p3-chan-subs' + (sb.ph ? ' is-ph' : '') + '" type="button" data-act="p3edit" data-field="subs">' + sb.t + '</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="p3-stats">' +
            '<button class="p3-stat' + (vw.ph ? ' is-ph' : '') + '" type="button" data-act="p3edit" data-field="views">' +
              '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5.2" width="18" height="13.6" rx="3"/><path d="M10.2 9.2l5 2.8-5 2.8z" fill="currentColor" stroke="none"/></svg><span>' + vw.t + '</span>' +
            '</button>' +
            '<button class="p3-stat' + (cm.ph ? ' is-ph' : '') + '" type="button" data-act="p3edit" data-field="comments">' +
              '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.4" y="4.4" width="17.2" height="15.2" rx="3.2"/><path d="M7.4 9.2h9.2M7.4 12.2h9.2M7.4 15.2h5.4"/></svg><span>' + cm.t + '</span>' +
            '</button>' +
            '<button class="p3-stat p3-stat-time' + (tm.ph ? ' is-ph' : '') + '" type="button" data-act="p3edit" data-field="time">' +
              '<span>' + tm.t + '</span>' +
            '</button>' +
          '</div>' +
        '</div>' +
        '<div class="p3-body">' +
          '<div class="p3-maincol">' +
            '<div class="p3-video' + (videoImg ? ' has-img' : '') + '" data-act="p3img" data-slot="video"' +
              (videoImg ? ' style="background-image:url(' + escapeHtml(videoImg) + ')"' : '') + '>' +
              '<span class="p3-ph" aria-hidden="true">' + _P3_ICON.image + '</span>' +
              '<span class="p3-progress" aria-hidden="true"><i></i></span>' +
              '<div class="p3-controls">' +
                '<span class="p3-ctl-group">' +
                  _p3Ctrl('暂停', _P3_ICON.pause) +
                  _p3Ctrl('下一个', _P3_ICON.next) +
                  _p3Ctrl('音量', _P3_ICON.volume) +
                '</span>' +
                '<span class="p3-ctl-group">' +
                  _p3Ctrl('字幕', _P3_ICON.cc) +
                  _p3Ctrl('设置', _P3_ICON.gear) +
                  _p3Ctrl('小窗播放', _P3_ICON.pip) +
                  _p3Ctrl('全屏', _P3_ICON.full) +
                '</span>' +
              '</div>' +
            '</div>' +
            '<div class="p3-actions">' +
              '<span class="p3-react">' +
                '<button class="p3-act p3-like" type="button" data-act="p3deco" data-label="点赞" aria-label="点赞">' + _P3_ICON.heart + '</button>' +
                '<button class="p3-count' + (lk.ph ? ' is-ph' : '') + '" type="button" data-act="p3edit" data-field="likes">' + lk.t + '</button>' +
              '</span>' +
              '<span class="p3-react">' +
                '<button class="p3-act p3-share" type="button" data-act="p3deco" data-label="分享" aria-label="分享">' + _P3_ICON.share + '</button>' +
                '<button class="p3-count' + (sh.ph ? ' is-ph' : '') + '" type="button" data-act="p3edit" data-field="shares">' + sh.t + '</button>' +
              '</span>' +
              '<button class="p3-sub' + (sub.ph ? ' is-ph' : '') + '" type="button" data-act="p3edit" data-field="subscribe">' + sub.t + '</button>' +
              '<button class="p3-act p3-more" type="button" data-act="p3deco" data-label="更多" aria-label="更多">' + _P3_ICON.more + '</button>' +
            '</div>' +
            '<div class="p3-chead">' +
              '<button class="p3-chead-t' + (chd.ph ? ' is-ph' : '') + '" type="button" data-act="p3edit" data-field="commentsHead">' + chd.t + '</button>' +
              '<button class="p3-sort' + (srt.ph ? ' is-ph' : '') + '" type="button" data-act="p3edit" data-field="sort">' + _P3_ICON.sort + '<span>' + srt.t + '</span></button>' +
            '</div>' +
            '<button class="p3-cinput' + (ctp.ph ? ' is-ph' : '') + '" type="button" data-act="p3edit" data-field="commentTip">' +
              '<span class="p3-cava" aria-hidden="true">' + _P3_ICON.user + '</span>' +
              '<span class="p3-cinput-t">' + ctp.t + '</span>' +
            '</button>' +
          '</div>' +
          '<div class="p3-rail">' +
            '<div class="p3-thumb p3-thumb-a' + (thumbAImg ? ' has-img' : '') + '" data-act="p3img" data-slot="thumbA"' +
              (thumbAImg ? ' style="background-image:url(' + escapeHtml(thumbAImg) + ')"' : '') + '>' +
              '<span class="p3-ph" aria-hidden="true">' + _P3_ICON.image + '</span></div>' +
            '<div class="p3-thumb p3-thumb-b' + (thumbBImg ? ' has-img' : '') + '" data-act="p3img" data-slot="thumbB"' +
              (thumbBImg ? ' style="background-image:url(' + escapeHtml(thumbBImg) + ')"' : '') + '>' +
              '<span class="p3-ph" aria-hidden="true">' + _P3_ICON.image + '</span></div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '</div>' +
      '<div class="p3-lower">' +
        '<div class="p3-grid">' + apps + '</div>' +
      '</div>' +
    '</div>';
}

// 第三页卡片里的文字：都可以点一下改，留空就退回占位提示
var _P3_FIELDS = {
  search:       { key: 'homeP3Search',       title: '搜索框文字',   ph: '点这里写搜索词' },
  title:        { key: 'homeP3Title',        title: '视频标题',     ph: '点这里写标题' },
  views:        { key: 'homeP3Views',        title: '播放量',       ph: '播放量' },
  comments:     { key: 'homeP3Comments',     title: '顶部评论数',   ph: '评论数' },
  time:         { key: 'homeP3Time',         title: '日期时间',     ph: '日期时间' },
  channel:      { key: 'homeP3Channel',      title: '频道名',       ph: '频道名' },
  subs:         { key: 'homeP3Subs',         title: '订阅数',       ph: '订阅数' },
  likes:        { key: 'homeP3Likes',        title: '点赞数',       ph: '点赞数' },
  shares:       { key: 'homeP3Shares',       title: '分享数',       ph: '分享数' },
  subscribe:    { key: 'homeP3Subscribe',    title: '订阅按钮文字', ph: '订阅' },
  commentsHead: { key: 'homeP3CommentsHead', title: '评论区标题',   ph: '评论区' },
  sort:         { key: 'homeP3Sort',         title: '排序文字',     ph: '排序' },
  commentTip:   { key: 'homeP3CommentTip',   title: '评论输入提示', ph: '写条评论…' }
};

function _p3Text(field) {
  var f = _P3_FIELDS[field];
  var v = f ? String(settings[f.key] || '').trim() : '';
  return { t: escapeHtml(v || (f ? f.ph : '')), ph: !v };
}

function editHomeP3Field(field) {
  var f = _P3_FIELDS[field];
  if (!f) return;
  confirmModal(f.title, '留空就显示占位提示', function (v) {
    settings[f.key] = (v || '').trim();
    saveData();
    renderHome();
  }, { input: settings[f.key] || '' });
}

function openHomeP3AvatarSheet() {
  var items = [{
    label: '<i class="fas fa-image"></i> ' + (settings.homeP3Avatar ? '更换频道头像' : '上传频道头像'),
    act: 'pick'
  }];
  if (settings.homeP3Avatar) items.push({ label: '<i class="fas fa-rotate-left"></i> 恢复默认头像', act: 'clear' });
  items.push({ label: '取消', act: 'cancel', cancel: true });

  showSheet('频道头像', items, function (act) {
    if (act === 'pick') pickHomeP3Avatar();
    else if (act === 'clear') {
      settings.homeP3Avatar = '';
      saveData();
      renderHome();
      toast('已恢复默认头像');
    }
  });
}

function pickHomeP3Avatar() {
  var input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = function () {
    var file = input.files && input.files[0];
    this.value = '';
    if (!file) return;
    if (file.size > MAX_IMAGE_SIZE) { toast('图片请小于 ' + imageLimitLabel()); return; }
    openCropper(file, 'avatar', function (dataUrl) {
      settings.homeP3Avatar = dataUrl;
      saveData();
      renderHome();
      toast('频道头像已更换');
    });
  };
  input.click();
}

// 第三页三个图框（视频区 + 右上 / 右下缩略图）：默认灰底占位，点一下可换自己的图
var _P3_IMG_SLOTS = {
  video:  { key: 'homeP3VideoImg',  title: '视频封面',   pick: '上传视频封面', kind: 'p3video' },
  thumbA: { key: 'homeP3ThumbAImg', title: '右上缩略图', pick: '上传缩略图',   kind: 'p3thumbA' },
  thumbB: { key: 'homeP3ThumbBImg', title: '右下缩略图', pick: '上传缩略图',   kind: 'p3thumbB' }
};

function openHomeP3ImgSheet(slot) {
  var cfg = _P3_IMG_SLOTS[slot];
  if (!cfg) return;
  var has = !!settings[cfg.key];
  var items = [{
    label: '<i class="fas fa-image"></i> ' + (has ? '更换图片' : cfg.pick),
    act: 'pick'
  }];
  if (has) items.push({ label: '<i class="fas fa-rotate-left"></i> 恢复默认占位图', act: 'clear' });
  items.push({ label: '取消', act: 'cancel', cancel: true });

  showSheet(cfg.title, items, function (act) {
    if (act === 'pick') pickHomeP3Img(cfg);
    else if (act === 'clear') {
      settings[cfg.key] = '';
      saveData();
      renderHome();
      toast('已恢复默认占位图');
    }
  });
}

function pickHomeP3Img(cfg) {
  var input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = function () {
    var file = input.files && input.files[0];
    this.value = '';
    if (!file) return;
    if (file.size > MAX_IMAGE_SIZE) { toast('图片请小于 ' + imageLimitLabel()); return; }
    openCropper(file, cfg.kind, function (dataUrl) {
      settings[cfg.key] = dataUrl;
      saveData();
      renderHome();
      toast(cfg.title + '已更换');
    });
  };
  input.click();
}

function renderHome() {
  var box = document.getElementById('home-scroll');
  if (!box) return;
  _ensureHomePager();

  var fit0 = document.getElementById('home-fit-0');
  if (!fit0) return;

  if (_selAnniv >= anniversaries.length) _selAnniv = 0;

  fit0.innerHTML =
    profileCardHtml() +
    '<div class="home-mid">' +
      annivHtml() +
      linkStatusHtml() +
    '</div>' +
    showcaseHtml() +
    homeBoxHtml() +
    '<div class="photo-row">' +
      polaroidHtml(2) + polaroidHtml(3) + polaroidHtml(4) + polaroidHtml(5) +
    '</div>';

  renderHomePage2();
  renderHomePage3();

  refreshLinkStatus(false);
  startLinkStatusTimer();
  startAnnivRotation();
  updateNavBadge();
  fitHomeToScreen();
}

// 主页要「一屏放下、永不滚动」：内容自然高度超过可用高度时整体等比缩小。
// 宽度同步放大到 100%/scale，缩放后仍然铺满屏幕，两侧不留缝。
// 屏幕够高（内容反而填不满）时不放大，交给 .home-box 吸收富余。
// 三页各算各的，互不影响。
function fitHomeToScreen() {
  var sc = document.getElementById('home-scroll');
  if (!sc) return;
  // 屏幕尺寸变化时 scroll-snap 会先把 scrollLeft 吸回最近的整页；用自己记的
  // 页号还原，免得转屏 / 改窗口大小后从后面的页弹回第一页。
  var keep = _homePage;

  var fits = sc.querySelectorAll('.home-fit');
  for (var f = 0; f < fits.length; f++) _fitHomeOne(fits[f]);

  var pager = document.getElementById('home-pager');
  if (pager) {
    _homePagerW = pager.clientWidth || 0;
    var pages = pager.querySelectorAll('.home-page').length || 1;
    keep = Math.max(0, Math.min(pages - 1, keep));
    _homePage = keep;
  }

  if (keep > 0 && pager) {
    var restore = function () {
      var p = document.getElementById('home-pager');
      if (!p) return;
      var w = p.clientWidth || 0;
      if (w > 0) p.scrollLeft = keep * w;
      _syncHomeDots();
    };
    restore();
    setTimeout(restore, 0);
    setTimeout(restore, 160);
  }
}

function _fitHomeOne(fit) {
  if (!fit) return;

  // 先复位：上一轮的宽度会影响本轮的换行，不复位就量不准
  fit.style.transform = 'none';
  fit.style.width = '100%';

  // 视图隐藏时量不到，等 showView('home') 再量。
  // clientHeight 含上下 padding，内容区从 padding 之内开始，可用高度要把 padding 扣掉，
  // 否则需要缩放时底部会多出 padding 那一截，字和入口会被裁掉一点。
  if (!fit.clientHeight) return;
  var fitCs = getComputedStyle(fit);
  var avail = fit.clientHeight - (parseFloat(fitCs.paddingTop) || 0) - (parseFloat(fitCs.paddingBottom) || 0);
  if (avail <= 0) return;

  // 内容自然高度（未缩放）。用 getBoundingClientRect 拿亚像素值：
  // offsetHeight 会取整，几块累加后误差足以让本该不缩的屏幕也缩 0.999。
  // 这里量的是直接子块，拍立得的 rotate 在其内部，不影响 .photo-row 自身高度。
  function natural() {
    var n = 0;
    for (var j = 0; j < fit.children.length; j++) {
      var el = fit.children[j], cs = getComputedStyle(el);
      n += el.getBoundingClientRect().height + parseFloat(cs.marginTop) + parseFloat(cs.marginBottom);
    }
    return n;
  }

  var k = 1;
  for (var i = 0; i < 5; i++) {
    var need = natural();
    if (need <= avail + 0.5) { k = 1; break; }
    var nk = avail / need;
    if (Math.abs(nk - k) < 0.001) { k = nk; break; }
    k = nk;
    fit.style.width = (100 / k) + '%';
  }

  if (k < 1) {
    fit.style.width = (100 / k) + '%';
    fit.style.transform = 'scale(' + k + ')';
  } else {
    fit.style.width = '100%';
    fit.style.transform = 'none';
  }
}

// 旋转屏幕 / 改窗口大小后重新适配
window.addEventListener('resize', fitHomeToScreen);
window.addEventListener('orientationchange', function () { setTimeout(fitHomeToScreen, 120); });
window.addEventListener('load', fitHomeToScreen);

// 状态栏 / 导航栏高度变化会改变可用高度（Capacitor 的 SystemBars 把值写在
// <html> 的内联 --safe-area-inset-* 上）。没有现成事件，这里比对这四个值，
// 变化了才重算一屏适配，避免主题切变量时反复缩放。
(function () {
  function safeSig() {
    var cs = getComputedStyle(document.documentElement);
    return [
      cs.getPropertyValue('--safe-area-inset-top'),
      cs.getPropertyValue('--safe-area-inset-bottom'),
      cs.getPropertyValue('--safe-area-inset-left'),
      cs.getPropertyValue('--safe-area-inset-right')
    ].join('|');
  }
  var lastSig = safeSig();
  try {
    new MutationObserver(function () {
      var sig = safeSig();
      if (sig === lastSig) return;
      lastSig = sig;
      fitHomeToScreen();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
  } catch (e) {}
})();

function profileCardHtml() {
  var p = homeProfile;
  return '' +
    '<div class="profile-card" data-act="profile">' +
      '<div class="pc-left">' +
        '<div class="pc-avatar">' + avatarHtml(myAvatar()) + '</div>' +
        '<div>' +
          '<div class="pc-name">' + escapeHtml(p.name || '我') + '</div>' +
          '<div class="pc-loc">' + (p.location ? '<i class="fas fa-location-dot"></i> ' + escapeHtml(p.location) : '<i class="fas fa-location-dot"></i> 点这里设置位置') + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="pc-right">' +
        '<div class="pc-expr">' + escapeHtml(p.expression || '(*^^*)') + '</div>' +
        '<div class="pc-weather" id="pc-weather" data-act="weather">' + weatherCellHtml() + '</div>' +
      '</div>' +
    '</div>';
}

// ---------- 重要日（多个 10s 自动轮换，不显示 chips） ----------
function daysUntil(dateStr) {
  var p = String(dateStr).split('-');
  if (p.length !== 3) return 0;
  var target = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  if (isNaN(target.getTime())) return 0;
  var now = new Date();
  now.setHours(0, 0, 0, 0);
  return Math.round((target - now) / 86400000);
}

// 数字与单位：纪念日=从那天起第 N 天（含起始当天，当天算 1 天）；倒数日=倒计时（当天"就是今天"，过期转"N天前"）
function annivInfo(a) {
  if (!a) return { num: 0, unit: '天' };
  if ((a.type || 'anniversary') === 'countdown') {
    var d = daysUntil(a.date);
    if (d > 0) return { num: d, unit: '天后' };
    if (d === 0) return { num: 0, unit: '就是今天' };
    return { num: Math.abs(d), unit: '天前' };
  }
  return { num: daysSinceInclusive(a.date), unit: '天' };
}

function annivHtml(animate) {
  var main = anniversaries[_selAnniv];
  var hc = getHomeContact();
  var faceA = avatarHtml(myAvatar());
  var faceB = avatarHtml(contactAvatar(hc));

  var inner = '<div class="anniv-faces">' +
    '<span class="af-ava af-me">' + faceA + '</span>' +
    '<span class="af-ava af-dream">' + faceB + '</span>' +
    '</div>';
  if (!main) {
    inner +=
      '<div class="anniv-num">0</div>' +
      '<div class="anniv-unit">天</div>' +
      '<div class="anniv-name">点这里添加重要日</div>';
  } else {
    var info = annivInfo(main);
    inner +=
      '<div class="anniv-num">' + info.num + '</div>' +
      '<div class="anniv-unit">' + info.unit + '</div>' +
      '<div class="anniv-name">' + escapeHtml(main.name) +
        ((main.type || 'anniversary') === 'countdown' ? ' · 倒数日' : '') +
      '</div>';
  }
  return '<div class="anniv-block' + (animate ? ' rot-in' : '') + '" data-act="anniv">' + inner + '</div>';
}

// 10 秒轮换（多个重要日时），轮换到哪个显示哪个
function startAnnivRotation() {
  if (_annivRotateTimer) { clearInterval(_annivRotateTimer); _annivRotateTimer = null; }
  if (anniversaries.length < 2) return;
  _annivRotateTimer = setInterval(function () {
    if (!anniversaries.length) return;
    _selAnniv = (_selAnniv + 1) % anniversaries.length;
    var block = document.querySelector('.anniv-block');
    if (block) {
      block.classList.add('anniv-fade');
      setTimeout(function () {
        var holder = document.createElement('div');
        holder.innerHTML = annivHtml(true);
        var fresh = holder.firstChild;
        if (block.parentNode) block.parentNode.replaceChild(fresh, block);
      }, 260);
    }
  }, 10000);
}

// ---------- 链接状态小组件（UI 与内容规则均对齐 chat 桌面第二页） ----------
// chat 的规则：14 条文案随机取一条，各配 1~5 颗亮心；每 1~2 小时重新随机一次
// （重摇时尽量不与上次重复），按梦角隔离存储下次切换时间。
var LINK_STATUS_LIST = [
  { text: '灵魂共鸣', level: 5 },
  { text: '魂印相契', level: 5 },
  { text: '命定归栖', level: 5 },
  { text: '心律同频', level: 4 },
  { text: '命理相缠', level: 4 },
  { text: '星轨交叠', level: 4 },
  { text: '灵栖此处', level: 4 },
  { text: '命轨渐合', level: 3 },
  { text: '潮汐同流', level: 3 },
  { text: '风缕交织', level: 3 },
  { text: '心绪时隐', level: 2 },
  { text: '冥冥相引', level: 2 },
  { text: '昼夜错频', level: 1 },
  { text: '频段游离', level: 1 }
];
var LS_MIN = 60 * 60 * 1000;    // 最短间隔 1 小时
var LS_MAX = 2 * 60 * 60 * 1000; // 最长间隔 2 小时
var _lsTimer = null;

function _linkStatusKey() {
  var hc = getHomeContact();
  return 'linkStatus' + (hc ? '_' + hc.id : '');
}

function linkStatusHtml() {
  var hearts = '';
  for (var i = 0; i < 5; i++) hearts += '<i class="fas fa-heart"></i>';
  return '' +
    '<div class="dt-linkstatus" title="链接状态">' +
      '<div class="dt-ls-label">链接状态</div>' +
      '<div class="dt-ls-text" id="dt-ls-text">共鸣中</div>' +
      '<div class="dt-ls-hearts" id="dt-ls-hearts">' + hearts + '</div>' +
    '</div>';
}

function _paintLinkStatus(idx) {
  var item = LINK_STATUS_LIST[idx] || LINK_STATUS_LIST[0];
  var textEl = document.getElementById('dt-ls-text');
  var heartsEl = document.getElementById('dt-ls-hearts');
  if (textEl) textEl.textContent = item.text;
  if (heartsEl) {
    var hs = heartsEl.querySelectorAll('i');
    for (var i = 0; i < hs.length; i++) {
      hs[i].classList.toggle('on', i < item.level);
      hs[i].classList.toggle('pulse', i < item.level && item.level <= 2);
    }
  }
}

// 读取缓存的 idx；到期或没有则重摇，并把下次切换时间一并存下
function refreshLinkStatus(force) {
  var key = _linkStatusKey();
  var data = Storage.get(key);
  var idx;
  var needRoll = !data || typeof data.idx !== 'number' || force || !data.next || Date.now() >= data.next;
  if (needRoll) {
    var prev = data ? data.idx : -1;
    do { idx = Math.floor(Math.random() * LINK_STATUS_LIST.length); }
    while (idx === prev && LINK_STATUS_LIST.length > 1);
    Storage.set(key, { idx: idx, next: Date.now() + LS_MIN + Math.random() * (LS_MAX - LS_MIN) });
  } else {
    idx = data.idx;
  }
  _paintLinkStatus(idx);
}

// 每分钟检查一次是否该换了（页面隐藏时定时器会被浏览器节流，回前台会立刻补上）
function startLinkStatusTimer() {
  if (_lsTimer) return;
  _lsTimer = setInterval(function () { refreshLinkStatus(false); }, 60 * 1000);
}

// ---------- 双展示栏（第一排梦角，第二排用户） ----------
function _resetDreamSign() {
  _dreamSignCache = '';
  var hc = getHomeContact();
  if (!hc) return;
  var pool = poolFor(hc.id);
  if (pool.length) _dreamSignCache = randomOf(pool);
  else _dreamSignCache = hc.signature || '';
}

function showcaseHtml() {
  var hc = getHomeContact();
  var html = '<div class="showcase">';

  if (hc) {
    html +=
      '<div class="sc-bar sc-dream" data-act="scDream">' +
        '<div class="sc-avatar">' + avatarHtml(contactAvatar(hc)) + '</div>' +
        '<div class="sc-info">' +
          '<div class="sc-name">' + escapeHtml(hc.name) + '</div>' +
          '<div class="sc-sign">' + escapeHtml(_dreamSignCache || '专属字卡库空空的，导入字卡后这里随机换一条') + '</div>' +
        '</div>' +
      '</div>';
  } else {
    // 没有梦角也保留这一栏的位置，避免整个展示栏突然消失
    html +=
      '<div class="sc-bar sc-dream sc-empty" data-act="scDream">' +
        '<div class="sc-avatar">' + avatarHtml(DREAM_AVATAR_PLACEHOLDER) + '</div>' +
        '<div class="sc-info">' +
          '<div class="sc-name">还没有梦角</div>' +
          '<div class="sc-sign">去消息页点右上角＋新建</div>' +
        '</div>' +
      '</div>';
  }

  html +=
    '<div class="sc-bar sc-me" data-act="scMe">' +
      '<div class="sc-avatar">' + avatarHtml(myAvatar()) + '</div>' +
      '<div class="sc-info">' +
        '<div class="sc-name">' + escapeHtml(homeProfile.name || '我') + '</div>' +
        '<div class="sc-sign">' + escapeHtml(homeProfile.signature || '点这里编辑个性签名') + '</div>' +
      '</div>' +
    '</div>';

  html += '</div>';
  return html;
}

// ---------- 大方框（中间梦角头像，长按换背景，无文字） ----------
function homeBoxHtml() {
  var hc = getHomeContact();
  var bgStyle = homeBoxBg ? ' style="background-image:url(' + homeBoxBg + ')"' : '';
  return '<div class="home-box' + (homeBoxBg ? ' has-bg' : '') + '" data-act="box"' + bgStyle + '>' +
    '<div class="hb-face">' + avatarHtml(contactAvatar(hc)) + '</div>' +
    '</div>';
}

function openBoxBgSheet() {
  var items = [];
  if (homeBoxBg) {
    items.push({ label: '<i class="fas fa-search"></i> 查看背景', act: 'view' });
    items.push({ label: '<i class="fas fa-sync"></i> 更换背景图', act: 'replace' });
    items.push({ label: '<i class="fas fa-trash-alt"></i> 删除背景', act: 'del', danger: true });
  } else {
    items.push({ label: '<i class="fas fa-image"></i> 设置方框背景图', act: 'replace' });
  }
  items.push({ label: '取消', act: 'cancel', cancel: true });
  showSheet('方框背景（长按编辑）', items, function (act) {
    if (act === 'view') openImageViewer(homeBoxBg);
    else if (act === 'replace') pickBoxBgFile();
    else if (act === 'del') { homeBoxBg = null; saveData(); renderHome(); }
  });
}

function pickBoxBgFile() {
  var input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = function () {
    var file = input.files[0];
    this.value = '';
    if (!file) return;
    if (file.size > MAX_IMAGE_SIZE) { toast('图片请小于 ' + imageLimitLabel()); return; }
    openCropper(file, 'bg', function (dataUrl) {
      homeBoxBg = dataUrl;
      saveData();
      renderHome();
      toast('背景已更换');
    });
  };
  input.click();
}

// ---------- 桌面背景 + 组件透明度 ----------
// 设置页和首页资料弹层共用这一个弹窗，避免两处各写一套
function openHomeBgEditor() {
  var old = document.getElementById('home-bg-modal');
  if (old) old.remove();

  var cur = settings.homeBgImage || '';
  var alpha = Number(settings.homeCardAlpha);
  if (!(alpha > 0)) alpha = 0.76;

  var mask = document.createElement('div');
  mask.className = 'modal-mask';
  mask.id = 'home-bg-modal';
  mask.innerHTML =
    '<div class="modal-box home-bg-box">' +
      '<div class="m-title">桌面背景</div>' +
      '<div class="hbg-thumb">' +
        (cur ? '<img src="' + escapeHtml(cur) + '" alt="">' : '<i class="fas fa-image"></i>') +
      '</div>' +
      '<div class="hbg-btns">' +
        '<button class="row-btn" id="hbg-upload"><i class="fas fa-plus"></i> 上传图片</button>' +
        (cur ? '<button class="row-btn" id="hbg-clear">清除背景</button>' : '') +
      '</div>' +
      '<div class="hbg-alpha">' +
        '<div class="hbg-alpha-lab">组件透明度 <b id="hbg-alpha-val">' +
          Math.round(alpha * 100) + '%</b></div>' +
        '<input type="range" id="hbg-alpha" min="40" max="100" step="1" value="' +
          Math.round(alpha * 100) + '">' +
        '<div class="hbg-alpha-foot">数值越小卡片越透，桌面背景越明显</div>' +
      '</div>' +
      '<div class="m-actions"><button class="m-btn-ok">完成</button></div>' +
    '</div>';
  document.body.appendChild(mask);

  var thumb = mask.querySelector('.hbg-thumb');
  function apply() { applyAppearance(); renderHome(); }

  var input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = function () {
    var file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    if (file.size > MAX_IMAGE_SIZE) { toast('图片请小于 ' + imageLimitLabel()); return; }
    // 桌面背景铺满整屏，用竖屏 9:16 预设，不跟朋友圈背景的 16:9 混用
    openCropper(file, 'homebg', function (dataUrl) {
      settings.homeBgImage = dataUrl;
      saveData();
      thumb.innerHTML = '<img src="' + escapeHtml(dataUrl) + '" alt="">';
      var clearBtn = mask.querySelector('#hbg-clear');
      if (clearBtn) clearBtn.remove();
      var b = mask.querySelector('.hbg-btns');
      if (b && !mask.querySelector('#hbg-clear')) {
        var nb = document.createElement('button');
        nb.className = 'row-btn'; nb.id = 'hbg-clear';
        nb.innerHTML = '清除背景';
        nb.onclick = clearBg;
        b.appendChild(nb);
      }
      apply();
      toast('桌面背景已更换');
    });
  };

  function clearBg() {
    settings.homeBgImage = '';
    saveData();
    thumb.innerHTML = '<i class="fas fa-image"></i>';
    var c = mask.querySelector('#hbg-clear');
    if (c) c.remove();
    apply();
    toast('已清除桌面背景');
  }

  mask.querySelector('#hbg-upload').onclick = function () { input.click(); };
  var clear0 = mask.querySelector('#hbg-clear');
  if (clear0) clear0.onclick = clearBg;

  var slider = mask.querySelector('#hbg-alpha');
  var valEl = mask.querySelector('#hbg-alpha-val');
  slider.addEventListener('input', function () {
    var v = Number(slider.value) / 100;
    valEl.textContent = slider.value + '%';
    // 先只刷 CSS 变量，拖动过程不重绘整个首页，避免卡
    document.documentElement.style.setProperty('--home-card-alpha', v);
  });
  slider.addEventListener('change', function () {
    settings.homeCardAlpha = Number(slider.value) / 100;
    saveData();
    applyAppearance();
  });

  mask.querySelector('.m-btn-ok').onclick = function () {
    settings.homeCardAlpha = Number(slider.value) / 100;
    saveData();
    applyAppearance();
    renderHome();
    mask.remove();
  };
  mask.addEventListener('click', function (e) { if (e.target === mask) mask.remove(); });
}

// ---------- 底部拍立得照片墙 ----------
function polaroidHtml(slot, extraClass) {
  var src = photoWall[slot];
  return '<div class="polaroid ' + (extraClass || '') + '" data-act="photo" data-idx="' + slot + '">' +
    '<div class="po-img">' + (src ? '<img src="' + src + '" alt="">' : '<span class="po-empty">＋</span>') +
    '</div></div>';
}

// ---------- 天数 ----------
function daysSince(dateStr) {
  var p = String(dateStr).split('-');
  if (p.length !== 3) return 0;
  var start = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  if (isNaN(start.getTime())) return 0;
  var now = new Date();
  now.setHours(0, 0, 0, 0);
  return Math.max(0, Math.round((now - start) / 86400000));
}

// 纪念日含起始当天：当天=第 1 天，明天=第 2 天；未来日期仍按 0 天显示
function daysSinceInclusive(dateStr) {
  var p = String(dateStr).split('-');
  if (p.length !== 3) return 0;
  var start = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  if (isNaN(start.getTime())) return 0;
  var now = new Date();
  now.setHours(0, 0, 0, 0);
  var diff = Math.round((now - start) / 86400000);
  return diff < 0 ? 0 : diff + 1;
}

// ---------- 个人资料卡 ----------
function openProfileSheet() {
  showSheet('个人资料', [
    { label: '<i class="fas fa-pen"></i> 改昵称', act: 'name' },
    { label: '<i class="fas fa-user"></i> 改头像', act: 'avatar' },
    { label: '<i class="fas fa-comment"></i> 改个性签名', act: 'sign' },
    { label: '<i class="fas fa-location-dot"></i> 改位置', act: 'loc' },
    { label: '<i class="fas fa-smile"></i> 改状态', act: 'expr' },
    { label: '<i class="fas fa-image"></i> 桌面背景', act: 'homebg' },
    { label: '<i class="fas fa-cloud"></i> 设置天气城市', act: 'city' },
    { label: '取消', act: 'cancel', cancel: true }
  ], function (act) {
    if (act === 'name') {
      promptModal('昵称', '', homeProfile.name, function (v) {
        homeProfile.name = v; saveData(); renderHome();
      });
    } else if (act === 'avatar') {
      pickMyAvatar(function () { renderHome(); });
    } else if (act === 'sign') {
      confirmModal('个性签名', '一句话介绍自己（留空清空）', function (v) {
        homeProfile.signature = (v || '').trim();
        saveData(); renderHome();
      }, { input: homeProfile.signature || '' });
    } else if (act === 'loc') {
      promptModal('位置', '如：维多利亚港', homeProfile.location || '', function (v) {
        homeProfile.location = v; saveData(); renderHome();
      });
    } else if (act === 'expr') {
      promptModal('状态', '如：(*^^*)  (｡♥‿♥｡)', homeProfile.expression || '', function (v) {
        homeProfile.expression = v; saveData(); renderHome();
      });
    } else if (act === 'homebg') {
      closeSheet();
      openHomeBgEditor();
    } else if (act === 'city') {
      promptWeatherCity();
    }
  });
}

// ---------- 重要日（纪念日 / 倒数日） ----------
function openAnnivSheet() {
  var main = anniversaries[_selAnniv];
  var isCount = main && (main.type || 'anniversary') === 'countdown';
  var items = [];

  if (main) {
    items.push({ label: '<i class="fas fa-sync"></i> 改类型（当前：' + (isCount ? '倒数日' : '纪念日') + '）', act: 'type' });
    items.push({ label: '<i class="fas fa-pen"></i> 改名字（' + main.name + '）', act: 'rename' });
    items.push({ label: '<i class="fas fa-calendar"></i> 改日期（' + main.date + '）', act: 'date' });
  }
  if (anniversaries.length > 1) {
    items.push({ label: '⏭ 换下一个（当前：' + (main ? main.name : '无') + '）', act: 'next' });
  }
  items.push({ label: '<i class="fas fa-plus"></i> 添加纪念日', act: 'addAnniv' });
  items.push({ label: '⏳ 添加倒数日', act: 'addCount' });
  if (main) items.push({ label: '<i class="fas fa-trash-alt"></i> 删除这个重要日', act: 'del', danger: true });
  items.push({ label: '取消', act: 'cancel', cancel: true });

  showSheet(main ? '重要日 · ' + main.name : '重要日', items, function (act) {
    if (act === 'addAnniv' || act === 'addCount') {
      var type = act === 'addCount' ? 'countdown' : 'anniversary';
      promptModal(type === 'countdown' ? '新倒数日' : '新纪念日',
        type === 'countdown' ? '起个名字（如：见面 / 生日 / 考试）' : '起个名字（如：在一起 / 认识）',
        '', function (name) {
        if (!name) return;
        askAnnivDate(function (date) {
          anniversaries.push({ id: 'a_' + Date.now(), name: name, date: date, type: type });
          _selAnniv = anniversaries.length - 1;
          saveData();
          renderHome();
          toast('已添加');
        });
      });
    } else if (act === 'type') {
      showSheet('重要日类型', [
        { label: '<i class="fas fa-calendar"></i> 纪念日 — 从那天起已经 N 天', act: 't_anniv' },
        { label: '⏳ 倒数日 — 距离那天还有 N 天', act: 't_count' },
        { label: '取消', act: 'cancel', cancel: true }
      ], function (t) {
        if (t === 't_anniv') main.type = 'anniversary';
        else if (t === 't_count') main.type = 'countdown';
        else return;
        saveData(); renderHome(); toast('已切换');
      });
    } else if (act === 'rename') {
      promptModal('改名字', '', main.name, function (v) {
        main.name = v; saveData(); renderHome();
      });
    } else if (act === 'date') {
      askAnnivDate(function (date) {
        main.date = date; saveData(); renderHome();
      }, main.date);
    } else if (act === 'next') {
      _selAnniv = (_selAnniv + 1) % anniversaries.length;
      renderHome();
    } else if (act === 'del') {
      confirmModal('删除重要日', '确定删除「' + main.name + '」吗？', function () {
        anniversaries.splice(_selAnniv, 1);
        _selAnniv = 0;
        saveData();
        renderHome();
        toast('已删除');
      }, { danger: true });
    }
  });
}

function askAnnivDate(onOk, prefill) {
  openDateWheel(onOk, prefill);
}

// ---------- 照片（2-5 拍立得照片墙；纪念日旁已换为链接状态小组件） ----------
function openPhotoSheet(slot) {
  if (!photoWall[slot]) {
    pickPhotoFile(slot);
    return;
  }
  showSheet('照片', [
    { label: '<i class="fas fa-search"></i> 查看大图', act: 'view' },
    { label: '<i class="fas fa-sync"></i> 更换照片', act: 'replace' },
    { label: '<i class="fas fa-trash-alt"></i> 删除', act: 'del', danger: true },
    { label: '取消', act: 'cancel', cancel: true }
  ], function (act) {
    if (act === 'view') openImageViewer(photoWall[slot]);
    else if (act === 'replace') pickPhotoFile(slot);
    else if (act === 'del') {
      photoWall[slot] = null;
      saveData();
      renderHome();
    }
  });
}

function pickPhotoFile(slot) {
  var input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = function () {
    var file = input.files[0];
    this.value = '';
    if (!file) return;
    if (file.size > MAX_IMAGE_SIZE) { toast('图片请小于 ' + imageLimitLabel()); return; }
    // 拍立得是方的，裁成 1:1
    openCropper(file, 'photo', function (dataUrl) {
      photoWall[slot] = dataUrl;
      saveData();
      renderHome();
    });
  };
  input.click();
}

// ---------- 第二页：胶囊文字 / 封面 / 用户名 ----------
// 第二页自己的设置弹窗：只放影响第二页的项，不和第一页的个人资料混在一起
function openP2Sheet() {
  var p = homeProfile || {};
  var hc = getHomeContact();
  showSheet('第二页设置', [
    { label: '<i class="fas fa-at"></i> 改用户名（@' + escapeHtml(p.handle || p.name || '我') + '）', act: 'handle' },
    { label: '<i class="fas fa-images"></i> 第二页封面', act: 'p2cover' },
    { label: '<i class="fas fa-tag"></i> 左边胶囊文字', act: 'cap0' },
    { label: '<i class="fas fa-tag"></i> 右边胶囊文字', act: 'cap1' },
    { label: '<i class="fas fa-user"></i> 首页梦角展示（' + escapeHtml(hc ? hc.name : '暂无梦角') + '）', act: 'dream' },
    { label: '取消', act: 'cancel', cancel: true }
  ], function (act) {
    if (act === 'handle') {
      confirmModal('用户名', '显示在第二页名字下面，留空跟随昵称', function (v) {
        homeProfile.handle = (v || '').trim().replace(/^@+/, '');
        saveData();
        renderHome();
      }, { input: homeProfile.handle || '' });
    } else if (act === 'p2cover') {
      openP2CoverSheet();
    } else if (act === 'cap0') {
      editP2Cap(0);
    } else if (act === 'cap1') {
      editP2Cap(1);
    } else if (act === 'dream') {
      openHomeDreamPicker();
    }
  });
}

function editP2Cap(idx) {
  var key = idx === 1 ? 'homeP2CapB' : 'homeP2CapA';
  confirmModal('胶囊文字', '留空就显示默认提示', function (v) {
    settings[key] = (v || '').trim();
    saveData();
    renderHome();
  }, { input: settings[key] || '' });
}

function openP2CoverSheet() {
  var items = [{ label: '<i class="fas fa-image"></i> 更换封面图', act: 'pick' }];
  if (settings.homeP2Cover) {
    items.push({ label: '<i class="fas fa-rotate-left"></i> 恢复默认封面', act: 'clear' });
  }
  items.push({ label: '取消', act: 'cancel', cancel: true });

  showSheet('第二页封面', items, function (act) {
    if (act === 'pick') pickP2Cover();
    else if (act === 'clear') {
      settings.homeP2Cover = '';
      saveData();
      renderHome();
      toast('已恢复默认封面');
    }
  });
}

function pickP2Cover() {
  var input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = function () {
    var file = input.files[0];
    this.value = '';
    if (!file) return;
    if (file.size > MAX_IMAGE_SIZE) { toast('图片请小于 ' + imageLimitLabel()); return; }
    openCropper(file, 'p2cover', function (dataUrl) {
      settings.homeP2Cover = dataUrl;
      saveData();
      renderHome();
      toast('封面图已更换');
    });
  };
  input.click();
}

// 照片专用压缩：720px / 0.75，控制 localStorage 体积
function compressPhoto(file) {
  return encodeImageFile(file, { max: 720, quality: 0.75, maxOutputBytes: 900 * 1024 });
}

// 我的头像：只支持上传图片（裁成正方形 480×480）
function pickMyAvatar(onDone) {
  var input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = function () {
    var file = input.files && input.files[0];
    this.value = '';
    if (!file) return;
    if (file.size > MAX_IMAGE_SIZE) { toast('图片请小于 ' + imageLimitLabel()); return; }
    openCropper(file, 'avatar', function (dataUrl) {
      homeProfile.avatar = dataUrl;
      saveData();
      if (typeof renderMoments === 'function') renderMoments();
      if (onDone) onDone();
      toast('头像已更换');
    });
  };
  input.click();
}

// 表情包专用压缩：必须保住透明通道。
// 表情包基本都是透明 PNG，而 compressImage 一律转 JPEG —— JPEG 没有 alpha，
// 画布的透明区会被填成黑色，表情包看上去就"破损"了。
// 这里优先用 WebP（支持透明且体积小），浏览器不支持时退回 PNG。
function compressSticker(file) {
  return encodeImageFile(file, {
    max: 480,
    quality: 0.82,
    keepAlpha: true,
    maxOutputBytes: 512 * 1024
  });
}

// 通用图片压缩
function compressImage(file, max, quality) {
  return encodeImageFile(file, {
    max: max || 1080,
    quality: typeof quality === 'number' ? quality : 0.82
  });
}

// ---------- 未读角标（导航"聊天"格） ----------
function updateNavBadge() {
  var total = contacts.reduce(function (sum, c) { return sum + (c.unread || 0); }, 0);
  var badge = document.getElementById('nav-badge-chat');
  if (badge) {
    if (total > 0) {
      badge.style.display = 'flex';
      badge.textContent = total > 99 ? '99+' : total;
    } else {
      badge.style.display = 'none';
    }
  }
  // 信件格的红点由 letters.js 维护
  if (typeof updateEnvelopeBadge === 'function') updateEnvelopeBadge();
}
