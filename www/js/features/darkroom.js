/* ============ 字卡传讯 · 小黑屋 ============ */
/* 让单个梦角进小黑屋反省一会儿（预设 5 / 15 / 30 分钟，也可自定义 1~180 分钟）：
   - 期间暂停该梦角的主动行为（回复、主动消息、来电、拍一拍、邀请、红包、来信、问卷等）；
   - 聊天记录不删除、不隐藏，用户消息照常显示，可以随时手动放出来；
   - 反省期间每 1~5 分钟梦角会随机敲一次门，并弹出求和好弹窗；
   - 放出后用弹窗回应，不再向聊天里投递普通消息；
   - 用绝对截止时间 c.darkroom.until 持久化，重开页面倒计时继续，到点自动放出。 */

var DARKROOM_MAX_MINUTES = 180;
var DARKROOM_KNOCK_MIN_MS = 60000;
var DARKROOM_KNOCK_MAX_MS = 5 * 60000;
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
var DARKROOM_PLEA_LINES = [
  '对不起…是我不好。',
  '你别生气，也别离开我好不好。',
  '是我错了…不该忽略你的感受。',
  '求你了，再给我一次机会。',
  '你打我骂我都行，就是别说分手…我会难受死的。',
  '我知道…都是我的不好。',
  '你对我来说很重要，你的感受也比什么都重要。',
  '只要你不走…怎么罚我都行。别不要我好不好？',
  '我知道你现在气很了，不想理我也是应该的。',
  '我真的不能没有你，我会一直等，等到你愿意消气的。',
  '是不是因为我太笨拙，总让你觉得失望？',
  '不行…我不能没有你。',
  '只要你回心转意，让我做什么都行。',
  '求你了，别推开我…',
  '我不管你多讨厌我，我都不会接受。',
  '别说不找我…我不接受，永远都不接受。',
  '这辈子你都只能是我的…别想甩掉我。',
  '我不想跟你冷战',
  '你还在生气吗？给我一个机会哄哄你好不好。。',
  '刚刚是我不好，你别不理我。',
  '你先理理我嘛，我知道错了。',
  '你不说话我真的会乱想。',
  '你还愿意跟我说说话吗？',
  '你别不理我了，我真的知道错了。',
  '你先回我一句好不好，我有点想你了。',
  '你要是还生气，可以骂我两句，但别不理我。',
  '你能不能给我个台阶下呀？',
  '我已经在反省了，真的。',
  '你还愿意给我一个和好的机会吗？'
];
var DARKROOM_RELEASE_LINES = [
  '我们不要再冷战了好不好',
  '不要不理我了好不好',
  '我好想你',
  '我不想离开你',
  '不要关我小黑屋好不好'
];
var _darkroomTimer = null;
var _darkroomNoteTimer = null;
var _darkroomSheetEl = null;
var _darkroomSheetCid = null;
var _darkroomPopupMask = null;
var _darkroomPopupCid = null;
var _darkroomPopupType = '';
var _darkroomLastPlea = '';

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
// 反向小黑屋期间也暂停这位梦角的普通主动行为与普通消息，避免打扰哄人流程。
function darkroomBlocks(contactId) {
  if (!contactId) return false;
  var c = darkroomContact(contactId);
  if (darkroomIsActive(c)) return true;
  return !!(typeof reverseDarkroomIsActive === 'function' && reverseDarkroomIsActive(c));
}

function darkroomSubtitleFor(c) {
  return (c && !isGroupContact(c) && darkroomIsActive(c)) ? DARKROOM_SUBTITLE : '';
}

function _darkroomPick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function _darkroomPickPlea() {
  var arr = DARKROOM_PLEA_LINES;
  if (!arr.length) return '';
  var idx = Math.floor(Math.random() * arr.length);
  if (arr.length > 1 && arr[idx] === _darkroomLastPlea) idx = (idx + 1) % arr.length;
  _darkroomLastPlea = arr[idx];
  return arr[idx];
}

// 时长必须是 1~180 之间的整数分钟；非法返回 0
function _darkroomNormalizeMinutes(minutes) {
  var n = Number(minutes);
  if (!isFinite(n) || Math.floor(n) !== n) return 0;
  if (n < 1 || n > DARKROOM_MAX_MINUTES) return 0;
  return n;
}

// 下一次敲门时间：从现在起随机 1~5 分钟后
function _darkroomNextKnockDelay() {
  return DARKROOM_KNOCK_MIN_MS +
    Math.random() * (DARKROOM_KNOCK_MAX_MS - DARKROOM_KNOCK_MIN_MS);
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
  minutes = _darkroomNormalizeMinutes(minutes);
  if (!minutes) return false;
  if (darkroomIsActive(c)) return false;
  // 同一位梦角不能同时被关进普通小黑屋和反向小黑屋
  if (typeof reverseDarkroomIsActive === 'function' && reverseDarkroomIsActive(c)) return false;
  var now = Date.now();
  c.darkroom = {
    startedAt: now,
    until: now + minutes * 60000,
    minutes: minutes,
    nextKnockAt: now + _darkroomNextKnockDelay()
  };
  _darkroomSystemMsg(contactId, 'TA 被关进了小黑屋，反省 ' + minutes + ' 分钟', now);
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
  _darkroomSystemMsg(contactId, '小黑屋的门打开了，TA 探出了头', now);
  saveData();
  if (_darkroomSheetCid === contactId) _closeDarkroomSheet();
  if (_darkroomPopupMask && _darkroomPopupCid === contactId) darkroomClosePopup();
  darkroomSyncUi();
  _darkroomResumeSchedule(c);
  // 放出后不投递普通消息，同样用弹窗展示 TA 的反应
  var line = _darkroomPick(DARKROOM_RELEASE_LINES);
  _darkroomShowReleasePopup(contactId, auto, line);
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

// 梦角随机敲门：当前正看着这位梦角时在聊天页飘出门缝纸条，同时弹求和好弹窗
function _darkroomPartnerKnock(c) {
  if (!c || isGroupContact(c) || !darkroomIsActive(c)) return false;
  if (typeof activeContactId !== 'undefined' && activeContactId === c.id) darkroomKnock(c.id);
  _darkroomShowPleaPopup(c.id);
  return true;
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
      return;
    }
    if (!(until > now)) return;
    // 旧存档没有 nextKnockAt：补一个 1~5 分钟后的随机敲门时间
    var nextKnock = Number(c.darkroom.nextKnockAt) || 0;
    if (!nextKnock) {
      c.darkroom.nextKnockAt = now + _darkroomNextKnockDelay();
      try { saveData(); } catch (e) {}
      return;
    }
    if (nextKnock <= now) {
      // 先排下一次，避免弹窗停留时每秒重复触发
      c.darkroom.nextKnockAt = now + _darkroomNextKnockDelay();
      try { saveData(); } catch (e) {}
      // 已经有弹窗在显示时不叠层，等下一次 1~5 分钟
      if (_darkroomPopupMask) return;
      _darkroomPartnerKnock(c);
    }
  });
  // 求和好弹窗对应的梦角已被放出或删除时，自动收起
  if (_darkroomPopupMask && _darkroomPopupCid) {
    var pc = darkroomContact(_darkroomPopupCid);
    if (!pc || (_darkroomPopupType === 'plea' && !darkroomIsActive(pc))) {
      darkroomClosePopup();
    }
  }
  darkroomSyncUi();
  // 反向小黑屋共用同一个 1 秒 tick（到点自动放出 / 刷新倒计时与心软值）
  try { if (typeof reverseDarkroomTick === 'function') reverseDarkroomTick(); } catch (e) {}
  return changed;
}

// ---------- 界面：聊天页横幅 + 倒计时 + 副标题 ----------
function darkroomSyncUi() {
  var banner = document.getElementById('chat-darkroom-banner');
  var txtEl = document.getElementById('darkroom-banner-text');
  var c = (typeof activeContactId !== 'undefined' && activeContactId) ? darkroomContact(activeContactId) : null;
  var active = !!(c && !isGroupContact(c) && darkroomIsActive(c));
  if (banner) {
    if (active) {
      if (txtEl) txtEl.textContent = 'TA 正在小黑屋反省 · 还剩 ' + darkroomFormatClock(darkroomRemaining(c));
      banner.style.display = '';
    } else {
      banner.style.display = 'none';
    }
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

// 门缝纸条（只由梦角随机敲门触发，用户不能手动敲）
function darkroomKnock(contactId) {
  var c = darkroomContact(contactId);
  if (!c || isGroupContact(c) || !darkroomIsActive(c)) return;
  if (typeof activeContactId !== 'undefined' && activeContactId !== contactId) return;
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

// ---------- 梦角弹窗：求和好 / 放出回应 ----------
function darkroomClosePopup() {
  if (_darkroomPopupMask && _darkroomPopupMask.parentNode) {
    _darkroomPopupMask.parentNode.removeChild(_darkroomPopupMask);
  }
  _darkroomPopupMask = null;
  _darkroomPopupCid = null;
  _darkroomPopupType = '';
}

function _darkroomRenderPopup(cfg) {
  darkroomClosePopup();
  var mask = document.createElement('div');
  mask.className = 'darkroom-sheet-mask darkroom-popup-mask';
  mask.id = 'darkroom-popup-mask';
  var box = document.createElement('div');
  box.className = 'darkroom-sheet darkroom-popup';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  var title = document.createElement('div');
  title.className = 'darkroom-sheet-title';
  title.textContent = cfg.title || '';
  var text = document.createElement('div');
  text.className = 'darkroom-popup-text';
  text.textContent = cfg.text || '';
  var actions = document.createElement('div');
  actions.className = 'darkroom-sheet-actions';
  (cfg.buttons || []).forEach(function (b) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'darkroom-btn' + (b.primary ? ' darkroom-btn-primary' : '');
    btn.textContent = b.label;
    btn.addEventListener('click', function () {
      if (typeof b.onClick === 'function') b.onClick();
    });
    actions.appendChild(btn);
  });
  box.appendChild(title);
  box.appendChild(text);
  box.appendChild(actions);
  mask.appendChild(box);
  mask.addEventListener('click', function (e) {
    if (e.target === mask) {
      if (typeof cfg.dismiss === 'function') cfg.dismiss();
      else darkroomClosePopup();
    }
  });
  document.body.appendChild(mask);
  _darkroomPopupMask = mask;
  _darkroomPopupCid = cfg.contactId || null;
  _darkroomPopupType = cfg.type || '';
  return mask;
}

function _darkroomShowPleaPopup(contactId) {
  var c = darkroomContact(contactId);
  if (!c || isGroupContact(c) || !darkroomIsActive(c)) return false;
  _darkroomRenderPopup({
    contactId: contactId,
    type: 'plea',
    title: 'TA 想和你和好',
    text: _darkroomPickPlea(),
    buttons: [
      { label: '原谅 TA，放出来', primary: true, onClick: function () {
          darkroomClosePopup();
          darkroomRelease(contactId, { auto: false });
        } },
      { label: '再反省一会儿', onClick: function () { darkroomClosePopup(); } }
    ],
    dismiss: function () { darkroomClosePopup(); }
  });
  return true;
}

function _darkroomShowReleasePopup(contactId, auto, line) {
  _darkroomRenderPopup({
    contactId: contactId,
    type: 'release',
    title: auto ? '小黑屋时间到，TA 自己走出来了' : 'TA 从小黑屋里出来了',
    text: line || '',
    buttons: [
      { label: '好', primary: true, onClick: function () { darkroomClosePopup(); } }
    ],
    dismiss: function () { darkroomClosePopup(); }
  });
}

// ---------- 关小黑屋弹层（输入栏加号入口） ----------
function _closeDarkroomSheet() {
  if (_darkroomSheetEl && _darkroomSheetEl.parentNode) _darkroomSheetEl.parentNode.removeChild(_darkroomSheetEl);
  _darkroomSheetEl = null;
  _darkroomSheetCid = null;
}

function darkroomOpenSheet(contactId) {
  var c = darkroomContact(contactId);
  if (!c || isGroupContact(c)) return;
  // 同一位梦角正在反向小黑屋里时，先哄好 TA 再谈关小黑屋
  if (typeof reverseDarkroomIsActive === 'function' && reverseDarkroomIsActive(c)) {
    toast('TA 正把你关在小黑屋里，先哄好 TA 吧');
    return;
  }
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
        '<div class="darkroom-custom-row">' +
          '<span class="darkroom-custom-label">自定义时长</span>' +
          '<input type="number" class="darkroom-custom-input" id="darkroom-custom-min" min="1" max="' + DARKROOM_MAX_MINUTES + '" step="1" inputmode="numeric" placeholder="1–' + DARKROOM_MAX_MINUTES + '">' +
          '<span class="darkroom-custom-unit">分钟</span>' +
        '</div>' +
        '<div class="darkroom-sheet-err" id="darkroom-custom-err"></div>' +
        '<div class="darkroom-sheet-actions">' +
          '<button type="button" class="darkroom-btn darkroom-btn-primary" data-darkroom-act="confine">把 TA 关进小黑屋</button>' +
          '<button type="button" class="darkroom-btn" data-darkroom-act="cancel">算了，原谅 TA</button>' +
        '</div>' +
      '</div>';
  }
  document.body.appendChild(mask);
  _darkroomSheetEl = mask;
  _darkroomSheetCid = contactId;

  var customInput = mask.querySelector('#darkroom-custom-min');
  var errEl = mask.querySelector('#darkroom-custom-err');
  function setPicked(n) {
    picked = n;
    mask.querySelectorAll('.darkroom-dur').forEach(function (b) {
      b.classList.toggle('active', Number(b.getAttribute('data-darkroom-min')) === n);
    });
  }
  function showErr(msg) {
    if (errEl) errEl.textContent = msg || '';
  }
  if (customInput) {
    customInput.addEventListener('input', function () {
      showErr('');
      var raw = String(customInput.value || '').trim();
      if (raw === '') { setPicked(15); return; }
      if (/^\d+$/.test(raw)) {
        var n = Number(raw);
        if (n >= 1 && n <= DARKROOM_MAX_MINUTES) { setPicked(n); return; }
      }
      picked = 0;
      mask.querySelectorAll('.darkroom-dur').forEach(function (b) { b.classList.remove('active'); });
    });
  }

  mask.addEventListener('click', function (e) {
    if (e.target === mask) { _closeDarkroomSheet(); return; }
    var dur = e.target.closest ? e.target.closest('[data-darkroom-min]') : null;
    if (dur) {
      if (customInput) customInput.value = '';
      showErr('');
      setPicked(Number(dur.getAttribute('data-darkroom-min')) || 15);
      return;
    }
    var actBtn = e.target.closest ? e.target.closest('[data-darkroom-act]') : null;
    if (!actBtn) return;
    var act = actBtn.getAttribute('data-darkroom-act');
    if (act === 'confine') {
      var minutes = picked;
      var raw = customInput ? String(customInput.value || '').trim() : '';
      if (raw !== '') {
        if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > DARKROOM_MAX_MINUTES) {
          showErr('请输入 1–' + DARKROOM_MAX_MINUTES + ' 之间的整数分钟');
          return;
        }
        minutes = Number(raw);
      } else if (!(minutes >= 1 && minutes <= DARKROOM_MAX_MINUTES)) {
        showErr('请输入 1–' + DARKROOM_MAX_MINUTES + ' 之间的整数分钟');
        return;
      }
      _closeDarkroomSheet();
      darkroomConfine(contactId, minutes);
    } else if (act === 'release') {
      _closeDarkroomSheet();
      darkroomRelease(contactId, { auto: false });
    } else {
      _closeDarkroomSheet();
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
      var btn = e.target.closest ? e.target.closest('[data-darkroom-act="release"]') : null;
      if (btn) darkroomRelease(c.id, { auto: false });
    });
  }
  // 启动时先处理“已经过期”的黑屋（自动放出并补弹窗）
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
window.darkroomConfine = darkroomConfine;
window.darkroomRelease = darkroomRelease;
window.darkroomTick = darkroomTick;
window.darkroomSyncUi = darkroomSyncUi;
window.darkroomKnock = darkroomKnock;
window.darkroomOpenSheet = darkroomOpenSheet;
window.darkroomClosePopup = darkroomClosePopup;
window.initDarkroom = initDarkroom;
