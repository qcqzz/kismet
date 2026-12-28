/* ============ 字卡传讯 · 反向小黑屋 ============ */
/* 梦角随机主动把用户关进小黑屋：
   - 由伙伴活动 random 触发（默认首次约 15~50 分钟，之后约 2~6 小时 × 35% 概率）；
   - 随机关 5~15 分钟，到点自动放出；用户也可以敲门 / 在专属面板发哄人的话攒心软值；
   - 心软值满 100 提前放出（敲门 +8~14，哄人 +14~22），哄人回复和敲门回应都在面板里展示；
   - 全屏遮罩盖住整个聊天页，放出前不能切走；只禁同一位梦角，其他梦角和全局数据不受影响；
   - 状态用绝对截止时间 c.reverseDarkroom.until 持久化，与同一位梦角的普通小黑屋互斥；
   - 放出后不投递普通聊天消息，只写系统提示并用弹窗给出默认回应（文案数组可直接替换）。 */

var REVERSE_DARKROOM_MIN_MINUTES = 5;
var REVERSE_DARKROOM_MAX_MINUTES = 15;
var REVERSE_DARKROOM_SOFTNESS_MAX = 100;
var REVERSE_DARKROOM_KNOCK_MIN = 8;
var REVERSE_DARKROOM_KNOCK_MAX = 14;
var REVERSE_DARKROOM_COAX_MIN = 14;
var REVERSE_DARKROOM_COAX_MAX = 22;
var REVERSE_DARKROOM_COAX_MAX_LEN = 200;
var REVERSE_DARKROOM_LOG_MAX = 60;

var REVERSE_DARKROOM_CONFINE_SYS_PREFIX = 'TA 把你关进了小黑屋，最多关 ';
var REVERSE_DARKROOM_EARLY_RELEASE_SYS = '你哄好了 TA，小黑屋的门打开了';
var REVERSE_DARKROOM_AUTO_RELEASE_SYS = '小黑屋到点了，TA 把你放了出来';
var REVERSE_DARKROOM_NOTIFY_TEXT = 'TA 把你关进了小黑屋，快去哄哄 TA';
var REVERSE_DARKROOM_EARLY_TITLE = '你哄好了 TA';
var REVERSE_DARKROOM_AUTO_TITLE = '时间到，TA 把你放出来了';

// 默认文案：之后想换直接改这里即可（系统提示不带表情）
var REVERSE_DARKROOM_CONFINE_LINES = [
  '哼，今天就让你也尝尝被关小黑屋的滋味，不把我哄开心了别想出来。',
  '门我已经锁上了，什么时候把我哄好了，什么时候再放你出去。',
  '罚你待在里面好好反省，想出来就敲敲门、说点好听的。'
];
var REVERSE_DARKROOM_KNOCK_REPLIES = {
  cold: [
    '门外传来 TA 的声音：“敲什么敲，知道错了吗？”',
    'TA 在门外哼了一声：“才敲这么几下就想出来？”',
    '门没有开，只听见 TA 说：“再敲也没用。”'
  ],
  mid: [
    '门外传来 TA 的声音：“这还差不多，继续。”',
    'TA 敲了一下门板：“再哄我两句。”',
    '门外的语气软了一点：“我听着呢。”'
  ],
  warm: [
    '门外的声音明显软了下来：“快了，再哄我一下。”',
    'TA 叹了口气：“真拿你没办法。”',
    '门锁轻轻响了一声，TA 说：“别停呀。”'
  ],
  almost: [
    '门锁已经松动了，TA 小声说：“再一下就好。”',
    '门外传来 TA 轻轻的声音：“我快被你哄好了。”',
    'TA 在门外笑了一下：“行了行了，就快放你出来了。”'
  ]
};
var REVERSE_DARKROOM_COAX_REPLIES = {
  cold: [
    '门外的 TA 还没有消气：“说得好听，谁知道你是不是真心的。”',
    'TA 沉默了一会儿：“就这？”',
    '门外传来 TA 的声音：“再好好想想怎么哄我。”'
  ],
  mid: [
    '门外的 TA 语气缓和了一些：“嗯…接着说。”',
    'TA 轻轻应了一声：“这还差不多。”',
    '门外传来一句：“我听着呢，别停。”'
  ],
  warm: [
    'TA 在门外笑了一下：“算你会说话。”',
    'TA 的声音已经软了：“好啦好啦，我知道了。”',
    '门外传来 TA 低声的一句：“再多说两句。”'
  ],
  almost: [
    '门锁已经松动了，TA 小声说：“我快被你哄好了。”',
    '门外的 TA 声音很轻：“再哄我一句就放你出来。”',
    'TA 叹了口气：“真拿你没办法…马上就放你出来。”'
  ]
};
var REVERSE_DARKROOM_EARLY_RELEASE_LINES = [
  '好啦，看在你这么认真哄我的份上，这次就放你出来。',
  '真拿你没办法…门开了，快出来吧。',
  '哼，这次就算你过关了，下次不许再惹我生气。'
];
var REVERSE_DARKROOM_AUTO_RELEASE_LINES = [
  '时间到了，这次先放过你，下次可不许再犯了。',
  '到点了，出来吧，记得下次乖一点。',
  '算你运气好，时间到了，出来吧。'
];

var _reverseOverlayEl = null;
var _reverseOverlayCid = null;
var _reverseOverlayLogSig = '';
var _reverseLastLine = '';

// ---------- 状态与工具 ----------
function reverseDarkroomContact(contactId) {
  return contacts.find(function (c) { return c.id === contactId; }) || null;
}

function reverseDarkroomState(c) {
  if (!c || isGroupContact(c) || !c.reverseDarkroom || typeof c.reverseDarkroom !== 'object') return null;
  var until = Number(c.reverseDarkroom.until) || 0;
  if (!(until > 0)) return null;
  return c.reverseDarkroom;
}

function reverseDarkroomIsActive(c) {
  var s = reverseDarkroomState(c);
  return !!(s && s.until > Date.now());
}

// 供其他模块判断：这位梦角是否正把用户关在反向小黑屋里（群聊永远不受影响）
function reverseDarkroomBlocks(contactId) {
  if (!contactId) return false;
  return reverseDarkroomIsActive(reverseDarkroomContact(contactId));
}

function reverseDarkroomRemaining(c) {
  var s = reverseDarkroomState(c);
  return s ? Math.max(0, s.until - Date.now()) : 0;
}

function _reverseFormatClock(ms) {
  if (typeof darkroomFormatClock === 'function') return darkroomFormatClock(ms);
  var total = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  var m = Math.floor(total / 60);
  var s = total % 60;
  return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
}

function _reverseRandomInt(min, max) {
  var r = Math.random();
  if (!(r >= 0)) r = 0;
  if (r >= 1) r = 0.999999;
  return min + Math.floor(r * (max - min + 1));
}

// 避免连续两次抽到同一句；数组只有一句时直接用
function _reversePickFresh(arr) {
  if (!arr || !arr.length) return '';
  var idx = Math.floor(Math.random() * arr.length);
  if (!(idx >= 0)) idx = 0;
  if (idx >= arr.length) idx = arr.length - 1;
  if (arr.length > 1 && arr[idx] === _reverseLastLine) idx = (idx + 1) % arr.length;
  _reverseLastLine = arr[idx];
  return arr[idx];
}

function _reverseStage(softness) {
  if (softness >= 88) return 'almost';
  if (softness >= 68) return 'warm';
  if (softness >= 35) return 'mid';
  return 'cold';
}

function _reverseClampSoftness(v) {
  v = Math.round(Number(v) || 0);
  if (v < 0) return 0;
  if (v > REVERSE_DARKROOM_SOFTNESS_MAX) return REVERSE_DARKROOM_SOFTNESS_MAX;
  return v;
}

function _reverseLog(c) {
  var s = reverseDarkroomState(c);
  if (!s) return [];
  if (!Array.isArray(s.log)) s.log = [];
  return s.log;
}

function _reversePushLog(c, who, text, at) {
  var log = _reverseLog(c);
  log.push({ who: who, text: String(text == null ? '' : text), at: at || Date.now() });
  while (log.length > REVERSE_DARKROOM_LOG_MAX) log.shift();
  return log;
}

function _reverseSystemMsg(cid, text, ts) {
  return addMessage({
    id: newId(), contactId: cid, sender: 'system', senderId: null,
    text: text, image: null, voice: null, timestamp: ts || Date.now(),
    status: 'read', favorited: false, recalled: false, replyTo: null, type: 'system'
  });
}

function _reverseNotifyConfineLater(contactId) {
  setTimeout(function () {
    try {
      var c = reverseDarkroomContact(contactId);
      if (!c || !reverseDarkroomIsActive(c)) return;
      if (typeof notifyDeliver === 'function') {
        notifyDeliver(contactId, c.name || 'TA', REVERSE_DARKROOM_NOTIFY_TEXT, 'reverse-darkroom');
      }
    } catch (e) {}
  }, 0);
}

// ---------- 关进去 / 放出来 ----------
function reverseDarkroomConfine(contactId, opts) {
  var c = reverseDarkroomContact(contactId);
  if (!c || isGroupContact(c)) return false;
  opts = opts || {};
  // 同一位梦角不能同时存在普通小黑屋和反向小黑屋
  if (typeof darkroomIsActive === 'function' && darkroomIsActive(c)) return false;
  if (c.reverseDarkroom) return false;
  var minutes;
  if (opts.minutes === undefined) {
    minutes = _reverseRandomInt(REVERSE_DARKROOM_MIN_MINUTES, REVERSE_DARKROOM_MAX_MINUTES);
  } else {
    minutes = Number(opts.minutes);
    if (!isFinite(minutes) || Math.floor(minutes) !== minutes || minutes < 1 || minutes > 180) return false;
  }
  var now = Date.now();
  var startedAt = Number(opts.startedAt) > 0 ? Number(opts.startedAt) : now;
  c.reverseDarkroom = {
    startedAt: startedAt,
    until: startedAt + minutes * 60000,
    minutes: minutes,
    softness: 0,
    knocks: 0,
    coaxCount: 0,
    log: []
  };
  _reversePushLog(c, 'partner', _reversePickFresh(REVERSE_DARKROOM_CONFINE_LINES), now);
  _reverseSystemMsg(contactId, REVERSE_DARKROOM_CONFINE_SYS_PREFIX + minutes + ' 分钟', now);
  saveData();
  if (!opts.fromNative) {
    if (!opts.skipSound) {
      try { if (typeof playSound === 'function') playSound('partner_message'); } catch (e) {}
    }
    if (!opts.skipNotify) _reverseNotifyConfineLater(contactId);
  }
  reverseDarkroomSyncUi();
  return true;
}

function reverseDarkroomRelease(contactId, opts) {
  var c = reverseDarkroomContact(contactId);
  if (!c || isGroupContact(c) || !c.reverseDarkroom) return false;
  opts = opts || {};
  var auto = !!opts.auto;
  // 先删状态：后面的系统提示、恢复排期与弹窗不再被小黑屋拦截
  delete c.reverseDarkroom;
  var now = Date.now();
  _reverseSystemMsg(contactId, auto ? REVERSE_DARKROOM_AUTO_RELEASE_SYS : REVERSE_DARKROOM_EARLY_RELEASE_SYS, now);
  saveData();
  _reverseRemoveOverlay(contactId);
  // 释放后把暂停期间到期的活动重新排到将来，并恢复主动发送 / 原生闹钟 / 信件状态
  if (typeof _darkroomResumeSchedule === 'function') {
    try { _darkroomResumeSchedule(c); } catch (e) {}
  }
  var lines = auto ? REVERSE_DARKROOM_AUTO_RELEASE_LINES : REVERSE_DARKROOM_EARLY_RELEASE_LINES;
  if (typeof _darkroomRenderPopup === 'function') {
    _darkroomRenderPopup({
      contactId: contactId,
      type: 'reverse-release',
      title: auto ? REVERSE_DARKROOM_AUTO_TITLE : REVERSE_DARKROOM_EARLY_TITLE,
      text: _reversePickFresh(lines),
      buttons: [
        { label: '好', primary: true, onClick: function () {
            if (typeof darkroomClosePopup === 'function') darkroomClosePopup();
          } }
      ],
      dismiss: function () {
        if (typeof darkroomClosePopup === 'function') darkroomClosePopup();
      }
    });
  }
  reverseDarkroomSyncUi();
  return true;
}

// 原生后台到了点：按通知时间补状态；已经过期的就不关人了
function receivePartnerReverseDarkroom(contactId, at) {
  if (!contactId || typeof contactAlive !== 'function' || !contactAlive(contactId)) return null;
  var c = reverseDarkroomContact(contactId);
  if (!c || isGroupContact(c)) return null;
  if (reverseDarkroomState(c)) return null;
  if (typeof darkroomIsActive === 'function' && darkroomIsActive(c)) return null;
  if (settings && settings.reverseDarkroomEnabled === false) return null;
  var atMs = Number(at) || Date.now();
  var minutes = _reverseRandomInt(REVERSE_DARKROOM_MIN_MINUTES, REVERSE_DARKROOM_MAX_MINUTES);
  if (atMs + minutes * 60000 <= Date.now()) return null;
  var ok = reverseDarkroomConfine(contactId, { minutes: minutes, startedAt: atMs, fromNative: true });
  return ok ? c.reverseDarkroom : null;
}

// ---------- 敲门 / 哄 TA ----------
function reverseDarkroomKnock(contactId) {
  var c = reverseDarkroomContact(contactId);
  if (!c || !reverseDarkroomIsActive(c)) return false;
  var st = c.reverseDarkroom;
  st.knocks = (Number(st.knocks) || 0) + 1;
  var gain = _reverseRandomInt(REVERSE_DARKROOM_KNOCK_MIN, REVERSE_DARKROOM_KNOCK_MAX);
  st.softness = _reverseClampSoftness((Number(st.softness) || 0) + gain);
  _reversePushLog(c, 'user', '（敲了敲门）');
  if (st.softness >= REVERSE_DARKROOM_SOFTNESS_MAX) {
    reverseDarkroomRelease(contactId, { auto: false });
    return true;
  }
  _reversePushLog(c, 'partner', _reversePickFresh(REVERSE_DARKROOM_KNOCK_REPLIES[_reverseStage(st.softness)]));
  saveData();
  reverseDarkroomSyncUi();
  return true;
}

function reverseDarkroomCoax(contactId, text) {
  var c = reverseDarkroomContact(contactId);
  if (!c || !reverseDarkroomIsActive(c)) return { ok: false, error: 'TA 现在没有把你关在小黑屋里' };
  var raw = String(text == null ? '' : text).trim();
  if (!raw) return { ok: false, error: '先写点想哄 TA 的话吧' };
  if (raw.length > REVERSE_DARKROOM_COAX_MAX_LEN) {
    return { ok: false, error: '最多写 ' + REVERSE_DARKROOM_COAX_MAX_LEN + ' 个字' };
  }
  var st = c.reverseDarkroom;
  st.coaxCount = (Number(st.coaxCount) || 0) + 1;
  var gain = _reverseRandomInt(REVERSE_DARKROOM_COAX_MIN, REVERSE_DARKROOM_COAX_MAX);
  st.softness = _reverseClampSoftness((Number(st.softness) || 0) + gain);
  _reversePushLog(c, 'user', raw);
  if (st.softness >= REVERSE_DARKROOM_SOFTNESS_MAX) {
    reverseDarkroomRelease(contactId, { auto: false });
    return { ok: true, gain: gain, softness: REVERSE_DARKROOM_SOFTNESS_MAX, released: true };
  }
  _reversePushLog(c, 'partner', _reversePickFresh(REVERSE_DARKROOM_COAX_REPLIES[_reverseStage(st.softness)]));
  saveData();
  reverseDarkroomSyncUi();
  return { ok: true, gain: gain, softness: st.softness, released: false };
}

// 到点自动放出；返回是否有梦角被放出
function reverseDarkroomTick() {
  var changed = false;
  var now = Date.now();
  contacts.slice().forEach(function (c) {
    if (!c || isGroupContact(c) || !c.reverseDarkroom) return;
    var until = Number(c.reverseDarkroom.until) || 0;
    if (!(until > 0)) {
      delete c.reverseDarkroom;
      try { saveData(); } catch (e) {}
      changed = true;
      return;
    }
    if (until <= now) {
      if (reverseDarkroomRelease(c.id, { auto: true })) changed = true;
    }
  });
  reverseDarkroomSyncUi();
  return changed;
}

// ---------- 界面：全屏遮罩面板 ----------
function _reverseRemoveOverlay(contactId) {
  if (contactId && _reverseOverlayCid !== contactId) return;
  if (_reverseOverlayEl && _reverseOverlayEl.parentNode) {
    _reverseOverlayEl.parentNode.removeChild(_reverseOverlayEl);
  }
  _reverseOverlayEl = null;
  _reverseOverlayCid = null;
  _reverseOverlayLogSig = '';
}

// 只收界面，不动存档状态；自检清理时用
function reverseDarkroomCloseOverlay() {
  _reverseRemoveOverlay();
}

function _reverseRenderLog(c, logEl) {
  if (!logEl) return;
  logEl.innerHTML = '';
  _reverseLog(c).forEach(function (entry) {
    if (!entry) return;
    var who = entry.who === 'user' ? 'user' : 'partner';
    var row = document.createElement('div');
    row.className = 'rd-msg rd-msg-' + who;
    if (who === 'partner') {
      var whoEl = document.createElement('div');
      whoEl.className = 'rd-who';
      whoEl.textContent = c.name || 'TA';
      row.appendChild(whoEl);
    }
    var bubble = document.createElement('div');
    bubble.className = 'rd-bubble';
    bubble.textContent = String(entry.text == null ? '' : entry.text);
    row.appendChild(bubble);
    logEl.appendChild(row);
  });
  logEl.scrollTop = logEl.scrollHeight;
}

function _reverseCreateOverlay(c) {
  _reverseRemoveOverlay();
  var mask = document.createElement('div');
  mask.id = 'reverse-darkroom-overlay';
  mask.className = 'rd-overlay';
  mask.setAttribute('data-rd-cid', c.id);
  mask.setAttribute('role', 'dialog');
  mask.setAttribute('aria-modal', 'true');
  mask.innerHTML =
    '<div class="rd-shell">' +
      '<div class="rd-head">' +
        '<div class="rd-kicker">反向小黑屋</div>' +
        '<div class="rd-title" id="rd-title"></div>' +
        '<div class="rd-desc" id="rd-desc"></div>' +
      '</div>' +
      '<div class="rd-panel">' +
        '<div class="rd-meta">' +
          '<div class="rd-meta-item"><span class="rd-meta-label">剩余时间</span><b class="rd-meta-val" id="rd-clock">00:00</b></div>' +
          '<div class="rd-meta-item"><span class="rd-meta-label">心软值</span><b class="rd-meta-val" id="rd-soft-num">0 / ' + REVERSE_DARKROOM_SOFTNESS_MAX + '</b></div>' +
        '</div>' +
        '<div class="rd-bar" id="rd-bar" role="progressbar" aria-valuemin="0" aria-valuemax="' + REVERSE_DARKROOM_SOFTNESS_MAX + '" aria-valuenow="0"><div class="rd-bar-fill" id="rd-soft-fill"></div></div>' +
        '<div class="rd-tip">敲敲门攒心软值，也可以写点好听的哄 TA；心软值满了就能提前出来。</div>' +
      '</div>' +
      '<div class="rd-log" id="rd-log" aria-live="polite"></div>' +
      '<div class="rd-controls">' +
        '<button type="button" class="rd-knock" id="rd-knock-btn"><i class="fas fa-hand-point-right"></i> 敲敲门</button>' +
        '<div class="rd-coax-row">' +
          '<textarea class="rd-coax-input" id="rd-coax-input" rows="2" maxlength="' + REVERSE_DARKROOM_COAX_MAX_LEN + '" placeholder="写点想哄 TA 的话…"></textarea>' +
          '<button type="button" class="rd-coax-send" id="rd-coax-send">哄 TA</button>' +
        '</div>' +
        '<div class="rd-err" id="rd-coax-err" role="alert"></div>' +
      '</div>' +
    '</div>';
  document.body.appendChild(mask);
  _reverseOverlayEl = mask;
  _reverseOverlayCid = c.id;
  _reverseOverlayLogSig = '';

  var titleEl = mask.querySelector('#rd-title');
  var descEl = mask.querySelector('#rd-desc');
  if (titleEl) titleEl.textContent = (c.name || 'TA') + ' 把你关进了小黑屋';
  if (descEl) descEl.textContent = '门外是 ' + (c.name || 'TA') + '，门里是你。敲敲门，或者说点好听的哄哄 TA。';

  var knockBtn = mask.querySelector('#rd-knock-btn');
  var sendBtn = mask.querySelector('#rd-coax-send');
  var input = mask.querySelector('#rd-coax-input');
  function showErr(msg) {
    var err = _reverseOverlayEl ? _reverseOverlayEl.querySelector('#rd-coax-err') : null;
    if (err) err.textContent = msg || '';
  }
  function submitCoax() {
    var cid = _reverseOverlayCid;
    if (!cid || !input) return;
    var res = reverseDarkroomCoax(cid, input.value);
    if (!res || !res.ok) {
      showErr((res && res.error) || '没有哄成功，再试一次');
      return;
    }
    input.value = '';
    showErr('');
  }
  if (knockBtn) {
    knockBtn.addEventListener('click', function () {
      var cid = _reverseOverlayCid;
      if (cid) reverseDarkroomKnock(cid);
    });
  }
  if (sendBtn) sendBtn.addEventListener('click', submitCoax);
  if (input) {
    input.addEventListener('input', function () { showErr(''); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        submitCoax();
      }
    });
  }
  // 遮罩出现时把焦点从聊天输入框挪开，避免键盘输入落到被盖住的输入框里
  try {
    if (document.activeElement && document.activeElement !== document.body
        && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
  } catch (e) {}
  return mask;
}

function reverseDarkroomSyncUi() {
  var c = (typeof activeContactId !== 'undefined' && activeContactId) ? reverseDarkroomContact(activeContactId) : null;
  var chatView = document.getElementById('view-chat');
  var inChat = !!(chatView && chatView.classList.contains('active'));
  var active = !!(c && inChat && reverseDarkroomIsActive(c));
  if (!active) {
    _reverseRemoveOverlay();
    return;
  }
  var mask = _reverseOverlayEl;
  if (!mask || _reverseOverlayCid !== c.id || !mask.parentNode) {
    mask = _reverseCreateOverlay(c);
  }
  var st = c.reverseDarkroom;
  var soft = _reverseClampSoftness(st.softness);
  var clockEl = mask.querySelector('#rd-clock');
  var softNumEl = mask.querySelector('#rd-soft-num');
  var fillEl = mask.querySelector('#rd-soft-fill');
  var barEl = mask.querySelector('#rd-bar');
  if (clockEl) clockEl.textContent = _reverseFormatClock(reverseDarkroomRemaining(c));
  if (softNumEl) softNumEl.textContent = soft + ' / ' + REVERSE_DARKROOM_SOFTNESS_MAX;
  if (fillEl) fillEl.style.width = Math.round(soft * 100 / REVERSE_DARKROOM_SOFTNESS_MAX) + '%';
  if (barEl) barEl.setAttribute('aria-valuenow', String(soft));
  var entries = _reverseLog(c);
  var last = entries.length ? entries[entries.length - 1] : null;
  var sig = entries.length + '|' + (Number(st.knocks) || 0) + '|' + (Number(st.coaxCount) || 0) +
    '|' + (last ? last.at + '|' + last.who + '|' + last.text : '');
  if (_reverseOverlayLogSig !== sig) {
    _reverseOverlayLogSig = sig;
    _reverseRenderLog(c, mask.querySelector('#rd-log'));
  }
}

function initReverseDarkroom() {
  // 启动时先结算已经到点的反向小黑屋（自动放出并补弹窗）
  reverseDarkroomTick();
}

// ---------- 伙伴活动：梦角随机主动关用户 ----------
// 首次约 15~50 分钟先检查一次，之后约 2~6 小时检查一次、35% 概率触发；
// 只对单聊生效（partnerActivityTick 已跳过群聊和正在反省 / 反向小黑屋中的梦角）。
registerPartnerActivity({
  key: 'reverse-darkroom',
  firstAt: function () { return Date.now() + (15 + Math.random() * 35) * 60000; },
  nextAt: function () { return Date.now() + (120 + Math.random() * 240) * 60000; },
  chance: function () { return 35; },
  enabled: function () { return settings.reverseDarkroomEnabled !== false; },
  run: function (c) {
    if (!c || isGroupContact(c)) return;
    if (settings && settings.reverseDarkroomEnabled === false) return;
    if (typeof reverseDarkroomIsActive === 'function' && reverseDarkroomIsActive(c)) return;
    if (typeof darkroomIsActive === 'function' && darkroomIsActive(c)) return;
    reverseDarkroomConfine(c.id);
  }
});

window.reverseDarkroomContact = reverseDarkroomContact;
window.reverseDarkroomState = reverseDarkroomState;
window.reverseDarkroomIsActive = reverseDarkroomIsActive;
window.reverseDarkroomBlocks = reverseDarkroomBlocks;
window.reverseDarkroomRemaining = reverseDarkroomRemaining;
window.reverseDarkroomConfine = reverseDarkroomConfine;
window.reverseDarkroomRelease = reverseDarkroomRelease;
window.reverseDarkroomKnock = reverseDarkroomKnock;
window.reverseDarkroomCoax = reverseDarkroomCoax;
window.reverseDarkroomTick = reverseDarkroomTick;
window.reverseDarkroomSyncUi = reverseDarkroomSyncUi;
window.reverseDarkroomCloseOverlay = reverseDarkroomCloseOverlay;
window.receivePartnerReverseDarkroom = receivePartnerReverseDarkroom;
window.initReverseDarkroom = initReverseDarkroom;
