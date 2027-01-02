/* ============ 字卡传讯 · 设置页（排版参照 mochi：搜索 + 分组标签 + 图标行 + 二级子页） ============ */
/* 通用 = 主页资料/天气/外观/数据 · 聊天 = 回复设置·音效设置·首页梦角展示 · 字卡 = 基础库/专属库/拍一拍/收藏 */

var _settingsSub = null;      // null=主设置 / 'reply' / 'sfx' / 'card-*' / 'appearance' / 'ap-*'
var _poolSelContact = null;   // 专属字卡库当前梦角 id

// 字卡库（基础库 / 专属库）工具条与列表的模块级状态（重渲染后保留）
var _rlGroupFilter = null;    // null=全部 / '__ungrouped'=未分组 / 分组 id
var _rlSearch = '';           // 搜索词（实时过滤，重渲染后回填）
var _rlBatchMode = false;     // 批量管理模式
var _rlBatchSelected = [];    // 批量选中条目文本数组
var _rlLastKind = null;       // 上一次渲染的字卡库种类（base/pool/builtin），用于切换库时重置筛选
var _rlListLimit = 120;       // 内置字卡库列表一次最多渲染多少行（避免 3250 行一次塞进 DOM）
var RL_BUILTIN_LIST_PAGE = 120;
var RL_GROUP_COLORS = ['#3b82f6', '#8b5cf6', '#22c55e', '#f59e0b', '#ec4899', '#6b7280'];

// ---------- 行生成器（mochi .set-row：图标 + 标题/副标题 + 开关/值/箭头） ----------
function sRow(o) {
  var right = '';
  if (o.toggle !== undefined) {
    right = '<label class="switch"><input type="checkbox" data-set="' + o.key + '"' +
      (o.toggle ? ' checked' : '') + '><span class="knob"></span></label>';
  } else if (o.arrow) {
    right = '<span class="row-arrow">›</span>';
  } else if (o.val !== undefined) {
    right = '<span class="row-val">' + escapeHtml(String(o.val)) + '</span><span class="row-arrow">›</span>';
  } else if (o.rightHtml) {
    right = o.rightHtml;
  }
  return '<div class="set-row"' + (o.act ? ' data-act="' + o.act + '"' : '') +
    (o.id ? ' id="' + o.id + '"' : '') + (o.hide ? ' style="display:none"' : '') + '>' +
    '<span class="row-ico">' + (o.ico || '<i class="fas fa-cog"></i>') + '</span>' +
    '<span class="row-txt"><span class="row-label">' + o.label + '</span>' +
      (o.sub ? '<span class="row-sub"' + (o.subId ? ' id="' + o.subId + '"' : '') + '>' + o.sub + '</span>' : '') + '</span>' +
    right +
  '</div>';
}

function sGroup(title, rowsHtml) {
  return '<div class="set-group">' +
    (title ? '<div class="sg-lab">' + title + '</div>' : '') +
    '<div class="set-card">' + rowsHtml + '</div></div>';
}

// ---------- 用户资料卡（设置页顶部） ----------
function profileAvatarHtml() {
  return avatarHtml(myAvatar());
}

// 设置页顶部的资料卡（注意：函数名不能与 home.js 的 profileCardHtml 重名，
// 否则会互相覆盖——rules.js 后加载，会把主页顶部栏的卡片替换掉）
function settingsProfileCardHtml() {
  return '<div class="set-profile-card" id="set-profile-card">' +
    '<div class="spc-avatar" data-act="pAvatar">' + profileAvatarHtml() + '</div>' +
    '<div class="spc-main" data-act="pName">' +
      '<div class="spc-name">' + escapeHtml((homeProfile && homeProfile.name) || '我') + '</div>' +
      ((homeProfile && homeProfile.signature) ? '<div class="spc-sign">' + escapeHtml(homeProfile.signature) + '</div>' : '') +
      '<div class="spc-hint">点击头像 / 昵称即可修改</div>' +
    '</div>' +
    '<span class="spc-arrow"><i class="fas fa-chevron-right"></i></span>' +
  '</div>';
}

// ---------- 主设置页（微信式：资料卡 → 字卡库（下钻） → 通用 → 聊天 → 外观） ----------
function renderSettings(focusSection) {
  _settingsSub = null;
  var body = DOMElements.settingsBody;
  if (!body) return;

  // 快捷入口：直接下钻到「收藏的字卡」/「某梦角专属字卡库」（来自聊天信息面板）
  if (focusSection === 'favs') { renderCardFav(); return; }
  if ((focusSection || '').indexOf('pool:') === 0) {
    _poolSelContact = focusSection.slice(5);
    renderCardPool();
    return;
  }

  setSettingsHeader('设置');

  var favCount = 0;
  Object.keys(messagesByContact).forEach(function (cid) {
    (messagesByContact[cid] || []).forEach(function (m) { if (m.favorited) favCount++; });
  });

  body.innerHTML =
    // 顶部搜索（实时过滤设置行）
    '<div class="set-search"><input type="text" id="set-search-input" placeholder="搜索设置项（如 天气 / 字卡 / 音效）"></div>' +

    // 1) 用户资料卡
    '<div class="set-sec active" data-sec="profile">' +
      '<div class="set-group">' + settingsProfileCardHtml() + '</div>' +
    '</div>' +

    // 2) 字卡库（3 行下钻入口；拍一拍已并入字卡库内的分页）
    '<div class="set-sec active" data-sec="cards">' +
      sGroup('字卡库', [
        sRow({ ico: '<i class="fas fa-comment-dots"></i>', label: '基础字卡库', sub: _cardLibSummary(null), arrow: true, act: 'cardReply' }),
        sRow({ ico: '<i class="fas fa-user-group"></i>', label: '专属字卡库', sub: _cardLibSummary('pool'), arrow: true, act: 'cardPool' }),
        sRow({ ico: '<i class="fas fa-star"></i>', label: '收藏的字卡', sub: favCount + ' 条', arrow: true, act: 'cardFav' })
      ].join('')) +
    '</div>' +

    // 3) 通用设置
    '<div class="set-sec active" data-sec="basic">' +
      sGroup('通用设置', [
        sRow({ ico: '<i class="fas fa-comment"></i>', label: '个性签名', val: homeProfile.signature || '未填写', act: 'pSign' }),
        sRow({ ico: '<i class="fas fa-location-dot"></i>', label: '位置', val: homeProfile.location || '未设置', act: 'pLoc' }),
        sRow({ ico: '<i class="fas fa-smile"></i>', label: '状态', val: homeProfile.expression || '', act: 'pExpr' }),
        '<div class="set-row"><span class="row-ico"><i class="fas fa-cloud"></i></span>' +
          '<span class="row-txt"><span class="row-label">天气城市</span>' +
          '<span class="row-sub">' + (settings.weatherCity ? '当前：' + escapeHtml(settings.weatherCity) : '填城市名自动查询，如：上海') + '</span></span>' +
          '<input type="text" class="row-input" id="weather-city-input" value="' + escapeHtml(settings.weatherCity || '') + '" placeholder="城市名">' +
        '</div>',
        '<div class="set-row"><span class="row-ico"><i class="fas fa-sync"></i></span>' +
          '<span class="row-txt"><span class="row-label">天气刷新</span>' +
          '<span class="row-sub">' + (weatherNow ? escapeHtml(weatherNow.city + ' ' + weatherNow.temp + '° ' + weatherNow.desc) : '从未获取') + '</span></span>' +
          '<button class="row-btn" id="weather-refresh-btn">立即刷新</button>' +
        '</div>',
        sRow({ ico: '<i class="fas fa-database"></i>', label: '数据与存储', sub: '存储用量、图片库、聊天归档、备份与修复', arrow: true, act: 'dataPanel' }),
        sRow({ ico: '<i class="fas fa-stethoscope"></i>', label: '运行自检', sub: '检查存储、数据完整性、权限与运行异常', arrow: true, act: 'selfCheck' }),
        sRow({ ico: '<i class="fas fa-upload"></i>', label: '导出数据', sub: '字卡库、梦角、群聊与设置备份为 ZIP', arrow: true, act: 'exportData' }),
        sRow({ ico: '<i class="fas fa-download"></i>', label: '导入数据', sub: '从 JSON 或 ZIP 备份恢复', arrow: true, act: 'importData' }),
        sRow({ ico: '<i class="fas fa-exclamation-triangle"></i>', label: '重置一切', sub: '恢复到出厂状态，不可恢复', arrow: true, act: 'resetAll' })
      ].join('')) +
    '</div>' +

    // 4) 聊天设置
    '<div class="set-sec active" data-sec="chat">' +
      sGroup('聊天设置', [
        sRow({ ico: '<i class="fas fa-sliders"></i>', label: '回复设置', sub: '功能与节奏：引用/已读/撤回/红包/速度/主动发送/拼接', arrow: true, act: 'openReply' }),
        sRow({ ico: '<i class="fas fa-volume-up"></i>', label: '音效设置', sub: '消息与拍一拍音效、音量、自定义音频', arrow: true, act: 'openSfx' }),
        '<div class="set-row"><span class="row-ico"><i class="fas fa-microphone"></i></span>' +
          '<span class="row-txt"><span class="row-label">麦克风权限</span>' +
          '<span class="row-sub" id="mic-perm-sub">发语音消息需要麦克风，点右侧检查或授权</span></span>' +
          '<button class="row-btn" id="mic-perm-btn">去授权</button></div>',
        sRow({ ico: '<i class="fas fa-user"></i>', label: '首页梦角展示', sub: '主页头像对与展示栏显示哪位梦角',
          val: homeContactDisplay(), act: 'homeDream' }),
        sRow({ ico: '<i class="fas fa-image"></i>', label: '桌面背景', act: 'homeBg',
          sub: settings.homeBgImage
            ? '已自定义 · 组件 ' + Math.round((Number(settings.homeCardAlpha) || 0.76) * 100) + '% 不透明'
            : '未设置 · 组件 ' + Math.round((Number(settings.homeCardAlpha) || 0.76) * 100) + '% 不透明' })
      ].join('')) +
    '</div>' +

    // 5) 通知与保活
    '<div class="set-sec active" data-sec="notify">' +
      sGroup('通知与保活', [
        sRow({ ico: '<i class="fas fa-bell"></i>', label: '系统通知', sub: _notifySummary(), subId: 'notify-summary-sub',
          toggle: settings.notifyEnabled !== false, key: 'notifyEnabled' }),
        sRow({ ico: '<i class="fas fa-list-check"></i>', label: '通知内容', sub: _notifyKindsSummary(),
          arrow: true, act: 'openNotify' }),
        sRow({ ico: '<i class="fas fa-heart-pulse"></i>', label: '后台保活', sub: _keepAliveSummary(), subId: 'keepalive-summary-sub',
          arrow: true, act: 'openKeepAlive' })
      ].join('')) +
    '</div>';

  bindSettingsEvents();
  refreshNotifyPermissionUi();
}

// ---------- 二级子页：基础字卡库（主字卡 / 表情包 / 拍一拍） ----------
function renderCardReply() {
  _settingsSub = 'card-reply';
  var body = DOMElements.settingsBody;
  if (!body) return;
  setSettingsHeader('基础字卡库');
  var ctx = _rlCtx();
  _cardTab = normalizeCardTab('base', _cardTab);
  var tab = _cardTab;

  var mainHtml =
    _blBaseSectionHtml() +
    sGroup('基础字卡库 · 全员可用（' + replyPool.length + ' 条）',
      '<div class="kar-list" id="reply-list">' +
        _rlToolbarHtml(ctx) +
        replyListHtml() +
        '<div class="kar-add-row">' +
          '<input type="text" id="new-reply-input" placeholder="添加一条新字卡…">' +
          '<button id="add-reply-btn">添加</button>' +
        '</div>' +
      '</div>');

  var other = cardTabContent('base', tab, null);
  body.innerHTML =
    '<div class="sub-back" id="sub-back">‹ 返回设置</div>' +
    cardTabBar('base', tab) +
    (other || mainHtml);

  // 分页条任何时候都要能点；只有主字卡那一页才需要绑列表事件
  bindCardTabs(body, 'base', null, renderCardReply);
  if (!other) bindCardListEvents(body, renderCardReply);
}

// ---------- 二级子页：专属字卡库（梦角列表，联系人式排布） ----------
function renderCardPoolList() {
  _settingsSub = 'card-pool-list';
  var body = DOMElements.settingsBody;
  if (!body) return;
  setSettingsHeader('专属字卡库');

  var singles = contacts.filter(function (c) { return !isGroupContact(c); });
  var listHtml;
  if (!singles.length) {
    listHtml = '<div class="empty-hint">先新建一位梦角，专属库分区会自动生成</div>';
  } else {
    listHtml = singles.map(function (c) {
      var pool = contactReplyPools[c.id] || [];
      var groups = poolGroups[c.id] || [];
      var disabled = disabledPoolReplies[c.id] || [];
      var stk = (contactStickers[c.id] || []).length;
      var voi = (voiceLibrary[c.id] || []).length;
      var pk = contactPokes[c.id] || {};
      var pkN = (pk.partner || []).length + (pk.mine || []).length;
      var stN = (contactStatusPools[c.id] || []).length;
      return '<div class="contact-row" data-pid="' + c.id + '">' +
        '<div class="contact-avatar">' + avatarHtml(contactAvatar(c)) + '</div>' +
        '<div class="contact-mid">' +
          '<div class="contact-name">' + escapeHtml(c.name) + '</div>' +
          '<div class="contact-last">' + pool.length + ' 条字卡 · 表情包 ' + stk +
            ' · 语音条 ' + voi + ' · 拍一拍 ' + pkN + ' · 状态 ' + stN +
            (groups.length ? ' · ' + groups.length + ' 个分组' : '') +
            (disabled.length ? ' · ' + disabled.length + ' 条已屏蔽' : '') + '</div>' +
        '</div>' +
        '<span class="row-arrow">›</span>' +
      '</div>';
    }).join('');
  }

  body.innerHTML =
    '<div class="sub-back" id="sub-back">‹ 返回设置</div>' +
    sGroup('专属字卡库 · 单人可用（' + singles.length + ' 位梦角）', listHtml) +
    '<div class="pool-hint">每位梦角的专属字卡只对该梦角生效</div>';

  bindCardListEvents(body, renderCardPoolList);
}

// ---------- 三级子页：某位梦角的专属字卡库（排版同基础字卡库） ----------
function renderCardPool() {
  var body = DOMElements.settingsBody;
  if (!body) return;
  var singles = contacts.filter(function (c) { return !isGroupContact(c); });
  if (!singles.length) { toast('先新建一位梦角'); renderCardPoolList(); return; }
  if (!_poolSelContact || !singles.some(function (c) { return c.id === _poolSelContact; })) {
    _poolSelContact = (getHomeContact() && !isGroupContact(getHomeContact()))
      ? getHomeContact().id : singles[0].id;
  }
  _settingsSub = 'card-pool';
  var sel = memberById(_poolSelContact);
  setSettingsHeader(sel ? sel.name : '专属字卡库');
  _cardTab = normalizeCardTab('pool', _cardTab);
  var tab = _cardTab;

  var ctx = _rlCtx();
  var mainHtml =
    sGroup('「' + escapeHtml(sel ? sel.name : '') + '」专属（' + ctx.pool.length + ' 条）',
      '<div class="kar-list" id="pool-list">' +
        _rlToolbarHtml(ctx) +
        _rlListHtml(ctx) +
        '<div class="kar-add-row">' +
          '<input type="text" id="new-pool-input" placeholder="给这位梦角加一条字卡…">' +
          '<button id="add-pool-btn">添加</button>' +
        '</div>' +
      '</div>');

  var other = cardTabContent('pool', tab, _poolSelContact);
  body.innerHTML =
    '<div class="sub-back" id="sub-back">‹ 返回专属字卡库</div>' +
    cardTabBar('pool', tab) +
    (other || mainHtml);

  bindCardTabs(body, 'pool', _poolSelContact, renderCardPool);
  if (!other) bindCardListEvents(body, renderCardPool);
}

// ---------- 二级子页：收藏的字卡 ----------
function renderCardFav() {
  _settingsSub = 'card-fav';
  var body = DOMElements.settingsBody;
  if (!body) return;
  setSettingsHeader('收藏的字卡');

  body.innerHTML =
    '<div class="sub-back" id="sub-back">‹ 返回设置</div>' +
    sGroup('收藏的字卡', '<div class="kar-list" id="fav-list">' + favListHtml() + '</div>');

  bindCardListEvents(body, renderCardFav);
}

/* ============ 内置字卡库（基础库 · 全员可用 · 只读） ============ */
function _blSummaryText(info) {
  if (!info || !info.total) return '未加载';
  return info.enabled
    ? '已启用 · 当前可用 ' + info.available + ' / ' + info.total + ' 条（已屏蔽 ' + info.blocked + ' 条）· 所有梦角抽卡都会使用'
    : '未启用 · 共 ' + info.total + ' 条 · ' + info.groups + ' 个分组（默认关闭，开启后所有梦角抽卡都会使用）';
}

function _blStateNote(info) {
  if (!info) return '';
  return info.enabled
    ? '已启用：未被屏蔽的内置字卡正参与所有梦角的抽卡（和我的基础字卡、各梦角专属字卡一起抽取）。'
    : '未启用：下面的内置字卡当前不会参与抽卡，打开上方开关后生效。';
}

function _blToggleRowHtml(info) {
  info = info || builtinLibrarySummary();
  return '<div class="set-row" id="bl-toggle-row">' +
    '<span class="row-ico"><i class="fas fa-box-archive"></i></span>' +
    '<span class="row-txt"><span class="row-label">使用内置字卡库</span>' +
    '<span class="row-sub" id="bl-summary-sub">' + escapeHtml(_blSummaryText(info)) + '</span></span>' +
    '<label class="switch"><input type="checkbox" id="bl-enabled-toggle"' + (info.enabled ? ' checked' : '') + '><span class="knob"></span></label>' +
  '</div>';
}

// 基础字卡库主页面顶部的内置字卡库分区（整包开关 + 管理入口）
function _blBaseSectionHtml() {
  if (!builtinLibraryLoaded()) return '';
  var info = builtinLibrarySummary();
  return sGroup('内置字卡库（' + info.total + ' 条 · ' + info.groups + ' 个分组 · 默认关闭）',
      _blToggleRowHtml(info) +
      '<div class="set-row">' +
        '<span class="row-ico"><i class="fas fa-list-check"></i></span>' +
        '<span class="row-txt"><span class="row-label">管理内置字卡</span>' +
        '<span class="row-sub">只读 · 可单张或批量屏蔽；也可复制到我的基础字卡库后再自由编辑</span></span>' +
        '<button class="row-btn" id="bl-manage-btn">查看 / 屏蔽</button>' +
      '</div>') +
    '<div class="set-note">内置字卡库随应用自带，全员可用，默认关闭。开启后未被屏蔽的内置字卡会和你的基础字卡、各梦角专属字卡一起参与抽卡。' +
    '内置字卡不写入字卡导出与完整备份，只保存开关和屏蔽设置；复制到我的字卡库后会变成普通字卡。</div>';
}

function _blBindToggle(root, rerender) {
  if (!root || !root.querySelector) return;
  var t = root.querySelector('#bl-enabled-toggle');
  if (t) {
    t.addEventListener('change', function () {
      builtinReplyEnabled = !!t.checked;
      saveData();
      rerender();
      toast(builtinReplyEnabled ? '内置字卡库已启用' : '内置字卡库已关闭');
    });
  }
  var m = root.querySelector('#bl-manage-btn');
  if (m) m.addEventListener('click', function () { renderCardBuiltin(); });
}

function _blRefreshSummaryUi(root) {
  if (!root || !root.querySelector) return;
  var info = builtinLibrarySummary();
  var sub = root.querySelector('#bl-summary-sub');
  if (sub) sub.textContent = _blSummaryText(info);
  var blk = root.querySelector('#bl-blocked-count');
  if (blk) blk.textContent = String(info.blocked);
  var note = root.querySelector('#bl-state-note');
  if (note) note.textContent = _blStateNote(info);
}

// 单张屏蔽/启用后就地更新卡片样式，不整页重渲染，保留列表滚动位置和「显示更多」进度
function _blUpdateCardState(cardEl, isDisabled) {
  if (!cardEl) return;
  var txt = cardEl.querySelector('.rl-text');
  if (txt) {
    if (isDisabled) txt.classList.add('disabled');
    else txt.classList.remove('disabled');
  }
  var btn = cardEl.querySelector('.rl-act-btn[data-action="disable"]');
  if (!btn) return;
  if (isDisabled) btn.classList.add('active');
  else btn.classList.remove('active');
  btn.title = isDisabled ? '启用' : '屏蔽';
  var ico = btn.querySelector('i');
  if (ico) ico.className = 'fas fa-' + (isDisabled ? 'eye' : 'eye-slash');
}

// 复制内置字卡到用户自己的基础字卡库（replyPool），之后就是可编辑/可删除的普通字卡
function _blCopyToBase(items) {
  var list = (Array.isArray(items) ? items : [items]).filter(function (t) {
    return typeof t === 'string' && t;
  });
  var r = { added: 0, skipped: 0 };
  if (list.length) {
    r = _rlAddMany({ kind: 'base', contactId: null, pool: replyPool, groups: replyGroups, disabled: disabledReplies }, list);
  }
  if (r.added) {
    saveData();
    toast('已复制 ' + r.added + ' 条到我的基础字卡库' + (r.skipped ? '（跳过 ' + r.skipped + ' 条已有）' : ''));
  } else {
    toast(r.skipped ? ('我的基础字卡库里已有这 ' + r.skipped + ' 条') : '没有可复制的字卡');
  }
  return r;
}

// 三级子页：内置字卡库（只读：可整包开关、单张/批量屏蔽、复制到我的基础字卡库）
function renderCardBuiltin() {
  _settingsSub = 'card-builtin';
  var body = DOMElements.settingsBody;
  if (!body) return;
  setSettingsHeader('内置字卡库');
  if (!builtinLibraryLoaded()) {
    body.innerHTML = '<div class="sub-back" id="sub-back">‹ 返回基础字卡库</div>' +
      sGroup('内置字卡库', '<div class="empty-hint">内置字卡数据未加载</div>');
    var b0 = body.querySelector('#sub-back');
    if (b0) b0.addEventListener('click', function () { settingsBack(); });
    return;
  }
  var ctx = _rlCtx();
  var info = builtinLibrarySummary();
  body.innerHTML =
    '<div class="sub-back" id="sub-back">‹ 返回基础字卡库</div>' +
    sGroup('内置字卡库 · 只读（' + info.total + ' 条 · ' + info.groups + ' 个分组）', _blToggleRowHtml(info)) +
    '<div class="set-note" id="bl-state-note">' + escapeHtml(_blStateNote(info)) + '</div>' +
    sGroup('内置字卡一览（' + info.total + ' 条 · 已屏蔽 <span id="bl-blocked-count">' + info.blocked + '</span> 条）',
      '<div class="kar-list" id="builtin-list">' +
        _rlToolbarHtml(ctx) +
        _rlListHtml(ctx) +
      '</div>') +
    '<div class="set-note">内置字卡只读，不能直接编辑或删除：点眼睛图标可屏蔽/恢复单张字卡；' +
      '点复制图标（或批量复制）可把字卡复制到「我的基础字卡库」，之后就能像普通字卡一样编辑、分组或删除。屏蔽和复制都不会改动内置原包。</div>';
  _blBindToggle(body, renderCardBuiltin);
  var back = body.querySelector('#sub-back');
  if (back) back.addEventListener('click', function () { settingsBack(); });
  _rlBindListEvents(body, renderCardBuiltin, ctx);
}

// 字卡库入口的副标题：把四个分页的规模都报出来
function _cardLibSummary(kind) {
  if (kind === 'pool') {
    var singles = contacts.filter(function (c) { return !isGroupContact(c); });
    var stk = 0, voi = 0, pk = 0, st = 0;
    singles.forEach(function (c) {
      stk += (contactStickers[c.id] || []).length;
      voi += (voiceLibrary[c.id] || []).length;
      st += (contactStatusPools[c.id] || []).length;
      var rec = contactPokes[c.id] || {};
      pk += (rec.partner || []).length + (rec.mine || []).length;
    });
    return singles.length + ' 位梦角 · 表情包 ' + stk + ' · 语音条 ' + voi +
      ' · 拍一拍 ' + pk + ' · 状态 ' + st;
  }
  var blInfo = (typeof builtinLibrarySummary === 'function') ? builtinLibrarySummary() : null;
  var blPart = (blInfo && blInfo.total)
    ? (' · 内置字卡库' + (blInfo.enabled ? ('已启用 可用 ' + blInfo.available + ' 条') : '未启用'))
    : '';
  return replyPool.length + ' 条字卡' + blPart + ' · 表情包 ' + stickerLibrary.length +
    ' · 拍一拍 ' + partnerPokes.length + '/' + myPokes.length +
    ' · 状态 ' + statusLibrary.length;
}

function homeContactDisplay() {
  var hc = getHomeContact();
  return hc ? hc.name : '暂无梦角';
}

function setSettingsHeader(title, backIsSub) {
  var titleEl = document.getElementById('settings-title');
  if (titleEl) titleEl.textContent = title;
}

// ---------- 列表辅助（拍一拍/收藏） ----------
// 基础字卡库列表 HTML（委托给共用渲染器，上下文=基础库）
function replyListHtml() {
  return _rlListHtml(_rlCtx());
}

function favListHtml() {
  var favs = [];
  Object.keys(messagesByContact).forEach(function (cid) {
    (messagesByContact[cid] || []).forEach(function (m) {
      if (m.favorited) favs.push({ cid: cid, m: m });
    });
  });
  if (favs.length === 0) return '<div class="empty-hint">还没有收藏的字卡，点击消息 → 收藏</div>';
  return favs.map(function (item) {
    var c = contacts.find(function (cc) { return cc.id === item.cid; });
    return '<div class="fav-item">' +
      '<div class="fav-meta">' + escapeHtml(c ? c.name : '已删除') + ' · ' +
        (new Date(item.m.timestamp)).toLocaleDateString() + '</div>' +
      '<div class="fav-text">' + escapeHtml(item.m.text || '[图片]') + '</div>' +
      '<button class="fav-unfav" data-cid="' + item.cid + '" data-id="' + item.m.id + '">取消收藏</button>' +
    '</div>';
  }).join('');
}

/* ============ 字卡库：工具条 / 列表 / 分组 / 屏蔽 / 导入导出 ============ */

// 当前字卡库上下文：{ kind, contactId, pool, groups, disabled }
function _rlCtx() {
  var ctx;
  if (_settingsSub === 'card-builtin') {
    if (!Array.isArray(disabledReplies)) disabledReplies = [];
    ctx = {
      kind: 'builtin', contactId: null, readonly: true,
      pool: builtinLibraryReplies(),
      groups: builtinLibraryGroups(),
      disabled: disabledReplies
    };
  } else if (_settingsSub === 'card-pool') {
    var cid = _poolSelContact;
    if (!contactReplyPools[cid]) contactReplyPools[cid] = [];
    if (!poolGroups[cid]) poolGroups[cid] = [];
    if (!disabledPoolReplies[cid]) disabledPoolReplies[cid] = [];
    ctx = { kind: 'pool', contactId: cid, pool: contactReplyPools[cid], groups: poolGroups[cid], disabled: disabledPoolReplies[cid] };
  } else {
    if (!Array.isArray(replyGroups)) replyGroups = [];
    if (!Array.isArray(disabledReplies)) disabledReplies = [];
    ctx = { kind: 'base', contactId: null, pool: replyPool, groups: replyGroups, disabled: disabledReplies };
  }
  // 基础库 / 专属库 / 内置字卡库共用一套筛选/批量状态：切到另一种库时重置，避免带着上个库的筛选结果
  if (_rlLastKind !== ctx.kind) {
    _rlLastKind = ctx.kind;
    _rlSearch = '';
    _rlGroupFilter = null;
    _rlBatchMode = false;
    _rlBatchSelected = [];
    _rlListLimit = RL_BUILTIN_LIST_PAGE;
  }
  // 分组筛选若指向了当前库里不存在的分组（例如切换梦角后），自动回落为「全部」
  if (_rlGroupFilter && _rlGroupFilter !== '__ungrouped' &&
      !ctx.groups.some(function (g) { return g.id === _rlGroupFilter; })) {
    _rlGroupFilter = null;
  }
  return ctx;
}

function _rlPoolName() {
  var c = memberById(_poolSelContact);
  return c ? c.name : '梦角';
}

// 某条目所属分组（一个条目最多属于一个分组，取第一个命中）
function _rlItemGroup(ctx, item) {
  return ctx.groups.filter(function (g) { return (g.items || []).indexOf(item) !== -1; })[0] || null;
}

// 字卡条目转成可显示文本：兼容早期版本/坏备份里混进来的对象、数字、null。
// 只用于显示、搜索、导入导出；删除和编辑一律按下标定位原值，
// 避免文本里的 NUL、落单代理项在 HTML 属性中变成替换字符后对不上，怎么点都删不掉。
function _rlItemText(raw) {
  if (raw == null) return '';
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'number' || typeof raw === 'boolean') return String(raw);
  if (typeof raw === 'object') {
    if (typeof raw.text === 'string') return raw.text;
    if (typeof raw.value === 'string') return raw.value;
    if (typeof raw.name === 'string') return raw.name;
    try {
      var s = JSON.stringify(raw);
      return s === '{}' ? '' : s;
    } catch (e) { return ''; }
  }
  return String(raw);
}

// 搜索 + 分组筛选叠加后的条目列表，保留 pool 里的原始下标方便精确操作
function _rlFilteredRows(ctx) {
  var q = _rlSearch.trim().toLowerCase();
  var f = _rlGroupFilter;
  var rows = [];
  ctx.pool.forEach(function (t, i) {
    var text = _rlItemText(t);
    if (q && text.toLowerCase().indexOf(q) === -1) return;
    if (f !== null) {
      if (f === '__ungrouped') {
        if (_rlItemGroup(ctx, t)) return;
      } else {
        var g = ctx.groups.filter(function (gg) { return gg.id === f; })[0];
        if (!g || (g.items || []).indexOf(t) === -1) return;
      }
    }
    rows.push({ t: t, i: i });
  });
  return rows;
}

function _rlFiltered(ctx) {
  return _rlFilteredRows(ctx).map(function (row) { return row.t; });
}

// 当前筛选结果是否已全部选中（决定批量条上的「全选 / 全不选」文案）
function _rlVisibleAllSelected(ctx) {
  var items = _rlFiltered(ctx);
  return items.length > 0 && items.every(function (t) {
    return _rlBatchSelected.indexOf(t) !== -1;
  });
}

// 顶部工具条（搜索 + 分组筛选 + 按钮 + 批量操作条）
function _rlToolbarHtml(ctx) {
  var isBuiltin = ctx.kind === 'builtin';
  var chips =
    '<button class="rl-chip' + (_rlGroupFilter === null ? ' active' : '') + '" data-gfilter="__all">全部</button>' +
    (isBuiltin ? '' :
      '<button class="rl-chip' + (_rlGroupFilter === '__ungrouped' ? ' active' : '') + '" data-gfilter="__ungrouped">未分组</button>');
  ctx.groups.forEach(function (g) {
    var active = _rlGroupFilter === g.id;
    chips += '<button class="rl-chip' + (active ? ' active' : '') + '" data-gfilter="' + escapeHtml(g.id) + '"' +
      (active ? ' style="border-color:' + g.color + ';color:' + g.color + ';"' : '') + '>' +
      '<span class="rl-dot" style="background:' + g.color + ';"></span>' + escapeHtml(g.name) + '</button>';
  });

  var batchBar = '';
  if (_rlBatchMode) {
    if (isBuiltin) {
      var allDis = _rlBatchSelected.length > 0 && _rlBatchSelected.every(function (t) {
        return ctx.disabled.indexOf(t) !== -1;
      });
      batchBar = '<div class="rl-batch-bar">' +
          '<span class="rl-batch-count">已选 ' + _rlBatchSelected.length + ' 条</span>' +
          '<button class="rl-tool-btn" data-batch="select-all"><i class="fas fa-check-double"></i> ' +
            (_rlVisibleAllSelected(ctx) ? '全不选' : '全选') + '</button>' +
          '<button class="rl-tool-btn danger" data-batch="disable"><i class="fas fa-eye-slash"></i> ' +
            (allDis ? '批量启用' : '批量屏蔽') + '</button>' +
          '<button class="rl-tool-btn" data-batch="copy"><i class="fas fa-copy"></i> 复制到我的字卡库</button>' +
          '<button class="rl-tool-btn" data-batch="cancel">取消</button>' +
        '</div>';
    } else {
      batchBar = '<div class="rl-batch-bar">' +
          '<span class="rl-batch-count">已选 ' + _rlBatchSelected.length + ' 条</span>' +
          '<button class="rl-tool-btn" data-batch="select-all"><i class="fas fa-check-double"></i> ' +
            (_rlVisibleAllSelected(ctx) ? '全不选' : '全选') + '</button>' +
          '<button class="rl-tool-btn" data-batch="group"><i class="fas fa-folder-plus"></i> 批量分组</button>' +
          '<button class="rl-tool-btn danger" data-batch="disable"><i class="fas fa-eye-slash"></i> 批量屏蔽</button>' +
          '<button class="rl-tool-btn danger" data-batch="delete"><i class="fas fa-trash-alt"></i> 批量删除</button>' +
          '<button class="rl-tool-btn" data-batch="cancel">取消</button>' +
        '</div>';
    }
  }

  var btns = '<button class="rl-tool-btn' + (_rlBatchMode ? ' active' : '') + '" id="tb-batch-btn"><i class="fas fa-check-square"></i> ' + (_rlBatchMode ? '退出批量' : '批量管理') + '</button>' +
    (isBuiltin ? '' :
      '<button class="rl-tool-btn" id="tb-groups-btn"><i class="fas fa-folder"></i> 分组管理</button>' +
      '<button class="rl-tool-btn" id="tb-dedup-btn"><i class="fas fa-broom"></i> 一键去重</button>' +
      '<button class="rl-tool-btn" id="tb-batch-import-btn"><i class="fas fa-layer-group"></i> 批量导入</button>' +
      '<button class="rl-tool-btn" id="tb-import-btn"><i class="fas fa-upload"></i> 导入文件</button>' +
      '<button class="rl-tool-btn" id="tb-export-btn"><i class="fas fa-download"></i> 导出</button>');

  return '<div class="rl-toolbar">' +
      '<div class="rl-search-row">' +
        '<i class="fas fa-search rl-search-ico"></i>' +
        '<input id="rl-search-input" type="text" placeholder="' + (isBuiltin ? '搜索内置字卡…' : '搜索字卡…') + '" value="' + escapeHtml(_rlSearch) + '">' +
      '</div>' +
      '<div class="rl-group-chips" id="rl-group-chips">' + chips + '</div>' +
      '<div class="rl-btn-row">' + btns + '</div>' +
      batchBar +
    '</div>';
}

// 列表 HTML（基础库 / 专属库共用）；#rl-list 容器固定，内容可单独刷新
function _rlListHtml(ctx) {
  return '<div class="rl-list" id="rl-list">' + _rlListInnerHtml(ctx) + '</div>';
}

function _rlListInnerHtml(ctx) {
  var rows = _rlFilteredRows(ctx);
  if (!rows.length) {
    return '<div class="empty-hint">' +
      (_rlSearch.trim() ? '没有匹配「' + escapeHtml(_rlSearch.trim()) + '」的字卡'
        : (ctx.kind === 'builtin' ? '没有可显示的字卡' : '这里还没有字卡，添加后即可抽取')) +
      '</div>';
  }
  if (ctx.kind === 'builtin') {
    // 内置字卡有 3000+ 条：分页渲染，避免一次塞进太多 DOM 节点卡顿
    var total = rows.length;
    var shown = Math.min(total, Math.max(1, _rlListLimit));
    var html = rows.slice(0, shown).map(function (row) { return _rlCardHtml(ctx, row.t, row.i); }).join('');
    if (total > shown) {
      html += '<button type="button" class="rl-tool-btn rl-load-more" id="rl-load-more">' +
        '<i class="fas fa-angle-down"></i> 显示更多（已显示 ' + shown + ' / ' + total + ' 条）</button>';
    }
    return html;
  }
  return rows.map(function (row) { return _rlCardHtml(ctx, row.t, row.i); }).join('');
}

function _rlCardHtml(ctx, t, idx) {
  var isBuiltin = ctx.kind === 'builtin';
  var label = _rlItemText(t);
  var isDisabled = ctx.disabled.indexOf(t) !== -1;
  var selected = _rlBatchSelected.indexOf(t) !== -1;
  var g = _rlItemGroup(ctx, t);
  var badge = g
    ? '<span class="rl-group-badge" style="background:' + g.color + '22;color:' + g.color + ';border-color:' + g.color + '55;">' +
        '<span class="rl-dot" style="background:' + g.color + ';"></span>' + escapeHtml(g.name) + '</span>'
    : '';
  var check = _rlBatchMode
    ? '<span class="rl-batch-check' + (selected ? ' checked' : '') + '">' + (selected ? '<i class="fas fa-check"></i>' : '') + '</span>'
    : '';
  var actions = _rlBatchMode ? '' :
    isBuiltin
      ? ('<div class="rl-card-actions">' +
          '<button class="rl-act-btn' + (isDisabled ? ' active' : '') + '" data-action="disable" title="' + (isDisabled ? '启用' : '屏蔽') + '"><i class="fas fa-' + (isDisabled ? 'eye' : 'eye-slash') + '"></i></button>' +
          '<button class="rl-act-btn" data-action="copy" title="复制到我的字卡库"><i class="fas fa-copy"></i></button>' +
        '</div>')
      : ('<div class="rl-card-actions">' +
          '<button class="rl-act-btn' + (isDisabled ? ' active' : '') + '" data-action="disable" title="' + (isDisabled ? '启用' : '屏蔽') + '"><i class="fas fa-' + (isDisabled ? 'eye' : 'eye-slash') + '"></i></button>' +
          '<button class="rl-act-btn" data-action="tag" title="分组"><i class="fas fa-tag"></i></button>' +
          '<button class="rl-act-btn" data-action="edit" title="编辑"><i class="fas fa-pen"></i></button>' +
          '<button class="rl-act-btn danger" data-action="delete" title="删除"><i class="fas fa-trash-alt"></i></button>' +
        '</div>');
  return '<div class="rl-card' + (selected ? ' rl-selected' : '') + '"' +
      ' data-item="' + escapeHtml(label) + '" data-idx="' + (typeof idx === 'number' ? idx : -1) + '">' +
      check +
      '<div class="rl-text' + (isDisabled ? ' disabled' : '') + '">' + escapeHtml(label) + badge + '</div>' +
      actions +
    '</div>';
}

// 只重渲染列表内容（搜索实时过滤时用，避免输入框失焦、保留 #rl-list 事件监听）
function _rlRenderListOnly(body, ctx) {
  var list = body.querySelector('#rl-list');
  if (!list) return;
  list.innerHTML = _rlListInnerHtml(ctx);
}

// ---- 单条操作 ----
function _rlToggleDisable(item, ctx, rerender) {
  var i = ctx.disabled.indexOf(item);
  if (i === -1) { ctx.disabled.push(item); toast('已屏蔽（不会再被抽取）'); }
  else { ctx.disabled.splice(i, 1); toast('已启用'); }
  saveData(); rerender();
}

// 按池内下标删除（单张卡片的删除按钮走这里）。
// 不依赖文本回读，NUL、落单代理项、对象条目都能精确删掉当前这一张。
function _rlDeleteAt(ctx, idx) {
  if (!(idx >= 0 && idx < ctx.pool.length)) return false;
  var item = ctx.pool[idx];
  ctx.pool.splice(idx, 1);
  // 还有同值条目时保留分组/屏蔽引用；最后一个删掉后再一起清理
  if (ctx.pool.indexOf(item) !== -1) return true;
  ctx.groups.forEach(function (g) {
    if (!Array.isArray(g.items)) return;
    for (var i = g.items.length - 1; i >= 0; i--) {
      if (g.items[i] === item) g.items.splice(i, 1);
    }
  });
  for (var j = ctx.disabled.length - 1; j >= 0; j--) {
    if (ctx.disabled[j] === item) ctx.disabled.splice(j, 1);
  }
  return true;
}

// 按值删除（批量删除走这里）：选中一个值就清掉池里所有同值条目
function _rlDeleteItem(item, ctx) {
  for (var k = ctx.pool.length - 1; k >= 0; k--) {
    if (ctx.pool[k] === item) ctx.pool.splice(k, 1);
  }
  ctx.groups.forEach(function (g) {
    if (g.items) {
      for (var i = g.items.length - 1; i >= 0; i--) { if (g.items[i] === item) g.items.splice(i, 1); }
    }
  });
  for (var j = ctx.disabled.length - 1; j >= 0; j--) { if (ctx.disabled[j] === item) ctx.disabled.splice(j, 1); }
}

// 一键去重（对齐 chat）：保留首次出现的写法，去掉归一化后重复的条目
function _rlDedupe(ctx, rerender) {
  var kept = Object.create(null);       // 归一化 → 保留的原文
  var nextPool = [];
  var removed = 0;
  ctx.pool.forEach(function (raw) {
    // 顺手把坏存档里的对象/数字条目转成字符串，空条目直接清掉
    var t = _rlItemText(raw).trim();
    if (!t) { removed++; return; }
    var key = _rlNormText(t);
    if (kept[key]) { removed++; return; }
    kept[key] = t;
    nextPool.push(t);
  });
  ctx.pool.length = 0;
  nextPool.forEach(function (t) { ctx.pool.push(t); });

  // 分组 / 屏蔽里的重复项一起清掉；指向重复写法的引用改到保留的那一条
  ctx.groups.forEach(function (g) {
    if (!Array.isArray(g.items)) { g.items = []; return; }
    var seen = Object.create(null);
    var next = [];
    g.items.forEach(function (it) {
      var key = _rlNormText(_rlItemText(it));
      if (seen[key]) return;
      seen[key] = true;
      next.push(kept[key] || it);
    });
    g.items = next;
  });
  var dseen = Object.create(null);
  var nextDisabled = [];
  ctx.disabled.forEach(function (it) {
    var key = _rlNormText(_rlItemText(it));
    if (dseen[key]) { removed++; return; }
    dseen[key] = true;
    nextDisabled.push(kept[key] || it);
  });
  ctx.disabled.length = 0;
  nextDisabled.forEach(function (t) { ctx.disabled.push(t); });

  _rlBatchSelected = [];
  saveData();
  rerender();
  toast(removed ? ('已清理 ' + removed + ' 条重复字卡') : '没有重复字卡');
}

function _rlEditItem(item, ctx, rerender) {
  var idx = ctx.pool.indexOf(item);
  if (idx === -1) return;
  var old = _rlItemText(item);
  promptModal('编辑字卡', '', old, function (val) {
    var v = String(val == null ? '' : val).trim();
    if (!v || v === old) return;
    ctx.pool[idx] = v;
    ctx.groups.forEach(function (g) {
      if (g.items) g.items = g.items.map(function (t) { return t === item ? v : t; });
    });
    var di = ctx.disabled.indexOf(item);
    if (di !== -1) ctx.disabled[di] = v;
    saveData(); rerender();
  });
}

function _rlOpenItemGroupPicker(item, ctx, rerender) {
  if (!ctx.groups.length) {
    confirmModal('还没有分组', '是否立即创建一个分组？', function () { _rlShowGroupEditor(ctx, rerender); });
    return;
  }
  var current = _rlItemGroup(ctx, item);
  var items = [{ label: (current ? '　' : '✓ ') + '未分组', act: 'grp_none' }];
  ctx.groups.forEach(function (g) {
    items.push({ label: (current && current.id === g.id ? '✓ ' : '　') + escapeHtml(g.name), act: 'grp_' + g.id });
  });
  items.push({ label: '取消', act: 'cancel', cancel: true });
  showSheet('选择分组', items, function (act) {
    if (act === 'cancel') return;
    ctx.groups.forEach(function (g) {
      if (g.items) g.items = g.items.filter(function (t) { return t !== item; });
    });
    if (act !== 'grp_none' && act.indexOf('grp_') === 0) {
      var gid = act.slice(4);
      var g = ctx.groups.filter(function (gg) { return String(gg.id) === String(gid); })[0];
      if (g) { if (!g.items) g.items = []; g.items.push(item); }
    }
    saveData(); rerender();
    toast('已更新分组');
  });
}

// 批量分组：把选中的所有字卡移到同一分组（或取消分组）
function _rlBatchGroup(ctx, rerender) {
  var count = _rlBatchSelected.length;
  if (!count) { toast('请先选择字卡'); return; }
  var items = [{ label: '未分组', act: 'grp_none' }];
  ctx.groups.forEach(function (g) {
    items.push({
      label: '<span class="rl-dot" style="background:' + g.color + ';"></span> ' + escapeHtml(g.name),
      act: 'grp_' + g.id
    });
  });
  items.push({ label: '＋ 新建分组…', act: 'grp_new' });
  items.push({ label: '取消', act: 'cancel', cancel: true });
  showSheet('批量分组（已选 ' + count + ' 条）', items, function (act) {
    if (act === 'cancel') return;
    if (act === 'grp_new') {
      promptModal('新建分组', '分组名', '', function (name) {
        name = (name || '').trim();
        if (!name) return;
        var color = RL_GROUP_COLORS[Math.floor(Math.random() * RL_GROUP_COLORS.length)];
        var group = { id: 'rg-' + Date.now(), name: name, color: color, items: [] };
        ctx.groups.push(group);
        _rlApplyBatchGroup(ctx, group, rerender);
      });
      return;
    }
    var group = null;
    if (act !== 'grp_none') {
      var gid = act.slice(4);
      group = ctx.groups.filter(function (g) { return String(g.id) === String(gid); })[0] || null;
    }
    _rlApplyBatchGroup(ctx, group, rerender);
  });
}

// 逐条从所有分组里摘出，再放进目标分组，保证一条字卡最多属于一个分组
function _rlApplyBatchGroup(ctx, group, rerender) {
  var sel = _rlBatchSelected.slice();
  if (!sel.length) return;
  sel.forEach(function (t) {
    ctx.groups.forEach(function (g) {
      if (g.items) g.items = g.items.filter(function (x) { return x !== t; });
    });
    if (group) {
      if (!group.items) group.items = [];
      group.items.push(t);
    }
  });
  _rlBatchSelected = [];
  _rlBatchMode = false;
  saveData(); rerender();
  toast(group ? '已把 ' + sel.length + ' 条移到「' + group.name + '」' : '已取消 ' + sel.length + ' 条的分组');
}

// ---- 分组管理 ----
function _rlShowGroupManager(ctx, rerender) {
  var items = ctx.groups.map(function (g) {
    return {
      label: '<span class="rl-dot" style="background:' + g.color + ';"></span> ' + escapeHtml(g.name) +
        '（' + (g.items ? g.items.length : 0) + '）',
      act: 'g_' + ctx.groups.indexOf(g)
    };
  });
  if (!items.length) items.push({ label: '还没有分组', act: 'noop' });
  items.push({ label: '＋ 新建分组', act: 'g_add' });
  items.push({ label: '取消', act: 'cancel', cancel: true });
  showSheet('分组管理', items, function (act) {
    if (act === 'cancel' || act === 'noop') return;
    if (act === 'g_add') { _rlShowGroupEditor(ctx, rerender); return; }
    if (act.indexOf('g_') === 0) {
      var g = ctx.groups[parseInt(act.slice(2), 10)];
      if (g) _rlGroupEditorSheet(g, ctx, rerender);
    }
  });
}

function _rlGroupEditorSheet(group, ctx, rerender) {
  showSheet(group.name, [
    { label: '重命名', act: 'rename' },
    { label: '更改颜色', act: 'color' },
    { label: '删除分组', act: 'delete', danger: true },
    { label: '取消', act: 'cancel', cancel: true }
  ], function (act) {
    if (act === 'rename') {
      promptModal('重命名分组', '', group.name, function (v) {
        group.name = v; saveData(); rerender(); toast('已重命名');
      });
    } else if (act === 'color') {
      _rlPickGroupColor(group, ctx, rerender);
    } else if (act === 'delete') {
      confirmModal('删除分组', '删除「' + group.name + '」？只会解散分组，不会删除字卡。', function () {
        var i = ctx.groups.indexOf(group);
        if (i !== -1) ctx.groups.splice(i, 1);
        if (_rlGroupFilter === group.id) _rlGroupFilter = null;
        saveData(); rerender(); toast('分组已删除');
      }, { danger: true });
    }
  });
}

function _rlPickGroupColor(group, ctx, rerender) {
  var items = RL_GROUP_COLORS.map(function (c) {
    return { label: (group.color === c ? '✓ ' : '　') + '<span class="rl-dot" style="background:' + c + ';"></span> ' + c, act: 'c_' + c.slice(1) };
  });
  items.push({ label: '取消', act: 'cancel', cancel: true });
  showSheet('选择颜色', items, function (act) {
    if (act === 'cancel') return;
    group.color = '#' + act.slice(2);
    saveData(); rerender(); toast('颜色已更新');
  });
}

function _rlShowGroupEditor(ctx, rerender) {
  promptModal('新建分组', '分组名', '', function (name) {
    var color = RL_GROUP_COLORS[Math.floor(Math.random() * RL_GROUP_COLORS.length)];
    ctx.groups.push({ id: 'rg-' + Date.now(), name: name, color: color, items: [] });
    saveData(); rerender(); toast('分组已创建');
  });
}

// ---- 批量导入：先选目标分组（可直接新建），再粘贴每行一条 ----
// 「不分组」保持原来的直接入库；选了分组就把这批字卡统一移进该分组。
function _rlPickBatchImportGroup(ctx, rerender) {
  var items = [{ label: '不分组（直接导入）', act: 'grp_none' }];
  ctx.groups.forEach(function (g) {
    items.push({
      label: '<span class="rl-dot" style="background:' + g.color + ';"></span> ' + escapeHtml(g.name) +
        '（' + (g.items ? g.items.length : 0) + '）',
      act: 'grp_' + g.id
    });
  });
  items.push({ label: '＋ 新建分组…', act: 'grp_new' });
  items.push({ label: '取消', act: 'cancel', cancel: true });
  showSheet('批量导入到哪个分组', items, function (act) {
    if (act === 'cancel') return;
    if (act === 'grp_new') {
      promptModal('新建分组', '分组名', '', function (name) {
        name = (name || '').trim();
        if (!name) return;
        var color = RL_GROUP_COLORS[Math.floor(Math.random() * RL_GROUP_COLORS.length)];
        // 先不挂进库：用户取消粘贴时不会留下一个空分组，确定导入后再加进去
        var group = { id: 'rg-' + Date.now(), name: name, color: color, items: [] };
        _rlBatchImportInto(ctx, group, rerender, true);
      });
      return;
    }
    var group = null;
    if (act !== 'grp_none') {
      var gid = act.slice(4);
      group = ctx.groups.filter(function (g) { return String(g.id) === String(gid); })[0] || null;
    }
    _rlBatchImportInto(ctx, group, rerender, false);
  });
}

function _rlBatchImportInto(ctx, group, rerender, isNewGroup) {
  var title = ctx.kind === 'pool' ? ('批量导入 · ' + _rlPoolName() + ' 的专属库') : '批量导入字卡库';
  if (group) title += ' → ' + group.name;
  batchImportModal(title, '', function (lines) {
    var r = _rlAddMany(ctx, lines);
    var moved = group ? _rlMoveLinesToGroup(ctx, group, lines) : 0;
    if (isNewGroup && group && (r.added || moved)) ctx.groups.push(group);
    saveData(); rerender();
    if (!r.added && !moved) {
      toast(r.skipped ? ('没有新字卡，已跳过 ' + r.skipped + ' 条重复') : '没有可导入的内容');
      return;
    }
    toast(group
      ? ('已导入 ' + r.added + ' 条到「' + group.name + '」' +
          (moved > r.added ? '，另有 ' + (moved - r.added) + ' 条已有字卡一起归入' : '') +
          (r.skipped ? '，跳过 ' + r.skipped + ' 条重复' : ''))
      : ('已导入 ' + r.added + ' 条' + (r.skipped ? '，跳过 ' + r.skipped + ' 条重复' : '')));
  });
}

// 把一批文本（每行一条）统一归到目标分组。
// 一条字卡只属于一个分组：先从其他分组摘出，再以字卡库里的原写法加入目标分组。
// 返回实际归组的条目数（含本来就在目标分组里的）。
function _rlMoveLinesToGroup(ctx, group, lines) {
  var keys = Object.create(null);
  (lines || []).forEach(function (raw) {
    var key = _rlNormText(_rlItemText(raw));
    if (key) keys[key] = true;
  });
  if (!Object.keys(keys).length) return 0;

  var touched = Object.create(null);
  // 从所有分组（含目标分组）摘出同值条目，后面按字卡库原写法统一补回
  ctx.groups.forEach(function (g) {
    if (!Array.isArray(g.items)) { g.items = []; return; }
    for (var i = g.items.length - 1; i >= 0; i--) {
      var k = _rlNormText(_rlItemText(g.items[i]));
      if (keys[k]) { g.items.splice(i, 1); touched[k] = true; }
    }
  });
  if (!Array.isArray(group.items)) group.items = [];
  // 池里的实际写法优先；只补池里确实存在的条目
  ctx.pool.forEach(function (raw) {
    var t = _rlItemText(raw).trim();
    var k = _rlNormText(t);
    if (!k || !keys[k]) return;
    if (group.items.some(function (it) { return _rlNormText(_rlItemText(it)) === k; })) return;
    group.items.push(t);
    touched[k] = true;
  });
  return Object.keys(touched).length;
}

// ---- 文件导入 ----
// chat（ChatApp）自定义回复导出的字卡备份：
// { appName:'ChatApp', modules:['replies','groups'], customReplies:[...], customReplyGroups:[{name,color,items}] }
// 旧版 chat-export 也用同样的 customReplies / customReplyGroups 字段，所以一并识别。
function _rlChatCardsPayload(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  if (data.app === 'zikka-chuanxun') return null;   // 本项目完整备份，不当成 chat 字卡
  var hasReplies = Array.isArray(data.customReplies);
  var hasGroups = Array.isArray(data.customReplyGroups);
  if (!hasReplies && !hasGroups) return null;
  return {
    replies: hasReplies ? data.customReplies : [],
    groups: hasGroups ? data.customReplyGroups : []
  };
}

// 把各种来源的文件内容统一成 { replies, groups }
function _rlImportPayload(data) {
  var chat = _rlChatCardsPayload(data);
  if (chat) return chat;
  if (Array.isArray(data)) return { replies: data, groups: [] };
  if (data && typeof data === 'object') {
    return {
      replies: Array.isArray(data.replies) ? data.replies : [],
      groups: Array.isArray(data.groups) ? data.groups : []
    };
  }
  return { replies: [], groups: [] };
}

// 去重归一化：忽略首尾空白、连续空白和大小写（对齐 chat 的 normalizeStringStrict）
function _rlNormText(s) {
  return String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' ');
}

// 批量加字卡：只保留库里没有的新条目（同一条输入内部也去重），返回新增 / 跳过数量
function _rlAddMany(ctx, list) {
  var seen = Object.create(null);
  ctx.pool.forEach(function (t) { seen[_rlNormText(t)] = true; });
  var added = 0;
  var skipped = 0;
  (list || []).forEach(function (raw) {
    var t = _rlItemText(raw).trim();
    if (!t) return;
    var key = _rlNormText(t);
    if (seen[key]) { skipped++; return; }
    seen[key] = true;
    ctx.pool.push(t);
    added++;
  });
  return { added: added, skipped: skipped };
}

function _rlImportJson(data, ctx) {
  var payload = _rlImportPayload(data);
  var added = 0;
  var skipped = 0;
  var addedGroups = 0;
  var seen = Object.create(null);
  ctx.pool.forEach(function (t) { seen[_rlNormText(t)] = true; });
  var push = function (t) {
    t = _rlItemText(t).trim();
    if (!t) return;
    var key = _rlNormText(t);
    if (seen[key]) { skipped++; return; }
    seen[key] = true;
    ctx.pool.push(t);
    added++;
  };
  var groupItems = [];

  payload.groups.forEach(function (g, gi) {
    if (!g || typeof g !== 'object' || !g.name) return;
    var name = String(g.name).trim();
    if (!name) return;
    var exist = ctx.groups.filter(function (gg) { return gg.name === name; })[0];
    if (!exist) {
      var id = (typeof g.id === 'string' && g.id &&
        !ctx.groups.some(function (gg) { return String(gg.id) === String(g.id); }))
        ? g.id
        : ('rg-' + Date.now() + '-' + gi + '-' + Math.floor(Math.random() * 1000));
      exist = {
        id: id,
        name: name,
        color: (typeof g.color === 'string' && g.color) ? g.color : RL_GROUP_COLORS[ctx.groups.length % RL_GROUP_COLORS.length],
        items: []
      };
      ctx.groups.push(exist);
      addedGroups++;
    }
    if (!Array.isArray(exist.items)) exist.items = [];
    var groupSeen = Object.create(null);
    exist.items.forEach(function (it) { groupSeen[_rlNormText(it)] = true; });
    (Array.isArray(g.items) ? g.items : []).forEach(function (it) {
      if (typeof it !== 'string') return;
      var t = it.trim();
      if (!t) return;
      var key = _rlNormText(t);
      if (!groupSeen[key]) { groupSeen[key] = true; exist.items.push(t); }
      // 分组里出现、但主字卡列表里没有的条目也补进池，保证可抽取
      if (groupItems.indexOf(t) === -1) groupItems.push(t);
    });
  });

  payload.replies.forEach(function (r) {
    if (typeof r === 'string') push(r);
  });
  // 主字卡之后补上只存在于分组里的条目，尽量保持备份里的顺序
  groupItems.forEach(push);

  return { added: added, groups: addedGroups, skipped: skipped };
}

// ---- Word (.docx) 字卡导入 ----
// .docx 本质是 zip 包，正文在 word/document.xml；每个段落（w:p）拆成一行，空行忽略，每行一条字卡。
function _docxDecodeEntities(s) {
  return String(s == null ? '' : s).replace(/&#x([0-9a-f]+);/gi, function (m, h) {
    var n = parseInt(h, 16);
    return (n > 0 && n <= 0x10ffff) ? String.fromCodePoint(n) : '';
  }).replace(/&#(\d+);/g, function (m, d) {
    var n = parseInt(d, 10);
    return (n > 0 && n <= 0x10ffff) ? String.fromCodePoint(n) : '';
  }).replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

function _docxParagraphText(p) {
  var out = '';
  (function walk(node) {
    for (var c = node.firstChild; c; c = c.nextSibling) {
      if (!c || c.nodeType !== 1) continue;
      var name = String(c.localName || c.nodeName || '').replace(/^.*:/, '');
      // 嵌套段落（文本框等）由外层段落列表单独处理；删除修订不导入
      if (name === 'p' || name === 'del' || name === 'moveFrom') continue;
      if (name === 't') { out += c.textContent || ''; continue; }
      if (name === 'tab') { out += '\t'; continue; }
      if (name === 'br' || name === 'cr') { out += '\n'; continue; }
      if (name === 'noBreakHyphen') { out += '-'; continue; }
      walk(c);
    }
  })(p);
  return out;
}

function _docxXmlToLines(xml) {
  var lines = [];
  var push = function (s) {
    s = String(s == null ? '' : s).replace(/\u00a0/g, ' ').trim();
    if (s) lines.push(s);
  };
  var text = String(xml == null ? '' : xml).replace(/^\uFEFF/, '');
  var doc = null;
  try {
    if (typeof DOMParser !== 'undefined') doc = new DOMParser().parseFromString(text, 'application/xml');
  } catch (e) { doc = null; }
  var bad = !doc || !doc.documentElement ||
    String(doc.documentElement.nodeName || '').toLowerCase() === 'parsererror' ||
    (doc.getElementsByTagName && doc.getElementsByTagName('parsererror').length > 0);
  if (!bad) {
    var paras = doc.getElementsByTagNameNS
      ? doc.getElementsByTagNameNS('*', 'p')
      : doc.getElementsByTagName('w:p');
    if (!paras || !paras.length) paras = doc.getElementsByTagName('w:p');
    for (var i = 0; i < paras.length; i++) {
      String(_docxParagraphText(paras[i])).split(/\r?\n/).forEach(push);
    }
    return lines;
  }
  // 没有 DOMParser 或 XML 不合法时退回正则提取
  var clean = text.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<w:(?:del|moveFrom)\b[\s\S]*?<\/w:(?:del|moveFrom)>/gi, '');
  var pRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/gi;
  var pm;
  while ((pm = pRe.exec(clean))) {
    var inner = pm[1], buf = '';
    inner.replace(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:(br|cr)\b[^>]*\/?>|<w:tab\b[^>]*\/?>/gi,
      function (all, t, br) {
        if (typeof t === 'string') buf += _docxDecodeEntities(t);
        else if (br) buf += '\n';
        else buf += '\t';
        return '';
      });
    buf.split(/\r?\n/).forEach(push);
  }
  return lines;
}

function _isDocxImportFile(file) {
  if (!file) return false;
  return /\.docx$/i.test(String(file.name || '')) ||
    /wordprocessingml\.document/i.test(String(file.type || ''));
}

function _readDocxImportLines(file) {
  var readBuf = (file && typeof file.arrayBuffer === 'function')
    ? file.arrayBuffer()
    : new Promise(function (resolve, reject) {
        var r = new FileReader();
        r.onload = function () { resolve(r.result); };
        r.onerror = function () { reject(r.error || new Error('读取失败')); };
        r.readAsArrayBuffer(file);
      });
  return Promise.resolve(readBuf).then(function (buf) {
    var bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    if (!bytes || bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      return Promise.reject(new Error('不是有效的 .docx 文档'));
    }
    if (typeof JSZip === 'undefined') {
      return Promise.reject(new Error('当前环境不支持读取 Word 文档'));
    }
    return JSZip.loadAsync(bytes).then(function (zip) {
      var entry = zip.file(/(^|\/)word\/document\.xml$/i)[0];
      if (!entry) throw new Error('Word 文档里没有正文');
      return entry.async('string');
    }).then(function (xml) {
      var lines = _docxXmlToLines(xml);
      if (!lines.length) throw new Error('Word 文档里没有可导入的文字');
      return lines;
    });
  });
}

function _rlShowImportResult(result, rerender) {
  saveData(); rerender();
  if (!result.added && !result.groups) {
    toast(result.skipped ? ('没有新字卡，已跳过 ' + result.skipped + ' 条重复') : '文件里没有可导入的字卡');
    return;
  }
  toast('已导入 ' + result.added + ' 条字卡' +
    (result.skipped ? '（跳过 ' + result.skipped + ' 条重复）' : '') +
    (result.groups ? '、' + result.groups + ' 个分组' : ''));
}

function _rlImportFile(ctx, rerender) {
  var input = document.createElement('input');
  input.type = 'file';
  input.id = 'rl-file-input';
  input.accept = '.txt,.json,.docx,text/plain,application/json,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  input.onchange = function () {
    var file = input.files[0];
    if (!file) return;
    if (/\.doc$/i.test(String(file.name || ''))) {
      toast('仅支持 .docx 格式的 Word 文档（不支持旧版 .doc），请另存为 .docx 后再导入');
      return;
    }
    if (_isDocxImportFile(file)) {
      _readDocxImportLines(file).then(function (lines) {
        // Word 里每段一条，自动去重：已经有的、重复的行都跳过
        _rlShowImportResult(_rlAddMany(ctx, lines), rerender);
      }, function (e) {
        toast('文件解析失败' + (e && e.message ? '：' + e.message : ''));
      });
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var text = String(reader.result || '').replace(/^\uFEFF/, '');
        var head = text.trim().charAt(0);
        // 不只看扩展名：chat 的字卡备份即使被改名成 .txt，也按 JSON 解析
        var isJson = /\.json$/i.test(file.name) || head === '{' || head === '[';
        var result = { added: 0, groups: 0, skipped: 0 };
        if (isJson) {
          result = _rlImportJson(JSON.parse(text), ctx);
        } else {
          // 纯文本（每行一条）也自动去重：已经有的、重复的行都跳过
          result = _rlAddMany(ctx, text.split(/\r?\n/));
        }
        _rlShowImportResult(result, rerender);
      } catch (e) {
        toast('文件解析失败');
      }
    };
    reader.readAsText(file);
  };
  input.click();
}

// ---- 导出 ----
function _rlExportStamp() {
  var d = new Date();
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  return '' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate());
}

function _rlExportFilename(ctx, groupLabel) {
  var stamp = _rlExportStamp();
  if (ctx.kind === 'pool') {
    return '专属字卡库-' + _rlPoolName() + '-' + (groupLabel ? groupLabel + '-' : '') + stamp + '.json';
  }
  return '字卡库-' + (groupLabel ? groupLabel + '-' : '') + stamp + '.json';
}

// 全量导出：当前字卡库的全部字卡与分组（保持原有导出格式）
function _rlExport(ctx) {
  var data = {
    app: 'zikka-chuanxun',
    version: VERSION,
    type: 'reply-library',
    exportedAt: new Date().toISOString(),
    replies: ctx.pool.slice(),
    groups: ctx.groups.map(function (g) {
      return { id: g.id, name: g.name, color: g.color, items: (g.items || []).slice() };
    })
  };
  var fname = _rlExportFilename(ctx, '');
  var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  // 统一走真实落盘入口：Android 用原生 ExportPlugin 写「下载/Kismet」，失败会明确提示
  _saveExportBlob(blob, fname);
}

// 取某个分组里仍存在于字卡库的条目，按字卡库原顺序去重；已删除的旧引用不带出
function _rlExportGroupCards(ctx, group) {
  var refs = (group && Array.isArray(group.items)) ? group.items : [];
  var out = [];
  (ctx.pool || []).forEach(function (t) {
    if (refs.indexOf(t) === -1) return;
    if (out.indexOf(t) !== -1) return;
    out.push(t);
  });
  return out;
}

// 把多个分组安全地拼进文件名；分组太多或名字太长时收口，避免超出系统文件名限制
function _rlExportGroupLabel(groups) {
  var names = (groups || []).map(function (g) {
    var s = String((g && g.name) || '').replace(/[\\/:*?"<>|\r\n\t]/g, '_').trim();
    return s || '分组';
  });
  if (!names.length) return '';
  var label = names.join('+');
  if (label.length > 36) {
    label = names[0].slice(0, 16) + '+等' + names.length + '组';
  }
  return label;
}

// 按分组导出：只带选中分组里的字卡与分组信息，导入仍按原有字卡库格式识别
function _rlBuildGroupExport(ctx, groups) {
  var picked = [];
  var replies = [];
  (groups || []).forEach(function (g) {
    if (!g || typeof g !== 'object') return;
    var items = _rlExportGroupCards(ctx, g);
    items.forEach(function (t) {
      if (replies.indexOf(t) === -1) replies.push(t);
    });
    picked.push({
      id: g.id,
      name: g.name,
      color: g.color,
      items: items
    });
  });
  var data = {
    app: 'zikka-chuanxun',
    version: VERSION,
    type: 'reply-library',
    exportedAt: new Date().toISOString(),
    replies: replies,
    groups: picked,
    _groupExport: true,
    _groupExportType: 'replies'
  };
  var fname = _rlExportFilename(ctx, picked.length ? _rlExportGroupLabel(picked) : '');
  return { data: data, fname: fname, count: replies.length, groupCount: picked.length };
}

function _rlExportGroups(ctx, groups) {
  var built = _rlBuildGroupExport(ctx, groups);
  if (!built.groupCount || !built.count) {
    toast('所选分组里没有可导出的字卡');
    return null;
  }
  var blob = new Blob([JSON.stringify(built.data, null, 2)], { type: 'application/json' });
  _saveExportBlob(blob, built.fname, function (ok) {
    if (ok) toast('已导出 ' + built.groupCount + ' 个分组，共 ' + built.count + ' 条字卡');
  });
  return built;
}

// 选择分组弹窗：勾选要导出的分组，只导出这些分组里的字卡
function _rlShowGroupExportPicker(ctx) {
  var groups = (ctx.groups || []).filter(function (g) { return g && typeof g === 'object'; });
  if (!groups.length) {
    toast('还没有分组，先创建分组后再按分组导出');
    return null;
  }
  document.querySelectorAll('.rl-ex-mask').forEach(function (el) { el.remove(); });
  var mask = document.createElement('div');
  mask.className = 'modal-mask rl-ex-mask';
  mask.innerHTML =
    '<div class="modal-box rl-ex-box">' +
      '<div class="m-title">按分组导出</div>' +
      '<div class="m-desc">勾选要导出的分组，仅导出这些分组里的字卡。</div>' +
      '<div class="rl-ex-tools">' +
        '<button type="button" class="rl-ex-tool" id="rl-ex-all">全选</button>' +
        '<button type="button" class="rl-ex-tool" id="rl-ex-none">全不选</button>' +
        '<span class="rl-ex-sum" id="rl-ex-sum"></span>' +
      '</div>' +
      '<div class="rl-ex-list">' +
        groups.map(function (g, i) {
          var n = _rlExportGroupCards(ctx, g).length;
          return '<label class="rl-ex-item">' +
            '<input type="checkbox" data-ex-group="' + i + '" checked>' +
            '<span class="rl-dot" style="background:' + escapeHtml(g.color || '#9ca3af') + ';"></span>' +
            '<span class="rl-ex-name">' + escapeHtml(g.name || '未命名分组') + '</span>' +
            '<span class="rl-ex-count">' + n + ' 条</span>' +
          '</label>';
        }).join('') +
      '</div>' +
      '<div class="m-actions">' +
        '<button type="button" class="m-btn-cancel">取消</button>' +
        '<button type="button" class="m-btn-ok" id="rl-ex-confirm">导出</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(mask);

  var boxes = Array.prototype.slice.call(mask.querySelectorAll('input[data-ex-group]'));
  var sumEl = mask.querySelector('#rl-ex-sum');
  var pickedGroups = function () {
    var out = [];
    boxes.forEach(function (cb) {
      if (!cb.checked) return;
      var g = groups[Number(cb.getAttribute('data-ex-group'))];
      if (g) out.push(g);
    });
    return out;
  };
  var updateSum = function () {
    var picked = pickedGroups();
    var cards = _rlBuildGroupExport(ctx, picked).count;
    sumEl.textContent = '已选 ' + picked.length + ' / ' + groups.length + ' 个分组 · ' + cards + ' 条字卡';
  };
  updateSum();
  boxes.forEach(function (cb) { cb.addEventListener('change', updateSum); });

  var setAll = function (checked) {
    boxes.forEach(function (cb) { cb.checked = checked; });
    updateSum();
  };
  mask.querySelector('#rl-ex-all').addEventListener('click', function () { setAll(true); });
  mask.querySelector('#rl-ex-none').addEventListener('click', function () { setAll(false); });

  var close = function () {
    if (mask.parentNode) mask.parentNode.removeChild(mask);
  };
  mask.querySelector('.m-btn-cancel').addEventListener('click', close);
  mask.addEventListener('click', function (e) { if (e.target === mask) close(); });
  mask.querySelector('#rl-ex-confirm').addEventListener('click', function () {
    var picked = pickedGroups();
    if (!picked.length) { toast('请至少选择一个分组'); return; }
    var built = _rlBuildGroupExport(ctx, picked);
    if (!built.count) { toast('所选分组里没有可导出的字卡'); return; }
    close();
    _rlExportGroups(ctx, picked);
  });
  return mask;
}

// 导出按钮入口：没有分组时保持原来的直接全量导出；有分组时让用户选择全量或按分组导出
function _rlOpenExportChoice(ctx) {
  var groups = (ctx.groups || []).filter(function (g) { return g && typeof g === 'object'; });
  if (!groups.length) {
    _rlExport(ctx);
    return;
  }
  showSheet('导出字卡', [
    { label: '<i class="fas fa-download"></i> 全量导出（' + ctx.pool.length + ' 条字卡 · ' + groups.length + ' 个分组）', act: 'all' },
    { label: '<i class="fas fa-folder-open"></i> 按分组导出…', act: 'group' },
    { label: '取消', act: 'cancel', cancel: true }
  ], function (act) {
    if (act === 'all') _rlExport(ctx);
    else if (act === 'group') _rlShowGroupExportPicker(ctx);
  });
}

// 批量条上的计数 / 全选按钮 / 批量屏蔽（启用）文案就地刷新（内置字卡库勾选不整页重渲染，保留滚动位置）
function _rlUpdateBatchBarUi(body, ctx) {
  var bar = body && body.querySelector ? body.querySelector('.rl-batch-bar') : null;
  if (!bar) return;
  var cnt = bar.querySelector('.rl-batch-count');
  if (cnt) cnt.textContent = '已选 ' + _rlBatchSelected.length + ' 条';
  var selAll = bar.querySelector('[data-batch="select-all"]');
  if (selAll) {
    selAll.innerHTML = '<i class="fas fa-check-double"></i> ' + (_rlVisibleAllSelected(ctx) ? '全不选' : '全选');
  }
  if (ctx.kind === 'builtin') {
    var disBtn = bar.querySelector('[data-batch="disable"]');
    if (disBtn) {
      var allDis = _rlBatchSelected.length > 0 && _rlBatchSelected.every(function (t) {
        return ctx.disabled.indexOf(t) !== -1;
      });
      disBtn.innerHTML = '<i class="fas fa-eye-slash"></i> ' + (allDis ? '批量启用' : '批量屏蔽');
    }
  }
}

// ---- 工具条 + 列表事件绑定（基础库 / 专属库 / 内置字卡库共用） ----
function _rlBindListEvents(body, rerender, ctx) {
  ctx = ctx || _rlCtx();

  var search = body.querySelector('#rl-search-input');
  if (search) {
    search.addEventListener('input', function () {
      _rlSearch = search.value;
      _rlListLimit = RL_BUILTIN_LIST_PAGE;
      _rlRenderListOnly(body, ctx);
    });
  }

  var chips = body.querySelector('#rl-group-chips');
  if (chips) {
    chips.addEventListener('click', function (e) {
      var chip = e.target.closest('.rl-chip');
      if (!chip) return;
      var f = chip.dataset.gfilter;
      _rlGroupFilter = f === '__all' ? null : f;
      _rlListLimit = RL_BUILTIN_LIST_PAGE;
      rerender();
    });
  }

  var groupsBtn = body.querySelector('#tb-groups-btn');
  if (groupsBtn) groupsBtn.addEventListener('click', function () { _rlShowGroupManager(ctx, rerender); });

  var dedupBtn = body.querySelector('#tb-dedup-btn');
  if (dedupBtn) dedupBtn.addEventListener('click', function () { _rlDedupe(ctx, rerender); });

  var exportBtn = body.querySelector('#tb-export-btn');
  if (exportBtn) exportBtn.addEventListener('click', function () { _rlOpenExportChoice(ctx); });

  var importBtn = body.querySelector('#tb-import-btn');
  if (importBtn) importBtn.addEventListener('click', function () { _rlImportFile(ctx, rerender); });

  var batchImportBtn = body.querySelector('#tb-batch-import-btn');
  if (batchImportBtn) {
    batchImportBtn.addEventListener('click', function () { _rlPickBatchImportGroup(ctx, rerender); });
  }

  var batchBtn = body.querySelector('#tb-batch-btn');
  if (batchBtn) {
    batchBtn.addEventListener('click', function () {
      _rlBatchMode = !_rlBatchMode;
      _rlBatchSelected = [];
      rerender();
    });
  }

  body.querySelectorAll('[data-batch]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var act = btn.dataset.batch;
      if (act === 'cancel') { _rlBatchMode = false; _rlBatchSelected = []; rerender(); return; }
      if (act === 'select-all') {
        var visible = _rlFiltered(ctx);
        if (_rlVisibleAllSelected(ctx)) {
          // 再点一下全不选：连隐藏筛选里已选的也一起清掉，避免“看着没选却还选中”
          _rlBatchSelected = [];
          toast('已取消全选');
        } else {
          // 按下标/原始值记录，对象条目和损坏字符串也能正确选中
          visible.forEach(function (t) {
            if (_rlBatchSelected.indexOf(t) === -1) _rlBatchSelected.push(t);
          });
          toast('已选中 ' + _rlBatchSelected.length + ' 条');
        }
        rerender();
        return;
      }
      if (!_rlBatchSelected.length) { toast('请先选择字卡'); return; }
      if (act === 'disable') {
        var allDisabled = _rlBatchSelected.every(function (t) { return ctx.disabled.indexOf(t) !== -1; });
        _rlBatchSelected.forEach(function (t) {
          var i = ctx.disabled.indexOf(t);
          if (allDisabled) { if (i !== -1) ctx.disabled.splice(i, 1); }
          else if (i === -1) ctx.disabled.push(t);
        });
        toast(allDisabled ? '已启用 ' + _rlBatchSelected.length + ' 条' : '已屏蔽 ' + _rlBatchSelected.length + ' 条');
        saveData(); rerender();
      } else if (act === 'copy') {
        if (ctx.kind !== 'builtin') return;
        _blCopyToBase(_rlBatchSelected.slice());
        _rlBatchMode = false;
        _rlBatchSelected = [];
        rerender();
      } else if (act === 'delete') {
        confirmModal('批量删除', '确定删除选中的 ' + _rlBatchSelected.length + ' 条字卡？', function () {
          var sel = _rlBatchSelected.slice();
          sel.forEach(function (t) { _rlDeleteItem(t, ctx); });
          _rlBatchSelected = [];
          _rlBatchMode = false;
          saveData(); rerender();
        }, { danger: true });
      } else if (act === 'group') {
        _rlBatchGroup(ctx, rerender);
      }
    });
  });

  var list = body.querySelector('#rl-list');
  if (list) {
    list.addEventListener('click', function (e) {
      var moreBtn = e.target.closest('#rl-load-more');
      if (moreBtn) {
        _rlListLimit += RL_BUILTIN_LIST_PAGE;
        _rlRenderListOnly(body, ctx);
        return;
      }
      var card = e.target.closest('.rl-card');
      if (!card) return;
      var idx = card.hasAttribute('data-idx') ? Number(card.getAttribute('data-idx')) : -1;
      // 优先用 pool 下标取原始值：文本回读对 NUL / 落单代理项 / 对象条目不可靠
      var item = (idx >= 0 && idx < ctx.pool.length) ? ctx.pool[idx] : card.dataset.item;
      if (_rlBatchMode) {
        var i = _rlBatchSelected.indexOf(item);
        if (i === -1) _rlBatchSelected.push(item); else _rlBatchSelected.splice(i, 1);
        if (ctx.kind === 'builtin') {
          // 内置字卡库就地更新选中态，不打断长列表滚动
          var selNow = _rlBatchSelected.indexOf(item) !== -1;
          if (selNow) card.classList.add('rl-selected');
          else card.classList.remove('rl-selected');
          var chk = card.querySelector('.rl-batch-check');
          if (chk) {
            if (selNow) chk.classList.add('checked');
            else chk.classList.remove('checked');
            chk.innerHTML = selNow ? '<i class="fas fa-check"></i>' : '';
          }
          _rlUpdateBatchBarUi(body, ctx);
        } else {
          rerender();
        }
        return;
      }
      var btn = e.target.closest('.rl-act-btn');
      if (!btn) return;
      var action = btn.dataset.action;
      if (action === 'disable') {
        if (ctx.kind === 'builtin') {
          _rlToggleDisable(item, ctx, function () {});
          _blUpdateCardState(card, ctx.disabled.indexOf(item) !== -1);
          _blRefreshSummaryUi(body);
        } else {
          _rlToggleDisable(item, ctx, rerender);
        }
      } else if (action === 'copy') {
        if (ctx.kind === 'builtin') _blCopyToBase([item]);
      } else if (ctx.kind !== 'builtin') {
        if (action === 'delete') {
          if (idx >= 0 && idx < ctx.pool.length) _rlDeleteAt(ctx, idx);
          else _rlDeleteItem(item, ctx);
          saveData(); rerender();
        }
        else if (action === 'edit') _rlEditItem(item, ctx, rerender);
        else if (action === 'tag') _rlOpenItemGroupPicker(item, ctx, rerender);
      }
    });
  }
}

// 回复等待时间的显示：1 分钟以内按秒，超过按分钟
function _rlFmtDelay(ms) {
  var sec = Number(ms) / 1000;
  if (sec >= 60) {
    var min = sec / 60;
    return (min % 1 === 0 ? min.toFixed(0) : min.toFixed(1)) + '分钟';
  }
  return sec.toFixed(1) + 's';
}

// ---------- 二级子页：回复设置（chat 功能 + 节奏，去除真实语音） ----------
function renderReplySettings() {
  _settingsSub = 'reply';
  var body = DOMElements.settingsBody;
  setSettingsHeader('回复设置');

  var tsBtns = TIMESTAMP_FORMATS.map(function (f) {
    return '<button class="ts-btn' + (settings.timestampFormat === f.v ? ' active' : '') +
      '" data-fmt="' + f.v + '">' + f.label + '</button>';
  }).join('');

  body.innerHTML =
    '<div class="sub-back" id="sub-back">‹ 返回设置</div>' +

    sGroup('消息交互', [
      sRow({ ico: '<i class="fas fa-reply"></i>', label: '引用回复', sub: '长按/点消息可引用回复', toggle: settings.quoteReplyEnabled, key: 'quoteReplyEnabled' }),
      sRow({ ico: '<i class="fas fa-check"></i>', label: '已读回执', toggle: settings.readReceiptEnabled, key: 'readReceiptEnabled' }),
      '<div class="set-row sub-row"><span class="row-ico"><i class="fas fa-palette"></i></span>' +
        '<span class="row-txt"><span class="row-label">已读样式</span></span>' +
        '<span class="seg">' +
          '<button class="seg-btn' + (settings.readReceiptStyle === 'icon' ? ' active' : '') + '" data-rr="icon"><i class="fas fa-check-double"></i> 图形</button>' +
          '<button class="seg-btn' + (settings.readReceiptStyle === 'text' ? ' active' : '') + '" data-rr="text">文字</button>' +
        '</span></div>',
      sRow({ ico: '<i class="fas fa-eye-slash"></i>', label: '已读不回', sub: '当前 ' + Math.round((settings.readNoReplyChance || 0) * 100) + '% 概率只已读不回复',
        rightHtml: '<input type="number" class="row-num" id="readNoReply-input" min="0" max="100" value="' +
          Math.round((settings.readNoReplyChance || 0) * 100) + '"><span class="row-unit">%</span>' }),
      sRow({ ico: '<i class="fas fa-keyboard"></i>', label: '正在输入', sub: '回复前显示微信式「对方正在输入」', toggle: settings.typingIndicatorEnabled, key: 'typingIndicatorEnabled' }),
      sRow({ ico: '<i class="fas fa-reply"></i>', label: '梦角撤回消息', sub: '偶尔撤回刚发的消息', toggle: settings.partnerRecallEnabled, key: 'partnerRecallEnabled' }),
      sRow({ ico: '<i class="fas fa-hand-paper"></i>', label: '拍一拍', sub: '偶尔触发拍一拍', toggle: settings.pokeEnabled, key: 'pokeEnabled' }),
      sRow({ ico: '<i class="fas fa-moon"></i>', label: '状态变化', sub: '梦角的状态偶尔自动变化', toggle: settings.statusChangeEnabled, key: 'statusChangeEnabled' }),
      sRow({ ico: '<i class="fas fa-gift"></i>', label: '梦角主动发红包', sub: '开启后偶尔给你发红包，点气泡拆开', toggle: settings.redPacketEnabled, key: 'redPacketEnabled' }),
      sRow({ ico: '<i class="fas fa-clipboard-question"></i>', label: '梦角主动发问卷', sub: '开启后偶尔发来一份反向问卷，由你来填写', toggle: settings.reverseQuestionnaireEnabled !== false, key: 'reverseQuestionnaireEnabled' }),
      sRow({ ico: '<i class="fas fa-door-closed"></i>', label: '梦角关我小黑屋', sub: '开启后梦角偶尔会把你关进小黑屋，要敲门和哄 TA 才能出来', toggle: settings.reverseDarkroomEnabled !== false, key: 'reverseDarkroomEnabled' }),
      sRow({ ico: '<i class="fas fa-eye"></i>', label: '梦角主动查岗', sub: '开启后梦角偶尔会来查岗，问你现在正在做什么', toggle: settings.partnerCheckinEnabled !== false, key: 'partnerCheckinEnabled' }),
      sRow({ ico: '<i class="fas fa-keyboard"></i>', label: '拼音打字', sub: '梦角随机敲拼音并修正成通顺词 / 短语，气泡里逐字标拼音；单个梦角可在资料页单独设置', toggle: settings.pinyinTypingEnabled !== false, key: 'pinyinTypingEnabled' }),
      sRow({ ico: '<i class="fas fa-language"></i>', label: '英文打字', sub: '梦角随机敲一长串字母分段修正成通顺英文短句，气泡里显示英文短句和翻译；单个梦角可在资料页单独设置', toggle: settings.englishTypingEnabled !== false, key: 'englishTypingEnabled' })
    ].join('')) +

    sGroup('时间戳', [
      sRow({ ico: '<i class="fas fa-calendar"></i>', label: '显示日期', sub: '在时间前显示日期：当年 03/05，跨年 2024/03/05', toggle: settings.timestampShowDate !== false, key: 'timestampShowDate' }),
      '<div class="ts-grid">' + tsBtns + '</div>'
    ].join('')) +

    sGroup('回复速度', [
      '<div class="set-row slider-row"><span class="row-ico"><i class="fas fa-bolt"></i></span>' +
        '<span class="row-txt"><span class="row-label">最短等待</span></span>' +
        '<input type="range" min="1000" max="900000" step="1000" value="' + settings.replyDelayMin + '" id="dly-min">' +
        '<span class="slider-val" id="dly-min-val">' + _rlFmtDelay(settings.replyDelayMin) + '</span></div>',
      '<div class="set-row slider-row"><span class="row-ico"><i class="fas fa-tachometer-alt"></i></span>' +
        '<span class="row-txt"><span class="row-label">最长等待</span></span>' +
        '<input type="range" min="1000" max="1800000" step="1000" value="' + settings.replyDelayMax + '" id="dly-max">' +
        '<span class="slider-val" id="dly-max-val">' + _rlFmtDelay(settings.replyDelayMax) + '</span></div>'
    ].join('')) +

    sGroup('主动发送', [
      sRow({ ico: '<i class="fas fa-envelope"></i>', label: '主动发消息给我', sub: '开启后梦角按间隔主动找你', toggle: settings.autoSendEnabled, key: 'autoSendEnabled' }),
      '<div class="set-row slider-row" id="auto-send-row"' + (settings.autoSendEnabled ? '' : ' style="display:none"') + '>' +
        '<span class="row-ico"><i class="fas fa-clock"></i></span>' +
        '<span class="row-txt"><span class="row-label">间隔</span></span>' +
        '<input type="range" min="1" max="180" step="1" value="' + settings.autoSendInterval + '" id="auto-send-slider">' +
        '<span class="slider-val" id="auto-send-val">' + settings.autoSendInterval + '分钟</span></div>'
    ].join('')) +

    sGroup('消息节奏', [
      sRow({ ico: '<i class="fas fa-smile"></i>', label: '表情混入消息', sub: '开启后梦角发消息会补发一条字卡库表情包', toggle: settings.emojiMixEnabled, key: 'emojiMixEnabled' }),
      sRow({ ico: '<i class="fas fa-clone"></i>', label: '回复拼接字卡', sub: '开启后单条消息有概率拼接多张字卡', toggle: settings.combineCardsEnabled, key: 'combineCardsEnabled' }),
      '<div class="set-row slider-row" id="combine-row"' + (settings.combineCardsEnabled ? '' : ' style="display:none"') + '>' +
        '<span class="row-ico"><i class="fas fa-hashtag"></i></span>' +
        '<span class="row-txt"><span class="row-label">最多拼接</span></span>' +
        '<input type="range" min="2" max="5" step="1" value="' + settings.combineCardsMax + '" id="combine-slider">' +
        '<span class="slider-val" id="combine-val">' + settings.combineCardsMax + '句</span></div>'
    ].join('')) +

    sGroup('情绪玩法（默认关闭）', [
      sRow({ ico: '<i class="fas fa-ban"></i>', label: '拉黑拒收',
        sub: '开启后单聊发文字有 5% 概率被 TA 拉黑 1~12 小时：消息显示红色 ! 并提示被拒收，TA 不回复也不主动找你，点 ! 或横幅可提前解除',
        toggle: settings.emotionBlockEnabled === true, key: 'emotionBlockEnabled' }),
      sRow({ ico: '<i class="fas fa-lock"></i>', label: '独占守护',
        sub: '开启后单聊发文字有 12% 概率收到独占请求：接受后 1~24 小时不能私聊其他梦角；拒绝可能被强行独占、答应条件或放弃；可「求 TA 解除」',
        toggle: settings.emotionExclusiveEnabled === true, key: 'emotionExclusiveEnabled' }),
      '<div id="emotion-excl-group-row"' + (settings.emotionExclusiveEnabled === true ? '' : ' style="display:none"') + '>' +
        sRow({ ico: '<i class="fas fa-users"></i>', label: '独占时仍可进群聊',
          sub: '开启时独占期间群聊不受限制；关闭后群聊也会被拦下', toggle: settings.emotionExclusiveAllowGroup !== false, key: 'emotionExclusiveAllowGroup' }) +
      '</div>',
      sRow({ ico: '<i class="fas fa-user-secret"></i>', label: '顶号弹窗',
        sub: '开启后单聊发文字有 5% 概率弹出「现在不是我」的恶作剧提醒，同一梦角 10 分钟内最多一次',
        toggle: settings.emotionTakeoverEnabled === true, key: 'emotionTakeoverEnabled' }),
      sRow({ ico: '<i class="fas fa-unlock"></i>', label: '一键解除全部情绪状态',
        sub: '解除所有梦角的拉黑拒收与独占守护（不改动上面的开关）', act: 'emotionReleaseAll' })
    ].join('')) +
    '<div class="set-note">情绪玩法默认全部关闭，只在你手动开启后才会生效，且随时可以一键解除。通知开关与保活设置已移到「设置 → 通知与保活」。</div>';

  bindReplySettingsEvents();
}

// ---------- 二级子页：音效设置（chat 音效同款） ----------
function renderSfxSettings() {
  _settingsSub = 'sfx';
  var body = DOMElements.settingsBody;
  setSettingsHeader('音效设置');

  var cats = [
    { key: 'mySend', label: '我发出的消息音效', cat: 'my_send' },
    { key: 'partnerMessage', label: '梦角发来的消息音效', cat: 'partner_message' },
    { key: 'myPoke', label: '我拍一拍音效', cat: 'my_poke' },
    { key: 'partnerPoke', label: '梦角拍一拍音效', cat: 'partner_poke' }
  ];

  var cardsHtml = cats.map(function (c) {
    var preset = settings[c.key + 'SoundPreset'] || 'tone_low';
    var customUrl = settings[c.key + 'CustomSoundUrl'] || '';
    var opts = SFX_PRESETS.map(function (p) {
      return '<option value="' + p.v + '"' + (preset === p.v ? ' selected' : '') + '>' + p.label + '</option>';
    }).join('');
    var status = preset === 'mute' ? '已关闭' : (customUrl ? '自定义音频' : (preset === 'kakaotalk' ? 'kakaotalk' : '内置'));
    return '<div class="sfx-card">' +
      '<div class="sfx-head"><span class="sfx-ico"><i class="fas fa-volume-up"></i></span>' +
        '<span class="sfx-name">' + c.label + '</span>' +
        '<span class="sfx-status">' + status + '</span></div>' +
      '<div class="sfx-body">' +
        '<div class="sfx-row">' +
          '<select class="sfx-select" data-sfx="' + c.key + '">' + opts + '</select>' +
          '<button class="sfx-test" data-sfxt="' + c.cat + '">▶ 试听</button>' +
        '</div>' +
        '<div class="sfx-row">' +
          '<input type="text" class="sfx-url" data-sfxu="' + c.key + '" value="' + escapeHtml(customUrl) +
            '" placeholder="自定义URL（留空用内置预设）">' +
          '<button class="sfx-upload" data-sfxup="' + c.key + '" title="上传本地音频"><i class="fas fa-upload"></i></button>' +
        '</div>' +
        (customUrl ? '<button class="sfx-clear" data-sfxclr="' + c.key + '">清除自定义音频</button>' : '') +
      '</div>' +
    '</div>';
  }).join('');

  body.innerHTML =
    '<div class="sub-back" id="sub-back">‹ 返回设置</div>' +
    sGroup('消息音效', [
      sRow({ ico: '<i class="fas fa-volume-up"></i>', label: '开启音效', toggle: settings.soundEnabled, key: 'soundEnabled' }),
      '<div class="set-row slider-row"><span class="row-ico"><i class="fas fa-volume-down"></i></span>' +
        '<span class="row-txt"><span class="row-label">音量</span></span>' +
        '<input type="range" min="0" max="100" step="5" value="' + Math.round((settings.soundVolume || 0) * 100) + '" id="sfx-volume">' +
        '<span class="slider-val" id="sfx-volume-val">' + Math.round((settings.soundVolume || 0) * 100) + '%</span></div>'
    ].join('')) +
    '<div class="sfx-list">' + cardsHtml + '</div>' +
    '<div class="set-note">预设为内置合成音；「kakaotalk」与自定义URL/上传的音频在下一次触发时生效。' +
    'iOS 需先点一下页面才能出声。</div>';

  bindSfxSettingsEvents();
}

// ---------- 二级子页：通知内容 ----------
function _notifyPermissionText() {
  var st = (typeof notifyPermissionState === 'function') ? notifyPermissionState() : 'unknown';
  if (st === 'granted') return '已授予';
  if (st === 'denied') return '已被拒绝，需到系统设置里手动开启';
  if (st === 'unsupported') return '当前环境不支持系统通知';
  return '尚未授权';
}

function _notifySummary() {
  if (settings.notifyEnabled === false) return '已关闭，不会弹任何提醒';
  var st = (typeof notifyPermissionState === 'function') ? notifyPermissionState() : 'unknown';
  if (st === 'granted') return '已开启 · 系统权限已授予';
  if (st === 'denied') return '已开启 · 系统里被拒绝，需手动开启';
  if (st === 'unsupported') return '已开启 · 当前环境不支持系统通知';
  return '已开启 · 尚未授权';
}

function _notifyKindsSummary() {
  var on = [];
  if (settings.notifyChat !== false) on.push('聊天');
  if (settings.notifyPoke !== false) on.push('拍一拍');
  if (settings.notifyMoments !== false) on.push('朋友圈');
  if (settings.notifyLetters !== false) on.push('信件');
  return on.length ? on.join(' · ') : '全部关闭';
}

function _keepAliveSummary() {
  if (settings.keepAliveEnabled === false) return '已关闭，切到后台可能收不到消息';
  if (window.ForegroundBridge && ForegroundBridge.isSupported()) return '前台服务运行中 · 熄屏也能收消息';
  return '浏览器模式 · 网页后台可能被系统冻结';
}

function renderNotifySettings() {
  _settingsSub = 'notify';
  var body = DOMElements.settingsBody;
  setSettingsHeader('通知内容');

  body.innerHTML =
    '<div class="sub-back" id="sub-back">‹ 返回设置</div>' +
    sGroup('弹哪几类提醒', [
      sRow({ ico: '<i class="fas fa-comment-dots"></i>', label: '聊天消息', sub: '文字、图片、表情包、语音条、红包',
        toggle: settings.notifyChat !== false, key: 'notifyChat' }),
      sRow({ ico: '<i class="fas fa-hand-pointer"></i>', label: '拍一拍', sub: '梦角拍了拍你',
        toggle: settings.notifyPoke !== false, key: 'notifyPoke' }),
      sRow({ ico: '<i class="fas fa-images"></i>', label: '朋友圈互动', sub: '发新动态、赞、评论、回复评论',
        toggle: settings.notifyMoments !== false, key: 'notifyMoments' }),
      sRow({ ico: '<i class="fas fa-envelope"></i>', label: '信件', sub: '主动来信与回信',
        toggle: settings.notifyLetters !== false, key: 'notifyLetters' })
    ].join('')) +
    sGroup('弹的时机', [
      sRow({ ico: '<i class="fas fa-mobile-screen"></i>', label: '前台也弹系统通知',
        sub: '关闭时 App 开着只显示顶部横幅',
        toggle: settings.notifyForeground === true, key: 'notifyForeground' }),
      sRow({ ico: '<i class="fas fa-cloud-arrow-down"></i>', label: '离线消息提醒',
        sub: '网页版专用：添加到主屏幕后，页面全关也能被系统定时唤醒提醒',
        toggle: settings.offlineNotifyEnabled !== false, key: 'offlineNotifyEnabled' })
    ].join('')) +
    sGroup('权限与测试', [
      '<div class="set-row"><span class="row-ico"><i class="fas fa-shield-halved"></i></span>' +
        '<span class="row-txt"><span class="row-label">通知权限</span>' +
        '<span class="row-sub" id="notify-perm-sub">' + escapeHtml(_notifyPermissionText()) + '</span></span>' +
        '<button class="row-btn" id="notify-perm-btn">去授权</button></div>',
      '<div class="set-row"><span class="row-ico"><i class="fas fa-paper-plane"></i></span>' +
        '<span class="row-txt"><span class="row-label">发一条测试通知</span>' +
        '<span class="row-sub">用第一位梦角的头像和名字发一条，确认系统能收到</span></span>' +
        '<button class="row-btn" id="notify-test-btn">发送</button></div>'
    ].join('')) +
    '<div class="set-note">App 在前台时只显示顶部横幅，不打扰通知栏；切到后台、锁屏或别的应用时才弹系统通知。' +
    '每位梦角各占一条通知，小语的提醒不会把阿墨的顶掉。</div>';

  bindNotifySettingsEvents();
  refreshNotifyPermissionUi();
}

// 只查询权限状态并刷新界面（不弹系统授权框）。打开设置页、从系统设置返回时调用，
// 避免原生侧权限状态还是异步 unknown 时页面一直停在「尚未授权」。
function refreshNotifyPermissionUi() {
  try {
    if (!window.PushBridge || typeof PushBridge.refreshPermission !== 'function') return;
    PushBridge.refreshPermission().then(function () {
      var el = document.getElementById('notify-perm-sub');
      if (el) el.textContent = _notifyPermissionText();
      var sum = document.getElementById('notify-summary-sub');
      if (sum) sum.textContent = _notifySummary();
      var kaSum = document.getElementById('keepalive-summary-sub');
      if (kaSum) kaSum.textContent = _keepAliveSummary();
      try {
        if (typeof _settingsSub !== 'undefined' && _settingsSub === 'keepalive'
            && typeof fillKeepAliveStatus === 'function') {
          fillKeepAliveStatus();
        }
      } catch (e2) {}
    }).catch(function () {});
  } catch (e) {}
}

function bindNotifySettingsEvents() {
  var body = DOMElements.settingsBody;
  var back = body.querySelector('#sub-back');
  if (back) back.addEventListener('click', function () { renderSettings(); });

  body.querySelectorAll('[data-set]').forEach(function (el) {
    el.addEventListener('change', function () {
      settings[el.dataset.set] = el.checked;
      saveData();
      // 关掉任意一类通知都要立刻重排原生闹钟，不必等到下一次 60 秒重排，
      // 否则用户关掉信件/朋友圈后马上切后台，原本已排好的通知还会弹出来。
      if (String(el.dataset.set).indexOf('notify') === 0) {
        try { if (typeof notifySyncNativeAlarms === 'function') notifySyncNativeAlarms(true); } catch (e) {}
      }
      // 离线提醒是注册/注销 Service Worker 的周期性同步，改完立刻生效
      if (el.dataset.set === 'offlineNotifyEnabled' && window.OfflineReminder) {
        try {
          if (el.checked) OfflineReminder.apply();
          else OfflineReminder.teardown();
        } catch (e) {}
      }
    });
  });

  var permBtn = body.querySelector('#notify-perm-btn');
  if (permBtn) {
    permBtn.addEventListener('click', function () {
      notifyRequestPermission().then(function (p) {
        toast(p === 'granted' ? '通知权限已授予' : '未获得通知权限');
        renderNotifySettings();
      });
    });
  }

  var testBtn = body.querySelector('#notify-test-btn');
  if (testBtn) {
    testBtn.addEventListener('click', function () {
      if (typeof notifyTest === 'function') notifyTest();
      toast('已发送，看看通知栏');
    });
  }
}

// ---------- 二级子页：后台保活 ----------
function _kvRow(ico, label, val, btnId, btnText) {
  return '<div class="set-row"><span class="row-ico"><i class="fas ' + ico + '"></i></span>' +
    '<span class="row-txt"><span class="row-label">' + escapeHtml(label) + '</span>' +
    '<span class="row-sub">' + escapeHtml(val) + '</span></span>' +
    (btnId ? '<button class="row-btn" id="' + btnId + '">' + escapeHtml(btnText || '去设置') + '</button>' : '') +
    '</div>';
}

function renderKeepAliveSettings() {
  _settingsSub = 'keepalive';
  var body = DOMElements.settingsBody;
  setSettingsHeader('后台保活');
  var native = !!(window.ForegroundBridge && ForegroundBridge.isSupported());

  body.innerHTML =
    '<div class="sub-back" id="sub-back">‹ 返回设置</div>' +
    sGroup('保活开关', [
      sRow({ ico: '<i class="fas fa-heart-pulse"></i>', label: '后台保活',
        sub: native ? '关掉后熄屏/切后台可能收不到消息' : '浏览器版：网页被系统冻结后无法自行恢复',
        toggle: settings.keepAliveEnabled !== false, key: 'keepAliveEnabled' })
    ].join('')) +
    '<div id="ka-status"></div>' +
    '<div class="set-note">安卓版靠前台的常驻服务保活：状态栏会出现一条「正在后台运行」的通知，这是系统要求，不能隐藏。' +
    '网页版没有这个能力——系统冻结页面后只能等下次打开时补投递，所以想要「切后台也不漏」，请安装 APK。</div>';

  var back = body.querySelector('#sub-back');
  if (back) back.addEventListener('click', function () { renderSettings(); });

  var t = body.querySelector('[data-set="keepAliveEnabled"]');
  if (t) {
    t.addEventListener('change', function () {
      settings.keepAliveEnabled = t.checked;
      saveData();
      if (native) {
        if (t.checked) ForegroundBridge.start();
        else ForegroundBridge.stop();
      }
      toast(t.checked ? '后台保活已开启' : '后台保活已关闭');
    });
  }

  fillKeepAliveStatus();
  refreshNotifyPermissionUi();
}

function fillKeepAliveStatus() {
  var box = document.getElementById('ka-status');
  if (!box) return;

  if (!(window.ForegroundBridge && ForegroundBridge.isSupported())) {
    var offline = '当前浏览器不支持';
    try {
      if (window.OfflineReminder && OfflineReminder.supported()) {
        offline = OfflineReminder.isStandalone() ? '已启用（从桌面图标打开时生效）' : '需先添加到主屏幕';
      }
    } catch (e) {}
    box.innerHTML = sGroup('状态', [
      _kvRow('fa-temperature-arrow-down', '运行环境', '浏览器网页'),
      _kvRow('fa-bell', '通知权限', _notifyPermissionText()),
      _kvRow('fa-cloud-arrow-down', '离线提醒', offline)
    ].join(''));
    return;
  }

  box.innerHTML = sGroup('状态', _kvRow('fa-spinner', '读取中', '正在检查系统权限…'));
  ForegroundBridge.status(function (s) {
    var brand = (s.brand && s.brand !== 'unknown') ? (s.brand + (s.model ? ' · ' + s.model : '')) : '未知';
    box.innerHTML = sGroup('状态', [
      _kvRow('fa-mobile-screen', '厂商', brand),
      _kvRow('fa-calendar-check', '后台消息排期',
        settings.notifyEnabled === false
          ? '通知总开关已关闭'
          : '聊天 / 邀约 / 信件 / 朋友圈 / 日程 / 经期 均已接入原生提醒'),
      _kvRow('fa-rotate', '周期兜底', '每 15 分钟自检并续上保活链'),
      _kvRow('fa-battery-half', '电池优化', s.batteryIgnored ? '已豁免' : '未豁免，Doze 会限制后台', s.batteryIgnored ? null : 'ka-battery', '去豁免'),
      _kvRow('fa-clock', '精确闹钟', s.exactAlarm ? '已允许' : '未允许，提醒可能延迟', s.exactAlarm ? null : 'ka-exact', '去允许'),
      _kvRow('fa-window-restore', '悬浮窗', s.overlay ? '已允许' : '未允许，影响被清理后自动拉起', s.overlay ? null : 'ka-overlay', '去允许'),
      _kvRow('fa-rocket', '自启动白名单', '需在系统设置里手动加入', 'ka-boot', '去设置')
    ].join(''));

    var bind = function (id, fn) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('click', fn);
    };
    bind('ka-battery', function () { ForegroundBridge.requestBatteryOptimization(); toast('授权后回来本页刷新'); });
    bind('ka-exact', function () {
      ForegroundBridge.requestExactAlarm(function (r) {
        if (r && r.needAction) toast('请在系统页里允许「闹钟和提醒」');
        else toast('精确闹钟已允许');
      });
    });
    bind('ka-overlay', function () { ForegroundBridge.requestOverlay().catch(function () {}); });
    bind('ka-boot', function () {
      ForegroundBridge.openBatterySaverGuide(function (r) {
        if (r && r.fallbackToBattery) toast('没找到自启动面板，已打开电池优化页');
      });
    });
  });
}

// ---------- 事件 ----------
function bindSettingsEvents() {
  var body = DOMElements.settingsBody;

  // 搜索过滤（跨分组显示匹配行）
  var search = body.querySelector('#set-search-input');
  if (search) {
    search.addEventListener('input', function () { filterSettingsRows(search.value.trim()); });
  }

  // 通用 · 主页资料编辑
  body.querySelectorAll('[data-act]').forEach(function (el) {
    el.addEventListener('click', function () {
      var act = el.dataset.act;
      if (act === 'pName') {
        promptModal('昵称', '', homeProfile.name, function (v) { homeProfile.name = v; saveData(); renderSettings(); renderHome(); });
      } else if (act === 'pAvatar') {
        pickMyAvatar(function () { renderSettings(); renderHome(); });
      } else if (act === 'pSign') {
        confirmModal('个性签名', '一句话介绍自己（留空清空）', function (v) {
          homeProfile.signature = (v || '').trim(); saveData(); renderSettings(); renderHome();
        }, { input: homeProfile.signature || '' });
      } else if (act === 'pLoc') {
        promptModal('位置', '如：维多利亚港', homeProfile.location || '', function (v) { homeProfile.location = v; saveData(); renderSettings(); renderHome(); });
      } else if (act === 'pExpr') {
        promptModal('状态', '', homeProfile.expression || '', function (v) { homeProfile.expression = v; saveData(); renderSettings(); renderHome(); });
      } else if (act === 'openReply') {
        renderReplySettings();
      } else if (act === 'openSfx') {
        renderSfxSettings();
      } else if (act === 'openNotify') {
        renderNotifySettings();
      } else if (act === 'openKeepAlive') {
        renderKeepAliveSettings();
      } else if (act === 'cardReply') {
        _cardTab = 'main';
        renderCardReply();
      } else if (act === 'cardPool') {
        _cardTab = 'main';
        renderCardPoolList();
      } else if (act === 'homeBg') {
        openHomeBgEditor();
        renderSettings();
      } else if (act === 'cardFav') {
        renderCardFav();
      } else if (act === 'homeDream') {
        openHomeDreamPicker();
      } else if (act === 'dataPanel') {
        renderDataPanel();
      } else if (act === 'selfCheck') {
        renderSelfCheck();
      } else if (act === 'exportData') exportData();
      else if (act === 'importData') importData();
      else if (act === 'resetAll') {
        confirmModal('重置一切', '将删除全部数据（梦角/群聊/消息/字卡/设置）。确定吗？', function () {
          // 先暂停保存，否则 reload 前的 beforeunload / flushSave 会把内存里的旧数据又写回 localStorage
          try { if (typeof suspendSaving === 'function') suspendSaving(); } catch (e) {}
          try { if (typeof notifyResetLedgers === 'function') notifyResetLedgers(); } catch (e) {}
          try { localStorage.removeItem('kismet_user_cleared_data'); } catch (e) {}
          try {
            if (typeof Storage !== 'undefined' && typeof Storage.resetGcHealth === 'function') Storage.resetGcHealth();
          } catch (e) {}
          Object.keys(localStorage).forEach(function (k) {
            if (k.indexOf(APP_PREFIX) === 0) localStorage.removeItem(k);
          });
          location.reload();
        }, { danger: true });
      }
    });
  });

  // 麦克风权限：点一下就走一次 getUserMedia，把系统授权弹窗带出来；
  // 被「拒绝且不再询问」时给出打开系统设置页的入口。
  var micPermBtn = body.querySelector('#mic-perm-btn');
  if (micPermBtn) {
    micPermBtn.addEventListener('click', function () {
      if (typeof requestMicPermission !== 'function') return;
      var sub = document.getElementById('mic-perm-sub');
      micPermBtn.disabled = true;
      requestMicPermission().then(function () {
        micPermBtn.disabled = false;
        if (sub) sub.textContent = '已授权，可以去聊天里按住说话了';
        toast('麦克风权限已开启');
      }).catch(function (err) {
        micPermBtn.disabled = false;
        var denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError' || err.name === 'PermissionDeniedError');
        if (denied && window.ForegroundBridge && ForegroundBridge.openAppSettings) {
          confirmModal('麦克风权限被拒绝',
            '系统里还没有允许麦克风。要现在打开本应用的设置页，手动把「麦克风」打开吗？',
            function () {
              ForegroundBridge.openAppSettings().catch(function () {
                toast('请手动打开系统设置 → 应用 → 𝓚𝓲𝓼𝓶𝓮𝓽 → 权限');
              });
            });
        } else {
          toast(typeof _voiceErrorText === 'function' ? _voiceErrorText(err) : '未获得麦克风权限');
        }
      });
    });
  }

  // 通知总开关（主页面）：开启时顺手要权限，关掉就彻底静默
  var notifyToggle = body.querySelector('[data-set="notifyEnabled"]');
  if (notifyToggle) {
    notifyToggle.addEventListener('change', function () {
      settings.notifyEnabled = notifyToggle.checked;
      saveData();
      // 立刻重排 / 撤销原生闹钟，避免关掉后仍弹后台消息
      try { if (typeof notifySyncNativeAlarms === 'function') notifySyncNativeAlarms(); } catch (e) {}
      if (notifyToggle.checked && typeof notifyRequestPermission === 'function') {
        notifyRequestPermission().then(function (p) {
          if (p !== 'granted') toast('未获得通知权限，系统通知不会弹出');
          renderSettings();
        });
      } else if (!notifyToggle.checked) {
        toast('系统通知已关闭');
      }
    });
  }

  // 通用 · 天气
  var cityInput = body.querySelector('#weather-city-input');
  if (cityInput) {
    cityInput.addEventListener('change', function () {
      settings.weatherCity = cityInput.value.trim();
      saveData();
      if (settings.weatherCity) refreshWeather(true);
      renderHome();
    });
  }
  var wxBtn = body.querySelector('#weather-refresh-btn');
  if (wxBtn) wxBtn.addEventListener('click', function () { refreshWeather(true); });

  bindCardListEvents(body, renderSettings);
}

// 卡片列表类事件（基础库 / 专属库 / 拍一拍 / 收藏）；rerender 为「当前页重渲染」回调
function bindCardListEvents(body, rerender) {
  rerender = rerender || renderSettings;

  var back = body.querySelector('#sub-back');
  if (back) back.addEventListener('click', function () { settingsBack(); });

  // 专属字卡库的梦角列表（联系人式排布）：点某位梦角进入其专属字卡库
  Array.prototype.forEach.call(body.querySelectorAll('.contact-row[data-pid]'), function (row) {
    row.addEventListener('click', function () {
      _poolSelContact = row.getAttribute('data-pid');
      renderCardPool();
    });
  });

  bindPoolListEvents(body, rerender);

  // 内置字卡库整包开关与管理入口（基础库主页）
  _blBindToggle(body, rerender);

  // 语料增删（基础库）
  var addReplyBtn = body.querySelector('#add-reply-btn');
  if (addReplyBtn) {
    addReplyBtn.addEventListener('click', function () {
      var input = body.querySelector('#new-reply-input');
      var val = input.value.trim();
      if (!val) return;
      var r = _rlAddMany(_rlCtx(), [val]);
      if (!r.added) { toast('已经有了'); return; }
      saveData();
      rerender();
      toast('已添加');
    });
  }
  // 字卡库工具条 + 列表（基础库 / 专属库共用）
  _rlBindListEvents(body, rerender);

  // 收藏取消
  var favList = body.querySelector('#fav-list');
  if (favList) {
    favList.addEventListener('click', function (e) {
      var btn = e.target.closest('.fav-unfav');
      if (!btn) return;
      var cid = btn.dataset.cid, mid = Number(btn.dataset.id);
      var msg = (messagesByContact[cid] || []).find(function (m) { return m.id === mid; });
      if (msg) { msg.favorited = false; saveData(); }
      rerender();
      if (activeContactId) renderAllMessages();
    });
  }
}

// 专属库手动添加一条的事件；rerender 为「当前页重渲染」回调
function bindPoolListEvents(body, rerender) {
  rerender = rerender || renderSettings;

  var addBtn = body.querySelector('#add-pool-btn');
  if (addBtn) {
    addBtn.addEventListener('click', function () {
      var input = body.querySelector('#new-pool-input');
      var val = input.value.trim();
      if (!val) return;
      if (!contactReplyPools[_poolSelContact]) contactReplyPools[_poolSelContact] = [];
      var r = _rlAddMany(_rlCtx(), [val]);
      if (!r.added) { toast('已经有了'); return; }
      saveData();
      rerender();
      toast('已添加到专属库');
    });
  }
}

// 批量导入弹窗（每行一条）
function batchImportModal(title, prefill, onOk) {
  confirmModal(title, '每行一条字卡', function (v) {
    var lines = String(v || '').split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (!lines.length) { toast('没有可导入的内容'); return; }
    onOk(lines);
  }, { textarea: prefill || '' });
}

// 首页梦角展示选择
function openHomeDreamPicker() {
  var singles = contacts.filter(function (c) { return !isGroupContact(c); });
  if (!singles.length) { toast('先新建一位梦角'); return; }
  var items = singles.map(function (c) {
    return { label: (c.id === settings.homeContactId ? '✓ ' : '　') + avatarText(contactAvatar(c), ' ') + ' ' + c.name, act: 'hc_' + c.id };
  });
  items.push({ label: '取消', act: 'cancel', cancel: true });
  showSheet('首页梦角展示', items, function (act) {
    if (act.indexOf('hc_') !== 0) return;
    settings.homeContactId = act.slice(3);
    saveData();
    _resetDreamSign();
    renderSettings();
    renderHome();
    toast('已切换首页梦角');
  });
}

// 搜索过滤
function filterSettingsRows(kw) {
  var body = DOMElements.settingsBody;
  var lower = kw.toLowerCase();
  body.querySelectorAll('.set-sec').forEach(function (sec) {
    var anyVisible = false;
    sec.querySelectorAll('.set-group').forEach(function (grp) {
      var grpVisible = false;
      grp.querySelectorAll('.set-row').forEach(function (row) {
        var hit = !lower || row.textContent.toLowerCase().indexOf(lower) !== -1;
        row.style.display = hit ? '' : 'none';
        if (hit) grpVisible = true;
      });
      // 字卡列表类分组：标题命中即显示整组
      if (!grp.querySelectorAll('.set-row').length && lower) {
        var titleHit = (grp.textContent || '').toLowerCase().indexOf(lower) !== -1;
        grpVisible = titleHit;
      } else if (!lower) {
        grpVisible = true;
      }
      grp.style.display = grpVisible ? '' : 'none';
      if (grpVisible) anyVisible = true;
    });
    sec.style.display = anyVisible ? 'block' : 'none';
  });
}

// 子页与回复/音效的事件
function bindReplySettingsEvents() {
  var body = DOMElements.settingsBody;
  var back = body.querySelector('#sub-back');
  if (back) back.addEventListener('click', function () { renderSettings(); });

  // 一键解除本页中所有情绪状态
  var emotionReleaseRow = body.querySelector('[data-act="emotionReleaseAll"]');
  if (emotionReleaseRow) {
    emotionReleaseRow.addEventListener('click', function () {
      var changed = (typeof emotionReleaseAll === 'function') ? emotionReleaseAll() : false;
      if (typeof toast === 'function') toast(changed ? '已解除全部情绪状态' : '当前没有情绪状态');
    });
  }

  body.querySelectorAll('[data-set]').forEach(function (el) {
    var key = el.dataset.set;
    el.addEventListener('change', function () {
      if (key === 'autoSendEnabled') {
        settings.autoSendEnabled = el.checked;
        var row = body.querySelector('#auto-send-row');
        if (row) row.style.display = el.checked ? '' : 'none';
        // 重新起算下一次主动发送；关闭时清掉截止时间，避免再次开启时立刻补发旧周期
        if (typeof autoSendResetSchedule === 'function') autoSendResetSchedule();
        else if (typeof startAutoSend === 'function') startAutoSend(true);
      } else if (key === 'combineCardsEnabled') {
        settings.combineCardsEnabled = el.checked;
        var crow = body.querySelector('#combine-row');
        if (crow) crow.style.display = el.checked ? '' : 'none';
      } else {
        settings[key] = el.checked;
        if (key === 'emotionExclusiveEnabled') {
          var grow = body.querySelector('#emotion-excl-group-row');
          if (grow) grow.style.display = el.checked ? '' : 'none';
        }
        if (key.indexOf('emotion') === 0 && typeof emotionOnSettingsChanged === 'function') {
          emotionOnSettingsChanged(key, el.checked);
        }
      }
      saveData();
      if (key === 'timestampShowDate' && activeContactId && typeof renderAllMessages === 'function') renderAllMessages();
    });
  });

  // 已读样式
  body.querySelectorAll('[data-rr]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      settings.readReceiptStyle = btn.dataset.rr;
      saveData();
      body.querySelectorAll('[data-rr]').forEach(function (b) {
        b.classList.toggle('active', b === btn);
      });
      if (activeContactId) renderAllMessages();
    });
  });

  // 已读不回概率
  var nr = body.querySelector('#readNoReply-input');
  if (nr) {
    nr.addEventListener('change', function () {
      var v = Math.max(0, Math.min(100, Number(nr.value) || 0));
      nr.value = v;
      settings.readNoReplyChance = v / 100;
      saveData();
    });
  }

  // 时间戳格式
  body.querySelectorAll('.ts-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      settings.timestampFormat = btn.dataset.fmt;
      saveData();
      body.querySelectorAll('.ts-btn').forEach(function (b) {
        b.classList.toggle('active', b === btn);
      });
      if (activeContactId) renderAllMessages();
    });
  });

  // 回复速度滑条
  var dMin = body.querySelector('#dly-min'), dMax = body.querySelector('#dly-max');
  if (dMin && dMax) {
    var syncDelay = function (changed) {
      var mn = Number(dMin.value), mx = Number(dMax.value);
      if (mn > mx) {
        if (changed === 'min') { mx = mn; dMax.value = mx; }
        else { mn = mx; dMin.value = mn; }
      }
      settings.replyDelayMin = mn;
      settings.replyDelayMax = mx;
      body.querySelector('#dly-min-val').textContent = _rlFmtDelay(mn);
      body.querySelector('#dly-max-val').textContent = _rlFmtDelay(mx);
      saveData();
    };
    dMin.addEventListener('input', function () { syncDelay('min'); });
    dMax.addEventListener('input', function () { syncDelay('max'); });
  }

  // 主动发送间隔
  var as = body.querySelector('#auto-send-slider');
  if (as) {
    as.addEventListener('input', function () {
      settings.autoSendInterval = Number(as.value);
      body.querySelector('#auto-send-val').textContent = as.value + '分钟';
      // 改变间隔后从当前时间重新起算一个完整间隔（旧实现每拖一下 input 也会重置，
      // 但只重置了页面的 setInterval，没有同步原生排期/持久截止时间，导致各种延迟）
      if (typeof autoSendResetSchedule === 'function') autoSendResetSchedule();
      else { saveData(); if (typeof startAutoSend === 'function') startAutoSend(true); }
    });
  }

  // 拼接最多句数
  var cs = body.querySelector('#combine-slider');
  if (cs) {
    cs.addEventListener('input', function () {
      settings.combineCardsMax = Number(cs.value);
      body.querySelector('#combine-val').textContent = cs.value + '句';
      saveData();
    });
  }
}

function bindSfxSettingsEvents() {
  var body = DOMElements.settingsBody;
  var back = body.querySelector('#sub-back');
  if (back) back.addEventListener('click', function () { renderSettings(); });

  // 总开关
  body.querySelectorAll('[data-set]').forEach(function (el) {
    if (el.dataset.set !== 'soundEnabled') return;
    el.addEventListener('change', function () {
      settings.soundEnabled = el.checked;
      saveData();
      if (el.checked) playSound('partner_message', true);
    });
  });

  // 音量
  var vol = body.querySelector('#sfx-volume');
  if (vol) {
    vol.addEventListener('input', function () {
      settings.soundVolume = Number(vol.value) / 100;
      body.querySelector('#sfx-volume-val').textContent = vol.value + '%';
      saveData();
    });
    vol.addEventListener('change', function () { playSound('partner_message', true); });
  }

  // 每类：预设
  body.querySelectorAll('[data-sfx]').forEach(function (sel) {
    sel.addEventListener('change', function () {
      settings[sel.dataset.sfx + 'SoundPreset'] = sel.value;
      saveData();
      renderSfxSettings();
      toast('已保存');
    });
  });

  // 试听（忽略总开关）
  body.querySelectorAll('[data-sfxt]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var cat = btn.dataset.sfxt;
      var key = { my_send: 'mySend', partner_message: 'partnerMessage', my_poke: 'myPoke', partner_poke: 'partnerPoke' }[cat];
      previewSound(cat, settings[key + 'SoundPreset'], settings[key + 'CustomSoundUrl']);
    });
  });

  // 自定义 URL
  body.querySelectorAll('[data-sfxu]').forEach(function (inp) {
    inp.addEventListener('change', function () {
      settings[inp.dataset.sfxu + 'CustomSoundUrl'] = inp.value.trim();
      saveData();
      renderSfxSettings();
    });
  });

  // 上传本地音频 → dataURL 存本地
  body.querySelectorAll('[data-sfxup]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var key = btn.dataset.sfxup;
      var input = document.createElement('input');
      input.type = 'file';
      input.accept = 'audio/*';
      input.onchange = function () {
        var file = input.files[0];
        if (!file) return;
        if (file.size > 1024 * 1024) { toast('音频请小于 1MB（存本地会占空间）'); return; }
        var reader = new FileReader();
        reader.onload = function () {
          settings[key + 'CustomSoundUrl'] = reader.result;
          settings[key + 'SoundPreset'] = 'tone_default'; // 让自定义音频优先生效
          saveData();
          renderSfxSettings();
          toast('已上传，点试听看看');
        };
        reader.readAsDataURL(file);
      };
      input.click();
    });
  });

  // 清除自定义音频
  body.querySelectorAll('[data-sfxclr]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      settings[btn.dataset.sfxclr + 'CustomSoundUrl'] = '';
      saveData();
      renderSfxSettings();
    });
  });
}

// 设置页返回（分级返回：三级页 → 二级页 → 主设置 → 主页）
function settingsBack() {
  if (_settingsSub === 'card-builtin') { renderCardReply(); return; }
  if (_settingsSub === 'card-pool') { renderCardPoolList(); return; }
  // 从梦角资料页跳进来的：再往上一级就直接回梦角资料页的「聊天设置」，
  // 不停在设置主页面，做到"从哪进从哪出"
  if (_settingsReturnView === 'contactinfo') {
    _settingsReturnView = null;
    if (typeof renderContactInfo === 'function') {
      renderContactInfo('settings');
      showView('contactinfo');
    }
    return;
  }
  if (_settingsSub) { renderSettings(); return; }
  showView('home');
  renderHome();
}

// ---------- 二级子页：数据与存储（参考 chat 的数据管理页） ----------
function _dmBytes(n) {
  if (typeof _scFmtBytes === 'function') return _scFmtBytes(n);
  n = Number(n) || 0;
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
  return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB';
}

function _dmCard(icon, label, value, sub, tone) {
  return '<div class="dm-card' + (tone ? ' dm-' + tone : '') + '">' +
    '<div class="dm-card-top"><span class="dm-card-ico"><i class="fas ' + icon + '"></i></span>' +
    '<span class="dm-card-label">' + label + '</span></div>' +
    '<div class="dm-card-value">' + escapeHtml(String(value)) + '</div>' +
    (sub ? '<div class="dm-card-sub">' + escapeHtml(String(sub)) + '</div>' : '') +
  '</div>';
}

function renderDataPanel() {
  _settingsSub = 'data';
  var body = DOMElements.settingsBody;
  if (!body) return;
  setSettingsHeader('数据与存储');
  var nativeApp = !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());

  body.innerHTML =
    '<div class="sub-back" id="dm-back">‹ 返回设置</div>' +
    '<div class="dm-storage-card">' +
      '<div class="dm-storage-head">' +
        '<span class="dm-storage-title"><i class="fas fa-database"></i> 存储总览</span>' +
        '<span class="dm-storage-total" id="dm-total">计算中…</span>' +
      '</div>' +
      '<div class="dm-bar"><span id="dm-bar-fill"></span></div>' +
      '<div class="dm-persist" id="dm-persist">正在读取持久化存储状态…</div>' +
    '</div>' +
    '<div class="dm-grid" id="dm-grid"><div class="dm-loading">正在统计…</div></div>' +
    '<div class="dm-actions">' +
      '<button class="sc-btn primary" id="dm-refresh"><i class="fas fa-rotate"></i> 刷新</button>' +
      '<button class="sc-btn" id="dm-repair">检查并修复图片</button>' +
      '<button class="sc-btn" id="dm-gc">清理未引用图片</button>' +
    '</div>' +
    '<div class="dm-actions">' +
      '<button class="sc-btn" id="dm-export"><i class="fas fa-upload"></i> 导出备份</button>' +
      '<button class="sc-btn" id="dm-import"><i class="fas fa-download"></i> 导入备份</button>' +
      '<button class="sc-btn" id="dm-persist-btn">' + (nativeApp ? '检查存储保护' : '申请持久化存储') + '</button>' +
    '</div>' +
    '<div class="dm-auto" id="dm-auto">' +
      '<div class="dm-auto-head">' +
        '<span class="dm-auto-title"><i class="fas fa-shield-halved"></i> 自动备份</span>' +
        '<span class="dm-auto-state" id="dm-auto-state">读取中…</span>' +
      '</div>' +
      '<div class="dm-auto-note" id="dm-auto-note">正在读取应用私有目录里的备份…</div>' +
      '<div class="dm-auto-list" id="dm-auto-list"></div>' +
      '<div class="dm-actions" id="dm-auto-actions" style="display:none;margin:10px 0 0">' +
        '<button class="sc-btn primary" id="dm-auto-now"><i class="fas fa-download"></i> 立即备份</button>' +
        '<button class="sc-btn" id="dm-auto-restore"><i class="fas fa-clock-rotate-left"></i> 恢复最近备份</button>' +
      '</div>' +
    '</div>' +
    '<div class="set-note">数据保存在本机：卸载 App 或清除应用数据会一起删除，建议定期导出备份。' +
    'Android App 会每天自动把完整备份（含图片、语音）写到应用私有目录，只保留最近 3 份，' +
    '清除 WebView 数据后仍可从「自动备份」恢复。' +
    '图片与语音存放在 IndexedDB，localStorage 只保留引用和最近 300 条聊天作为兜底。' +
    (nativeApp
      ? '<br>Android 的「存储权限」只用于导出到公共下载目录；应用内数据保存在应用私有目录，不依赖该权限。'
      : '') +
    '</div>';

  var on = function (id, fn) {
    var el = document.getElementById(id);
    if (el) el.addEventListener('click', fn);
  };
  on('dm-back', function () { settingsBack(); });
  on('dm-refresh', function () { _dmRefresh(true); });
  on('dm-repair', function () {
    var btn = document.getElementById('dm-repair');
    if (btn) btn.disabled = true;
    toast('正在检查图片…');
    var recP = (typeof AutoBackup !== 'undefined' && typeof AutoBackup.recoverMissingImages === 'function')
      ? AutoBackup.recoverMissingImages().catch(function () { return null; })
      : Promise.resolve(null);
    recP.then(function (rec) {
      if (rec && rec.recovered) toast('已从自动备份找回 ' + rec.recovered + ' 张图片');
      return (typeof Storage !== 'undefined' && Storage.repairImages)
        ? Storage.repairImages() : Promise.resolve({ total: 0, missing: 0 });
    }).then(function (stat) {
      if (btn) btn.disabled = false;
      _dmRefresh();
      if (stat && stat.missing) toast('仍有 ' + stat.missing + ' 张图片在图片库里找不到，可尝试从备份恢复');
      else toast('图片引用检查完成');
    }).catch(function (e) {
      if (btn) btn.disabled = false;
      toast('检查失败：' + ((e && e.message) || e));
    });
  });
  on('dm-gc', function () {
    confirmModal('清理未引用图片', '删除没有任何存档引用的图片（不影响正在使用的图片）。继续吗？', function () {
      Storage.gcImages().then(function (n) {
        toast(n ? '已清理 ' + n + ' 张图片' : '没有被清理的图片');
        _dmRefresh();
      }).catch(function (e) {
        toast('清理失败：' + ((e && e.message) || e));
      });
    });
  });
  on('dm-export', function () { exportData(); });
  on('dm-import', function () { importData(); });
  on('dm-persist-btn', function () {
    var btn = document.getElementById('dm-persist-btn');
    var nativeApp = !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());
    if (nativeApp) {
      // Android WebView 不会授予 navigator.storage.persist()（和系统存储权限是两件事）。
      // 应用内数据本来就在应用私有目录，真正兜底的是自动备份，这里改成检查/更新备份。
      if (btn) btn.disabled = true;
      var ab = window.AutoBackup;
      if (ab && typeof ab.supported === 'function' && ab.supported()) {
        var job = (typeof ab.backupNow === 'function')
          ? ab.backupNow({ silent: true })
          : Promise.resolve(null);
        Promise.resolve(job).then(function (v) {
          if (btn) btn.disabled = false;
          toast(v ? '存储保护正常：已更新应用私有目录备份' : '存储保护正常：应用私有目录可用');
          _dmRefresh();
        }).catch(function (e) {
          if (btn) btn.disabled = false;
          toast('应用私有目录可用，但自动备份失败：' + ((e && e.message) || e));
          _dmRefresh();
        });
      } else {
        if (btn) btn.disabled = false;
        toast('应用私有目录可用；当前安装包未启用自动备份');
        _dmRefresh();
      }
      return;
    }
    if (btn) btn.disabled = true;
    ensurePersistentStorage().then(function (ok) {
      if (btn) btn.disabled = false;
      toast(ok ? '已获得持久化存储' : '系统未授予持久化存储，请定期导出备份');
      _dmRefresh();
    }).catch(function () {
      if (btn) btn.disabled = false;
      toast('申请失败，请稍后再试');
    });
  });
  on('dm-auto-now', function () {
    if (typeof AutoBackup === 'undefined') return;
    var btn = document.getElementById('dm-auto-now');
    if (btn) btn.disabled = true;
    AutoBackup.backupNow({ silent: true }).then(function (v) {
      if (btn) btn.disabled = false;
      if (v) toast('自动备份已保存（' + _dmBytes(v.lastSize) + '）');
      _dmRefreshAuto();
    });
  });
  on('dm-auto-restore', function () {
    if (typeof AutoBackup === 'undefined') return;
    AutoBackup.list().then(function (files) {
      if (!files.length) { toast('还没有自动备份'); return; }
      _dmRestoreAuto(files[0]);
    }).catch(function (e) {
      toast('读取自动备份失败：' + ((e && e.message) || e));
    });
  });

  _dmRefresh();
}

// 从应用私有目录的自动备份恢复（结构与手动导入的备份完全一致）
function _dmRestoreAuto(file) {
  var guard = (typeof _backupFileHint === 'function') ? _backupFileHint(file && file.size) : {};
  if (guard.blocked) { toast(guard.blocked); return; }
  confirmModal('恢复自动备份',
    '将用 ' + AutoBackup.fmtTime(file.mtime) + ' 的自动备份覆盖当前全部数据并重启，确定吗？' +
    (guard.warn ? '\n\n' + guard.warn : ''), function () {
      if (typeof hideTyping === 'function') hideTyping();
      toast('正在读取自动备份…');
      AutoBackup.restore(file).then(function (data) {
        return _restoreBackup(data);
      }).then(function () {
        toast('恢复成功，正在重启…');
        setTimeout(function () { location.reload(); }, 700);
      }).catch(function (e) {
        console.warn('[autobackup] 恢复失败:', e);
        toast('恢复失败：' + ((e && e.message) || '未知错误'));
      });
    }, { danger: true });
}

// 数据页「自动备份」区块：状态 + 备份列表（仅 Android App 可用）
function _dmRefreshAuto() {
  var stateEl = document.getElementById('dm-auto-state');
  var noteEl = document.getElementById('dm-auto-note');
  var listEl = document.getElementById('dm-auto-list');
  var actions = document.getElementById('dm-auto-actions');
  if (!stateEl || !noteEl || !listEl) return Promise.resolve();

  if (typeof AutoBackup === 'undefined' || !AutoBackup.supported()) {
    stateEl.className = 'dm-auto-state';
    stateEl.textContent = '仅 Android App 支持';
    noteEl.textContent = '浏览器环境没有应用私有目录，自动备份不生效；请用「导出备份」手动保存。';
    listEl.innerHTML = '';
    if (actions) actions.style.display = 'none';
    return Promise.resolve();
  }

  var info = AutoBackup.info();
  stateEl.className = 'dm-auto-state' + (Number(info.lastAt) ? ' ok' : ' warn');
  stateEl.textContent = Number(info.lastAt) ? ('上次 ' + AutoBackup.fmtTime(info.lastAt)) : '尚未备份';
  noteEl.textContent = '每天自动备份到应用私有目录，只保留最近 3 份；清除应用数据后仍可从下面恢复。';

  return AutoBackup.list().then(function (files) {
    if (actions) actions.style.display = '';
    var restoreBtn = document.getElementById('dm-auto-restore');
    if (!files.length) {
      stateEl.className = 'dm-auto-state warn';
      stateEl.textContent = '还没有自动备份';
      listEl.innerHTML = '<div class="dm-auto-empty">点「立即备份」先存一份，之后每天自动更新。</div>';
      if (restoreBtn) restoreBtn.disabled = true;
      return;
    }
    if (restoreBtn) restoreBtn.disabled = false;
    listEl.innerHTML = files.map(function (f, i) {
      return '<div class="dm-auto-item">' +
        '<div class="dm-auto-item-main">' +
          '<div class="dm-auto-item-time">' + escapeHtml(AutoBackup.fmtTime(f.mtime)) +
            (i === 0 ? ' · 最新' : '') + '</div>' +
          '<div class="dm-auto-item-sub">' + escapeHtml(_dmBytes(f.size)) + ' · ' +
            escapeHtml(String(f.name || '')) + '</div>' +
        '</div>' +
        '<button class="sc-btn dm-auto-restore-one" data-idx="' + i + '">恢复</button>' +
      '</div>';
    }).join('');
    listEl.querySelectorAll('.dm-auto-restore-one').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var f = files[Number(btn.dataset.idx)];
        if (f) _dmRestoreAuto(f);
      });
    });
  }).catch(function (e) {
    stateEl.className = 'dm-auto-state warn';
    stateEl.textContent = '读取失败';
    noteEl.textContent = '无法读取自动备份：' + ((e && e.message) || e);
  });
}

function _dmRefresh(showToast) {
  var grid = document.getElementById('dm-grid');
  var total = document.getElementById('dm-total');
  var fill = document.getElementById('dm-bar-fill');
  var persistEl = document.getElementById('dm-persist');
  if (!grid) return Promise.resolve();
  grid.innerHTML = '<div class="dm-loading">正在统计…</div>';
  if (typeof _dmRefreshAuto === 'function') {
    try { _dmRefreshAuto(); } catch (e) {}
  }

  var statsP = (typeof Storage !== 'undefined' && Storage.stats)
    ? Storage.stats() : Promise.resolve(null);
  var estP = (navigator.storage && navigator.storage.estimate)
    ? navigator.storage.estimate().catch(function () { return null; })
    : Promise.resolve(null);
  var persistedP = (navigator.storage && navigator.storage.persisted)
    ? navigator.storage.persisted().catch(function () { return null; })
    : Promise.resolve(null);
  var native = !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());

  return Promise.all([statsP, estP, persistedP]).then(function (arr) {
    var s = arr[0], est = arr[1], persisted = arr[2];
    if (!s) {
      grid.innerHTML = '<div class="dm-loading">当前环境无法统计存储</div>';
      return;
    }
    var used = est ? (Number(est.usage) || 0) : 0;
    var quota = est ? (Number(est.quota) || 0) : 0;
    if (total) total.textContent = quota ? (_dmBytes(used) + ' / ' + _dmBytes(quota)) : ('已用 ' + _dmBytes(used));
    if (fill) fill.style.width = quota ? Math.min(100, used / quota * 100).toFixed(1) + '%' : '0%';

    if (persistEl) {
      persistEl.className = 'dm-persist';
      if (persisted === true) {
        persistEl.classList.add('ok');
        persistEl.textContent = '已获得持久化存储，系统不会随意清理本地数据';
      } else if (native) {
        // WebView 的持久化标记在 Android 上基本拿不到，且与系统“存储权限”无关。
        // 数据在应用私有目录，系统不会自动清理；自动备份才是真正的兜底。
        var guarded = !!(window.AutoBackup && typeof AutoBackup.supported === 'function' && AutoBackup.supported());
        persistEl.classList.add(guarded ? 'ok' : 'warn');
        persistEl.textContent = guarded
          ? '数据保存在应用私有目录，系统不会自动清理；每天自动备份兜底（无需持久化授权）'
          : '应用私有目录可用，但自动备份未启用；建议点下方「检查存储保护」更新备份';
      } else if (persisted === false) {
        persistEl.classList.add('warn');
        persistEl.textContent = '尚未获得持久化存储，空间紧张时系统可能清理数据';
      } else {
        persistEl.textContent = '当前环境不支持查询持久化存储状态';
      }
    }

    var imgBits = [];
    if (s.images.missing) imgBits.push(s.images.missing + ' 张缺失');
    if (s.images.lost) imgBits.push(s.images.lost + ' 处灰图');
    if (!imgBits.length) imgBits.push('引用 ' + s.images.refs + ' 张');
    if (s.images.max) imgBits.push('最大 ' + _dmBytes(s.images.max));

    var audioBits = s.audio.count + ' 个文件';
    if (s.audio.max) audioBits += ' · 最大 ' + _dmBytes(s.audio.max);

    grid.innerHTML = [
      _dmCard('fa-images', '图片库', _dmBytes(s.images.bytes),
        s.images.count + ' 张 · ' + imgBits.join(' · '), s.images.missing || s.images.lost ? 'bad' : ''),
      _dmCard('fa-comments', '聊天归档', _dmBytes(s.archive.bytes),
        s.archive.threads + ' 个会话 · ' + s.archive.messages + ' 条消息'),
      _dmCard('fa-microphone', '音频库', _dmBytes(s.audio.bytes), audioBits),
      _dmCard('fa-hard-drive', 'localStorage', _dmBytes(s.localStorage.bytes), s.localStorage.keys + ' 个存档键'),
      _dmCard('fa-heart', '陪伴数据', _dmBytes(s.companion.bytes), s.companion.count + ' 项'),
      _dmCard('fa-hourglass-half', '待写入', String(s.pending || 0),
        s.pending ? '正在搬运图片 / 保存' : '已全部落盘')
    ].join('');
    if (showToast) toast('已刷新');
  }).catch(function (e) {
    grid.innerHTML = '<div class="dm-loading">统计失败：' + escapeHtml((e && e.message) || e) + '</div>';
  });
}

// ---- 外观 ----
function applyBubbleTheme() {
  document.body.dataset.theme = settings.bubbleTheme === 'mono' ? 'mono' : 'wechat';
}

// ---- 导出 / 导入 ----
// 导出 / 导入共用的下载动作
// 注意：Android WebView 里 <a download href="blob:..."> 不会真的下载，点击只会被静默丢弃，
// 界面却提示“已导出”，文件管理器里什么也没有。安装包里自带原生 ExportPlugin：
// 通过 MediaStore 直接写入「下载/Kismet」，文件管理器立即可见，Android 10+ 还不需要存储权限。
// 浏览器环境仍走普通下载。
function _exportPlugin() {
  return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.ExportPlugin) || null;
}

function _downloadBlob(blob, filename) {
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
}

// 分块读成 base64：大备份一次性转码会在低内存机型上直接闪退
var _EXPORT_CHUNK_BYTES = 256 * 1024;
function _blobSliceToBase64(slice) {
  return new Promise(function (resolve, reject) {
    var r = new FileReader();
    r.onload = function () {
      try { resolve(String(r.result).split(',')[1] || ''); }
      catch (e) { reject(e); }
    };
    r.onerror = function () { reject(r.error || new Error('读取分块失败')); };
    r.readAsDataURL(slice);
  });
}

// 一次性整写（Android 9- 的写权限申请 / 分块不可用时的回退）
function _saveViaPluginBase64(blob, filename) {
  var plugin = _exportPlugin();
  if (!plugin) return Promise.resolve(false);
  return new Promise(function (resolve) {
    var r = new FileReader();
    r.onload = function () {
      plugin.saveBase64({
        data: String(r.result).split(',')[1] || '',
        fileName: filename,
        mimeType: blob.type || 'application/octet-stream'
      }).then(function () { resolve(true); })
        .catch(function (e) { console.warn('[export] saveBase64 失败:', e); resolve(false); });
    };
    r.onerror = function () { resolve(false); };
    r.readAsDataURL(blob);
  });
}

// 分块流式写入：openSave → writeChunk × N → finishSave，峰值内存 ≈ 一块
function _saveViaPluginStreaming(blob, filename) {
  var plugin = _exportPlugin();
  if (!plugin) return Promise.resolve(false);
  var token = null;
  var mimeType = blob.type || 'application/octet-stream';
  return plugin.openSave({ fileName: filename, mimeType: mimeType }).then(function (res) {
    token = res && res.token;
    if (!token) throw new Error('openSave 未返回 token');
    var offset = 0;
    function writeNext() {
      if (offset >= blob.size) return Promise.resolve();
      var end = Math.min(blob.size, offset + _EXPORT_CHUNK_BYTES);
      var slice = blob.slice(offset, end);
      offset = end;
      return _blobSliceToBase64(slice).then(function (b64) {
        return plugin.writeChunk({ token: token, data: b64 });
      }).then(writeNext);
    }
    return writeNext().then(function () {
      return plugin.finishSave({ token: token });
    });
  }).then(function () {
    token = null;
    return true;
  }).catch(function (e) {
    console.warn('[export] 分块保存失败:', e);
    if (token) {
      try { plugin.abortSave({ token: token }); } catch (e2) {}
    }
    return _saveViaPluginBase64(blob, filename);
  });
}

// 统一落盘入口：有原生插件就写「下载/Kismet」，否则走浏览器下载。
// 只有真正成功才提示「已保存」，失败会明确报错，不再出现“提示已导出但没文件”。
function _saveExportBlob(blob, filename, onDone) {
  if (!_exportPlugin()) {
    var ok = true;
    try { _downloadBlob(blob, filename); }
    catch (e) { console.warn('[export] 浏览器下载失败:', e); ok = false; }
    if (!ok) toast('导出失败');
    if (onDone) onDone(ok);
    return ok;
  }
  toast('正在保存…');
  _saveViaPluginStreaming(blob, filename).then(function (ok) {
    if (ok) toast('已保存到「下载/Kismet」');
    else toast('保存失败，请检查手机存储空间后重试');
    if (onDone) onDone(ok);
  });
}

// ---------- 完整备份：localStorage 全部键 + 陪伴 IndexedDB + 音频/影视 Blob ----------
var BACKUP_TOP_KEYS = [
  'contacts', 'messagesByContact', 'settings', 'stickerLibrary', 'contactStickers',
  'myStickerLibrary', 'myStickerGroups', 'voiceLibrary', 'partnerPokes', 'myPokes',
  'contactPokes', 'statusLibrary', 'contactStatusPools', 'contactStatus', 'envelopeData',
  'customReplies', 'contactReplyPools', 'replyGroups', 'poolGroups', 'disabledReplies',
  'disabledPoolReplies', 'homeProfile', 'anniversaries', 'musicTracks', 'photoWall',
  'homeBoxBg', 'weatherNow', 'momentsData', 'momentsCover', 'momentsCovers',
  'contactAvatars', 'contactCovers', 'contactBubbles', 'autoSwapNext',
  'partnerActivities', 'callLogs', 'reverseQuestionnaires', 'checkinRecords', 'checkinPhrases',
  'inspireData', 'pendingInspireAsks', 'moodData'
];

function _snapshotAllStorage() {
  var names = Object.create(null);
  try {
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k && k.indexOf(APP_PREFIX) === 0) names[k.slice(APP_PREFIX.length)] = true;
    }
  } catch (e) {}
  try {
    Object.keys(Storage._cache || {}).forEach(function (k) { names[k] = true; });
  } catch (e) {}
  var out = {};
  Object.keys(names).sort().forEach(function (k) {
    try {
      var v = Storage.get(k);
      if (typeof v !== 'undefined') out[k] = v;
    } catch (e) {}
  });
  return out;
}

function _backupOpenDB(name, storeName) {
  return new Promise(function (resolve, reject) {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB 不可用')); return; }
    var req = indexedDB.open(name, 1);
    req.onupgradeneeded = function () {
      var db = req.result;
      if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName);
    };
    req.onsuccess = function () { resolve(req.result); };
    req.onerror = function () { reject(req.error); };
  });
}

function _blobToDataUrl(blob) {
  return new Promise(function (resolve, reject) {
    var r = new FileReader();
    r.onload = function () { resolve(r.result); };
    r.onerror = function () { reject(r.error || new Error('读取媒体失败')); };
    r.readAsDataURL(blob);
  });
}

function _dataUrlToBlob(dataUrl) {
  var s = String(dataUrl || '');
  if (typeof fetch === 'function') {
    return fetch(s).then(function (r) { return r.blob(); });
  }
  return new Promise(function (resolve, reject) {
    try {
      var parts = s.split(',');
      var mime = (parts[0].match(/data:([^;]+)/) || [])[1] || 'application/octet-stream';
      var bin = atob(parts[1] || '');
      var arr = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      resolve(new Blob([arr], { type: mime }));
    } catch (e) { reject(e); }
  });
}

function _exportBlobStore(dbName, storeName) {
  return _backupOpenDB(dbName, storeName).then(function (db) {
    return new Promise(function (resolve, reject) {
      var entries = [];
      var tx = db.transaction(storeName, 'readonly');
      var req = tx.objectStore(storeName).openCursor();
      req.onsuccess = function () {
        var cur = req.result;
        if (!cur) return;
        var val = cur.value;
        if (typeof Blob !== 'undefined' && val instanceof Blob) {
          entries.push({ key: cur.key, blob: val });
        }
        cur.continue();
      };
      req.onerror = function () { reject(req.error); };
      tx.oncomplete = function () {
        // 逐个转 base64，而不是全部并发：多段大音频同时转码会在低内存机型上闪退
        var out = {};
        var i = 0;
        function next() {
          if (i >= entries.length) { resolve(out); return; }
          var it = entries[i++];
          _blobToDataUrl(it.blob).then(function (d) {
            out[it.key] = { type: it.blob.type || '', data: d };
            next();
          }).catch(function (e) {
            // 单个文件失败不影响整体备份，下次还能从本地库恢复
            console.warn('[backup] 跳过无法读取的媒体:', it.key, e);
            next();
          });
        }
        next();
      };
      tx.onerror = function () { reject(tx.error); };
      tx.onabort = function () { reject(tx.error); };
    });
  }).catch(function (e) {
    console.warn('[backup] 导出媒体失败:', dbName, e);
    return {};
  });
}

function _importBlobStore(dbName, storeName, map) {
  var keys = Object.keys(map || {});
  if (!keys.length) return Promise.resolve();
  return _backupOpenDB(dbName, storeName).then(function (db) {
    // 逐个解码 + 逐个写入：大备份里可能有多段几十 MB 的音频，一次性 Promise.all 会翻倍占内存
    var i = 0;
    function next() {
      if (i >= keys.length) return Promise.resolve();
      var k = keys[i++];
      return _dataUrlToBlob(map[k] && map[k].data).then(function (blob) {
        return new Promise(function (resolve, reject) {
          var tx = db.transaction(storeName, 'readwrite');
          tx.objectStore(storeName).put(blob, k);
          tx.oncomplete = function () { resolve(); };
          tx.onerror = function () { reject(tx.error); };
          tx.onabort = function () { reject(tx.error); };
        });
      }).then(next);
    }
    return next();
  });
}

// 书房正文（IndexedDB kismet_study / books）：书架元数据随 storage 一起备份，正文单独带上
function _exportStudyStore() {
  return _backupOpenDB('kismet_study', 'books').then(function (db) {
    return new Promise(function (resolve, reject) {
      var out = {};
      var tx = db.transaction('books', 'readonly');
      var req = tx.objectStore('books').openCursor();
      req.onsuccess = function () {
        var cur = req.result;
        if (!cur) return;
        out[cur.key] = cur.value;
        cur.continue();
      };
      req.onerror = function () { reject(req.error); };
      tx.oncomplete = function () { resolve(out); };
      tx.onerror = function () { reject(tx.error); };
      tx.onabort = function () { reject(tx.error); };
    });
  }).catch(function (e) {
    console.warn('[backup] 导出书房书籍失败:', e);
    return {};
  });
}

function _importStudyStore(map) {
  var keys = Object.keys(map || {});
  if (!keys.length) return Promise.resolve();
  return _backupOpenDB('kismet_study', 'books').then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction('books', 'readwrite');
      var store = tx.objectStore('books');
      keys.forEach(function (k) {
        if (map[k] && Array.isArray(map[k].paragraphs)) store.put(map[k], k);
      });
      tx.oncomplete = function () { resolve(); };
      tx.onerror = function () { reject(tx.error); };
      tx.onabort = function () { reject(tx.error); };
    });
  });
}

function _exportCompanionStore() {
  if (!window.localforage || typeof localforage.keys !== 'function') return Promise.resolve({});
  return localforage.keys().then(function (keys) {
    var use = keys.filter(function (k) {
      // 陪伴中的临时会话不备份（恢复后不应该继续计时），其余陪伴素材 / 日记全部带走。
      // 不写死前缀，以后新增 localforage 数据也不会漏。
      return String(k).indexOf('companionLiveSession') === -1;
    });
    return Promise.all(use.map(function (k) {
      return localforage.getItem(k).then(function (v) { return { k: k, v: v }; }).catch(function () { return null; });
    })).then(function (items) {
      var out = {};
      items.forEach(function (it) { if (it) out[it.k] = it.v; });
      return out;
    });
  }).catch(function (e) {
    console.warn('[backup] 导出陪伴数据失败:', e);
    return {};
  });
}

function _importCompanionStore(map) {
  if (!map || !Object.keys(map).length || !window.localforage) return Promise.resolve();
  return Promise.all(Object.keys(map).map(function (k) {
    return localforage.setItem(k, map[k]).catch(function (e) {
      console.warn('[backup] 恢复陪伴数据失败:', k, e);
    });
  }));
}

async function buildBackupData() {
  // 先把防抖队列里的内容落盘，再把图片引用换回 dataURL，导出才是完整可迁移的
  if (typeof flushSave === 'function') await flushSave();
  if (typeof hydrateAllImages === 'function') {
    try { await hydrateAllImages(); } catch (e) {}
  }

  var data = {
      app: 'zikka-chuanxun',
      version: VERSION,
      exportedAt: new Date().toISOString(),
      contacts: contacts,
      messagesByContact: messagesByContact,
      settings: settings,
      stickerLibrary: stickerLibrary,
      contactStickers: contactStickers,
      myStickerLibrary: myStickerLibrary,
      myStickerGroups: myStickerGroups,
      voiceLibrary: voiceLibrary,
      partnerPokes: partnerPokes,
      myPokes: myPokes,
      contactPokes: contactPokes,
      statusLibrary: statusLibrary,
      contactStatusPools: contactStatusPools,
      contactStatus: contactStatus,
      envelopeData: envelopeData,
      customReplies: replyPool.filter(function (r) { return BUILTIN_REPLIES.indexOf(r) === -1; }),
      contactReplyPools: contactReplyPools,
      replyGroups: replyGroups,
      poolGroups: poolGroups,
      disabledReplies: disabledReplies,
      disabledPoolReplies: disabledPoolReplies,
      homeProfile: homeProfile,
      anniversaries: anniversaries,
      musicTracks: musicTracks,
      photoWall: photoWall,
      homeBoxBg: homeBoxBg,
      weatherNow: weatherNow,
      momentsData: momentsData,
      momentsCover: momentsCover,
      momentsCovers: momentsCovers,
      contactAvatars: contactAvatars,
      contactCovers: contactCovers,
      contactBubbles: contactBubbles,
      autoSwapNext: autoSwapNext,
      partnerActivities: partnerActivities,
      callLogs: callLogs,
      reverseQuestionnaires: reverseQuestionnaires,
      checkinRecords: checkinRecords,
      checkinPhrases: checkinPhrases,
      inspireData: inspireData,
      pendingInspireAsks: pendingInspireAsks,
      moodData: moodData
    };

    // 其余所有模块的键（游戏、经期、日程、邀请中心、通话窗口位置等）也一并带上，
    // 上面已有的主键不再重复写一遍。
    var storage = _snapshotAllStorage();
    BACKUP_TOP_KEYS.forEach(function (k) { delete storage[k]; });
    // 通话现场状态只属于当前设备/当前进程，不写进备份，避免恢复后凭空多出一通电话
    delete storage.callLiveSession;
    data.storage = storage;
    data.companion = await _exportCompanionStore();
    data.audio = await _exportBlobStore('kismet_audio', 'tracks');
    data.entMedia = await _exportBlobStore('kismet_ent_media', 'files');
    data.study = await _exportStudyStore();
    return data;
}

async function exportData() {
  try {
    toast('正在整理备份…');
    var data = await buildBackupData();

    var base = 'Kismet-backup-' + new Date().toISOString().slice(0, 10);
    // 首选 zip：里面放一份 backup.json，方便和其他资料一起归档
    if (typeof JSZip !== 'undefined') {
      try {
        toast('正在打包…');
        var zip = new JSZip();
        zip.file('backup.json', JSON.stringify(data));
        zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } })
          .then(function (blob) {
            _saveExportBlob(blob, base + '.zip');
          })
          .catch(function (e) {
            console.warn('[export zip]', e);
            toast('打包失败，改为导出 JSON');
            _saveExportBlob(new Blob([JSON.stringify(data)], { type: 'application/json' }), base + '.json');
          });
        return;
      } catch (e) {
        console.warn('[export zip]', e);
      }
    }
    // 环境里没有 JSZip 就退回单文件 JSON
    _saveExportBlob(new Blob([JSON.stringify(data)], { type: 'application/json' }), base + '.json');
  } catch (e) {
    console.warn('[export]', e);
    toast('导出失败：' + ((e && e.message) || '未知错误'));
  }
}

// 读取备份文件：.json 直接解析；.zip 取里面的 backup.json（找不到就取第一个 .json）
function _readBackupFile(file) {
  var toBuffer = function () {
    if (file.arrayBuffer) return file.arrayBuffer();
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error || new Error('读取失败')); };
      r.readAsArrayBuffer(file);
    });
  };
  return toBuffer().then(function (buf) {
    var bytes = new Uint8Array(buf);
    var isZip = bytes.length > 3 && bytes[0] === 0x50 && bytes[1] === 0x4b;   // "PK"
    if (!isZip) {
      return JSON.parse(new TextDecoder('utf-8').decode(buf));
    }
    if (typeof JSZip === 'undefined') throw new Error('当前环境不支持 zip');
    return JSZip.loadAsync(buf).then(function (zip) {
      var entry = zip.file(/(^|\/)backup\.json$/i)[0];
      if (!entry) {
        entry = zip.file(/\.json$/i).filter(function (f) { return !f.dir; })[0];
      }
      if (!entry) throw new Error('zip 里没有备份文件');
      return entry.async('string').then(function (text) { return JSON.parse(text); });
    });
  });
}

// 恢复备份：先写 localStorage / IndexedDB，再整页重载，
// 这样所有模块都会从新数据重新初始化，不会出现“部分模块还是旧数据”的错位。
async function _restoreBackup(data) {
  // 恢复过程中禁止旧内存再写盘，否则 pagehide / 定时器会把刚恢复的数据覆盖掉
  if (typeof suspendSaving === 'function') suspendSaving();
  try {
    var storage = {};
    Object.keys(data.storage || {}).forEach(function (k) { storage[k] = data.storage[k]; });
    // 顶层字段覆盖 storage 里的同名键，兼容老备份
    BACKUP_TOP_KEYS.forEach(function (k) {
      if (Object.prototype.hasOwnProperty.call(data, k)) storage[k] = data[k];
    });
    // 兼容旧备份：即使旧备份里带着通话现场，也不要恢复出一通电话
    delete storage.callLiveSession;
    if (!Array.isArray(storage.contacts)) throw new Error('备份里没有梦角列表');

    // 先记下当前存档，写入中途配额不足时可以整体撤销，避免留下半套数据
    var before = _snapshotAllStorage();

    // 完整聊天记录放 IndexedDB；localStorage 只留最近 300 条，避免导入大备份时配额爆掉
    var fullMessages = storage.messagesByContact;
    var fullThreads = null;
    if (fullMessages && typeof fullMessages === 'object') {
      fullThreads = {};
      Object.keys(fullMessages).forEach(function (cid) {
        if (Array.isArray(fullMessages[cid])) fullThreads[cid] = fullMessages[cid];
      });
      // localStorage 只留预算以内的最近消息，避免会话多 / 消息长时把配额占满；
      // 完整聊天记录紧接着写入 IndexedDB 归档。
      if (typeof trimMessagesForCache === 'function') {
        storage.messagesByContact = trimMessagesForCache(fullThreads);
      } else {
        var trimmed = {};
        Object.keys(fullThreads).forEach(function (cid) {
          trimmed[cid] = fullThreads[cid].slice(-MESSAGE_ARCHIVE_KEEP);
        });
        storage.messagesByContact = trimmed;
      }
    }

    var failed = [];
    var setJobs = Object.keys(storage).map(function (k) {
      try {
        // Storage.set 返回 Promise<boolean>：false 表示配额不足 / 写入失败，不能当成功
        return Promise.resolve(Storage.set(k, storage[k])).then(function (ok) {
          if (ok === false) {
            failed.push(k);
            console.warn('[import] 写入失败:', k);
          }
        }, function (e) {
          failed.push(k);
          console.warn('[import] 写入失败:', k, e);
        });
      } catch (e) {
        failed.push(k);
        console.warn('[import] 写入失败:', k, e);
        return null;
      }
    });
    await Promise.all(setJobs);
    await Storage.flush();

    if (failed.length) {
      // 配额不足：撤销这次恢复。先删掉本次新增的键腾出空间，再把原来的键写回去
      Object.keys(_snapshotAllStorage()).forEach(function (k) {
        if (!Object.prototype.hasOwnProperty.call(before, k)) {
          try { Storage.remove(k); } catch (e) {}
        }
      });
      Object.keys(before).forEach(function (k) {
        try { Storage.set(k, before[k]); } catch (e) {}
      });
      await Storage.flush();
      throw new Error('本地存储空间不足，已撤销本次恢复（' + failed.slice(0, 3).join('、') + '）');
    }

    // localStorage 已确认写入成功，再写完整聊天归档；
    // 归档失败也只是退化成最近 300 条，不影响这次恢复的其他数据。
    if (fullThreads) {
      try {
        var existing = (typeof MessageArchive !== 'undefined') ? await MessageArchive.loadAll() : {};
        var removed = Object.keys(existing).filter(function (cid) {
          return !Object.prototype.hasOwnProperty.call(fullThreads, cid);
        });
        if (typeof saveMessageArchive === 'function') await saveMessageArchive(fullThreads, removed);
        else await MessageArchive.save(fullThreads, removed);
        if (typeof _msgSig !== 'undefined') {
          Object.keys(_msgSig).forEach(function (k) { delete _msgSig[k]; });
        }
      } catch (e) {
        console.warn('[import] 聊天记录归档失败，保留最近 300 条:', e);
      }
    }

    // localStorage（会话、设置、字卡等主数据）已确认写入成功，媒体库只能尽力恢复：
    // 单张图片 / 一段音频写失败时不能让它把整次恢复判成失败——否则页面不重启，
    // 内存里还是旧数据，下一次自动保存又会把刚导入的 localStorage 覆盖回去。
    var mediaFailed = [];
    if (data.companion) {
      try { await _importCompanionStore(data.companion); }
      catch (e) { mediaFailed.push('陪伴素材'); console.warn('[import] 陪伴素材恢复失败:', e); }
    }
    if (data.audio) {
      try { await _importBlobStore('kismet_audio', 'tracks', data.audio); }
      catch (e) { mediaFailed.push('语音'); console.warn('[import] 语音库恢复失败:', e); }
    }
    if (data.entMedia) {
      try { await _importBlobStore('kismet_ent_media', 'files', data.entMedia); }
      catch (e) { mediaFailed.push('影院素材'); console.warn('[import] 影院素材恢复失败:', e); }
    }
    if (data.study) {
      try { await _importStudyStore(data.study); }
      catch (e) { mediaFailed.push('书房书籍'); console.warn('[import] 书房书籍恢复失败:', e); }
    }
    if (mediaFailed.length) {
      // 留给重启后的提示：主数据已经恢复，只是部分媒体需要重新导入
      try { Storage.set('lastImportMediaWarning', mediaFailed.join('、')); } catch (e) {}
      console.warn('[import] 部分媒体恢复失败，其余数据已就绪:', mediaFailed.join('、'));
    }
    // 导入成功：主数据写保护的状态按新存档重新判定。
    // 备份里有真实数据时清掉「用户已清空」标记；确实是空备份则标记允许空存档正常保存。
    try {
      var restoredMsgs = fullThreads || storage.messagesByContact;
      if (typeof _hasRealMainData === 'function' && _hasRealMainData(storage.contacts, restoredMsgs)) {
        if (typeof clearUserClearedData === 'function') clearUserClearedData();
      } else if (typeof markUserClearedData === 'function') {
        markUserClearedData();
      }
      if (typeof Storage !== 'undefined' && typeof Storage.resetGcHealth === 'function') Storage.resetGcHealth();
      // 旧环境的通知账本 / 原生闹钟不再适用，导入后整体清空，重启后按新数据重建
      if (typeof notifyResetLedgers === 'function') notifyResetLedgers();
    } catch (e) {}
    // 成功后保持暂停保存，等 location.reload() 让新数据重新加载
  } catch (e) {
    // 失败就恢复正常保存，避免用户继续用的时候所有改动都不落盘
    if (typeof resumeSaving === 'function') resumeSaving();
    throw e;
  }
}

// 大备份保护：超过 1GB 基本不可能在手机 WebView 里安全读完；
// 超过 128MB 也提前提醒，避免恢复过程中被系统杀后台。
var BACKUP_FILE_MAX = 1024 * 1024 * 1024;
var BACKUP_FILE_WARN = 128 * 1024 * 1024;
function _backupFileHint(size) {
  size = Number(size) || 0;
  if (size > BACKUP_FILE_MAX) {
    return { blocked: '备份文件超过 1GB，手机无法安全读取。请先在电脑上解压，只导入其中的 backup.json。' };
  }
  if (size > BACKUP_FILE_WARN) {
    return {
      warn: '备份较大（' + (size / 1024 / 1024).toFixed(0) +
        'MB），恢复时会占用较多内存，请保持 App 在前台并留出足够存储空间。'
    };
  }
  return {};
}

function importData() {
  var input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,.zip,application/json,application/zip,application/x-zip-compressed';
  input.onchange = function () {
    var file = input.files[0];
    if (!file) return;
    var guard = _backupFileHint(file.size);
    if (guard.blocked) { toast(guard.blocked); return; }
    _readBackupFile(file).then(function (data) {
      if (!data || data.app !== 'zikka-chuanxun') {
        // 也可能是 chat 自定义回复里导出的字卡备份：合并进基础字卡库，而不是整包覆盖
        if (_rlChatCardsPayload(data)) {
          confirmModal('导入 chat 字卡', '检测到 chat 字卡备份，将合并到基础字卡库，确定吗？', function () {
            var ctx = { kind: 'base', contactId: null, pool: replyPool, groups: replyGroups, disabled: disabledReplies };
            var result = _rlImportJson(data, ctx);
            saveData();
            renderSettings();
            if (!result.added && !result.groups) {
              toast(result.skipped ? ('没有新字卡，已跳过 ' + result.skipped + ' 条重复') : '文件里没有可导入的字卡');
              return;
            }
            toast('已导入 ' + result.added + ' 条字卡' +
              (result.skipped ? '（跳过 ' + result.skipped + ' 条重复）' : '') +
              (result.groups ? '、' + result.groups + ' 个分组' : ''));
          });
          return;
        }
        toast('不是有效的字卡备份');
        return;
      }
      confirmModal('导入数据', '将恢复全部数据（含完整聊天记录、陪伴素材、音乐等）并重启，确定吗？' +
        (guard.warn ? '\n\n' + guard.warn : ''), function () {
        if (typeof hideTyping === 'function') hideTyping();
        toast('正在恢复数据…');
        _restoreBackup(data).then(function () {
          toast('导入成功，正在重启…');
          setTimeout(function () { location.reload(); }, 700);
        }).catch(function (e) {
          console.warn('[import]', e);
          toast('导入失败：' + ((e && e.message) || '未知错误'));
        });
      }, { danger: true });
    }).catch(function (e) {
      console.warn('[import]', e);
      toast('备份读取失败：' + ((e && e.message) || '文件格式不对'));
    });
  };
  input.click();
}
