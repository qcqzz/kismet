/* ============ 字卡传讯 · 通知调度（系统通知 + 前台横幅） ============ */
/*
 * 一处收口：所有"梦角主动惊动用户"的事件都走这里，再由这里决定
 *   - 前台（页面可见且获焦）→ 只弹应用内顶部横幅，绝不弹系统通知（微信同款）
 *   - 后台 / 失焦 / 锁屏 → 走 PushBridge 弹系统通知（APK 原生通知 / 浏览器通知）
 *
 * 每位梦角独立一条通知：标题=梦角名、大图标=该梦角头像、tag/group 按梦角区分，
 * 所以小语的提醒不会顶掉阿墨的提醒。
 */

var _nbTimer = null;

// ---------- 真实前后台状态 ----------
// 原生端（MainActivity.onPause / onResume）会把真实状态推过来。
// 不能只信 document.hasFocus()：Android WebView 在 Activity 失焦后仍可能返回
// true，导致后台消息被误判成前台，只弹一个用户看不到的应用内横幅，
// 系统通知栏却什么都不出现——表现就是「切回前台才看到消息」。
var _nbAppActive = (function () {
  try { return document.visibilityState !== 'hidden'; } catch (e) { return true; }
})();
var _nbNativeStateSeen = false;

window.__kismetNativeAppState = function (active) {
  active = !!active;
  var wasSeen = _nbNativeStateSeen;
  _nbNativeStateSeen = true;
  // 首次回调即使和初始猜测 (document.visibilityState) 相同也要走一遍：
  // 冷启动时原生可能带着后台待补队列，不能因为状态值没变就跳过 drain/同步。
  if (active === _nbAppActive && wasSeen) return;
  _nbAppActive = active;
  // 存档还没恢复时不要启动自动发送，更不要把原生已有排期当成空联系人清掉；
  // 数据就绪后 app.js 会调用 startAutoSend()，维护 tick 也会补 drain + sync。
  if (!window.__kismetDataReady) return;
  if (active) {
    // 回前台：先把后台通知对应的消息补进聊天（补完会把主动发送截止时间推进到
    // 后台消息之后），再恢复页面自己的主动发送并重排原生闹钟。不能先启动发送，
    // 否则后台刚发过的那一轮会被页面重复补发一条。
    var drainP = Promise.resolve();
    try {
      if (typeof notifyDrainNativeAlarms === 'function') {
        drainP = notifyDrainNativeAlarms() || drainP;
      }
    } catch (e) {}
    Promise.resolve(drainP).catch(function () {}).then(function () {
      if (!_nbAppActive) return;      // drain 期间又切回后台了，交给后台分支处理
      try { if (typeof startAutoSend === 'function') startAutoSend(); } catch (e) {}
      try { if (typeof notifySyncNativeAlarms === 'function') notifySyncNativeAlarms(true); } catch (e) {}
    });
  } else {
    // 切后台：先把排期落定。只有原生闹钟真的接管了，才停掉页面的自动发送；
    // 若用户关掉了聊天通知（没有排期）或运行在浏览器里，则保留 JS 主动发送，
    // 免得后台连聊天记录都不再新增。
    var armed = false;
    try { armed = notifySyncNativeAlarms(true) === true; } catch (e) {}
    if (armed) {
      try { if (typeof stopAutoSend === 'function') stopAutoSend(); } catch (e) {}
    }
  }
};

// ---------- 基础取值 ----------
function _nbContact(cid) {
  if (!cid) return null;
  return contacts.find(function (c) { return c.id === cid; }) || null;
}
function _nbTitle(c) { return (c && c.name) ? c.name : '𝓚𝓲𝓼𝓶𝓮𝓽'; }
function _nbAvatar(c) {
  if (!c) return '';
  var v = '';
  try {
    v = contactAvatar(c) || '';
  } catch (e) { return ''; }
  // 图库为空时是内联 SVG 占位图：原生解码器与通知图标都不吃 SVG，
  // 直接留空，让系统回退到 App 图标 / 品牌角标。
  if (typeof v === 'string' && v.indexOf('data:image/svg') === 0) return '';
  return v;
}

// 分类开关（总开关 + 分项开关）
function _nbKindOn(kind) {
  if (!settings) return false;
  if (settings.notifyEnabled === false) return false;
  if (kind === 'poke') return settings.notifyPoke !== false;
  if (kind === 'letter') return settings.notifyLetters !== false;
  if (kind === 'period') return settings.notifyChat !== false;
  if (kind === 'schedule') return settings.notifyChat !== false;
  if (String(kind).indexOf('moment') === 0) return settings.notifyMoments !== false;
  return settings.notifyChat !== false;
}

// 页面可见且真正拿到焦点（切到别的窗口/别的 App 都算没焦点）
function _nbFocused() {
  try {
    if (!_nbAppActive) return false;
    if (document.visibilityState !== 'visible') return false;
    // 原生端已经由 onPause / onResume 精确同步；即使第一次回调还没到，
    // Capacitor 壳内也不能信 hasFocus（WebView 在失焦后经常仍返回 true）。
    // 浏览器端没有原生信号，继续用 hasFocus 区分"页面在但窗口没焦点"。
    var nativeShell = false;
    try { nativeShell = !!(window.PushBridge && typeof PushBridge.isNative === 'function' && PushBridge.isNative()); } catch (e2) {}
    if (!_nbNativeStateSeen && !nativeShell && typeof document.hasFocus === 'function' && !document.hasFocus()) return false;
    return true;
  } catch (e) { return false; }
}

// 用户正盯着这个会话看：消息直接出现在聊天里，任何提醒都是多余的
function _nbWatchingChat(cid) {
  if (!cid || !_nbFocused()) return false;
  var v = document.getElementById('view-chat');
  return !!(v && v.classList.contains('active') && cid === activeContactId);
}

// ---------- 顶部横幅 ----------
function _nbIco(kind) {
  if (kind === 'letter') return '<i class="fas fa-envelope"></i>';
  if (kind === 'period') return '<i class="fas fa-heartbeat"></i>';
  if (kind === 'schedule') return '<i class="fas fa-calendar-check"></i>';
  if (String(kind).indexOf('moment') === 0) return '<i class="fas fa-images"></i>';
  if (kind === 'poke') return '<i class="fas fa-hand-pointer"></i>';
  if (kind === 'reverse-darkroom') return '<i class="fas fa-door-closed"></i>';
  if (kind === 'checkin') return '<i class="fas fa-eye"></i>';
  return '<i class="fas fa-comment-dots"></i>';
}

function notifyBanner(cid, title, body, kind) {
  var box = document.getElementById('notify-banner');
  if (!box) {
    box = document.createElement('div');
    box.id = 'notify-banner';
    box.className = 'notify-banner';
    document.body.appendChild(box);
  }
  var c = _nbContact(cid);
  box.innerHTML =
    '<div class="nb-avatar">' + avatarHtml(_nbAvatar(c)) + '</div>' +
    '<div class="nb-mid">' +
      '<div class="nb-title">' + escapeHtml(title) + '</div>' +
      '<div class="nb-body">' + escapeHtml(body) + '</div>' +
    '</div>' +
    '<div class="nb-ico">' + _nbIco(kind) + '</div>';
  box.dataset.cid = cid || '';
  box.dataset.kind = kind || '';
  // 先撤掉再触发动画，连发两条时也有"重新滑下来"的反馈
  box.classList.remove('show');
  void box.offsetWidth;
  box.classList.add('show');
  clearTimeout(_nbTimer);
  _nbTimer = setTimeout(function () { box.classList.remove('show'); }, 4500);
}

function notifyBannerJump(cid, kind) {
  var box = document.getElementById('notify-banner');
  if (box) box.classList.remove('show');
  if (kind === 'period') {
    showView('period');
    if (window.PeriodApp) PeriodApp.onShow();
    return;
  }
  if (kind === 'schedule') {
    showView('schedule');
    if (window.ScheduleApp) ScheduleApp.onShow();
    return;
  }
  if (String(kind).indexOf('moment') === 0) {
    showView('moments');
    if (typeof renderMoments === 'function') renderMoments(null);
    return;
  }
  if (kind === 'letter') {
    showView('letters');
    if (typeof envelopeTick === 'function') envelopeTick();
    if (typeof renderLetters === 'function') renderLetters();
    return;
  }
  if (kind === 'companion') {
    // 陪伴邀请：回到前台直接补开邀请界面；旧的「陪伴中」通知仍退回陪伴入口
    if (window.CompanionEntry && typeof CompanionEntry.inviteFor === 'function') {
      CompanionEntry.inviteFor(cid);
    } else if (typeof openCompanionFor === 'function') {
      openCompanionFor(cid);
    }
    return;
  }
  if (cid && typeof openChat === 'function') openChat(cid);
}

document.addEventListener('click', function (e) {
  var box = e.target && e.target.closest && e.target.closest('#notify-banner');
  if (!box) return;
  notifyBannerJump(box.dataset.cid, box.dataset.kind);
});

// ---------- 统一投递 ----------
function notifyDeliver(cid, title, body, kind) {
  body = String(body || '').trim();
  if (!body) return;
  // 后台原生通知已经弹过、回到前台补状态时，用这个开关避免再弹一次
  if (window.__kisSilentNotify) return;
  if (!_nbKindOn(kind)) return;

  var c = _nbContact(cid);
  title = title || _nbTitle(c);

  if (_nbWatchingChat(cid)) return;      // 正在看这段 conversation

  var focused = _nbFocused();
  if (focused && settings.notifyForeground !== true) {
    notifyBanner(cid, title, body, kind);
    return;                               // 前台只走横幅
  }

  // 后台且原生闹钟已接管这条朋友圈互动：由原生精确闹钟到点弹通知。
  // 页面在后台仍可能跑着 60 秒定时器，这里不再重复弹一条系统通知。
  if (!focused && _naArmed && String(kind || '').indexOf('moment') === 0
      && _naArmedMomentSigs[String(kind || '') + '|' + String(cid || '')]) return;

  // 后台：系统通知（按梦角独立分组）
  try {
    if (window.PushBridge && typeof PushBridge.send === 'function') {
      PushBridge.send(title, body, {
        sender: title,
        avatar: _nbAvatar(c),
        tag: 'kismet-' + (cid || 'app'),
        group: 'kismet-' + (cid || 'app'),
        contactId: cid,
        kind: kind
      });
    }
  } catch (e) { console.warn('[Notify] 系统通知失败:', e); }

  // 若用户其实还在前台（只是关掉了"前台不弹"的开关），横幅也一起给
  if (focused) notifyBanner(cid, title, body, kind);
}

// ---------- 各类事件 ----------
// 聊天消息：文本 / 图片 / 表情包 / 语音条 / 红包
function _nbMsgBody(msg, cid) {
  var t = '';
  if (msg.type === 'redpacket') t = '🧧 收到一个红包';
  else if (msg.type === 'reverse-questionnaire') {
    var rqCount = Array.isArray(msg.rqQuestions) ? msg.rqQuestions.length : 0;
    t = '📋 发来一份反向问卷：' + (msg.rqTitle || msg.text || '') +
      (rqCount ? '（' + rqCount + ' 道题）' : '');
  }
  else if (msg.type === 'question') {
    var qopts = Array.isArray(msg.options) ? msg.options : [];
    var ans = Array.isArray(msg.answer) ? msg.answer : [];
    if (ans.length) {
      var isIdxAns = ans.every(function (a) {
        var n = (typeof a === 'number') ? a : (typeof a === 'string' && a.trim() !== '' ? Number(a) : NaN);
        return Number.isInteger(n) && n >= 0 && n < qopts.length;
      });
      var picks = ans.map(function (a) {
        if (isIdxAns) return qopts[Number(a)] != null ? String(qopts[Number(a)]) : '';
        return String(a);
      }).filter(function (x) { return x !== ''; });
      t = picks.length ? ('选择了 ' + picks.join('、')) : '回答了问题';
    } else {
      t = msg.text || msg.question || '';
    }
  }
  else if (msg.type === 'invite') {
    var inv = msg.inviteData || {};
    var subj = inv.subject || '';
    var when = inv.dateStr ? '（' + inv.dateStr + ' ' + (inv.timeStr || '') + '）' : '';
    if (inv.state === 'accepted') {
      if (inv.kind === 'cinema') t = '约定成功：一起看《' + subj + '》' + when;
      else if (inv.kind === 'music') t = '约定成功：一起听' + (subj ? '《' + subj + '》' : '歌');
      else t = '约定成功：一起玩「' + subj + '」' + when;
    } else if (inv.kind === 'cinema') t = '想约你一起看电影《' + subj + '》' + when;
    else if (inv.kind === 'music') t = '想和你一起听歌' + (subj ? '《' + subj + '》' : '');
    else t = '想和你一起玩' + (subj ? '「' + subj + '」' : '') + when;
  }
  else if (msg.type === 'inspire-ask') {
    t = '💡 [学语] ' + (msg.text || '') + (msg.cardText ? '「' + msg.cardText + '」' : '');
  }
  else if (msg.voice) t = '[语音]' + (msg.voice.text ? ' ' + msg.voice.text : '');
  else if (msg.image && !msg.text) t = '[表情]';
  else if (msg.image) t = '[图片] ' + (msg.text || '');
  else t = msg.text || '';

  // 群聊：前面补上具体是谁
  if (msg.senderId && msg.senderId !== cid) {
    var m = (typeof memberById === 'function') ? memberById(msg.senderId) : null;
    if (m && m.name && t.indexOf(m.name + '：') !== 0) t = m.name + '：' + t;
  }
  return t;
}

function notifyChatMessage(msg) {
  if (!msg || msg.sender !== 'partner') return;
  if (msg.type === 'system') return;                 // 拍一走 notifyPoke
  if (msg.recalled) return;
  var cid = msg.contactId || activeContactId;
  notifyDeliver(cid, null, _nbMsgBody(msg, cid), 'chat');
}

// 拍一拍：标题=梦角名，正文=动作（不含名字前缀，名字已经在标题里了）
function notifyPoke(contactId, memberName, action) {
  var name = memberName || '';
  var act = String(action || '').trim();
  if (name && act.indexOf(name) === 0) act = act.slice(name.length).trim();
  notifyDeliver(contactId, name || null, act || '拍了拍你', 'poke');
}

// 信件：新来信 / 回信
function notifyLetter(contactId, isReply, preview) {
  var body = isReply ? '回信了，快去信箱看看吧' : '给你写了一封信，快去信箱看看吧';
  if (preview) body = (isReply ? '回信了：' : '来信：') + preview;
  notifyDeliver(contactId, null, body, 'letter');
}

// 朋友圈：发动态 / 赞 / 评论 / 回复评论（含梦角之间的互动）
function notifyMoment(contactId, kind, payload) {
  payload = payload || {};
  var text = String(payload.text || '').trim();
  var short = text.length > 40 ? text.slice(0, 40) + '…' : text;
  var authorName = String(payload.authorName || '').trim();
  var replyToName = String(payload.replyToName || '').trim();
  var body;
  if (kind === 'post') body = short ? '发了新动态：' + short : '发了新动态';
  else if (kind === 'like') body = authorName ? ('赞了 ' + authorName + ' 的动态') : '赞了你的动态';
  else if (kind === 'comment') body = authorName
    ? ('评论了 ' + authorName + ' 的动态' + (short ? '：' + short : ''))
    : (short ? '评论了你的动态：' + short : '评论了你的动态');
  else if (kind === 'reply') body = replyToName
    ? ('回复了 ' + replyToName + ' 的评论' + (short ? '：' + short : ''))
    : (short ? '回复了你的评论：' + short : '回复了你的评论');
  else body = '有新互动';
  notifyDeliver(contactId, null, body, 'moment' + kind.charAt(0).toUpperCase() + kind.slice(1));
}

// ---------- 权限 ----------
function notifyPermissionState() {
  try {
    if (window.PushBridge && typeof PushBridge.getStatus === 'function') return PushBridge.getStatus();
  } catch (e) {}
  return 'unknown';
}

function notifyRequestPermission() {
  return new Promise(function (resolve) {
    try {
      if (window.PushBridge && typeof PushBridge.requestPermission === 'function') {
        PushBridge.requestPermission().then(resolve).catch(function () { resolve('denied'); });
        return;
      }
    } catch (e) {}
    if (!('Notification' in window)) return resolve('unsupported');
    if (Notification.permission === 'granted') return resolve('granted');
    Notification.requestPermission().then(resolve).catch(function () { resolve('denied'); });
  });
}

// 自测：立刻发一条通知，方便用户在系统里确认到底通不通
function notifyTest() {
  var c = contacts.filter(function (x) { return !isGroupContact(x); })[0] || null;
  var cid = c ? c.id : null;
  var c2 = _nbContact(cid);
  try {
    if (window.PushBridge && typeof PushBridge.send === 'function') {
      PushBridge.send(_nbTitle(c2), '这是一条测试通知', {
        sender: _nbTitle(c2),
        avatar: _nbAvatar(c2),
        tag: 'kismet-' + (cid || 'app'),
        group: 'kismet-' + (cid || 'app'),
        contactId: cid
      });
    }
  } catch (e) {}
  notifyBanner(cid, _nbTitle(c2), '这是一条测试通知', 'chat');
}

window.notifyDeliver = notifyDeliver;
window.notifyChatMessage = notifyChatMessage;
window.notifyPoke = notifyPoke;
window.notifyLetter = notifyLetter;
window.notifyMoment = notifyMoment;
window.notifyBanner = notifyBanner;
window.notifyBannerJump = notifyBannerJump;
window.notifyRequestPermission = notifyRequestPermission;
window.notifyPermissionState = notifyPermissionState;
window.notifyTest = notifyTest;

/* =========================================================================
 * 原生闹钟排期（APK）——让消息不依赖 WebView 的定时器
 *
 * 背景：梦角"主动找我"原本靠页面里的 setInterval。用户切到别的应用后，
 * WebView 的定时器会被系统降频，进程被回收后更是彻底停摆——表现就是
 * 「别人在用的应用开着，我就不收消息了」。
 *
 * 做法：把未来几次"梦角说话"提前交给 Android 的精确闹钟（AlarmManager）。
 *   - 页面活着时：每 60 秒重新 sync 一次，闹钟不断被推后，实际由 JS 投递（不重复）；
 *   - 页面被冻结 / 进程被杀：JS 停止 sync，闹钟到点自己弹通知，
 *     并把这句话记进"待投递"，用户打开应用后由 drain 补进聊天。
 *
 * 所以通知上看到什么，聊天里就有什么；而且应用多久没打开都不会断。
 * ========================================================================= */

var NATIVE_ALARM_SLOTS = 8;      // 同时在排期里铺几格（只挂最近一条，到点再续）
var NATIVE_ALARM_TEXTS = 6;      // 每格自带几句，供原生到点后继续顺延
var NATIVE_ACTIVITY_LOOKAHEAD = 3;   // 反复型伙伴活动在后台最多往后预排几次
// 最近一次 sync 是否真的把排期交给了原生（决定后台页面定时器要不要让路给原生通知）
var _naArmed = false;
// 已交给原生闹钟接管的朋友圈互动（kind|cid → 1），后台页面定时器只对命中的这些让路，
// 避免原生没排到的事件（例如发动态 70% 掷骰没中）连通知也丢掉。
var _naArmedMomentSigs = {};
var NATIVE_FALLBACK_TEXTS = [
  '在忙吗？我这边刚刚想到你。',
  '没什么事，就是想跟你说句话。',
  '今天也要好好吃饭呀。',
  '突然很想你，就说一声。',
  '记得喝水，别总忘了。',
  '有空的时候理理我呀。'
];

function _naPlain(t) {
  if (typeof t !== 'string') return false;
  var s = t.trim();
  if (!s || s.length > 60) return false;
  if (s.indexOf('|||') >= 0) return false;            // 语音卡
  if (s.indexOf('data:') === 0) return false;         // 图片 / 表情
  if (s.indexOf('http:') === 0 || s.indexOf('https:') === 0) return false;
  return true;
}

function _naShuffle(a) {
  var r = a.slice();
  for (var i = r.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var t = r[i]; r[i] = r[j]; r[j] = t;
  }
  return r;
}

// 从该梦角的字卡池里挑 n 句；池子不够就用内置兜底
function _naPickTexts(cid, n) {
  var pool = [];
  try { pool = (poolFor(cid) || []).filter(_naPlain); } catch (e) { pool = []; }
  pool = _naShuffle(pool);
  var out = [];
  for (var i = 0; i < n; i++) {
    if (pool.length) out.push(pool[i % pool.length].trim());
    else out.push(NATIVE_FALLBACK_TEXTS[i % NATIVE_FALLBACK_TEXTS.length]);
  }
  return out;
}

function _naNative() {
  return !!(window.PushBridge && typeof PushBridge.isNative === 'function' && PushBridge.isNative());
}

// 后台原生通知用的单条事件（一次性）：到点弹一条通知，并把状态记进待投递。
// cid 可以为空（日程/经期提醒没有指定梦角），这时用 title 作为通知标题。
function _naOneShot(key, cid, kind, at, texts, payload, title) {
  if (!at || at <= Date.now()) return null;
  var c = cid ? _nbContact(cid) : null;
  if (cid && !c) return null;
  return {
    key: key,
    cid: cid || '',
    name: title || _nbTitle(c),
    avatar: c ? _nbAvatar(c) : '',
    kind: kind,
    once: true,
    atMs: at,
    texts: texts || [],
    payload: payload || {}
  };
}

// 伙伴活动 → 通知文案。只挑"到达时会真的产生一个事件"的活动，
// 头像/自动换图这类没有通知意义的跳过。
function _naActivitySpec(key) {
  if (key === 'invite-cinema') return { kind: 'invite', text: '想约你一起看电影', payload: { inviteKind: 'cinema' } };
  if (key === 'invite-music') return { kind: 'invite', text: '想和你一起听歌', payload: { inviteKind: 'music' } };
  if (key === 'invite-game') return { kind: 'invite', text: '想约你一起玩游戏', payload: { inviteKind: 'game' } };
  if (key === 'write-letter') return { kind: 'letter', text: '给你写了一封信，快去信箱看看吧', payload: { activity: true } };
  if (key === 'incoming-call') return { kind: 'call', text: '想和你视频通话', payload: {} };
  if (key === 'redpacket') return { kind: 'redpacket', text: '给你发了一个红包', payload: {} };
  if (key === 'reverse-questionnaire') return { kind: 'reverse-questionnaire', text: '给你发来一份反向问卷，快去填写吧', payload: {} };
  if (key === 'reverse-darkroom') return { kind: 'reverse-darkroom', text: 'TA 把你关进了小黑屋，快去哄哄 TA', payload: {} };
  if (key === 'checkin') return { kind: 'checkin', text: '来查岗了，问问你现在在干嘛', payload: {} };
  if (key === 'pinyin-typing') return { kind: 'pinyin-typing', text: '给你发来一条消息', payload: {} };
  if (key === 'english-typing') return { kind: 'english-typing', text: '给你发来一条消息', payload: {} };
  if (key === 'companion-invite') return { kind: 'companion', text: '想和你一起待一会儿', payload: { companionInvite: true } };
  return null;
}

// 原生通知替某次伙伴活动弹过之后，把该活动推进到下一轮；
// 否则回到前台时 partnerActivityTick 会看到旧时间已过，再触发一次（重复邀约/来信/来电）。
function _naCallActiveCid() {
  try {
    if (window.CallFeature && typeof CallFeature.getActiveContactId === 'function') {
      var active = CallFeature.getActiveContactId();
      if (active) return active;
    }
    if (window.CallFeature && typeof CallFeature.getLiveCallContactId === 'function') {
      var live = CallFeature.getLiveCallContactId();
      if (live) return live;
    }
  } catch (e) {}
  return '';
}
function _naCompanionActiveCid() {
  try {
    if (window.CompanionFeature && typeof CompanionFeature.getActiveContactId === 'function') {
      return CompanionFeature.getActiveContactId() || '';
    }
  } catch (e) {}
  return '';
}

function _naAdvanceActivity(cid, key, eventAt) {
  try {
    if (typeof partnerActivities === 'undefined' || !partnerActivities[cid]) return;
    // 如果该活动已经被推进到比这条事件更晚的一轮（例如前台 tick 先结算过），
    // 不要把它倒退回更早的时间，避免回到前台重复触发。
    var cur = Number(partnerActivities[cid][key]) || 0;
    if (eventAt && cur > Number(eventAt)) return;
    var spec = null;
    if (typeof _partnerActivities !== 'undefined') {
      _partnerActivities.forEach(function (a) { if (a && a.key === key) spec = a; });
    }
    if (!spec || typeof spec.nextAt !== 'function') return;
    partnerActivities[cid][key] = spec.nextAt();
    if (typeof saveData === 'function') saveData();
  } catch (e) {}
}

/* =========================================================================
 * 通知 / 后台事件账本（JS 侧）
 *
 * 现有原生桥接（NotificationPlugin / MessageAlarmReceiver）只有一次性 drain：
 * 原生到点弹通知 → 写进 SharedPreferences 的 pending 数组 → JS 取走时整批清空。
 * 原生无法在不更新 APK 的前提下做到「响铃那一刻逐条签收 / 归档 / 按 tag 取消」，
 * 所以这里在 JS 侧补齐可落地的部分：
 *   1) 触发即签收（JS 侧兜底）：drain 回来的事件先同步写进「待补录日志」，
 *      再幂等地补进聊天 / 状态；中途被杀，下次启动先重放日志，不丢事件。
 *   2) 统一幂等补录入口 _naBackfillEvents：原生 drain、崩溃恢复日志都走同一套
 *      「指纹去重 → 应用 → 归档 → 标记已见 → 清日志」流程。
 *   3) 归档只增：应用完成的每条后台事件追加进归档数组，只追加不修改单条，
 *      超过上限仅从头裁剪。
 *   4) 闹钟 / 任务账本：每次 sync 记录实际交给原生的排期 tag（kind + 会话 + key），
 *      删除梦角 / 清空会话时按 cid 同步清理，并在自检里只读展示。
 * ========================================================================= */
var NA_JOURNAL_KEY = 'kismet_notify_journal_v1';
var NA_SEEN_KEY = 'kismet_notify_seen_v1';
var NA_ARCHIVE_KEY = 'kismet_notify_archive_v1';
var NA_TAG_LEDGER_KEY = 'kismet_alarm_tags_v1';
var NA_JOURNAL_MAX = 300;
var NA_SEEN_MAX = 800;
var NA_ARCHIVE_MAX = 500;
var _naJournal = null;
var _naSeen = null;
var _naArchive = null;
var _naTagLedger = null;

function _naReadJson(key, fallback) {
  try {
    var raw = localStorage.getItem(key);
    if (raw == null) return fallback;
    var v = JSON.parse(raw);
    return (v == null) ? fallback : v;
  } catch (e) { return fallback; }
}
function _naWriteJson(key, val) {
  try {
    if (val == null) { localStorage.removeItem(key); return true; }
    localStorage.setItem(key, JSON.stringify(val));
    return true;
  } catch (e) {
    console.warn('[Notify] 写通知账本失败:', key, e);
    return false;
  }
}
function _naLoadJournal() {
  if (!_naJournal) {
    var v = _naReadJson(NA_JOURNAL_KEY, []);
    _naJournal = Array.isArray(v) ? v : [];
  }
  return _naJournal;
}
function _naSaveJournal(list) {
  list = Array.isArray(list) ? list : [];
  if (list.length > NA_JOURNAL_MAX) list = list.slice(list.length - NA_JOURNAL_MAX);
  _naJournal = list;
  _naWriteJson(NA_JOURNAL_KEY, list.length ? list : null);
}
function _naLoadSeen() {
  if (!_naSeen) {
    var v = _naReadJson(NA_SEEN_KEY, []);
    _naSeen = Array.isArray(v) ? v : [];
  }
  return _naSeen;
}
function _naSaveSeen(list) {
  list = Array.isArray(list) ? list : [];
  if (list.length > NA_SEEN_MAX) list = list.slice(list.length - NA_SEEN_MAX);
  _naSeen = list;
  _naWriteJson(NA_SEEN_KEY, list.length ? list : null);
}
function _naLoadArchive() {
  if (!_naArchive) {
    var v = _naReadJson(NA_ARCHIVE_KEY, []);
    _naArchive = Array.isArray(v) ? v : [];
  }
  return _naArchive;
}
// 归档只增：这里只把新记录追加到末尾；重复 id 不再写第二条，超上限只裁剪最旧的。
function _naAppendArchive(records) {
  if (!records || !records.length) return;
  var arch = _naLoadArchive();
  var have = {};
  arch.forEach(function (r) { if (r && r.id) have[r.id] = 1; });
  var added = 0;
  records.forEach(function (r) {
    if (!r || !r.id || have[r.id]) return;
    have[r.id] = 1;
    arch.push(r);
    added++;
  });
  if (!added) return;
  if (arch.length > NA_ARCHIVE_MAX) arch = arch.slice(arch.length - NA_ARCHIVE_MAX);
  _naArchive = arch;
  _naWriteJson(NA_ARCHIVE_KEY, arch);
}
function _naLoadLedger() {
  if (!_naTagLedger) {
    var v = _naReadJson(NA_TAG_LEDGER_KEY, null);
    _naTagLedger = (v && typeof v === 'object') ? v : {};
  }
  if (!_naTagLedger.armed || typeof _naTagLedger.armed !== 'object') _naTagLedger.armed = {};
  return _naTagLedger;
}
function _naSaveLedger(led) {
  _naTagLedger = led;
  _naWriteJson(NA_TAG_LEDGER_KEY, led);
}
// 排期 tag = 类型 + 角色/会话 + 任务 key：同一场活动的不同轮次（lookahead 序号）各自独立。
function _naTagOf(it) {
  if (!it) return '';
  var kind = String(it.kind || 'chat');
  var cid = String(it.cid || 'task');
  var key = String(it.key || '');
  if (!key) key = String(Number(it.atMs) || 0);
  return kind + '|' + cid + '|' + key;
}
function _naRecordArmedTags(items) {
  var led = _naLoadLedger();
  var armed = {};
  (items || []).forEach(function (it) {
    if (!it) return;
    var tag = _naTagOf(it);
    if (!tag) return;
    armed[tag] = {
      kind: String(it.kind || 'chat'),
      cid: String(it.cid || ''),
      key: String(it.key || ''),
      at: Number(it.atMs) || 0,
      intervalMs: Number(it.intervalMs) || 0
    };
  });
  led.armed = armed;
  led.updatedAt = Date.now();
  led.syncedAt = Date.now();
  led.count = Object.keys(armed).length;
  _naSaveLedger(led);
}
function _naFingerprint(it) {
  if (!it) return '';
  var kind = String(it.kind || 'chat');
  var cid = String(it.cid || '');
  var ts = Number(it.ts) || 0;
  var text = String(it.text || '');
  var payload = '';
  try { payload = JSON.stringify(it.payload || {}); } catch (e) {}
  return kind + '|' + cid + '|' + ts + '|' + text + '|' + payload;
}
function _naFpCid(fp) {
  var s = String(fp || '');
  var i = s.indexOf('|');
  if (i < 0) return '';
  var j = s.indexOf('|', i + 1);
  return j < 0 ? '' : s.slice(i + 1, j);
}

// 删除梦角 / 解散群聊 / 清空会话：按会话 cid 清掉账本里的排期 tag、待补录日志、
// 去重记录与归档，避免已删除会话继续留痕或被旧事件补回来。
function notifyPurgeContactLedger(cid, opts) {
  cid = String(cid == null ? '' : cid);
  var res = { tags: 0, journal: 0, archive: 0, seen: 0 };
  if (!cid) return res;
  var led = _naLoadLedger();
  var tagsChanged = false;
  Object.keys(led.armed || {}).forEach(function (tag) {
    var t = led.armed[tag];
    if (t && String(t.cid) === cid) {
      delete led.armed[tag];
      res.tags++;
      tagsChanged = true;
    }
  });
  if (tagsChanged) {
    led.updatedAt = Date.now();
    led.count = Object.keys(led.armed || {}).length;
    _naSaveLedger(led);
  }
  var journal = _naLoadJournal();
  var keptJ = journal.filter(function (entry) {
    var it = (entry && entry.item) ? entry.item : entry;
    return String((it && it.cid) || '') !== cid;
  });
  if (keptJ.length !== journal.length) {
    res.journal = journal.length - keptJ.length;
    _naSaveJournal(keptJ);
  }
  var seen = _naLoadSeen();
  var keptS = seen.filter(function (fp) { return _naFpCid(fp) !== cid; });
  if (keptS.length !== seen.length) {
    res.seen = seen.length - keptS.length;
    _naSaveSeen(keptS);
  }
  var arch = _naLoadArchive();
  var keptA = arch.filter(function (r) { return String((r && r.cid) || '') !== cid; });
  if (keptA.length !== arch.length) {
    res.archive = arch.length - keptA.length;
    _naArchive = keptA;
    _naWriteJson(NA_ARCHIVE_KEY, keptA.length ? keptA : null);
  }
  return res;
}

// 导入备份 / 重置一切：旧环境的通知账本与原生排期整体作废。
function notifyResetLedgers() {
  _naJournal = null; _naSeen = null; _naArchive = null; _naTagLedger = null;
  try { localStorage.removeItem(NA_JOURNAL_KEY); } catch (e) {}
  try { localStorage.removeItem(NA_SEEN_KEY); } catch (e) {}
  try { localStorage.removeItem(NA_ARCHIVE_KEY); } catch (e) {}
  try { localStorage.removeItem(NA_TAG_LEDGER_KEY); } catch (e) {}
  _naArmed = false;
  _naArmedMomentSigs = {};
  try {
    if (window.PushBridge && typeof PushBridge.clearScheduledAlarms === 'function') {
      PushBridge.clearScheduledAlarms();
    }
  } catch (e) {}
}

// 自检 / 数据页只读探针：只读 localStorage 与内存状态，绝不调用 drain / sync / 写账本。
function notifyLedgerSnapshot() {
  var journal = _naReadJson(NA_JOURNAL_KEY, []);
  var seen = _naReadJson(NA_SEEN_KEY, []);
  var archive = _naReadJson(NA_ARCHIVE_KEY, []);
  var ledger = _naReadJson(NA_TAG_LEDGER_KEY, null) || {};
  var armedMap = (ledger && ledger.armed && typeof ledger.armed === 'object') ? ledger.armed : {};
  var kinds = {};
  Object.keys(armedMap).forEach(function (tag) {
    var t = armedMap[tag] || {};
    var k = String(t.kind || 'chat');
    kinds[k] = (kinds[k] || 0) + 1;
  });
  var mainState = null;
  try { if (typeof Storage !== 'undefined' && typeof Storage.mainDataState === 'function') mainState = Storage.mainDataState(); } catch (e) {}
  var plugins = (window.Capacitor && window.Capacitor.Plugins) || {};
  var np = plugins.NotificationPlugin || null;
  return {
    dataReady: !!window.__kismetDataReady,
    mainConfirmed: !!(window.__kismetMainDataConfirmed || (mainState && mainState.confirmed)),
    mainState: mainState,
    native: _naNative(),
    plugin: !!np,
    hasSyncApi: !!(np && typeof np.syncScheduled === 'function'),
    hasDrainApi: !!(np && typeof np.drainScheduled === 'function'),
    armed: !!_naArmed,
    armedMomentKinds: Object.keys(_naArmedMomentSigs || {}).length,
    journal: Array.isArray(journal) ? journal.length : 0,
    seen: Array.isArray(seen) ? seen.length : 0,
    archive: Array.isArray(archive) ? archive.length : 0,
    tags: Object.keys(armedMap).length,
    tagKinds: kinds,
    lastSyncedAt: Number(ledger && ledger.syncedAt) || 0,
    queuedAfterReady: _naAfterReadyQueue ? _naAfterReadyQueue.length : 0
  };
}

// 组装排期：按「主动发消息」的间隔往后铺几格，每格轮换一位梦角。
//
// 注意节奏：几格不是"每个间隔同时各发一条"，而是把同一个间隔切成 N 份，
// 每位梦角隔 N 个间隔轮到一次，整体仍然是"每个自动发送间隔来一条消息"，
// 和前台的 JS 主动发送保持一致。否则单个梦角会被铺成 3 格，
// 后台每 5 分钟收到 3 条，反而像刷屏。
function buildNativeAlarmItems() {
  var items = [];
  if (!settings) return items;
  if (settings.notifyEnabled === false) return items;   // 通知总开关

  var now = Date.now();
  var singles = [];
  try {
    singles = contacts.filter(function (c) { return !isGroupContact(c); });
  } catch (e) { singles = []; }

  // ---------- 1) 聊天主动消息（可循环续期） ----------
  if (settings.autoSendEnabled === true && settings.replyEnabled !== false
      && _nbKindOn('chat') && singles.length) {
    var minutes = Math.max(1, Math.min(180, Number(settings.autoSendInterval) || 5));
    var intervalMs = Math.round(minutes * 60000);
    // 和页面端共用同一个截止时间：不能在每次 sync 时用 now + interval 重算，
    // 否则 60 秒维护 tick / 切前后台会把闹钟不断往后推，后台通知永远晚一个周期。
    var dueAt = Number(settings.autoSendNextAt) || 0;
    if (!isFinite(dueAt) || dueAt <= 0 || dueAt > now + intervalMs + 1000) {
      dueAt = now + intervalMs;
    }
    // 页面在前台时 JS 定时器负责主动发送；原生闹钟比截止时间晚 15 秒作为兜底。
    // 页面切后台时（_nbFocused=false）去掉保护间隔，严格按截止时间触发。
    var foregroundGrace = 0;
    try { foregroundGrace = _nbFocused() ? 15000 : 0; } catch (e) { foregroundGrace = 0; }
    var baseAt = Math.max(dueAt, now + 1000) + foregroundGrace;
    // 只排有可发字卡的单聊，和前台 runAutoSend 的候选一致；
    // 否则抽到空池梦角时后台走兜底文案、前台却跳过，表现不一致。
    var chatCandidates = singles.filter(function (c) {
      if (typeof darkroomBlocks === 'function' && darkroomBlocks(c.id)) return false;
      if (typeof emotionBlocksProactive === 'function' && emotionBlocksProactive(c.id)) return false;
      try { return (poolFor(c.id) || []).length > 0; } catch (e) { return false; }
    });
    var chatSingles = _naShuffle(chatCandidates).slice(0, NATIVE_ALARM_SLOTS);  // 打散后取前 N 位
    var slots = chatSingles.length;
    // 每位梦角占一格，格子之间首尾相接：第 1 条在截止时间、第 2 条晚 1 个间隔……
    // 每条到点后再隔 slots 个间隔续上自己，于是整体永远是"每个间隔一条"，
    // 不会出现"前三分钟连弹三条、之后一小时没动静"的挤压。
    for (var i = 0; i < slots; i++) {
      var c = chatSingles[i];
      items.push({
        // key 必须每一格唯一：原生侧用它区分 PendingIntent，
        // 否则同一梦角的多格会互相覆盖，只剩最后一格生效。
        key: c.id + '#' + i,
        cid: c.id,
        name: c.name || '对方',
        // 大图标 = 该梦角头像。原生侧会把它从 Intent 里摘出来单独存，
        // 避免 Base64 头像撑爆 Binder 的 1MB 事务上限。
        avatar: _nbAvatar(c),
        kind: 'chat',
        atMs: baseAt + intervalMs * i,
        // 续期周期 = 间隔 × 格子数。只挂最近一条、到点再续下一条，
        // 所以即使系统把某一格推迟，也不会把后面的格子堆到一起。
        intervalMs: intervalMs * slots,
        texts: _naPickTexts(c.id, NATIVE_ALARM_TEXTS)
      });
    }
  }

  // ---------- 2) 已约好的活动：开场前 2 分钟 ----------
  var extras = [];
  try {
    if (window.InviteCenter && typeof InviteCenter.listReminders === 'function' && _nbKindOn('chat')) {
      InviteCenter.listReminders().forEach(function (r) {
        var it = _naOneShot('rem:' + r.cid + ':' + r.id, r.cid, 'reminder', r.at,
          [InviteCenter.reminderText(r)], { reminderId: r.id, inviteKind: r.kind });
        if (it) extras.push(it);
      });
    }
  } catch (e) {}

  // ---------- 3) 信件：已寄出信件的回信时间 ----------
  try {
    if (typeof listPendingReplies === 'function' && _nbKindOn('letter')) {
      listPendingReplies().forEach(function (r) {
        // 小黑屋反省期间不发回信通知（到点回信会等放出来后补上）
        if (typeof darkroomBlocks === 'function' && darkroomBlocks(r.cid)) return;
        // 情绪玩法：拉黑拒收期间不给 TA 排回信提醒
        if (typeof emotionBlocksProactive === 'function' && emotionBlocksProactive(r.cid)) return;
        // 字卡池为空时回信会被跳过，别弹一条"回信了"却什么也没有
        try { if (!poolFor(r.cid) || !poolFor(r.cid).length) return; } catch (e) { return; }
        var it = _naOneShot('ltr:' + r.cid + ':' + r.id, r.cid, 'letter', r.at,
          ['回信了，快去信箱看看吧'], { letterId: r.id });
        if (it) extras.push(it);
      });
    }
  } catch (e) {}

  // ---------- 4) 梦角主动活动：邀约 / 主动来信 / 来电 / 红包 ----------
  try {
    if (typeof _partnerActivities !== 'undefined' && typeof partnerActivities !== 'undefined') {
      singles.forEach(function (c) {
        // 小黑屋反省期间不给这位梦角排任何后台主动活动
        if (typeof darkroomBlocks === 'function' && darkroomBlocks(c.id)) return;
        // 情绪玩法：拉黑拒收期间不排任何后台主动活动
        if (typeof emotionBlocksProactive === 'function' && emotionBlocksProactive(c.id)) return;
        var st = partnerActivities[c.id] || {};
        _partnerActivities.forEach(function (a) {
          if (!a || !a.key) return;
          var spec = _naActivitySpec(a.key);
          if (!spec) return;
          if (a.enabled && !a.enabled(c)) return;
          // 正在和这位梦角通话 / 陪伴时，后台不再排 TA 的来电通知（其他梦角仍可打来）
          if (a.key === 'incoming-call' || a.key === 'companion-invite') {
            var activeCallCid = _naCallActiveCid();
            var activeCompCid = _naCompanionActiveCid();
            if (activeCallCid && activeCallCid === c.id) return;
            if (activeCompCid && activeCompCid === c.id) return;
          }
          // 主动来信需要字卡池，否则到点也写不出信
          if (a.key === 'write-letter') {
            try { if (!poolFor(c.id) || !poolFor(c.id).length) return; } catch (e) { return; }
          }
          // 红包每日上限已经到了就别再排：否则通知说"发了红包"，回前台却补不进去
          if (a.key === 'redpacket') {
            try {
              if (typeof _rpCountToday === 'function'
                  && _rpCountToday(c.id) >= RP_LIMIT_PER_DAY) return;
            } catch (e) {}
          }
          var at = Number(st[a.key]) || 0;
          if (!at || at <= now) return;
          // 一次性事件在原生侧触发后只会被移除/推进，JS 被冻结时不会自己排下一次；
          // 这里对反复型活动往后多看几次（每次独立按概率掷骰），保证长时间后台
          // 邀约/来信/来电/红包/陪伴邀请不会弹过一次就彻底安静。
          // 已约定活动的邀请（invite-*）间隔按天算，不需要往后看。
          var lookahead = (a.key.indexOf('invite-') === 0) ? 1 : NATIVE_ACTIVITY_LOOKAHEAD;
          var times = [at];
          var lastAt = at;
          for (var li = 1; li < lookahead; li++) {
            var nextRaw = 0;
            try { nextRaw = Number(a.nextAt()); } catch (eNext) { break; }
            var delta = nextRaw - Date.now();
            if (!(delta > 0)) break;
            lastAt = lastAt + Math.max(60000, delta);
            if (lastAt - now > 12 * 3600 * 1000) break;   // 最多往后看 12 小时
            times.push(lastAt);
          }
          for (var ti = 0; ti < times.length; ti++) {
            // 概率类活动（来信 40% / 红包 8% / 来电 25%）每次同步重新掷一次；
            // 后台冻结时以最后一次为准。每一次预排都独立掷骰。
            var ch = typeof a.chance === 'function' ? Number(a.chance(c)) : 100;
            if (!(ch >= 100) && !(Math.random() * 100 < ch)) continue;
            var it = _naOneShot('act:' + a.key + ':' + c.id + (ti ? ':' + ti : ''),
              c.id, spec.kind, times[ti], [spec.text], spec.payload);
            if (it) extras.push(it);
          }
        });
      });
    }
  } catch (e) {}

  // ---------- 4.5) 日程 / 经期提醒（可指定梦角，也可以不指定） ----------
  try {
    if (window.ScheduleApp && typeof ScheduleApp.listPendingReminders === 'function' && _nbKindOn('schedule')) {
      ScheduleApp.listPendingReminders().forEach(function (r) {
        // 已经到点但还在 90 秒补弹窗口内的，也交给原生立刻弹，避免刚好切后台漏掉
        var at = Math.max(r.at, Date.now() + 1500);
        // 指定的梦角已被删除时仍要提醒，只是标题回退成「日程提醒」
        var cid = (r.cid && _nbContact(r.cid)) ? r.cid : '';
        var it = _naOneShot('sch:' + r.key, cid, 'schedule', at,
          [r.text], { key: r.key }, '日程提醒');
        if (it) extras.push(it);
      });
    }
  } catch (e) {}
  try {
    if (window.PeriodApp && typeof PeriodApp.listPendingReminders === 'function' && _nbKindOn('period')) {
      PeriodApp.listPendingReminders().forEach(function (r) {
        var at = Math.max(r.at, Date.now() + 1500);
        // 指定的梦角已被删除时仍要提醒，只是标题回退成「经期提醒」
        var cid = (r.cid && _nbContact(r.cid)) ? r.cid : '';
        var it = _naOneShot('per:' + r.at, cid, 'period', at,
          [r.text], { at: r.at }, '经期提醒');
        if (it) extras.push(it);
      });
    }
  } catch (e) {}

  // ---------- 5) 朋友圈：赞 / 评论 / 回复 + 梦角主动发动态 ----------
  try {
    if (typeof listPendingMoments === 'function' && _nbKindOn('moment')) {
      listPendingMoments().forEach(function (m) {
        if (!m || !m.at) return;
        var body = '';
        var kind = 'moment' + m.kind.charAt(0).toUpperCase() + m.kind.slice(1);
        var authorName = String(m.authorName || '');
        var replyToName = String(m.replyToName || '');
        if (m.kind === 'like') {
          body = authorName ? ('赞了 ' + authorName + ' 的动态') : '赞了你的动态';
        } else if (m.kind === 'comment') {
          body = authorName
            ? ('评论了 ' + authorName + ' 的动态' + (m.text ? '：' + m.text : ''))
            : (m.text ? '评论了你的动态：' + m.text : '评论了你的动态');
        } else if (m.kind === 'reply') {
          body = replyToName
            ? ('回复了 ' + replyToName + ' 的评论' + (m.text ? '：' + m.text : ''))
            : (m.text ? '回复了你的评论：' + m.text : '回复了你的评论');
        } else return;                     // 自己给自己动态评论是静默的
        // key 里带上互动人 cid：同一条动态可能有多位梦角在同一分钟点赞/评论
        var it = _naOneShot('mom:' + m.kind + ':' + (m.cid || '') + ':' + m.postId + ':' + m.at,
          m.cid, kind, m.at, [body], { postId: m.postId });
        if (it) extras.push(it);
      });
    }
    var mnext = Number(typeof momentsData !== 'undefined' && momentsData && momentsData.partnerNext) || 0;
    if (mnext > now && mnext - now < 4 * 24 * 3600 * 1000 && _nbKindOn('moment')) {
      var mc = typeof _mContactId === 'function' ? _mContactId() : (singles[0] && singles[0].id);
      var canPost = false;
      try {
        canPost = !!((poolFor(mc) || []).length
          || (typeof myStickerLibrary !== 'undefined' && myStickerLibrary && myStickerLibrary.length));
      } catch (e) { canPost = false; }
      if (mc && canPost && Math.random() < 0.70) {
        var mit = _naOneShot('momp:' + mnext, mc, 'momentPost', mnext, ['发了新动态'], {});
        if (mit) extras.push(mit);
      }
    }
  } catch (e) {}

  extras.sort(function (a, b) { return a.atMs - b.atMs; });
  // 先保证「每位梦角 × 每种活动/提醒」最近的一条都能排进去，再按时间补齐后续
  // lookahead。否则梦角多时，到点较晚的活动（如反向问卷）会被更早的红包/来电
  // /问候挤出上限，后台永远等不到它的通知。
  var EXTRA_CAP = 120;
  var EXTRA_GROUP_HARD_CAP = 500;   // 每组保底优先：梦角再多也先保住每组最近一条
  var extrasFirst = [];
  var extrasRest = [];
  var extraGroups = {};
  extras.forEach(function (it) {
    var k = String(it.key || '');
    // 活动 key 形如 act:<活动名>:<梦角id>[:<lookahead 序号>]，同一组只先保最近一条
    var m = /^act:([^:]+):([^:]+)/.exec(k);
    var grp = m ? ('act:' + m[1] + ':' + m[2]) : k;
    if (!extraGroups[grp]) { extraGroups[grp] = 1; extrasFirst.push(it); }
    else extrasRest.push(it);
  });
  if (extrasFirst.length > EXTRA_GROUP_HARD_CAP) extrasFirst = extrasFirst.slice(0, EXTRA_GROUP_HARD_CAP);
  var extrasPicked = extrasFirst.slice();
  var extraTarget = Math.max(EXTRA_CAP, extrasPicked.length);   // 组少时按原上限补 lookahead
  for (var x = 0; x < extrasRest.length && extrasPicked.length < extraTarget; x++) {
    extrasPicked.push(extrasRest[x]);
  }
  extrasPicked.sort(function (a, b) { return a.atMs - b.atMs; });
  for (var y = 0; y < extrasPicked.length; y++) items.push(extrasPicked[y]);

  // 同一梦角只让最后一条携带头像：原生 sync 按数组顺序提取头像存入 SharedPreferences
  // （空头像会 remove、非空才 put，因此最后一条生效）。这样最终仍能取到头像，
  // 同时避免几十条提醒反复塞同一份 Base64 头像把桥接数据撑大。
  var avatarKeepIdx = {};
  for (var ai = 0; ai < items.length; ai++) {
    var acid = items[ai] && items[ai].cid;
    if (acid) avatarKeepIdx[acid] = ai;
  }
  for (var aj = 0; aj < items.length; aj++) {
    var aitem = items[aj];
    if (aitem && aitem.cid && avatarKeepIdx[aitem.cid] !== aj) aitem.avatar = '';
  }

  return items;
}

// 把排期交给原生。页面在前台时每次 tick / 切后台时都调一次（整体替换，不叠加）。
// 后台绝不重排：否则 60 秒一次的 tick 会把闹钟不断往后推，系统闹钟永远等不到
// 触发点，后台消息就全部积压到用户切回前台才出现。
// 就绪前收到的 sync / drain 请求先排队：等页面真正拿到存档（__kismetDataReady）后补跑，
// 不能直接丢弃，也不能在空联系人时执行（sync 会清掉原生活动闹钟、drain 会丢待补消息）。
var _naAfterReadyQueue = [];
function _naQueueAfterReady(fn) {
  if (window.__kismetDataReady) { try { fn(); } catch (e) {} return; }
  if (_naAfterReadyQueue.indexOf(fn) < 0) _naAfterReadyQueue.push(fn);
}
function _naSyncWhenReady() {
  if (!window.__kismetDataReady) return;
  try { notifySyncNativeAlarms(true); } catch (e) {}
}
function _naDrainWhenReady() {
  if (!window.__kismetDataReady) return;
  try { notifyDrainNativeAlarms(); } catch (e) {}
}
// app.js 在存档 + 聊天归档恢复完成、各模块初始化之后调用，补跑就绪前挂起的请求。
window.__kismetNotifyReadyFlush = function () {
  if (!window.__kismetDataReady) return;
  var q = _naAfterReadyQueue.splice(0);
  q.forEach(function (fn) { try { fn(); } catch (e) {} });
};

function notifySyncNativeAlarms(force) {
  if (!_naNative()) { _naArmed = false; _naArmedMomentSigs = {}; return false; }
  // 存档还没恢复时联系人/排期都是空的：此时同步会把原生已有的闹钟整体清掉。
  // 先挂起，等数据就绪后由 __kismetNotifyReadyFlush / 启动维护 tick 补跑。
  if (!window.__kismetDataReady) { _naQueueAfterReady(_naSyncWhenReady); return false; }
  if (!force && !_nbFocused()) return false;
  try {
    var items = buildNativeAlarmItems();
    // 把"当前通话/待恢复通话的梦角"一并告诉原生：即使旧闹钟恰好在通话中触发，
    // 或页面被杀后闹钟仍按旧排期响，原生也能直接拦掉同一位的重复来电通知。
    var activeCallCid = _naCallActiveCid();
    if (!items.length) {
      _naArmed = false;
      _naArmedMomentSigs = {};
      PushBridge.syncScheduledAlarms([], activeCallCid);
      _naRecordArmedTags([]);
      return false;
    }
    PushBridge.syncScheduledAlarms(items, activeCallCid);
    // 任务账本：记录本次真正交给原生排期的 tag（kind + 会话 + key），供自检只读查看与按会话清理
    _naRecordArmedTags(items);
    var msigs = {};
    items.forEach(function (it) {
      if (!it) return;
      var k = String(it.kind || '');
      if (k.indexOf('moment') === 0) msigs[k + '|' + String(it.cid || '')] = 1;
    });
    _naArmedMomentSigs = msigs;
    _naArmed = true;
    return true;
  } catch (e) { return false; }
}

// 把"到点弹过通知、但还没进聊天"的消息补进对应会话。
// 返回 Promise 供前台维护 tick 串行执行：先补完后台事件，再跑伙伴活动。
// 原生 drain 是一次性取出并清空：多个入口（回前台、可见性变化、维护 tick）
// 同时触发时共用同一个 Promise，避免并发把同一批待补消息各补一遍。
// 统一幂等补录入口：无论来源是原生 drain 还是崩溃后遗留的待补录日志，都走这一条流程：
//   指纹去重（已见记录）→ 同步写待补录日志（触发即签收的 JS 兜底）→ 幂等应用
//   → 追加只增归档 → 记录已见 → 清日志。
// 任一步崩溃：日志或已见记录仍能保证事件不丢、重放不重复。
function _naBackfillEvents(items, source) {
  if (!window.__kismetDataReady) return Promise.resolve();
  var journal = _naLoadJournal();
  var seenArr = _naLoadSeen();
  var seenMap = {};
  seenArr.forEach(function (fp) { if (fp) seenMap[fp] = 1; });
  var merged = [], byFp = {};
  function push(it, src) {
    if (!it) return;
    var fp = _naFingerprint(it);
    if (!fp || byFp[fp] || seenMap[fp]) return;
    byFp[fp] = 1;
    merged.push({ fp: fp, item: it, src: src || '' });
  }
  journal.forEach(function (entry) {
    if (!entry) return;
    if (entry.item) push(entry.item, entry.src || 'journal');
    else push(entry, 'journal');
  });
  (items || []).forEach(function (it) { push(it, source || 'native'); });

  if (!merged.length) {
    if (journal.length) _naSaveJournal([]);
    return Promise.resolve();
  }

  // 1) 先同步写日志：原生 drain 已经一次性清空了 pending 队列，这里不落盘的话，
  //    应用过程中进程被杀就会永久丢事件。
  var now = Date.now();
  _naSaveJournal(merged.map(function (x) {
    return { fp: x.fp, item: x.item, src: x.src, at: now };
  }));

  // 2) 幂等应用（聊天按消息快照去重，活动 / 提醒按状态推进）
  try {
    _naApplyNativeItems(merged.map(function (x) { return x.item; }));
  } catch (e) {
    console.warn('[Notify] 补录后台事件失败，已保留日志稍后重试:', e);
    return Promise.resolve();
  }

  // 3) 先追加只增归档（按指纹去重），再记已见，最后清日志：
  //    任何一步崩溃最多按指纹重放一次，不会丢也不会重复写第二条归档。
  var now2 = Date.now();
  _naAppendArchive(merged.map(function (x) {
    var it = x.item || {};
    var payload = {};
    try { payload = (it.payload && typeof it.payload === 'object') ? it.payload : {}; } catch (e) {}
    return {
      id: x.fp, fp: x.fp,
      cid: String(it.cid || ''),
      kind: String(it.kind || 'chat'),
      ts: Number(it.ts) || 0,
      name: String(it.name || ''),
      text: String(it.text || ''),
      payload: payload,
      source: x.src || 'native',
      status: 'applied',
      archivedAt: now2
    };
  }));
  var seenNext = seenArr.slice();
  merged.forEach(function (x) { seenNext.push(x.fp); });
  _naSaveSeen(seenNext);
  _naSaveJournal([]);
  return Promise.resolve();
}

// 把一批事件真正补进聊天 / 活动 / 状态（静默，不二次弹通知）。
function _naApplyNativeItems(items) {
  items = items || [];
  // 整轮补状态都静默：通知栏里那条在后台已经弹过了，这里触发的任何二次
  // 投递（例如邀约卡片消息、来信/朋友圈状态）都不应再弹横幅或系统通知。
  var prevSilent = !!window.__kisSilentNotify;
  window.__kisSilentNotify = true;
  try {

      // 先给每个会话拍个快照（补投递之前的梦角消息）。后面判断"这条页面自己
      // 是不是已经发过了"只跟快照比，避免刚补进去的消息把同一批里的下一条顶掉。
      var snapshot = {};
      items.forEach(function (it) {
        if (!it || !it.cid || snapshot[it.cid]) return;
        snapshot[it.cid] = (messagesByContact[it.cid] || []).map(function (m) {
          return {
            sender: m && m.sender,
            text: String((m && m.text) || ''),
            ts: Number(m && m.timestamp) || 0
          };
        });
      });

      var seen = {};
      var momentApply = false, momentForceAt = 0, momentForceCid = '', letterApply = false;
      items.forEach(function (it) {
        if (!it) return;
        var kind = it.kind || 'chat';
        var payload = it.payload || {};
        var at = Number(it.ts) || 0;

        // ---------- 日程 / 经期：只把这一刻标记为已提醒 ----------
        if (kind === 'schedule') {
          try {
            if (window.ScheduleApp && typeof ScheduleApp.markReminderFired === 'function') {
              ScheduleApp.markReminderFired(payload.key);
            }
          } catch (e) {}
          return;
        }
        if (kind === 'period') {
          try {
            if (window.PeriodApp && typeof PeriodApp.markReminderFired === 'function') {
              PeriodApp.markReminderFired(Number(payload.at) || at);
            }
          } catch (e) {}
          return;
        }

        if (!it.cid) return;
        var c = _nbContact(it.cid);
        if (!c) return;

        // ---------- 小黑屋：反省期间到点的后台事件只推进活动排期，不补任何内容 ----------
        var _drKind = (kind === 'invite' || kind === 'letter' || kind === 'call' || kind === 'redpacket'
          || kind === 'reverse-questionnaire' || kind === 'reverse-darkroom' || kind === 'checkin'
          || kind === 'pinyin-typing' || kind === 'english-typing'
          || kind === 'companion' || kind === 'chat');
        var _emoBlocked = (typeof emotionBlocksProactive === 'function' && emotionBlocksProactive(it.cid));
        if (_drKind && ((typeof darkroomBlocks === 'function' && darkroomBlocks(it.cid)) || _emoBlocked)) {
          if (kind === 'call') _naAdvanceActivity(it.cid, 'incoming-call', at);
          else if (kind === 'redpacket') _naAdvanceActivity(it.cid, 'redpacket', at);
          else if (kind === 'reverse-questionnaire') _naAdvanceActivity(it.cid, 'reverse-questionnaire', at);
          else if (kind === 'reverse-darkroom') _naAdvanceActivity(it.cid, 'reverse-darkroom', at);
          else if (kind === 'checkin') _naAdvanceActivity(it.cid, 'checkin', at);
          else if (kind === 'pinyin-typing') _naAdvanceActivity(it.cid, 'pinyin-typing', at);
          else if (kind === 'english-typing') _naAdvanceActivity(it.cid, 'english-typing', at);
          else if (kind === 'invite') _naAdvanceActivity(it.cid, 'invite-' + (payload.inviteKind || 'cinema'), at);
          else if (kind === 'letter' && payload.activity) _naAdvanceActivity(it.cid, 'write-letter', at);
          else if (kind === 'companion') _naAdvanceActivity(it.cid, 'companion-invite', at);
          return;
        }

        // ---------- 非聊天事件：通知已经在后台弹过，这里只补状态 ----------
        if (kind !== 'chat') {
          if (kind === 'invite') {
            try {
              if (window.InviteCenter && typeof InviteCenter.partnerInvite === 'function') {
                InviteCenter.partnerInvite(payload.inviteKind || 'cinema', it.cid);
              }
            } catch (e) {}
            _naAdvanceActivity(it.cid, 'invite-' + (payload.inviteKind || 'cinema'), at);
            return;
          }
          if (kind === 'letter') {
            if (payload.activity && typeof receivePartnerLetter === 'function') {
              // 主动来信：按通知弹出的时间补一封，内容现场生成
              try { receivePartnerLetter(it.cid, at || Date.now(), true); } catch (e) {}
              _naAdvanceActivity(it.cid, 'write-letter', at);
            } else {
              letterApply = true;      // 已寄出信件的回信：交给 checkEnvelopeStatus 补上
            }
            return;
          }
          if (kind === 'reminder') {
            // 通知已经弹过，把这条到点提醒清掉，避免 JS 定时器再弹一次
            try {
              if (window.InviteCenter && typeof InviteCenter.dropReminder === 'function') {
                InviteCenter.dropReminder(it.cid, payload.reminderId);
              }
            } catch (e) {}
            return;
          }
          if (kind === 'call') {
            // 正在和这位梦角通话（或刚在这通电话期间到点）时，这条来电事件直接作废：
            // 不弹来电界面、不补「未接来电」记录，只把活动排期推进到下一轮。
            var suppressedCall = false;
            try {
              if (window.CallFeature && typeof CallFeature.wasInCallAt === 'function'
                  && CallFeature.wasInCallAt(it.cid, at)) {
                suppressedCall = true;
              }
            } catch (e) {}
            if (!suppressedCall) {
              var activeCallCidDrain = _naCallActiveCid();
              if (activeCallCidDrain && activeCallCidDrain === it.cid) suppressedCall = true;
            }
            if (suppressedCall) {
              _naAdvanceActivity(it.cid, 'incoming-call', at);
              return;
            }
            // 通知刚弹过不久 → 直接把来电界面接上；已经错过 → 补一条未接来电记录。
            // 正在和另一位通话时也允许弹出来电界面（由接听逻辑走挽留），同一位已在上面过滤。
            var recentCall = at && (Date.now() - at <= 5 * 60000);
            var shownCall = false;
            try {
              if (recentCall && window.CallFeature
                  && typeof CallFeature.showIncomingCall === 'function') {
                shownCall = CallFeature.showIncomingCall(it.cid) === true;
                if (!shownCall && typeof CallFeature.getPendingIncomingId === 'function') {
                  shownCall = CallFeature.getPendingIncomingId() === it.cid;
                }
              }
            } catch (e) {}
            // 展示前/展示中若发现其实正和这位通话（例如闪退恢复前的空档），按作废处理，
            // 绝不把它记成"错过 TA 的来电"。
            if (!shownCall) {
              try {
                if (window.CallFeature && typeof CallFeature.wasInCallAt === 'function'
                    && CallFeature.wasInCallAt(it.cid, at)) {
                  suppressedCall = true;
                }
              } catch (e) {}
            }
            if (suppressedCall) {
              _naAdvanceActivity(it.cid, 'incoming-call', at);
              return;
            }
            if (!shownCall) {
              try {
                if (window.CallFeature && typeof CallFeature.recordMissedIncoming === 'function') {
                  CallFeature.recordMissedIncoming(it.cid, at);
                }
              } catch (e) {}
            }
            _naAdvanceActivity(it.cid, 'incoming-call', at);
            return;
          }
          if (kind === 'redpacket') {
            try {
              if (typeof receivePartnerRedPacket === 'function') {
                receivePartnerRedPacket(it.cid, at);
              }
            } catch (e) {}
            _naAdvanceActivity(it.cid, 'redpacket', at);
            return;
          }
          if (kind === 'reverse-questionnaire') {
            try {
              if (typeof receivePartnerReverseQuestionnaire === 'function') {
                receivePartnerReverseQuestionnaire(it.cid, at || Date.now());
              }
            } catch (e) {}
            _naAdvanceActivity(it.cid, 'reverse-questionnaire', at);
            return;
          }
          if (kind === 'reverse-darkroom') {
            // 后台原生通知已经弹过：回到前台按通知时间补上反向小黑屋状态，再推进活动排期
            try {
              if (typeof receivePartnerReverseDarkroom === 'function') {
                receivePartnerReverseDarkroom(it.cid, at || Date.now());
              }
            } catch (e) {}
            _naAdvanceActivity(it.cid, 'reverse-darkroom', at);
            return;
          }
          if (kind === 'checkin') {
            // 后台原生通知已经弹过：回到前台按通知时间补弹查岗窗（太久远的不再补），再推进活动排期
            try {
              if (typeof receivePartnerCheckin === 'function') {
                receivePartnerCheckin(it.cid, at || Date.now());
              }
            } catch (e) {}
            _naAdvanceActivity(it.cid, 'checkin', at);
            return;
          }
          if (kind === 'pinyin-typing') {
            // 后台原生通知已经弹过：回前台按通知时间补一条拼音打字消息，再推进活动排期
            try {
              if (typeof receivePartnerPinyinMessage === 'function') {
                receivePartnerPinyinMessage(it.cid, at || Date.now());
              }
            } catch (e) {}
            _naAdvanceActivity(it.cid, 'pinyin-typing', at);
            return;
          }
          if (kind === 'english-typing') {
            // 后台原生通知已经弹过：回前台按通知时间补一条英文打字消息，再推进活动排期
            try {
              if (typeof receivePartnerEnglishMessage === 'function') {
                receivePartnerEnglishMessage(it.cid, at || Date.now());
              }
            } catch (e) {}
            _naAdvanceActivity(it.cid, 'english-typing', at);
            return;
          }
          if (kind === 'companion') {
            // 后台已经弹过「想和你一起待一会儿」：十分钟内回到前台才把邀请界面补上；
            // 更早的邀请已经过时，只推进排期，避免一打开 App 就弹出几小时前的邀请。
            var recentInvite = at && (Date.now() - at <= 10 * 60000);
            if (recentInvite) {
              try {
                if (window.CompanionEntry && typeof CompanionEntry.inviteFor === 'function') {
                  CompanionEntry.inviteFor(it.cid);
                } else if (window.CompanionFeature && typeof CompanionFeature.openIncoming === 'function') {
                  CompanionFeature.openIncoming();
                }
              } catch (e) {}
            }
            _naAdvanceActivity(it.cid, 'companion-invite', at);
            return;
          }
          if (kind === 'momentPost') {
            momentApply = true;
            if (!momentForceAt || at < momentForceAt) {
              momentForceAt = at || Date.now();
              momentForceCid = it.cid;
            }
            return;
          }
          if (kind.indexOf('moment') === 0) { momentApply = true; return; }
          return;
        }

        // ---------- 聊天消息 ----------
        if (!it.text) return;

        // 页面自己在同一时刻投递过"同一句话"时，原生那条只算重复通知，不再补。
        // 注意不能只看"最近十分钟有没有梦角消息"：聊天本来就几分钟一条，
        // 之前的旧消息会把通知里的新消息误判成重复而整条丢掉。
        var list = snapshot[it.cid] || [];
        var itText = String(it.text || '').trim();
        for (var i = Math.max(0, list.length - 12); i < list.length; i++) {
          var m = list[i];
          if (!m || m.sender !== 'partner') continue;
          if (String(m.text || '').trim() !== itText) continue;
          if (at && Math.abs(m.ts - at) < 2 * 60000) return;
        }

        // 同一批补投递里的同一条消息只补一次
        var sig = it.cid + '|' + it.text + '|' + Math.floor(at / 60000);
        if (seen[sig]) return;
        seen[sig] = 1;

        if (typeof contactAlive === 'function' && !contactAlive(it.cid)) return;   // 梦角已删
        // 这条确实是后台闹钟按点发出、且页面还没发过的新主动消息：
        // 把页面端截止时间顺势推到其后，回到前台不会再补发同一条。
        // 只对真正被接受的消息推进，重复 / 已删梦角 / 无文本的旧待补项不能动排期。
        if (typeof autoSendNoteDelivered === 'function') {
          try { autoSendNoteDelivered(at); } catch (e) {}
        }
        addMessage({
          id: Date.now() * 100 + Math.floor(Math.random() * 100),
          contactId: it.cid,
          sender: 'partner',
          senderId: null,
          text: String(it.text),
          image: null,
          voice: null,
          // 用通知实际弹出的时间，而不是"回到前台"的时间：
          // 这样补投递的消息在聊天里仍是当时的时间，不会全挤在打开 App 的这一刻。
          timestamp: at || Date.now(),
          status: 'read',
          favorited: false,
          recalled: false,
          replyTo: null,
          type: 'normal'
        }, { fromOffline: true });
      });

      // 信件回信：静默推进状态（不弹窗、不再发通知）
      if (letterApply && typeof checkEnvelopeStatus === 'function') {
        try { checkEnvelopeStatus(); } catch (e) {}
      }

      // 朋友圈：静默补上到点的赞 / 评论 / 主动动态
      if (momentApply) {
        try {
          if (momentForceAt && typeof Storage !== 'undefined') {
            Storage.set('momentsForceDue', momentForceAt);
            Storage.set('momentsForceDueCid', momentForceCid || '');
          }
          if (typeof checkMomentsStatus === 'function') checkMomentsStatus();
        } catch (e) {}
      }
  } finally {
    window.__kisSilentNotify = prevSilent;
  }
}

// 把"到点弹过通知、但还没进聊天"的消息补进对应会话。
// 返回 Promise 供前台维护 tick 串行执行：先补完后台事件，再跑伙伴活动。
// 原生 drain 是一次性取出并清空：多个入口（回前台、可见性变化、维护 tick）
// 同时触发时共用同一个 Promise，避免并发把同一批待补消息各补一遍。
var _naDrainInFlight = null;
function notifyDrainNativeAlarms() {
  if (!_naNative()) return Promise.resolve();
  // 存档还没读出来时先不取待补队列（原生的 drain 是一次性取出并清空）。
  // 挂起请求，等数据就绪后补跑，避免冷启动瞬间联系人还是空的、事件被跳过。
  if (!window.__kismetDataReady) { _naQueueAfterReady(_naDrainWhenReady); return Promise.resolve(); }
  if (_naDrainInFlight) return _naDrainInFlight;
  var task = null;
  // 正在补投期间，其它入口（例如点通知后立刻 openChat）不要再跑伙伴活动，
  // 否则会把后台已经弹过通知的到期活动再触发一次。
  window.__kisDrainingNative = (Number(window.__kisDrainingNative) || 0) + 1;
  function finishDrain() {
    _naDrainInFlight = null;
    window.__kisDrainingNative = Math.max(0, (Number(window.__kisDrainingNative) || 1) - 1);
  }
  try {
    task = PushBridge.drainScheduledAlarms().then(function (items) {
      return _naBackfillEvents(items || [], 'native');
    }, function () {
      // 原生读取失败时也重放上次遗留的待补录日志（幂等，不丢）
      return _naBackfillEvents([], 'journal');
    }).then(function () {
      // 网页端的离线队列一起清
      if (window.OfflineReminder && typeof OfflineReminder.drain === 'function') {
        try { OfflineReminder.drain(); } catch (e) {}
      }
    }).catch(function () {});
    task = task.then(finishDrain, finishDrain);
    _naDrainInFlight = task;
    return task;
  } catch (e) {
    finishDrain();
    return Promise.resolve();
  }
}

// 统一补录入口对外暴露：后续原生桥接 / 其他脚本拿到后台事件数组时，都可以直接交给它
window.notifyBackfillEvents = function (items) {
  if (!window.__kismetDataReady) {
    var pending = Array.isArray(items) ? items.slice() : [];
    _naQueueAfterReady(function () {
      if (pending.length) _naBackfillEvents(pending, 'external');
    });
    return Promise.resolve();
  }
  return _naBackfillEvents(items || [], 'external');
};
window.notifyPurgeContactLedger = notifyPurgeContactLedger;
window.notifyResetLedgers = notifyResetLedgers;
window.notifyLedgerSnapshot = notifyLedgerSnapshot;
window.notifySyncNativeAlarms = notifySyncNativeAlarms;
window.notifyDrainNativeAlarms = notifyDrainNativeAlarms;

// 点击系统通知冷启动 / 回到 App 时，原生把通知对应的会话与类型传进来，
// 直接跳到聊天或对应页面，而不是只停在主页。
// 冷启动时原生注入脚本和 app.js 的 consumeLaunchTarget 可能各调用一次，
// 这里做两件事：1) 存档未就绪（__kismetDataReady 还没置位）先排队，就绪后再跳；
// 2) 5 秒内同一目标只执行一次，避免重复跳转/重复触发邀请界面。
var _pendingNotifyOpen = null;
var _pendingNotifyOpenTimer = null;
var _pendingNotifyOpenDeadline = 0;
var _lastNotifyOpenSig = '';
var _lastNotifyOpenAt = 0;

function _applyNotifyOpen(cid, kind) {
  cid = cid || ''; kind = kind || '';
  if (!cid && !kind) return;
  var sig = cid + '|' + kind;
  var now = Date.now();
  if (_lastNotifyOpenSig === sig && now - _lastNotifyOpenAt < 5000) return;
  _lastNotifyOpenSig = sig;
  _lastNotifyOpenAt = now;
  try { notifyBannerJump(cid, kind); } catch (e) { console.warn('[Notify] 通知跳转失败:', e); }
}

function _flushPendingNotifyOpen() {
  if (!_pendingNotifyOpen) return;
  if (!window.__kismetDataReady) {
    var now = Date.now();
    if (!_pendingNotifyOpenDeadline) _pendingNotifyOpenDeadline = now + 30000;
    if (now >= _pendingNotifyOpenDeadline) {
      // 存档 30 秒仍未就绪：放弃这次跳转，避免永久 200ms 轮询
      if (_pendingNotifyOpenTimer) { clearTimeout(_pendingNotifyOpenTimer); _pendingNotifyOpenTimer = null; }
      _pendingNotifyOpen = null;
      _pendingNotifyOpenDeadline = 0;
      return;
    }
    if (!_pendingNotifyOpenTimer) {
      _pendingNotifyOpenTimer = setTimeout(function () {
        _pendingNotifyOpenTimer = null;
        _flushPendingNotifyOpen();
      }, 200);
    }
    return;
  }
  var t = _pendingNotifyOpen;
  _pendingNotifyOpen = null;
  _pendingNotifyOpenDeadline = 0;
  _applyNotifyOpen(t.cid, t.kind);
}

window.__kismetOpenFromNotification = function (cid, kind) {
  cid = cid || ''; kind = kind || '';
  if (!cid && !kind) return;
  if (!window.__kismetDataReady) {
    // 存档未就绪：记下最新目标，等 loadAllData 完成后再执行（最多等 30 秒）。
    _pendingNotifyOpen = { cid: cid, kind: kind };
    if (!_pendingNotifyOpenDeadline) _pendingNotifyOpenDeadline = Date.now() + 30000;
    _flushPendingNotifyOpen();
    return;
  }
  // 已经直接处理了：撤掉可能还在轮询的旧目标，避免稍后重复跳转
  if (_pendingNotifyOpenTimer) { clearTimeout(_pendingNotifyOpenTimer); _pendingNotifyOpenTimer = null; }
  _pendingNotifyOpen = null;
  _pendingNotifyOpenDeadline = 0;
  _applyNotifyOpen(cid, kind);
};

