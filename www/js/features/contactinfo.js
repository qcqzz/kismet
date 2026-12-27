/* ============ 字卡传讯 · 梦角资料页（聊天页右上角 ⋯ 进入的次级页） ============ */
/* 排版照参考图：顶部资料区（大头像 + 昵称 + 编辑笔 + 个签徽标）
   → 图标行列表（图标 + 标题 + 宽字距副标题 + 箭头）
   聊天设置单独一栏，展开为三级页存放原 ⋯ ActionSheet 的全部操作            */

var _ciSub = null;        // null=主列表 / 'settings' / 'members' / 'history' / 'calls' / 'chatbg' / 'callbg' / 'ringtone'
var _ciQuery = '';        // 历史聊天页的搜索词
var RINGTONE_MAX_SIZE = 10 * 1024 * 1024;

// ---------- 入口 ----------
function openContactInfo() {
  if (!getActiveContact()) { toast('还没有梦角'); return; }
  _ciSub = null;
  _ciQuery = '';
  // 记下聊天页当前滚动位置：资料页里如果改了拼音/英文打字开关，返回时会重绘气泡并还原位置
  var stream = DOMElements.chatStream;
  window.__kismetChatScrollBeforeCI = stream ? stream.scrollTop : 0;
  window.__kismetPinyinDirty = false;
  renderContactInfo();
  showView('contactinfo');
}

// 返回：三级页先回二级页，否则回聊天页
function contactInfoBack() {
  if (_ciSub) { renderContactInfo(null); return; }   // 显式传 null 才会退回主列表
  var keep = (typeof window.__kismetChatScrollBeforeCI === 'number')
    ? window.__kismetChatScrollBeforeCI : null;
  showView('chat');
  // 资料页里改过拼音/英文打字开关：按当前开关重绘气泡（保持原滚动位置，原本在底部就继续贴底）
  if (window.__kismetPinyinDirty && typeof renderAllMessages === 'function') {
    window.__kismetPinyinDirty = false;
    var stream = DOMElements.chatStream;
    if (!stream) return;
    var near = keep === null || (stream.scrollHeight - keep - stream.clientHeight < 180);
    renderAllMessages(near ? undefined : { keepScroll: keep });
  }
}

function setCiTitle(t) {
  var el = document.getElementById('contactinfo-title');
  if (el) el.textContent = t;
}

// 传 sub 才切换页面；不传则按当前 _ciSub 重绘（供改名/清空后刷新用）
function renderContactInfo(sub) {
  if (sub !== undefined) _ciSub = sub || null;
  var body = document.getElementById('contactinfo-body');
  if (!body) return;
  if (typeof Ringtone !== 'undefined' && Ringtone.stopPreview) {
    try { Ringtone.stopPreview(); } catch (e) {}
  }

  var c = getActiveContact();
  if (!c) {
    setCiTitle('聊天信息');
    body.innerHTML = '<div class="empty-state"><div class="es-icon"><i class="fas fa-user-slash"></i></div>' +
      '<div class="es-title">梦角已不存在</div></div>';
    return;
  }

  if (_ciSub === 'settings') return renderCiSettings();
  if (_ciSub === 'members')  return renderCiMembers();
  if (_ciSub === 'bubble')   return renderCiBubbleCss();
  if (_ciSub === 'avatarlib') return isGroupContact(c) ? renderCiGroupAvatar() : renderCiGallery('avatar');
  if (_ciSub === 'coverlib') return renderCiGallery('cover');
  if (_ciSub === 'history')  return renderCiHistory();
  if (_ciSub === 'calls')    return renderCiCalls();
  if (_ciSub === 'chatbg')   return renderCiBg('chat');
  if (_ciSub === 'callbg')   return renderCiBg('call');
  if (_ciSub === 'ringtone') return renderCiRingtone();
  renderCiMain();
}

// ---------- 二级主列表 ----------
function renderCiMain() {
  var body = document.getElementById('contactinfo-body');
  var c = getActiveContact();
  setCiTitle(isGroupContact(c) ? '群聊信息' : '聊天信息');

  var msgs = messagesByContact[c.id] || [];
  var calls = callLogs[c.id] || [];

  var group = isGroupContact(c);
  var ringtone = c.callRingtone && c.callRingtone.audioId ? c.callRingtone : null;
  var mainRows = [
    group
      ? sRow({ ico: '<i class="fas fa-users"></i>', label: '修改群头像', sub: groupAvatarImage(c) ? '已自定义 · 由你手动控制' : '上传图片自定义群头像', arrow: true, act: 'ci-avatarlib' })
      : sRow({ ico: '<i class="fas fa-user-circle"></i>', label: '修改头像', sub: '上传图库 · 梦角会自己换', arrow: true, act: 'ci-avatarlib' }),
    sRow({ ico: '<i class="fas fa-images"></i>', label: '朋友圈', sub: c.name + ' 分享过的瞬间', arrow: true, act: 'ci-moments' }),
    sRow({ ico: '<i class="fas fa-image-portrait"></i>', label: '修改朋友圈背景', sub: _mIdentityCoverHint(c), arrow: true, act: 'ci-coverlib' }),
    sRow({ ico: '<i class="fas fa-comment-dots"></i>', label: '修改聊天气泡', sub: bubbleModeLabel(), arrow: true, act: 'ci-bubble' }),
    sRow({ ico: '<i class="fas fa-clock-rotate-left"></i>', label: '历史聊天', sub: msgs.length + ' 条记录 · 可搜索', arrow: true, act: 'ci-history' }),
    sRow({ ico: '<i class="fas fa-phone"></i>', label: '历史通话', sub: calls.length ? calls.length + ' 条记录' : '暂无通话记录', arrow: true, act: 'ci-calls' }),
    sRow({ ico: '<i class="fas fa-image"></i>', label: '修改通话背景', sub: c.callBgImage ? '已自定义 · 点击更换' : '默认背景 · 点击自定义', arrow: true, act: 'ci-callbg' }),
    group ? '' : sRow({ ico: '<i class="fas fa-music"></i>', label: '视频来电铃声', sub: ringtone ? '已自定义 · ' + (ringtone.name || '自定义音频') : '默认铃声 · 点击自定义', arrow: true, act: 'ci-ringtone' }),
    group ? '' : sRow({ ico: '<i class="fas fa-door-closed"></i>', label: '让 TA 反省一下', sub: (typeof darkroomInfoSub === 'function' ? darkroomInfoSub(c) : '关小黑屋 5/15/30 分钟 · 随时可放出来'), subId: 'ci-darkroom-sub', arrow: true, act: 'ci-darkroom' }),
    sRow({ ico: '<i class="fas fa-palette"></i>', label: '修改聊天背景', sub: c.chatBgImage ? '已自定义 · 点击更换' : '默认背景 · 点击自定义', arrow: true, act: 'ci-chatbg' }),
    sRow({ ico: '<i class="fas fa-sliders-h"></i>', label: '聊天设置', sub: '昵称 · 字卡库 · 记录', arrow: true, act: 'ci-settings' })
  ];

  // 群聊名称和群成员也放在主页面，和头像一样一眼可见；点群名本身同样可以改名。
  if (group) {
    mainRows.splice(1, 0,
      sRow({ ico: '<i class="fas fa-pen"></i>', label: '修改群聊名称', val: c.name, act: 'ci-rename' }),
      sRow({ ico: '<i class="fas fa-users"></i>', label: '群成员', sub: getGroupMemberIds(c).length + ' 位梦角 · 可增加或移出', arrow: true, act: 'ci-members' })
    );
  }

  body.innerHTML = ciProfileHtml(c) + '<div class="ci-card">' + mainRows.join('') + '</div>';

  bindCiActs(body);
}

function _mIdentityCoverHint(c) {
  var lib = galleryFor('cover', c.id);
  return (momentsCovers[c.id] ? '已自定义' : '默认背景') + ' · 图库 ' + lib.length + ' 张';
}

// 顶部资料区（参考图：大头像 + 昵称 + 编辑笔 + 个签徽标）
function ciProfileHtml(c) {
  var ava = avatarHtml(contactAvatar(c));
  var sign = c.signature
    ? '<div class="ci-profile-sign"><span class="ci-sign-dot"></span>' + escapeHtml(c.signature) + '</div>'
    : '';
  return '<div class="ci-profile">' +
      '<div class="ci-profile-avatar" data-act="ci-avatarlib">' + ava + '</div>' +
      '<div class="ci-profile-main">' +
        '<div class="ci-profile-name" data-act="ci-rename">' + escapeHtml(c.name) +
          '<span class="ci-profile-edit"><i class="fas fa-pen"></i></span>' +
        '</div>' +
        sign +
      '</div>' +
    '</div>';
}

// ---------- 三级：聊天设置（原 ⋯ 弹层的全部内容） ----------
// 拼音打字：单聊梦角各自的三态开关（跟随全局 / 开启 / 关闭），存在 contact.pinyinTyping
function ciPinyinModeRow(c) {
  var mode = (typeof pinyinTypingModeForContact === 'function')
    ? pinyinTypingModeForContact(c)
    : (c && c.pinyinTyping === true ? 'on' : (c && c.pinyinTyping === false ? 'off' : 'inherit'));
  var globalOn = settings.pinyinTypingEnabled !== false;
  var sub = mode === 'on'
    ? '单独开启 · 气泡里汉字上方标注拼音'
    : (mode === 'off'
      ? '单独关闭 · 气泡只显示汉字'
      : '跟随全局（当前' + (globalOn ? '开启' : '关闭') + '）');
  function btn(val, label) {
    return '<button type="button" class="ci-py-btn' + (mode === val ? ' active' : '') +
      '" data-ci-py="' + val + '">' + label + '</button>';
  }
  return '<div class="set-row ci-py-row">' +
    '<span class="row-ico"><i class="fas fa-keyboard"></i></span>' +
    '<span class="row-txt">' +
      '<span class="row-label">拼音打字</span>' +
      '<span class="row-sub">' + escapeHtml(sub) + '</span>' +
    '</span>' +
    '<div class="ci-py-mode-wrap">' +
      '<div class="ci-py-mode" role="group" aria-label="拼音打字">' +
        btn('inherit', '跟随全局') + btn('on', '开启') + btn('off', '关闭') +
      '</div>' +
    '</div>' +
  '</div>';
}

// 英文打字：单聊梦角各自的三态开关（跟随全局 / 开启 / 关闭），存在 contact.englishTyping
function ciEnglishModeRow(c) {
  var mode = (typeof englishTypingModeForContact === 'function')
    ? englishTypingModeForContact(c)
    : (c && c.englishTyping === true ? 'on' : (c && c.englishTyping === false ? 'off' : 'inherit'));
  var globalOn = settings.englishTypingEnabled !== false;
  var sub = mode === 'on'
    ? '单独开启 · 气泡里显示英文短句和翻译'
    : (mode === 'off'
      ? '单独关闭 · 气泡只显示普通文字'
      : '跟随全局（当前' + (globalOn ? '开启' : '关闭') + '）');
  function btn(val, label) {
    return '<button type="button" class="ci-py-btn' + (mode === val ? ' active' : '') +
      '" data-ci-en="' + val + '">' + label + '</button>';
  }
  return '<div class="set-row ci-py-row">' +
    '<span class="row-ico"><i class="fas fa-language"></i></span>' +
    '<span class="row-txt">' +
      '<span class="row-label">英文打字</span>' +
      '<span class="row-sub">' + escapeHtml(sub) + '</span>' +
    '</span>' +
    '<div class="ci-py-mode-wrap">' +
      '<div class="ci-py-mode" role="group" aria-label="英文打字">' +
        btn('inherit', '跟随全局') + btn('on', '开启') + btn('off', '关闭') +
      '</div>' +
    '</div>' +
  '</div>';
}

function renderCiSettings() {
  var body = document.getElementById('contactinfo-body');
  var c = getActiveContact();
  setCiTitle('聊天设置');

  var msgs = messagesByContact[c.id] || [];
  var favCount = msgs.filter(function (m) { return m.favorited; }).length;
  var rows = [];

  if (isGroupContact(c)) {
    rows.push(sRow({ ico: '<i class="fas fa-users"></i>', label: '群成员', sub: getGroupMemberIds(c).length + ' 位梦角', arrow: true, act: 'ci-members' }));
    rows.push(sRow({ ico: '<i class="fas fa-pen"></i>', label: '修改群聊名称', val: c.name, act: 'ci-rename' }));
  } else {
    rows.push(sRow({ ico: '<i class="fas fa-book"></i>', label: '专属字卡库', sub: (contactReplyPools[c.id] || []).length + ' 条专属字卡', arrow: true, act: 'ci-pool' }));
    rows.push(sRow({ ico: '<i class="fas fa-pen"></i>', label: '修改昵称', val: c.name, act: 'ci-rename' }));
    rows.push(sRow({ ico: '<i class="fas fa-at"></i>', label: '修改用户名', val: '@' + (c.handle || c.name), act: 'ci-handle' }));
    rows.push(ciPinyinModeRow(c));
    rows.push(ciEnglishModeRow(c));
  }
  rows.push(sRow({ ico: '<i class="fas fa-folder"></i>', label: '收藏的字卡', sub: favCount + ' 条', arrow: true, act: 'ci-favs' }));
  rows.push(sRow({ ico: '<i class="fas fa-broom"></i>', label: '清空此聊天记录', sub: '共 ' + msgs.length + ' 条', arrow: true, act: 'ci-clear' }));
  rows.push(sRow({ ico: '<i class="fas fa-trash-alt"></i>', label: isGroupContact(c) ? '解散群聊' : '删除梦角', arrow: true, act: 'ci-del' }));

  body.innerHTML = '<div class="ci-card">' + rows.join('') + '</div>';

  bindCiActs(body);
}

function bindCiActs(body) {
  body.querySelectorAll('[data-act]').forEach(function (el) {
    if (el.dataset.act === 'none') return;
    el.addEventListener('click', function () { handleCiAct(el.dataset.act); });
  });
  // 拼音打字三态：跟随全局 / 开启 / 关闭（只对单聊梦角；群聊没有这一行）
  body.querySelectorAll('[data-ci-py]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var c = getActiveContact();
      if (!c || isGroupContact(c)) return;
      var mode = btn.getAttribute('data-ci-py');
      if (mode === 'on') c.pinyinTyping = true;
      else if (mode === 'off') c.pinyinTyping = false;
      else delete c.pinyinTyping;
      saveData();
      // 聊天页此时被资料页盖住：等返回聊天页后再重绘气泡，避免把隐藏中的滚动位置重置
      window.__kismetPinyinDirty = true;
      renderContactInfo('settings');
      toast(mode === 'on' ? '已为 TA 开启拼音打字'
        : (mode === 'off' ? '已为 TA 关闭拼音打字' : '拼音打字已跟随全局'));
    });
  });
  // 英文打字三态：跟随全局 / 开启 / 关闭（只对单聊梦角；群聊没有这一行）
  body.querySelectorAll('[data-ci-en]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var c = getActiveContact();
      if (!c || isGroupContact(c)) return;
      var mode = btn.getAttribute('data-ci-en');
      if (mode === 'on') c.englishTyping = true;
      else if (mode === 'off') c.englishTyping = false;
      else delete c.englishTyping;
      saveData();
      // 聊天页此时被资料页盖住：等返回聊天页后再重绘气泡，避免把隐藏中的滚动位置重置（拼音/英文打字共用）
      window.__kismetPinyinDirty = true;
      renderContactInfo('settings');
      toast(mode === 'on' ? '已为 TA 开启英文打字'
        : (mode === 'off' ? '已为 TA 关闭英文打字' : '英文打字已跟随全局'));
    });
  });
}

function handleCiAct(act) {
  switch (act) {
    case 'ci-moments':
      // 朋友圈：只展示该梦角自己发的动态
      renderMoments({ contactId: getActiveContact().id, onlyPartner: true });
      showView('moments');
      break;
    case 'ci-settings':  renderContactInfo('settings'); break;
    case 'ci-members':   renderContactInfo('members'); break;
    case 'ci-bubble':    renderContactInfo('bubble'); break;
    case 'ci-avatarlib': renderContactInfo('avatarlib'); break;
    case 'ci-coverlib':  renderContactInfo('coverlib'); break;
    case 'ci-history':   renderContactInfo('history'); break;
    case 'ci-calls':     renderContactInfo('calls'); break;
    case 'ci-chatbg':    renderContactInfo('chatbg'); break;
    case 'ci-callbg':    renderContactInfo('callbg'); break;
    case 'ci-ringtone':  renderContactInfo('ringtone'); break;
    case 'ci-darkroom':  if (typeof darkroomOpenSheet === 'function') darkroomOpenSheet(getActiveContact().id); break;
    // 以下沿用原 ⋯ 弹层的动作
    case 'ci-rename':  chatInfoAction('rename'); break;
    case 'ci-handle':  chatInfoAction('handle'); break;
    case 'ci-pool':    chatInfoAction('pool'); break;
    case 'ci-favs':    chatInfoAction('favs'); break;
    case 'ci-clear':   chatInfoAction('clear'); break;
    case 'ci-del':     chatInfoAction('del'); break;
  }
}

// ---------- 三级：群聊自定义头像（由用户手动上传 / 恢复默认，不随机自动换） ----------
function renderCiGroupAvatar() {
  var body = document.getElementById('contactinfo-body');
  var c = getActiveContact();
  if (!c) return;
  var custom = groupAvatarImage(c);
  setCiTitle('修改群头像');

  body.innerHTML =
    '<div class="ci-cur">' +
      '<div class="ci-cur-box">' + avatarHtml(contactAvatar(c)) + '</div>' +
      '<div class="ci-cur-txt"><div class="ci-cur-name">' + escapeHtml(c.name) + ' 的群头像</div>' +
        '<div class="ci-cur-sub">' + (custom ? '已自定义 · 由你控制' : '默认群头像 · 还没有自定义') + '</div></div>' +
    '</div>' +
    '<div class="ci-gal">' +
      '<button class="ci-gal-add" id="ci-group-ava-upload"><i class="fas fa-plus"></i><span>上传图片</span></button>' +
      (custom ? '<button class="ci-gal-add" id="ci-group-ava-reset"><i class="fas fa-rotate-left"></i><span>恢复默认</span></button>' : '') +
    '</div>' +
    '<input type="file" id="ci-group-ava-input" accept="image/*" style="display:none;">' +
    '<div class="set-note">群头像由你手动设置，不会随机或自动更换。上传后按 1:1 裁剪并立即生效；不设置则使用默认群头像。</div>';

  var input = body.querySelector('#ci-group-ava-input');
  body.querySelector('#ci-group-ava-upload').addEventListener('click', function () { input.click(); });
  input.addEventListener('change', function () {
    var file = Array.prototype.slice.call(input.files || []).filter(function (f) {
      return f && f.type && f.type.indexOf('image') === 0;
    })[0];
    input.value = '';
    if (!file) return;
    openCropper(file, 'avatar', function (url) {
      c.avatar = url;
      saveData();
      if (typeof renderContactList === 'function') renderContactList();
      renderContactInfo('avatarlib');
      toast('群头像已更新');
    });
  });
  var resetBtn = body.querySelector('#ci-group-ava-reset');
  if (resetBtn) resetBtn.addEventListener('click', function () {
    confirmModal('恢复默认群头像', '将移除已上传的群头像，恢复默认群头像。', function () {
      c.avatar = '';
      saveData();
      if (typeof renderContactList === 'function') renderContactList();
      renderContactInfo('avatarlib');
      toast('已恢复默认群头像');
    }, { danger: true });
  });
}

// ---------- 三级：头像图库 / 朋友圈背景图库 ----------
// kind: 'avatar' 头像库 | 'cover' 朋友圈背景库（每个梦角各自独立）
function renderCiGallery(kind) {
  var body = document.getElementById('contactinfo-body');
  var c = getActiveContact();
  var isAva = kind === 'avatar';
  setCiTitle(isAva ? '修改头像' : '修改朋友圈背景');

  var store = isAva ? contactAvatars : contactCovers;
  if (!Array.isArray(store[c.id])) store[c.id] = [];
  var lib = store[c.id];
  var current = isAva ? contactAvatar(c) : (momentsCovers[c.id] || null);
  var what = isAva ? '头像' : '朋友圈背景';

  var cells = lib.map(function (src, i) {
    var inUse = current === src;
    return '<div class="ci-gal-cell' + (inUse ? ' on' : '') + '" data-i="' + i + '">' +
        '<img src="' + escapeHtml(src) + '" alt="">' +
        '<span class="ci-gal-del" data-del="' + i + '"><i class="fas fa-times"></i></span>' +
        (inUse ? '<span class="ci-gal-badge">使用中</span>' : '') +
      '</div>';
  }).join('');

  body.innerHTML =
    '<div class="ci-cur">' +
      '<div class="ci-cur-box">' + avatarHtml(current, isAva ? '🌷' : '') + '</div>' +
      '<div class="ci-cur-txt"><div class="ci-cur-name">' + escapeHtml(c.name) + ' 现在的' + what + '</div>' +
        '<div class="ci-cur-sub">' + (lib.length ? '图库 ' + lib.length + ' 张' : '还没有上传过图片') + '</div></div>' +
    '</div>' +

    '<div class="ci-gal">' + cells +
      '<button class="ci-gal-add" id="ci-gal-upload"><i class="fas fa-plus"></i><span>上传图片</span></button>' +
    '</div>' +
    '<input type="file" id="ci-gal-input" accept="image/*" multiple style="display:none;">' +

    '<div class="set-note">' + (lib.length
      ? '点图库里的任意一张 = 发送给 ' + escapeHtml(c.name) + ' 推荐（对方 ' +
        settings.partnerRecAcceptMin + '%~' + settings.partnerRecAcceptMax + '% 会同意）；右上角 × 删除这张。'
      : (isAva
        ? '上传第一张就会直接换上；图库 ≥2 张时，' + escapeHtml(c.name) + ' 会隔一段时间自己随机换一张。删光则回到灰色占位图。'
        : '上传 2 张及以上后，' + escapeHtml(c.name) + ' 会隔一段时间自己随机换一张。')) + '</div>' +

    ciAutoSwapGroupHtml();

  // 上传
  var input = body.querySelector('#ci-gal-input');
  body.querySelector('#ci-gal-upload').addEventListener('click', function () { input.click(); });
  input.addEventListener('change', function () {
    var files = Array.prototype.slice.call(input.files || []).filter(function (f) {
      return f && f.type && f.type.indexOf('image') === 0;
    });
    input.value = '';
    if (!files.length) return;
    if (lib.length + files.length > 12) { toast('图库最多 12 张'); return; }
    // 头像库裁 1:1，朋友圈背景库裁 16:9；多张时逐张裁
    var cropKind = kind === 'avatar' ? 'avatar' : 'bg';
    var i = 0;
    (function next() {
      if (i >= files.length) {
        // 图库空→有、或当前戴的那张已被删掉时，把头像对齐到库里。
        // 上传第一张就等于"默认换上"，不用再等梦角自主更换那一轮。
        if (kind === 'avatar') syncAvatarToLibrary(c, false);
        saveData();
        renderContactInfo(kind === 'avatar' ? 'avatarlib' : 'coverlib');
        toast('已加入图库 · 可以点图推荐给 ' + c.name);
        return;
      }
      openCropper(files[i++], cropKind, function (url) {
        lib.push(url); next();
      });
    })();
  });

  // 点图 = 推荐；点 × = 删除
  body.querySelectorAll('.ci-gal-cell').forEach(function (cell) {
    cell.addEventListener('click', function (e) {
      var del = e.target.closest('[data-del]');
      if (del) {
        e.stopPropagation();
        var i = Number(del.dataset.del);
        lib.splice(i, 1);
        // 删掉正戴着的那张时换下一张；整库删空就回到灰色占位图
        if (kind === 'avatar') syncAvatarToLibrary(c, false);
        saveData();
        renderContactInfo(kind === 'avatar' ? 'avatarlib' : 'coverlib');
        return;
      }
      var src = lib[Number(cell.dataset.i)];
      if (!src) return;
      confirmModal('推荐给 ' + c.name,
        '确定把这张' + what + '推荐给 ' + c.name + ' 吗？',
        function () { sendImageRecommend(c, kind, src); renderContactInfo(kind === 'avatar' ? 'avatarlib' : 'coverlib'); },
        { danger: false });
    });
  });

  bindAutoSwapEvents(body, kind);
}

// 「梦角自主更换」设置组（两个图库页共用同一套开关）
function ciAutoSwapGroupHtml() {
  var min = Math.max(3, Math.min(30, Number(settings.partnerAutoSwapMinDays) || 3));
  var max = Math.max(min, Math.min(30, Number(settings.partnerAutoSwapMaxDays) || 30));
  var chance = Math.max(0, Math.min(100, Number(settings.partnerAutoSwapChance) || 0));
  return '<div class="set-group ci-swap-group"><div class="sg-lab">梦角自主更换</div>' +
      '<div class="set-card">' +
        '<div class="set-row"><span class="row-ico"><i class="fas fa-random"></i></span>' +
          '<span class="row-txt"><span class="row-label">让梦角自己换</span>' +
          '<span class="row-sub">图库 ≥2 张时，到点后随机挑一张换上</span></span>' +
          '<label class="switch"><input type="checkbox" id="ci-swap-on"' +
            (settings.partnerAutoSwapEnabled ? ' checked' : '') + '><span class="knob"></span></label>' +
        '</div>' +
        '<div class="set-row"><span class="row-ico"><i class="fas fa-hourglass-half"></i></span>' +
          '<span class="row-txt"><span class="row-label">更换间隔</span>' +
          '<span class="row-sub">每隔多久给梦角一次换的机会</span></span>' +
          '<input type="range" class="ci-swap-range" id="ci-swap-min" min="3" max="30" step="1" value="' + min + '">' +
          '<span class="ci-swap-val" id="ci-swap-min-v">' + min + ' 天</span>' +
        '</div>' +
        '<div class="set-row"><span class="row-ico"><i class="fas fa-dice"></i></span>' +
          '<span class="row-txt"><span class="row-label">更换概率</span>' +
          '<span class="row-sub">到点后真正换一张的概率</span></span>' +
          '<input type="range" class="ci-swap-range" id="ci-swap-chance" min="0" max="100" step="5" value="' + chance + '">' +
          '<span class="ci-swap-val" id="ci-swap-chance-v">' + chance + '%</span>' +
        '</div>' +
      '</div></div>';
}

function bindAutoSwapEvents(body, kind) {
  var sub = kind === 'avatar' ? 'avatarlib' : 'coverlib';
  var on = body.querySelector('#ci-swap-on');
  if (on) on.addEventListener('change', function () {
    settings.partnerAutoSwapEnabled = on.checked;
    saveData();
    toast(on.checked ? '梦角会自己换图了' : '已关闭自主更换');
  });

  // 间隔：拖动时始终维持 min ≤ max
  var minEl = body.querySelector('#ci-swap-min');
  var minVal = body.querySelector('#ci-swap-min-v');
  if (minEl) minEl.addEventListener('input', function () {
    var v = Math.max(3, Math.min(30, Number(minEl.value) || 3));
    minEl.value = v;
    settings.partnerAutoSwapMinDays = v;
    if (settings.partnerAutoSwapMaxDays < v) settings.partnerAutoSwapMaxDays = v;
    saveData();
    if (minVal) minVal.textContent = v + ' 天';
  });
  if (minEl) minEl.addEventListener('change', function () { renderContactInfo(sub); });

  var chEl = body.querySelector('#ci-swap-chance');
  var chVal = body.querySelector('#ci-swap-chance-v');
  if (chEl) chEl.addEventListener('input', function () {
    var v = Math.max(0, Math.min(100, Number(chEl.value) || 0));
    settings.partnerAutoSwapChance = v;
    saveData();
    if (chVal) chVal.textContent = v + '%';
  });
}

// ---------- 三级：历史聊天（微信式「聊天记录」搜索页，非对话回放） ----------
function renderCiHistory() {
  var body = document.getElementById('contactinfo-body');
  setCiTitle('历史聊天');

  body.innerHTML =
    '<div class="wx-search ci-search">' +
      '<input type="text" id="ci-history-search" placeholder="搜索聊天记录" value="' + escapeHtml(_ciQuery) + '">' +
    '</div>' +
    '<div class="ci-history-list" id="ci-history-list"></div>';

  var input = document.getElementById('ci-history-search');
  input.addEventListener('input', function () {
    _ciQuery = input.value.trim();
    renderCiHistoryList();
  });

  renderCiHistoryList();
  if (_ciQuery) input.focus();
}

function renderCiHistoryList() {
  var box = document.getElementById('ci-history-list');
  if (!box) return;
  var c = getActiveContact();
  var msgs = messagesByContact[c.id] || [];

  if (!msgs.length) {
    box.innerHTML = ciEmpty('fa-comment-slash', '还没有聊天记录', '发第一条字卡就会出现在这里');
    return;
  }

  var q = _ciQuery.toLowerCase();
  var hit = [];
  msgs.forEach(function (m, i) {
    if (!q || ciMsgText(m).toLowerCase().indexOf(q) !== -1) hit.push({ m: m, idx: i });
  });
  hit.reverse();   // 最新的在最上

  if (!hit.length) {
    box.innerHTML = ciEmpty('fa-magnifying-glass', '没有找到相关记录', '换个词再试试，或清空搜索框查看全部');
    return;
  }

  var html = '<div class="ci-count">' +
    (_ciQuery ? '找到 <b>' + hit.length + '</b> 条相关记录' : '共 ' + hit.length + ' 条记录') + '</div>';

  var prevTs = 0;
  hit.forEach(function (item) {
    var m = item.m;
    if (!sameDay(prevTs, m.timestamp)) {
      html += '<div class="ci-day"><span>' + escapeHtml(formatDayLabel(m.timestamp)) + '</span></div>';
      prevTs = m.timestamp;
    }
    html += ciHitHtml(m, c, _ciQuery, item.idx);
  });
  box.innerHTML = html;

  // 点击/回车结果 → 回到聊天页并定位到这条消息（仿微信聊天记录搜索）
  box.querySelectorAll('.ci-hit').forEach(function (el) {
    function go() {
      var rawIdx = el.getAttribute('data-idx');
      var idx = (rawIdx === null || rawIdx === '') ? -1 : Number(rawIdx);
      jumpToChatMessage(c.id, el.getAttribute('data-mid'), idx);
    }
    el.addEventListener('click', go);
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); }
    });
  });
}

// 一条结果：头像 + 发言人 + 内容摘要（命中词高亮），不做左右对话气泡
function ciHitHtml(m, c, q, idx) {
  var mine = m.sender === 'user';
  var who = mine ? ((homeProfile && homeProfile.name) || '我')
                 : (isGroupContact(c) && m.senderId
                    ? ((memberById(m.senderId) || {}).name || '梦角')
                    : c.name);
  var ava = mine ? myAvatar() : contactAvatar(c);
  if (/^(data:|https?:|blob:)/.test(String(ava))) {
    ava = '<img src="' + escapeHtml(ava) + '" alt="">';
  } else {
    ava = escapeHtml(ava);
  }

  return '<div class="ci-hit" role="button" tabindex="0" data-mid="' +
      (m.id != null ? escapeHtml(String(m.id)) : '') +
      '" data-idx="' + (typeof idx === 'number' && idx >= 0 ? idx : '') + '">' +
      '<div class="ci-hit-avatar">' + ava + '</div>' +
      '<div class="ci-hit-main">' +
        '<div class="ci-hit-head"><span class="ci-hit-who">' + escapeHtml(who) + '</span>' +
          '<span class="ci-hit-ts">' + escapeHtml(formatTimeHM(m.timestamp)) + '</span></div>' +
        '<div class="ci-hit-text">' + _ciHighlight(ciMsgText(m), q) + '</div>' +
        (m.image ? '<img class="ci-msg-img" data-src="' + escapeHtml(m.image) + '" src="' + escapeHtml(m.image) + '" alt="">' : '') +
      '</div>' +
    '</div>';
}

// 消息的可搜索文本（图片/语音/红包等折叠成占位词）
function ciMsgText(m) {
  if (m.recalled) return (m.sender === 'user' ? '你' : '对方') + '撤回了一条消息';
  if (m.type === 'redpacket') return '红包 ' + (m.text || '');
  if (m.type === 'question') return '问问你 ' + (m.question || m.text || '');
  if (m.type === 'reverse-questionnaire') return '反向问卷 ' + (m.rqTitle || m.text || '');
  if (m.type === 'reverse-result') return '问卷结果 ' + (m.rqTitle || m.text || '');
  if (m.image) return '[图片]';
  if (m.voice) {
    var v = m.voice;
    if (typeof v === 'string') return '[语音] ' + v + '"';
    return '[语音]' + (v && v.text ? ' ' + v.text : '');
  }
  return m.text || '';
}

// 命中词高亮（文本与关键词同走一次转义，长度对齐不会出现错位）
function _ciHighlight(text, q) {
  var safe = escapeHtml(text);
  if (!q) return safe;
  var needle = escapeHtml(q);
  var idx = safe.toLowerCase().indexOf(needle.toLowerCase());
  if (idx === -1) return safe;
  return safe.slice(0, idx) + '<mark>' + safe.slice(idx, idx + needle.length) + '</mark>' + safe.slice(idx + needle.length);
}

// ---------- 搜索结果跳转：回到聊天页，滚到目标消息并短暂高亮 ----------
var _ciJumpSeq = 0;

function _ciCenterRow(stream, row) {
  if (!stream || !row) return;
  var sRect = stream.getBoundingClientRect();
  var rRect = row.getBoundingClientRect();
  var top = stream.scrollTop + (rRect.top - sRect.top) - (stream.clientHeight - rRect.height) / 2;
  stream.scrollTop = Math.max(0, top);
}

function jumpToChatMessage(contactId, msgId, idx) {
  var c = contacts.find(function (x) { return x.id === contactId; });
  if (!c) { toast('这条消息已不存在'); return; }
  var seq = ++_ciJumpSeq;

  var list = messagesByContact[c.id] || [];
  var targetMsg = null;
  var hasId = msgId !== null && msgId !== undefined && String(msgId) !== '';
  if (hasId) {
    targetMsg = list.find(function (m) { return m && m.id != null && String(m.id) === String(msgId); }) || null;
  } else if (typeof idx === 'number' && isFinite(idx) && idx >= 0 && idx < list.length) {
    // 旧版无 id 的消息按搜索时的下标定位
    targetMsg = list[idx] || null;
  }
  if (!targetMsg) { toast('这条消息已不存在'); return; }
  _ciSub = null;

  var targetKey = targetMsg.id != null ? String(targetMsg.id) : '';
  var targetIdx = list.indexOf(targetMsg);

  if (activeContactId !== contactId && typeof openChat === 'function') {
    openChat(contactId);
  } else {
    showView('chat');
    if (typeof renderAllMessages === 'function') renderAllMessages({ keepScroll: 0 });
  }
  // 资料页里改过拼音/英文开关时，聊天页已经按最新设置重绘，不用再让返回逻辑重绘一次
  window.__kismetPinyinDirty = false;

  var stream = DOMElements.chatStream;
  if (!stream) return;

  // 等视图显示并完成一次布局后再定位，避免量到隐藏状态下的 0 高度
  requestAnimationFrame(function () {
    requestAnimationFrame(function () {
      if (seq !== _ciJumpSeq) return;
      var rows = stream.querySelectorAll('.msg-row');
      var target = null;
      if (targetIdx >= 0 && rows[targetIdx]) {
        var byIdx = rows[targetIdx];
        if (!targetKey || String(byIdx.dataset.id || '') === targetKey) target = byIdx;
      }
      if (!target && targetKey) {
        target = Array.prototype.find.call(rows, function (r) {
          return String(r.dataset.id || '') === targetKey;
        }) || null;
      }
      if (!target) { toast('这条消息已不存在'); return; }

      _ciCenterRow(stream, target);
      target.classList.add('msg-jump-target');
      setTimeout(function () { target.classList.remove('msg-jump-target'); }, 2000);

      // 图片解码会改变行高：未加载完的图片加载后，用户没有自己滚动就重新对准目标
      var expectedTop = stream.scrollTop;
      Array.prototype.forEach.call(stream.querySelectorAll('img'), function (img) {
        if (img.complete) return;
        img.addEventListener('load', function () {
          if (seq !== _ciJumpSeq || !target.isConnected) return;
          if (Math.abs(stream.scrollTop - expectedTop) > 2) return;
          _ciCenterRow(stream, target);
          expectedTop = stream.scrollTop;
        }, { once: true });
      });
    });
  });
}

// ---------- 三级：历史通话 ----------
function renderCiCalls() {
  var body = document.getElementById('contactinfo-body');
  var c = getActiveContact();
  setCiTitle('历史通话');

  var calls = (callLogs[c.id] || []).slice().sort(function (a, b) { return b.ts - a.ts; });
  if (!calls.length) {
    body.innerHTML = ciEmpty('fa-phone-slash', '暂无通话记录', '点击聊天页的 📹 视频通话后会记录在这里');
    return;
  }

  body.innerHTML = '<div class="ci-card">' + calls.map(function (call) {
    var isVideo = call.kind === 'video';
    var label = isVideo ? '视频通话' : '语音通话';
    var detail = call.missed
      ? '未接通'
      : (call.duration > 0 ? ciDuration(call.duration) : '已接通');
    return '<div class="set-row">' +
        '<span class="row-ico">' + (isVideo
          ? '<i class="fas fa-video"></i>'
          : '<i class="fas fa-phone"></i>') + '</span>' +
        '<span class="row-txt">' +
          '<span class="row-label">' + label + (call.missed ? ' · 未接通' : '') + '</span>' +
          '<span class="row-sub">' + escapeHtml(detail) + ' · ' + escapeHtml(formatDayLabel(call.ts)) + '</span>' +
        '</span>' +
        '<span class="row-val">' + escapeHtml(formatTimeHM(call.ts)) + '</span>' +
      '</div>';
  }).join('') + '</div>';

  var clearBtn = document.createElement('div');
  clearBtn.className = 'ci-danger-btn';
  clearBtn.textContent = '清空通话记录';
  clearBtn.addEventListener('click', function () {
    confirmModal('清空通话记录', '将删除与「' + c.name + '」的全部通话记录，确定吗？', function () {
      callLogs[c.id] = [];
      saveData();
      renderContactInfo('calls');
      toast('已清空');
    }, { danger: true });
  });
  body.appendChild(clearBtn);
}

function ciDuration(sec) {
  var m = Math.floor(sec / 60), s = sec % 60;
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  return m > 0 ? (m + ' 分 ' + pad(s) + ' 秒') : (s + ' 秒');
}

// ---------- 三级：修改聊天背景 / 通话背景 ----------
function renderCiBg(kind) {
  var body = document.getElementById('contactinfo-body');
  var c = getActiveContact();
  if (!c) return;
  var isChat = kind === 'chat';
  var field = isChat ? 'chatBgImage' : 'callBgImage';
  setCiTitle(isChat ? '修改聊天背景' : '修改通话背景');

  var cur = c[field] || '';
  var thumb = cur
    ? '<img src="' + escapeHtml(cur) + '" alt="">'
    : '<i class="fas fa-image"></i>';

  body.innerHTML =
    '<div class="ci-card">' +
      '<div class="ci-bg-row">' +
        '<div class="ci-bg-thumb">' + thumb + '</div>' +
        '<div class="ci-bg-actions">' +
          '<button class="row-btn ci-bg-btn" id="ci-bg-upload"><i class="fas fa-plus"></i> 上传图片</button>' +
          (cur ? '<button class="row-btn ci-bg-btn" id="ci-bg-clear">清除背景</button>' : '') +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="set-note">' +
      (isChat
        ? '聊天背景只对「' + escapeHtml(c.name) + '」生效，其他梦角/群聊各自独立；叠加半透明遮罩以保证气泡可读。'
        : '通话背景只对「' + escapeHtml(c.name) + '」生效，其他梦角/群聊各自独立。') +
    '</div>' +
    '<input type="file" id="ci-bg-input" accept="image/*" style="display:none;">';

  var input = body.querySelector('#ci-bg-input');
  var upload = body.querySelector('#ci-bg-upload');
  if (upload && input) upload.addEventListener('click', function () { input.click(); });
  if (input) input.addEventListener('change', function () {
    var file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    if (file.size > MAX_IMAGE_SIZE) { toast('图片请小于 ' + imageLimitLabel()); return; }
    openCropper(file, 'chatbg', function (dataUrl) {
      c[field] = dataUrl;
      saveData();
      if (isChat && typeof applyChatBackground === 'function') applyChatBackground(c.id);
      renderContactInfo(kind);
      toast(isChat ? '聊天背景已更换' : '通话背景已更换');
    });
  });

  var clear = body.querySelector('#ci-bg-clear');
  if (clear) clear.addEventListener('click', function () {
    c[field] = '';
    saveData();
    if (isChat && typeof applyChatBackground === 'function') applyChatBackground(c.id);
    renderContactInfo(kind);
    toast('已清除背景');
  });
}

// ---------- 三级：群成员管理（增加 / 移出 / 禁言，保留历史消息，至少保留 1 位） ----------
function _ciPickMuteDuration(title, cb) {
  var items = GROUP_MUTE_DURATIONS.map(function (d) {
    return { label: d.label, act: 'm' + d.minutes };
  });
  items.push({ label: '取消', act: 'cancel', cancel: true });
  showSheet(title, items, function (act) {
    var s = String(act || '');
    if (s.indexOf('m') !== 0) return;
    var mins = Number(s.slice(1));
    var dur = null;
    for (var i = 0; i < GROUP_MUTE_DURATIONS.length; i++) {
      if (GROUP_MUTE_DURATIONS[i].minutes === mins) { dur = GROUP_MUTE_DURATIONS[i]; break; }
    }
    if (!dur) return;
    cb(Date.now() + dur.minutes * 60000, dur.label);
  });
}

function renderCiMembers() {
  var body = document.getElementById('contactinfo-body');
  var c = getActiveContact();
  if (!c) return;
  if (!isGroupContact(c)) { renderCiMain(); return; }
  setCiTitle('群成员');

  if (typeof _pruneGroupMutes === 'function') _pruneGroupMutes(c, true);

  var ids = getGroupMemberIds(c);
  var canRemove = ids.length > 1;
  var now = Date.now();
  var allUntil = getGroupAllMuteUntil(c);
  var allActive = _isMuteActive(allUntil, now);
  var allSub = allActive
    ? ('全员禁言中 · ' + _muteUntilText(allUntil))
    : '开启后所有成员都不会回复，可设置时长或手动解除';
  var adminIds = (typeof groupAdminIds === 'function') ? groupAdminIds(c) : [];
  var userMuteUntil = (typeof getGroupUserMuteUntil === 'function') ? getGroupUserMuteUntil(c) : null;
  var userMuted = (typeof isGroupUserMuted === 'function') && isGroupUserMuted(c, now);
  var userName = (typeof homeProfile !== 'undefined' && homeProfile && homeProfile.name) ? homeProfile.name : '你';

  var memberRows = ids.map(function (id) {
    var m = memberById(id);
    if (!m) return '';
    var nm = escapeHtml(m.name || '梦角');
    var ownUntil = getMemberMuteUntil(c, id);
    var ownActive = _isMuteActive(ownUntil, now);
    var byAdmin = ownActive && typeof isGroupMemberMutedByAdmin === 'function' && isGroupMemberMutedByAdmin(c, id);
    var isAdmin = adminIds.indexOf(id) !== -1;
    var sub = '';
    if (allActive) {
      sub = '全员禁言中' + (ownActive ? (byAdmin ? ' · 管理员禁言' : ' · 个人禁言') + _muteUntilText(ownUntil) : '');
    } else if (ownActive) {
      sub = (byAdmin ? '管理员禁言中 · ' : '禁言中 · ') + _muteUntilText(ownUntil);
    }
    var muteBtn = '';
    if (!allActive) {
      if (ownActive) {
        muteBtn = byAdmin
          ? '<span class="ci-member-lock ci-admin-muted">管理员禁言中</span>'
          : '<button class="row-btn ci-member-mute-btn" data-unmute="' + escapeHtml(id) + '">解除禁言</button>';
      } else {
        muteBtn = '<button class="row-btn ci-member-mute-btn" data-mute="' + escapeHtml(id) + '">禁言</button>';
      }
    }
    var adminBtn = '<button class="row-btn ci-member-admin-btn' + (isAdmin ? ' active' : '') + '" data-' +
      (isAdmin ? 'unadmin' : 'admin') + '="' + escapeHtml(id) + '">' + (isAdmin ? '取消管理员' : '设为管理员') + '</button>';
    return '<div class="ci-member-row">' +
      '<div class="ci-member-ava">' + avatarHtml(contactAvatar(m)) + '</div>' +
      '<div class="ci-member-info">' +
        '<div class="ci-member-name">' + nm + (isAdmin ? '<span class="ci-admin-badge">管理员</span>' : '') + '</div>' +
        (sub ? '<div class="ci-member-sub' + (ownActive || allActive ? ' ci-muted' : '') + '">' + escapeHtml(sub) + '</div>' : '') +
      '</div>' +
      '<div class="ci-member-actions">' +
        adminBtn +
        muteBtn +
        (canRemove
          ? '<button class="row-btn ci-member-remove" data-remove="' + escapeHtml(id) + '">移出</button>'
          : '<span class="ci-member-lock">至少保留 1 位</span>') +
      '</div>' +
    '</div>';
  }).join('');

  var candidates = contacts.filter(function (x) {
    return x && x.id !== c.id && !isGroupContact(x) && ids.indexOf(x.id) === -1;
  });
  var candidateRows = candidates.length
    ? candidates.map(function (m) {
        return '<div class="ci-member-row">' +
          '<div class="ci-member-ava">' + avatarHtml(contactAvatar(m)) + '</div>' +
          '<div class="ci-member-info"><div class="ci-member-name">' + escapeHtml(m.name || '梦角') + '</div></div>' +
          '<div class="ci-member-actions">' +
            '<button class="row-btn ci-member-add" data-add="' + escapeHtml(m.id) + '"><i class="fas fa-plus"></i> 邀请</button>' +
          '</div>' +
          '</div>';
      }).join('')
    : '<div class="ci-member-empty">没有可邀请的梦角，先去首页添加梦角吧。</div>';

  var userSub = userMuted
    ? '禁言中 · ' + _muteUntilText(userMuteUntil) + '（管理员禁言，不能手动解除）'
    : '正常 · 管理员回复互动时可能随机禁言你';
  var userRow = '<div class="ci-member-row ci-user-mute-row">' +
      '<div class="ci-member-ava ci-user-mute-ava"><i class="fas fa-user"></i></div>' +
      '<div class="ci-member-info">' +
        '<div class="ci-member-name">' + escapeHtml(userName) + '<span class="ci-member-you-tag">你</span></div>' +
        '<div class="ci-member-sub' + (userMuted ? ' ci-muted' : '') + '">' + escapeHtml(userSub) + '</div>' +
      '</div>' +
      '<div class="ci-member-actions">' +
        (userMuted ? '<span class="ci-member-lock ci-admin-muted">禁言中</span>' : '') +
      '</div>' +
    '</div>';

  body.innerHTML =
    '<div class="ci-card">' +
      '<div class="ci-member-head">禁言管理</div>' +
      userRow +
      '<div class="ci-member-row ci-mute-all-row">' +
        '<div class="ci-member-info">' +
          '<div class="ci-member-name">全员禁言</div>' +
          '<div class="ci-member-sub' + (allActive ? ' ci-muted' : '') + '">' + escapeHtml(allSub) + '</div>' +
        '</div>' +
        '<div class="ci-member-actions">' +
          (allActive
            ? '<button class="row-btn ci-mute-all-btn" id="ci-mute-all-clear">解除全员禁言</button>'
            : '<button class="row-btn ci-mute-all-btn" id="ci-mute-all-set">开启全员禁言</button>') +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="ci-card">' +
      '<div class="ci-member-head">当前成员（' + ids.length + '）</div>' +
      memberRows +
    '</div>' +
    '<div class="ci-card">' +
      '<div class="ci-member-head">邀请梦角入群</div>' +
      candidateRows +
    '</div>' +
    '<div class="set-note">禁言时长可选 10 分钟～6 小时，到期自动解除。你可以手动禁言成员或开启全员禁言；管理员（在成员行点「设为管理员」）在群里回复互动时，有 3%~10% 的概率随机禁言一位未禁言的群成员或你，施加的禁言不能手动解除。禁言期间成员不会被随机抽中回复，也不会响应 @、引用、拍一拍等动作；你被禁言时该群不能发文字、语音、图片、表情或问问你（其他会话不受影响）。移出成员会同时清除其禁言与管理员身份，群聊至少保留 1 位成员。</div>';

  var setAllBtn = body.querySelector('#ci-mute-all-set');
  if (setAllBtn) setAllBtn.addEventListener('click', function () {
    _ciPickMuteDuration('全员禁言', function (until, label) {
      if (setGroupAllMute(c, until, label)) {
        toast('已开启全员禁言（' + label + '）');
        if (_ciSub === 'members') renderContactInfo('members');
      }
    });
  });
  var clearAllBtn = body.querySelector('#ci-mute-all-clear');
  if (clearAllBtn) clearAllBtn.addEventListener('click', function () {
    if (clearGroupAllMute(c)) {
      toast('已解除全员禁言');
      if (_ciSub === 'members') renderContactInfo('members');
    }
  });

  body.querySelectorAll('[data-mute]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-mute');
      var m = memberById(id);
      if (!m) return;
      _ciPickMuteDuration('禁言「' + (m.name || '梦角') + '」', function (until, label) {
        if (muteGroupMember(c, id, until, label)) {
          toast('已禁言 ' + (m.name || '梦角') + '（' + label + '）');
          if (_ciSub === 'members') renderContactInfo('members');
        }
      });
    });
  });

  body.querySelectorAll('[data-admin]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-admin');
      var m = memberById(id);
      if (!m) return;
      if (setGroupAdmin(c, id, true)) {
        toast('已设为管理员：' + (m.name || '梦角'));
        if (_ciSub === 'members') renderContactInfo('members');
      }
    });
  });

  body.querySelectorAll('[data-unadmin]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-unadmin');
      var m = memberById(id);
      if (!m) return;
      if (setGroupAdmin(c, id, false)) {
        toast('已取消管理员：' + (m.name || '梦角'));
        if (_ciSub === 'members') renderContactInfo('members');
      }
    });
  });

  body.querySelectorAll('[data-unmute]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-unmute');
      var m = memberById(id);
      if (!m) return;
      if (isGroupMemberMutedByAdmin(c, id) && _isMuteActive(getMemberMuteUntil(c, id))) {
        toast('管理员施加的禁言不能手动解除，需等到期');
        return;
      }
      if (unmuteGroupMember(c, id)) {
        toast('已解除 ' + (m.name || '梦角') + ' 的禁言');
        if (_ciSub === 'members') renderContactInfo('members');
      }
    });
  });

  body.querySelectorAll('[data-remove]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-remove');
      var m = memberById(id);
      if (!m) return;
      confirmModal('移出群聊', '确定将「' + (m.name || '梦角') + '」移出群聊吗？TA 在群里的历史消息会保留。', function () {
        if (removeGroupMember(c, id)) {
          toast('已移出 ' + (m.name || '梦角'));
          if (_ciSub === 'members') renderContactInfo('members');
        }
      }, { danger: true });
    });
  });

  body.querySelectorAll('[data-add]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-add');
      var m = memberById(id);
      if (!m) return;
      if (addGroupMembers(c, [id])) {
        toast('已邀请 ' + (m.name || '梦角') + ' 加入群聊');
        if (_ciSub === 'members') renderContactInfo('members');
      }
    });
  });
}

// ---------- 三级：视频来电铃声（每个梦角独立，上传音频或恢复默认） ----------
function ciIsAudioFile(file) {
  if (!file) return false;
  if (file.type && file.type.indexOf('audio/') === 0) return true;
  return /\.(mp3|m4a|aac|wav|ogg|oga|flac|amr|opus|webm)$/i.test(file.name || '');
}

function renderCiRingtone() {
  var body = document.getElementById('contactinfo-body');
  var c = getActiveContact();
  if (!c) return;
  setCiTitle('视频来电铃声');

  var rt = c.callRingtone && c.callRingtone.audioId ? c.callRingtone : null;
  var custom = !!rt;

  body.innerHTML =
    '<div class="ci-cur">' +
      '<div class="ci-cur-box" style="color:var(--accent-color,#e0698a);">' +
        '<i class="fas fa-' + (custom ? 'music' : 'bell') + '"></i></div>' +
      '<div class="ci-cur-txt"><div class="ci-cur-name">' + escapeHtml(c.name) + ' 的来电铃声</div>' +
        '<div class="ci-cur-sub">' + (custom
          ? '已自定义 · ' + escapeHtml(rt.name || '自定义音频')
          : '默认铃声 · 还没有自定义') + '</div></div>' +
    '</div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">' +
      '<button class="row-btn" id="ci-ring-preview" style="flex:1 1 96px;display:inline-flex;align-items:center;justify-content:center;gap:6px;">' +
        '<i class="fas fa-play"></i> 试听</button>' +
      '<button class="row-btn" id="ci-ring-upload" style="flex:1 1 96px;display:inline-flex;align-items:center;justify-content:center;gap:6px;">' +
        '<i class="fas fa-upload"></i> ' + (custom ? '更换音频' : '上传音频') + '</button>' +
      (custom
        ? '<button class="row-btn" id="ci-ring-reset" style="flex:1 1 96px;display:inline-flex;align-items:center;justify-content:center;gap:6px;">' +
            '<i class="fas fa-rotate-left"></i> 恢复默认</button>'
        : '') +
    '</div>' +
    '<input type="file" id="ci-ring-input" accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.flac,.amr,.opus" style="display:none;">' +
    '<div class="set-note">来电时循环播放这段音频，只对「' + escapeHtml(c.name) + '」生效，其他梦角互不影响。' +
      '支持 mp3 / m4a / wav / ogg 等常见音频，大小不超过 10MB；不上传则使用默认铃声。</div>';

  var input = body.querySelector('#ci-ring-input');
  var upload = body.querySelector('#ci-ring-upload');
  if (upload && input) upload.addEventListener('click', function () { input.click(); });

  var previewBtn = body.querySelector('#ci-ring-preview');
  if (previewBtn) previewBtn.addEventListener('click', function () {
    if (typeof Ringtone === 'undefined' || !Ringtone.preview) { toast('当前环境不支持播放'); return; }
    Ringtone.preview(c.id);
  });

  if (input) input.addEventListener('change', function () {
    var file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    if (!ciIsAudioFile(file)) { toast('请选择音频文件'); return; }
    if (file.size > RINGTONE_MAX_SIZE) { toast('铃声请小于 10MB'); return; }
    if (typeof AudioStore === 'undefined' || !AudioStore.put) { toast('当前环境不支持保存音频'); return; }
    var cid = c.id;
    var audioId = 'ring_' + newId();
    toast('正在保存铃声…');
    AudioStore.put(audioId, file).then(function () {
      var target = (typeof memberById === 'function' ? memberById(cid) : null) || c;
      if (!target) {
        try { AudioStore.del(audioId); } catch (e) {}
        return;
      }
      var old = target.callRingtone && target.callRingtone.audioId;
      target.callRingtone = { audioId: audioId, name: file.name || '自定义音频', ts: Date.now() };
      saveData();
      if (old && old !== audioId && typeof AudioStore !== 'undefined' && AudioStore.del) {
        try { AudioStore.del(old); } catch (e) {}
      }
      if (_ciSub === 'ringtone' && getActiveContact() && getActiveContact().id === cid) {
        renderContactInfo('ringtone');
      }
      toast('已设为 ' + (target.name || '梦角') + ' 的来电铃声');
    }).catch(function (e) {
      toast('上传失败：' + ((e && e.message) || '请重试'));
    });
  });

  var resetBtn = body.querySelector('#ci-ring-reset');
  if (resetBtn) resetBtn.addEventListener('click', function () {
    confirmModal('恢复默认铃声', '将移除「' + c.name + '」的自定义铃声，来电改用默认铃声。', function () {
      var old = c.callRingtone && c.callRingtone.audioId;
      delete c.callRingtone;
      saveData();
      if (old && typeof AudioStore !== 'undefined' && AudioStore.del) {
        try { AudioStore.del(old); } catch (e) {}
      }
      if (_ciSub === 'ringtone') renderContactInfo('ringtone');
      toast('已恢复默认铃声');
    }, { danger: true });
  });
}

// ---------- 通话记录（供 inputbar 的 📹 按钮调用） ----------
function recordCall(contactId, kind, opts) {
  opts = opts || {};
  if (!contactId) return;
  if (!Array.isArray(callLogs[contactId])) callLogs[contactId] = [];
  callLogs[contactId].unshift({
    id: newId(),
    kind: kind || 'video',
    ts: Number(opts.ts) || Date.now(),
    duration: Number(opts.duration) || 0,
    missed: !!opts.missed
  });
  if (callLogs[contactId].length > 100) callLogs[contactId].length = 100;
  saveData();
}

// ---------- 空状态 ----------
function ciEmpty(ico, title, desc) {
  return '<div class="empty-state">' +
      '<div class="es-icon"><i class="fas ' + ico + '"></i></div>' +
      '<div class="es-title">' + escapeHtml(title) + '</div>' +
      (desc ? '<div class="es-desc">' + escapeHtml(desc) + '</div>' : '') +
    '</div>';
}

// ---------- 初始化 ----------
function initContactInfo() {
  var back = document.getElementById('btn-contactinfo-back');
  if (back) back.addEventListener('click', contactInfoBack);
}