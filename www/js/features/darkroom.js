/* ============ 字卡传讯 · 小黑屋 ============ */
/* 让单个梦角进小黑屋反省一会儿（5 / 15 / 30 分钟）：
   - 期间暂停该梦角的主动行为（回复、主动消息、来电、拍一拍、邀请、红包、来信、问卷等）；
   - 聊天记录不删除、不隐藏，用户消息照常显示，可以随时手动放出来；
   - 用绝对截止时间 c.darkroom.until 持久化，重开页面倒计时继续，到点自动放出。 */

var DARKROOM_DURATIONS = [
  { minutes: 5, sub: '小惩大诫' },
  { minutes: 15, sub: '好好反省' },
  { minutes: 30, sub: '面壁思过' }
];
var DARKROOM_SUBTITLE = '小黑屋里反省中…';
var DARKROOM_KNOCK_LINES = [
  '门里传来小声嘀咕：“明明是我先惹你的……”',
  '门缝里塞出一张纸条：“我错了，放我出去嘛。”',
  'TA 轻轻敲了三下门：“外面有人吗？我想你了。”'
];
var DARKROOM_RELEASE_MANUAL = [
  '就知道你舍不得我。',
  '我反省完了，下次不惹你生气了，抱抱。'
];
var DARKROOM_RELEASE_AUTO = [
  '时间到啦，我自己走出来了…还生气吗？',
  '小黑屋里好黑，还好时间到了。'
];
var _darkroomTimer = null;
var _darkroomNoteTimer = null;
var _darkroomSheetEl = null;

// ---------- 状态与工具 ----------
function darkroomContact(contactId) {
  return contacts.find(function (c) { return c.id === contactId; }) || null;
}

function darkroomState(c) {
  if (!c || isGroupContact(c) || !c.darkroom || typeof c.darkroom !== 'object') return null;
  var until = Number(c.darkroom.until) || 0;
  if (!(until > 0)) return null;
  return c.darkroom;
}

function darkroomIsActive(c) {
  var s = darkroomState(c);
  return !!(s && s.until > Date.now());
}

function darkroomRemaining(c) {
  var s = darkroomState(c);
  return s ? Math.max(0, s.until - Date.now()) : 0;
}

function darkroomFormatClock(ms) {
  var total = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  var m = Math.floor(total / 60);
  var s = total % 60;
  return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
}

// 供其他模块判断：这位梦角现在是否被关在小黑屋里（群聊永远不受影响）
function darkroomBlocks(contactId) {
  if (!contactId) return false;
  return darkroomIsActive(darkroomContact(contactId));
}

function darkroomSubtitleFor(c) {
  return (c && !isGroupContact(c) && darkroomIsActive(c)) ? DARKROOM_SUBTITLE : '';
}

function darkroomInfoSub(c) {
  if (c && darkroomIsActive(c)) {
    return '反省中 · 还剩 ' + darkroomFormatClock(darkroomRemaining(c)) + ' · 点击查看';
  }
  return '关小黑屋 5/15/30 分钟 · 随时可放出来';
}

function _darkroomPick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function _darkroomSystemMsg(cid, text, ts) {
  return addMessage({
    id: newId(), contactId: cid, sender: 'system', senderId: null,
    text: text, image: null, voice: null, timestamp: ts || Date.now(),
    status: 'read', favorited: false, recalled: false, replyTo: null, type: 'system'
  });
}

// ---------- 关进去 / 放出来 ----------
function darkroomConfine(contactId, minutes) {
  var c = darkroomContact(contactId);
  if (!c || isGroupContact(c)) return false;
  minutes = Number(minutes);
  if (!DARKROOM_DURATIONS.some(function (d) { return d.minutes === minutes; })) minutes = 15;
  if (darkroomIsActive(c)) return false;
  var now = Date.now();
  c.darkroom = { startedAt: now, until: now + minutes * 60000, minutes: minutes };
  _darkroomSystemMsg(contactId, '😤 TA 被关进了小黑屋，反省 ' + minutes + ' 分钟', now);
  saveData();
  darkroomSyncUi();
  _darkroomResumeSchedule(c);
  toast('已关进小黑屋 · 反省 ' + minutes + ' 分钟');
  return true;
}

function darkroomRelease(contactId, opts) {
  var c = darkroomContact(contactId);
  if (!c || isGroupContact(c) || !c.darkroom) return false;
  opts = opts || {};
  var auto = !!opts.auto;
  // 先删除状态：后面的释放消息与恢复逻辑不再被小黑屋拦截
  delete c.darkroom;
  var now = Date.now();
  _darkroomSystemMsg(contactId, '🔓 小黑屋的门打开了，TA 探出了头', now);
  saveData();
  darkroomSyncUi();
  _darkroomResumeSchedule(c);
  setTimeout(function () {
    var c2 = darkroomContact(contactId);
    if (!c2 || isGroupContact(c2) || c2.darkroom) return;   // 已删除 / 又被关回去
    var line = _darkroomPick(auto ? DARKROOM_RELEASE_AUTO : DARKROOM_RELEASE_MANUAL);
    addMessage({
      id: newId(), contactId: contactId, sender: 'partner', senderId: null,
      text: line, image: null, voice: null, timestamp: Date.now(),
      status: 'read', favorited: false, recalled: false, replyTo: null, type: 'normal'
    });
    playSound('partner_message');
  }, 1000);
  return true;
}

// 释放后：把被暂停期间到期的活动重新排到将来，并恢复主动发送 / 原生闹钟 / 信件状态
function _darkroomResumeSchedule(c) {
  if (!c) return;
  try {
    var st = partnerActivities && partnerActivities[c.id];
    if (st && typeof _partnerActivities !== 'undefined') {
      var now = Date.now();
      _partnerActivities.forEach(function (a) {
        if (!a || !a.key) return;
        if (st[a.key] && Number(st[a.key]) <= now) {
          try { st[a.key] = a.nextAt(); } catch (e) {}
        }
      });
      saveData();
    }
  } catch (e) {}
  try { if (typeof startAutoSend === 'function') startAutoSend(); } catch (e) {}
  try { if (typeof envelopeTick === 'function') envelopeTick(); } catch (e) {}
  try { if (typeof notifySyncNativeAlarms === 'function') notifySyncNativeAlarms(true); } catch (e) {}
}

// 到点自动放出；返回是否有梦角被放出
function darkroomTick() {
  var changed = false;
  var now = Date.now();
  contacts.slice().forEach(function (c) {
    if (!c || isGroupContact(c) || !c.darkroom) return;
    var until = Number(c.darkroom.until) || 0;
    if (until > 0 && until <= now) {
      if (darkroomRelease(c.id, { auto: true })) changed = true;
    }
  });
  darkroomSyncUi();
  return changed;
}

// ---------- 界面：聊天页横幅 + 倒计时 + 副标题 + 资料页副标题 ----------
function darkroomSyncUi() {
  var banner = document.getElementById('chat-darkroom-banner');
  var txtEl = document.getElementById('darkroom-banner-text');
  var c = (typeof activeContactId !== 'undefined' && activeContactId) ? darkroomContact(activeContactId) : null;
  var active = !!(c && !isGroupContact(c) && darkroomIsActive(c));
  if (banner) {
    if (active) {
      if (txtEl) txtEl.textContent = '😤 TA 正在小黑屋反省 · 还剩 ' + darkroomFormatClock(darkroomRemaining(c));
      banner.style.display = '';
    } else {
      banner.style.display = 'none';
    }
  }
  // 资料页主列表里的副标题（若当前正打开）
  var infoSub = document.getElementById('ci-darkroom-sub');
  if (infoSub) {
    var infoC = getActiveContact();
    if (infoC) infoSub.textContent = darkroomInfoSub(infoC);
  }
  // 聊天标题栏副标题：关着时覆盖状态卡；放出来后恢复状态卡文字
  var statusEl = DOMElements.chatHeadStatus;
  if (statusEl && c) {
    if (active) {
      if (typeof _typingSavedStatus !== 'undefined' && _typingSavedStatus !== null) {
        _typingSavedStatus = DARKROOM_SUBTITLE;
      } else {
        statusEl.textContent = DARKROOM_SUBTITLE;
      }
    } else if (statusEl.textContent === DARKROOM_SUBTITLE) {
      var restore = (typeof statusTextFor === 'function') ? statusTextFor(c.id) : '';
      if (typeof _typingSavedStatus !== 'undefined' && _typingSavedStatus !== null) {
        _typingSavedStatus = restore;
      } else {
        statusEl.textContent = restore;
      }
    }
  }
}

function darkroomKnock(contactId) {
  var c = darkroomContact(contactId);
  if (!c || isGroupContact(c) || !darkroomIsActive(c)) return;
  var view = document.getElementById('view-chat');
  if (!view) return;
  var old = document.getElementById('darkroom-door-note');
  if (old) old.remove();
  if (_darkroomNoteTimer) { clearTimeout(_darkroomNoteTimer); _darkroomNoteTimer = null; }
  var note = document.createElement('div');
  note.id = 'darkroom-door-note';
  note.className = 'darkroom-door-note';
  note.textContent = _darkroomPick(DARKROOM_KNOCK_LINES);
  view.appendChild(note);
  _darkroomNoteTimer = setTimeout(function () {
    _darkroomNoteTimer = null;
    var el = document.getElementById('darkroom-door-note');
    if (el) el.remove();
  }, 3200);
}

// ---------- 关小黑屋弹层（资料页入口） ----------
function _closeDarkroomSheet() {
  if (_darkroomSheetEl && _darkroomSheetEl.parentNode) _darkroomSheetEl.remove();
  _darkroomSheetEl = null;
}

function darkroomOpenSheet(contactId) {
  var c = darkroomContact(contactId);
  if (!c || isGroupContact(c)) return;
  _closeDarkroomSheet();
  var active = darkroomIsActive(c);
  var picked = 15;
  var mask = document.createElement('div');
  mask.className = 'darkroom-sheet-mask';
  mask.id = 'darkroom-sheet-mask';
  var durationsHtml = DARKROOM_DURATIONS.map(function (d) {
    return '<button type="button" class="darkroom-dur' + (d.minutes === picked ? ' active' : '') +
      '" data-darkroom-min="' + d.minutes + '">' +
      '<span class="darkroom-dur-main">' + d.minutes + ' 分钟</span>' +
      '<span class="darkroom-dur-sub">' + d.sub + '</span>' +
    '</button>';
  }).join('');
  if (active) {
    mask.innerHTML =
      '<div class="darkroom-sheet" role="dialog" aria-modal="true">' +
        '<div class="darkroom-sheet-title">TA 正在小黑屋反省</div>' +
        '<div class="darkroom-sheet-desc">还剩 ' + darkroomFormatClock(darkroomRemaining(c)) +
          '，到点会自动出来。也可以现在心软放 TA 出来。</div>' +
        '<div class="darkroom-sheet-actions">' +
          '<button type="button" class="darkroom-btn darkroom-btn-primary" data-darkroom-act="release">心软了，放出来</button>' +
          '<button type="button" class="darkroom-btn" data-darkroom-act="cancel">算了，让 TA 继续反省</button>' +
        '</div>' +
      '</div>';
  } else {
    mask.innerHTML =
      '<div class="darkroom-sheet" role="dialog" aria-modal="true">' +
        '<div class="darkroom-sheet-title">让 TA 反省一下？</div>' +
        '<div class="darkroom-sheet-desc">关进小黑屋后，TA 暂时不会主动发消息、打来电话或发来邀请；' +
          '聊天记录不会删除，你随时可以把 TA 放出来。</div>' +
        '<div class="darkroom-dur-list">' + durationsHtml + '</div>' +
        '<div class="darkroom-sheet-actions">' +
          '<button type="button" class="darkroom-btn darkroom-btn-primary" data-darkroom-act="confine">把 TA 关进小黑屋</button>' +
          '<button type="button" class="darkroom-btn" data-darkroom-act="cancel">算了，原谅 TA</button>' +
        '</div>' +
      '</div>';
  }
  document.body.appendChild(mask);
  _darkroomSheetEl = mask;

  mask.addEventListener('click', function (e) {
    if (e.target === mask) { _closeDarkroomSheet(); return; }
    var dur = e.target.closest ? e.target.closest('[data-darkroom-min]') : null;
    if (dur) {
      picked = Number(dur.getAttribute('data-darkroom-min')) || 15;
      mask.querySelectorAll('.darkroom-dur').forEach(function (b) {
        b.classList.toggle('active', Number(b.getAttribute('data-darkroom-min')) === picked);
      });
      return;
    }
    var actBtn = e.target.closest ? e.target.closest('[data-darkroom-act]') : null;
    if (!actBtn) return;
    var act = actBtn.getAttribute('data-darkroom-act');
    _closeDarkroomSheet();
    if (act === 'confine') {
      darkroomConfine(contactId, picked);
      if (typeof renderContactInfo === 'function' && typeof _ciSub !== 'undefined' && _ciSub === null) {
        renderContactInfo(null);
      }
    } else if (act === 'release') {
      darkroomRelease(contactId, { auto: false });
      if (typeof renderContactInfo === 'function' && typeof _ciSub !== 'undefined' && _ciSub === null) {
        renderContactInfo(null);
      }
    }
  });
}

// ---------- 初始化 ----------
function initDarkroom() {
  var banner = document.getElementById('chat-darkroom-banner');
  if (banner && !banner.dataset.bound) {
    banner.dataset.bound = '1';
    banner.addEventListener('click', function (e) {
      var c = getActiveContact();
      if (!c || isGroupContact(c) || !darkroomIsActive(c)) return;
      var btn = e.target.closest ? e.target.closest('[data-darkroom-act]') : null;
      var act = btn ? btn.getAttribute('data-darkroom-act') : 'knock';
      if (act === 'release') darkroomRelease(c.id, { auto: false });
      else darkroomKnock(c.id);
    });
  }
  // 启动时先处理“已经过期”的黑屋（自动放出并补释放台词）
  darkroomTick();
  if (!_darkroomTimer) _darkroomTimer = setInterval(darkroomTick, 1000);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') darkroomTick();
  });
}

window.darkroomContact = darkroomContact;
window.darkroomState = darkroomState;
window.darkroomIsActive = darkroomIsActive;
window.darkroomRemaining = darkroomRemaining;
window.darkroomFormatClock = darkroomFormatClock;
window.darkroomBlocks = darkroomBlocks;
window.darkroomSubtitleFor = darkroomSubtitleFor;
window.darkroomInfoSub = darkroomInfoSub;
window.darkroomConfine = darkroomConfine;
window.darkroomRelease = darkroomRelease;
window.darkroomTick = darkroomTick;
window.darkroomSyncUi = darkroomSyncUi;
window.darkroomKnock = darkroomKnock;
window.darkroomOpenSheet = darkroomOpenSheet;
window.initDarkroom = initDarkroom;
