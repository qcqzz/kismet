/* ============ 字卡传讯 · 情绪玩法（默认关闭） ============ */
/* 角色偶尔闹别扭，三项玩法各自独立开关、默认全部关闭：
   - 拉黑拒收：单聊里发文字后 5% 概率拉黑 1~12 小时；期间用户消息显示红色 ! 并提示被拒收，
     TA 不回复也不主动找你；点红色 ! 或聊天页横幅可提前解除；
   - 独占守护：单聊里发文字后 12% 概率发起独占请求；接受 / 被强行独占后 1~24 小时不能私聊其他梦角
     （群聊默认不受限）；去其他梦角会被拦下，可「求 TA 解除」；拒绝时按概率强行独占 / 提条件 / 放弃；
   - 顶号弹窗：单聊里发文字后 5% 概率弹出「现在不是我」的恶作剧，同一梦角 10 分钟内不重复。
   状态直接存在 contact 字段（emotionBlock / emotionExclusive / 冷却时间戳），不新增 localStorage 键；
   聊天页横幅与设置页「一键解除情绪状态」可随时解除。 */

var EMOTION_BLOCK_CHANCE = 5;
var EMOTION_BLOCK_MIN_HOURS = 1;
var EMOTION_BLOCK_MAX_HOURS = 12;
var EMOTION_EXCLUSIVE_CHANCE = 12;
var EMOTION_EXCLUSIVE_FORCE_PCT = 25;
var EMOTION_EXCLUSIVE_COND_PCT = 35;
var EMOTION_EXCLUSIVE_RELEASE_PCT = 50;
var EMOTION_EXCLUSIVE_MIN_HOURS = 1;
var EMOTION_EXCLUSIVE_MAX_HOURS = 24;
var EMOTION_EXCLUSIVE_COOLDOWN_MS = 30 * 60000;
var EMOTION_TAKEOVER_CHANCE = 5;
var EMOTION_TAKEOVER_COOLDOWN_MS = 10 * 60000;

var EMOTION_EXCLUSIVE_WANT = [
  '突然想把你藏起来，只给我一个人看。',
  '这段时间，只陪我好不好？',
  '你是我的，现在谁都别想分走。',
  '把你借给别人？我不答应。',
  '关掉他们的聊天，看着我就好。'
];
var EMOTION_EXCLUSIVE_FORCE = [
  '我不管，我说了算。',
  '求也没用，先乖乖陪我。',
  '这次不许拒绝。',
  '生气了，你只能找我。'
];
var EMOTION_EXCLUSIVE_LISTEN = [
  '……好吧，听你的。',
  '行吧，这次放过你。',
  '算你赢，我不闹了。'
];
var EMOTION_EXCLUSIVE_AGREE = [
  '那……好吧，我放你走。',
  '真拿你没办法，解除了。',
  '行，这次信你。'
];
var EMOTION_EXCLUSIVE_DENY = [
  '不行，再陪我一会儿。',
  '我说不行就是不行。',
  '撒娇也没用，乖乖待着。'
];
var EMOTION_EXCLUSIVE_FALLBACK_COND = '今天只能陪我一个人。';
var EMOTION_TAKEOVER_LINES = [
  '我没顶号AI！现在不是我。',
  '我没成功顶号，现在这个不是我！',
  '等一下……现在跟你说话的好像不是我，我没顶上来。',
  '别信刚刚那句——我没顶号成功，现在这个不是我。'
];

var _emotionRequestCid = null;
var _emotionConditionCid = null;
var _emotionBlockedOwnerId = null;
var _emotionBlockedTargetId = null;
var _emotionTimer = null;

// ---------- 通用工具 ----------
function _emotionContact(contactId) {
  if (!contactId) return null;
  return (contacts || []).find(function (c) { return c && c.id === contactId; }) || null;
}

function _emotionFeatureOn(key) {
  return !!(settings && settings[key] === true);
}

function _emotionPick(arr) {
  if (!arr || !arr.length) return '';
  return arr[Math.floor(Math.random() * arr.length)] || arr[0];
}

function _emotionNormalizeHours(v, min, max) {
  var n = Number(v);
  if (!isFinite(n) || Math.floor(n) !== n || n < min || n > max) return 0;
  return n;
}

function _emotionRandomHours(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function _emotionSystemMsg(cid, text, ts) {
  return addMessage({
    id: newId(), contactId: cid, sender: 'system', senderId: null,
    text: text, image: null, voice: null, timestamp: ts || Date.now(),
    status: 'read', favorited: false, recalled: false, replyTo: null, type: 'system'
  });
}

function _emotionRemainText(ms) {
  var totalMin = Math.max(0, Math.ceil((Number(ms) || 0) / 60000));
  var h = Math.floor(totalMin / 60);
  var m = totalMin % 60;
  if (h > 0) return h + ' 小时' + (m > 0 ? ' ' + m + ' 分钟' : '');
  return Math.max(1, m) + ' 分钟';
}

function _emotionCloseMask(id) {
  try {
    var el = document.getElementById(id);
    if (el && el.parentNode) el.parentNode.removeChild(el);
  } catch (e) {}
}

function _emotionSyncNotify() {
  try { if (typeof notifySyncNativeAlarms === 'function') notifySyncNativeAlarms(true); } catch (e) {}
}

// ---------- 拉黑拒收 ----------
function emotionBlockState(c) {
  if (!c || isGroupContact(c) || !c.emotionBlock || typeof c.emotionBlock !== 'object') return null;
  var until = Number(c.emotionBlock.until) || 0;
  if (!(until > 0)) return null;
  return c.emotionBlock;
}

function emotionBlockActive(c) {
  if (!_emotionFeatureOn('emotionBlockEnabled')) return false;
  var s = emotionBlockState(c);
  return !!(s && s.until > Date.now());
}

// 供 / 其他模块判断：这位梦角是否正在拒收消息（群聊永远不受影响）
function emotionBlocksProactive(contactId) {
  return emotionBlockActive(_emotionContact(contactId));
}

function emotionBlocksReply(contactId) {
  return emotionBlocksProactive(contactId);
}

// addMessage 统一兜底：拉黑期间任何用户消息（文字 / 图片 / 语音）都标记为拒收
function emotionMarkRejected(contact) {
  if (!contact || isGroupContact(contact)) return false;
  return emotionBlockActive(contact);
}

function emotionStartBlock(contactId, opts) {
  var c = _emotionContact(contactId);
  if (!c || isGroupContact(c)) return false;
  if (emotionBlockActive(c)) return false;
  opts = opts || {};
  var hours = _emotionNormalizeHours(opts.hours, 1, 24);
  if (!hours) hours = _emotionRandomHours(EMOTION_BLOCK_MIN_HOURS, EMOTION_BLOCK_MAX_HOURS);
  var now = Date.now();
  var startedAt = Number(opts.startedAt) > 0 ? Number(opts.startedAt) : now;
  c.emotionBlock = {
    startedAt: startedAt,
    until: startedAt + hours * 3600000,
    hours: hours
  };
  saveData();
  _emotionSyncNotify();
  emotionSyncUi();
  return true;
}

function emotionBlockRelease(contactId, opts) {
  var c = _emotionContact(contactId);
  if (!c || isGroupContact(c) || !c.emotionBlock) return false;
  opts = opts || {};
  delete c.emotionBlock;
  if (!opts.silent) {
    _emotionSystemMsg(contactId, opts.text || (opts.auto ? 'TA 气消了，把你从黑名单里放了出来' : '拉黑已解除，消息可以正常发送了'));
  }
  saveData();
  _emotionSyncNotify();
  emotionSyncUi();
  return true;
}

function emotionRejectClick(contactId, msgId) {
  var c = _emotionContact(contactId);
  if (!c || isGroupContact(c)) return;
  if (!emotionBlockActive(c)) {
    if (typeof toast === 'function') toast('这条消息已被拒收，当前不在拉黑状态');
    return;
  }
  if (typeof confirmModal !== 'function') {
    emotionBlockRelease(c.id, { text: '你解除了拉黑，消息可以正常发送了' });
    return;
  }
  confirmModal('消息被拒收了', (c.name || 'TA') + ' 正在气头上，把你拉黑了。要现在解除拉黑吗？解除后消息可以正常发送。', function () {
    if (emotionBlockRelease(c.id, { text: '你解除了拉黑，消息可以正常发送了' })) {
      if (typeof toast === 'function') toast('已解除拉黑');
    }
  });
}

// ---------- 独占守护 ----------
function emotionExclusiveState(c) {
  if (!c || isGroupContact(c) || !c.emotionExclusive || typeof c.emotionExclusive !== 'object') return null;
  var until = Number(c.emotionExclusive.until) || 0;
  if (!(until > 0)) return null;
  return c.emotionExclusive;
}

function emotionExclusiveActive(c) {
  if (!_emotionFeatureOn('emotionExclusiveEnabled')) return false;
  var s = emotionExclusiveState(c);
  return !!(s && s.until > Date.now());
}

function emotionExclusiveOwner() {
  if (!_emotionFeatureOn('emotionExclusiveEnabled')) return null;
  var now = Date.now();
  var list = contacts || [];
  for (var i = 0; i < list.length; i++) {
    var c = list[i];
    if (!c || isGroupContact(c)) continue;
    if (c.emotionExclusive && Number(c.emotionExclusive.until) > now) return c;
  }
  return null;
}

function emotionEngageExclusive(contactId, opts) {
  var c = _emotionContact(contactId);
  if (!c || isGroupContact(c)) return false;
  if (emotionBlockActive(c)) return false;
  opts = opts || {};
  // 同一时间只保留一位梦角的独占守护
  (contacts || []).forEach(function (x) {
    if (x && x.id !== contactId && x.emotionExclusive) delete x.emotionExclusive;
  });
  var hours = _emotionNormalizeHours(opts.hours, 1, 24);
  if (!hours) hours = _emotionRandomHours(EMOTION_EXCLUSIVE_MIN_HOURS, EMOTION_EXCLUSIVE_MAX_HOURS);
  var now = Date.now();
  var startedAt = Number(opts.startedAt) > 0 ? Number(opts.startedAt) : now;
  var condition = String(opts.condition == null ? '' : opts.condition).trim().slice(0, 80);
  c.emotionExclusive = {
    startedAt: startedAt,
    until: startedAt + hours * 3600000,
    hours: hours,
    condition: condition,
    via: opts.via || 'accept'
  };
  if (!opts.silent) {
    _emotionSystemMsg(contactId,
      (condition ? '「' + condition + '」 ' : '') + (c.name || 'TA') + ' 开启了独占守护，最多 ' + hours + ' 小时', now);
  }
  saveData();
  emotionSyncUi();
  return true;
}

function emotionExclusiveRelease(contactId, opts) {
  var c = _emotionContact(contactId);
  if (!c || isGroupContact(c) || !c.emotionExclusive) return false;
  opts = opts || {};
  delete c.emotionExclusive;
  if (!opts.silent) {
    _emotionSystemMsg(contactId, opts.text || (opts.auto
      ? '独占时间到了，TA 依依不舍地放开了你'
      : '独占守护结束了，你可以自由找其他梦角了'));
  }
  saveData();
  emotionSyncUi();
  return true;
}

function _emotionPickCondition(c) {
  try {
    if (typeof poolFor === 'function') {
      var pool = poolFor(c.id) || [];
      if (pool.length) {
        var pick = String(pool[Math.floor(Math.random() * pool.length)] || '')
          .replace(/<#[\d.]+#>/g, '').replace(/\s+/g, ' ').trim();
        if (pick.length >= 4 && pick.length <= 40 && !/[<>]/.test(pick)) return pick;
      }
    }
  } catch (e) {}
  return EMOTION_EXCLUSIVE_FALLBACK_COND;
}

function _emotionRemoveRequestModal() {
  _emotionCloseMask('emotion-lock-mask');
  _emotionRequestCid = null;
}

function _emotionRemoveConditionModal() {
  _emotionCloseMask('emotion-condition-mask');
  _emotionConditionCid = null;
}

function _emotionRemoveBlockedModal() {
  _emotionCloseMask('emotion-blocked-mask');
  _emotionBlockedOwnerId = null;
  _emotionBlockedTargetId = null;
}

function _emotionKickReply(contactId) {
  if (!contactId || (typeof contactAlive === 'function' && !contactAlive(contactId))) return;
  if (emotionBlocksReply(contactId)) return;
  if (typeof triggerDelayedReply === 'function') triggerDelayedReply(true, contactId, {});
}

// 发消息后的独占请求卡片
function emotionShowExclusiveRequest(contactId) {
  var c = _emotionContact(contactId);
  if (!c || isGroupContact(c)) return false;
  if (!_emotionFeatureOn('emotionExclusiveEnabled')) return false;
  if (emotionBlockActive(c) || emotionExclusiveOwner()) return false;
  _emotionRemoveRequestModal();
  var mask = document.createElement('div');
  mask.id = 'emotion-lock-mask';
  mask.className = 'emotion-mask';
  mask.setAttribute('role', 'dialog');
  mask.setAttribute('aria-modal', 'true');
  mask.innerHTML =
    '<div class="emotion-card">' +
      '<div class="emotion-card-emoji"><i class="fas fa-lock"></i></div>' +
      '<div class="emotion-card-title">' + escapeHtml(c.name || 'TA') + '</div>' +
      '<div class="emotion-card-kicker">独占请求</div>' +
      '<div class="emotion-card-line">' + escapeHtml(_emotionPick(EMOTION_EXCLUSIVE_WANT)) + '</div>' +
      '<div class="emotion-card-btns">' +
        '<button type="button" class="emotion-btn" id="emotion-lock-no">拒绝</button>' +
        '<button type="button" class="emotion-btn emotion-btn--primary" id="emotion-lock-yes">好，只陪你</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(mask);
  _emotionRequestCid = contactId;
  mask.querySelector('#emotion-lock-yes').addEventListener('click', function () {
    _emotionRemoveRequestModal();
    if (emotionEngageExclusive(contactId, { via: 'accept' })) {
      if (typeof toast === 'function') toast((c.name || 'TA') + ' 开启了独占守护');
    }
    _emotionKickReply(contactId);
  });
  mask.querySelector('#emotion-lock-no').addEventListener('click', function () {
    _emotionRemoveRequestModal();
    emotionResolveExclusiveRefuse(contactId);
  });
  return true;
}

function emotionResolveExclusiveRefuse(contactId) {
  var c = _emotionContact(contactId);
  if (!c || isGroupContact(c) || !_emotionFeatureOn('emotionExclusiveEnabled')) return;
  var roll = Math.random() * 100;
  if (roll < EMOTION_EXCLUSIVE_FORCE_PCT) {
    var forceLine = _emotionPick(EMOTION_EXCLUSIVE_FORCE);
    if (emotionEngageExclusive(contactId, { via: 'force' })) {
      if (typeof toast === 'function') toast((c.name || 'TA') + '：' + forceLine);
    }
    _emotionKickReply(contactId);
    return;
  }
  if (roll < EMOTION_EXCLUSIVE_FORCE_PCT + EMOTION_EXCLUSIVE_COND_PCT) {
    emotionShowExclusiveCondition(contactId, _emotionPickCondition(c));
    return;
  }
  var line = _emotionPick(EMOTION_EXCLUSIVE_LISTEN);
  _emotionSystemMsg(contactId, (c.name || 'TA') + '：' + line);
  saveData();
  if (typeof toast === 'function') toast(line);
  _emotionKickReply(contactId);
}

function emotionShowExclusiveCondition(contactId, condition) {
  var c = _emotionContact(contactId);
  if (!c || isGroupContact(c)) return false;
  _emotionRemoveConditionModal();
  var cond = String(condition == null ? '' : condition).trim() || EMOTION_EXCLUSIVE_FALLBACK_COND;
  var mask = document.createElement('div');
  mask.id = 'emotion-condition-mask';
  mask.className = 'emotion-mask';
  mask.setAttribute('role', 'dialog');
  mask.setAttribute('aria-modal', 'true');
  mask.innerHTML =
    '<div class="emotion-card">' +
      '<div class="emotion-card-title">' + escapeHtml(c.name || 'TA') + ' 提了个条件</div>' +
      '<div class="emotion-card-kicker">独占条件</div>' +
      '<div class="emotion-card-line">「' + escapeHtml(cond) + '」</div>' +
      '<div class="emotion-card-sub">接受后 TA 会独占你 1~24 小时，期间不能私聊其他梦角。</div>' +
      '<div class="emotion-card-btns">' +
        '<button type="button" class="emotion-btn" id="emotion-cond-no">不答应</button>' +
        '<button type="button" class="emotion-btn emotion-btn--primary" id="emotion-cond-yes">接受条件</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(mask);
  _emotionConditionCid = contactId;
  mask.querySelector('#emotion-cond-yes').addEventListener('click', function () {
    _emotionRemoveConditionModal();
    if (emotionEngageExclusive(contactId, { via: 'condition', condition: cond })) {
      if (typeof toast === 'function') toast('你接受了 ' + (c.name || 'TA') + ' 的条件');
    }
    _emotionKickReply(contactId);
  });
  mask.querySelector('#emotion-cond-no').addEventListener('click', function () {
    _emotionRemoveConditionModal();
    _emotionSystemMsg(contactId, (c.name || 'TA') + ' 没再勉强你。');
    saveData();
    if (typeof toast === 'function') toast((c.name || 'TA') + ' 没再勉强你');
    _emotionKickReply(contactId);
  });
  return true;
}

// 求 TA 解除（50% 成功）；返回是否被答应
function emotionBegRelease(ownerId) {
  var c = _emotionContact(ownerId);
  if (!c || isGroupContact(c) || !emotionExclusiveActive(c)) return false;
  var roll = Math.random() * 100;
  if (roll < EMOTION_EXCLUSIVE_RELEASE_PCT) {
    var agree = _emotionPick(EMOTION_EXCLUSIVE_AGREE);
    emotionExclusiveRelease(ownerId, { text: (c.name || 'TA') + '：' + agree });
    if (typeof toast === 'function') toast(agree);
    return true;
  }
  var deny = _emotionPick(EMOTION_EXCLUSIVE_DENY);
  _emotionSystemMsg(ownerId, (c.name || 'TA') + '：' + deny);
  saveData();
  if (typeof toast === 'function') toast(deny);
  return false;
}

function _emotionShowBlockedModal(owner, targetId) {
  if (!owner || !owner.emotionExclusive) return;
  _emotionRemoveBlockedModal();
  var lk = owner.emotionExclusive;
  var mask = document.createElement('div');
  mask.id = 'emotion-blocked-mask';
  mask.className = 'emotion-mask';
  mask.setAttribute('role', 'dialog');
  mask.setAttribute('aria-modal', 'true');
  mask.innerHTML =
    '<div class="emotion-card">' +
      '<div class="emotion-card-emoji"><i class="fas fa-lock"></i></div>' +
      '<div class="emotion-card-title">被 ' + escapeHtml(owner.name || 'TA') + ' 独占中</div>' +
      '<div class="emotion-card-sub">还剩约 ' + escapeHtml(_emotionRemainText(lk.until - Date.now())) + '</div>' +
      (lk.condition ? '<div class="emotion-card-cond">条件：' + escapeHtml(lk.condition) + '</div>' : '') +
      '<div class="emotion-card-line">去找 TA 求个情，也许能提前放你走。</div>' +
      '<div class="emotion-card-btns">' +
        '<button type="button" class="emotion-btn" id="emotion-blocked-wait">再等等</button>' +
        '<button type="button" class="emotion-btn emotion-btn--primary" id="emotion-blocked-beg">求 TA 解除</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(mask);
  _emotionBlockedOwnerId = owner.id;
  _emotionBlockedTargetId = targetId || null;
  mask.querySelector('#emotion-blocked-wait').addEventListener('click', function () {
    _emotionRemoveBlockedModal();
  });
  mask.querySelector('#emotion-blocked-beg').addEventListener('click', function () {
    var target = _emotionBlockedTargetId;
    _emotionRemoveBlockedModal();
    if (emotionBegRelease(owner.id)) {
      if (target && _emotionContact(target)) {
        setTimeout(function () {
          if (typeof openChat === 'function') openChat(target);
        }, 120);
      }
    } else if (typeof toast === 'function') {
      toast((owner.name || 'TA') + ' 还在赌气，没有答应');
    }
  });
}

// 拦截 openChat：被独占时不能私聊其他梦角（群聊默认放行）
function emotionGuardOpenChat(targetId) {
  var target = _emotionContact(targetId);
  if (!target) return true;
  emotionTick();
  var owner = emotionExclusiveOwner();
  if (!owner || owner.id === targetId) return true;
  if (isGroupContact(target) && settings.emotionExclusiveAllowGroup !== false) return true;
  _emotionShowBlockedModal(owner, targetId);
  return false;
}

// ---------- 顶号弹窗 ----------
function emotionShowTakeover(contactId) {
  var c = _emotionContact(contactId);
  if (!c || isGroupContact(c)) return false;
  _emotionCloseMask('emotion-takeover-mask');
  var ava = '';
  try {
    if (typeof avatarHtml === 'function' && typeof contactAvatar === 'function') {
      ava = avatarHtml(contactAvatar(c));
    }
  } catch (e) {}
  var mask = document.createElement('div');
  mask.id = 'emotion-takeover-mask';
  mask.className = 'emotion-mask';
  mask.setAttribute('role', 'dialog');
  mask.setAttribute('aria-modal', 'true');
  mask.innerHTML =
    '<div class="emotion-card emotion-takeover-card">' +
      '<div class="emotion-takeover-head">' +
        (ava ? '<div class="emotion-takeover-ava">' + ava + '</div>' : '') +
        '<div><div class="emotion-card-title">' + escapeHtml(c.name || 'TA') + '</div>' +
          '<div class="emotion-card-kicker">账号异常提醒</div></div>' +
      '</div>' +
      '<div class="emotion-card-line" id="emotion-takeover-text"></div>' +
      '<div class="emotion-card-btns">' +
        '<button type="button" class="emotion-btn emotion-btn--primary" id="emotion-takeover-close">知道了</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(mask);
  var textEl = mask.querySelector('#emotion-takeover-text');
  if (textEl) textEl.textContent = _emotionPick(EMOTION_TAKEOVER_LINES);
  function close() {
    if (mask.parentNode) mask.parentNode.removeChild(mask);
  }
  mask.querySelector('#emotion-takeover-close').addEventListener('click', close);
  mask.addEventListener('click', function (e) { if (e.target === mask) close(); });
  return true;
}

// ---------- 发送文字后的情绪判定 ----------
// 返回 null 或 { rejected, requestExclusive, deferReply, takeover }
function emotionOnUserTextSend(contact, text) {
  if (!contact || isGroupContact(contact)) return null;
  if (String(text == null ? '' : text).charAt(0) === '/') return null;
  emotionTick();
  if (emotionBlockActive(contact)) return { rejected: true };
  if (typeof darkroomIsActive === 'function' && darkroomIsActive(contact)) return null;
  if (typeof reverseDarkroomIsActive === 'function' && reverseDarkroomIsActive(contact)) return null;
  if (emotionExclusiveActive(contact) || emotionExclusiveOwner()) return null;
  if (_emotionFeatureOn('emotionBlockEnabled') && Math.random() * 100 < EMOTION_BLOCK_CHANCE) {
    if (emotionStartBlock(contact.id)) return { rejected: true, deferReply: true };
  }
  if (_emotionFeatureOn('emotionExclusiveEnabled')) {
    var readyAt = Number(contact.emotionExclusiveCooldownUntil) || 0;
    if (!(readyAt > Date.now()) && Math.random() * 100 < EMOTION_EXCLUSIVE_CHANCE) {
      contact.emotionExclusiveCooldownUntil = Date.now() + EMOTION_EXCLUSIVE_COOLDOWN_MS;
      saveData();
      return { requestExclusive: true, deferReply: true };
    }
  }
  if (_emotionFeatureOn('emotionTakeoverEnabled')) {
    var last = Number(contact.emotionTakeoverLast) || 0;
    if (!(last > 0 && Date.now() - last < EMOTION_TAKEOVER_COOLDOWN_MS) &&
        Math.random() * 100 < EMOTION_TAKEOVER_CHANCE) {
      contact.emotionTakeoverLast = Date.now();
      saveData();
      return { takeover: true };
    }
  }
  return null;
}

// ---------- 到期结算 / 全部解除 / 清理 ----------
function emotionTick() {
  var changed = false;
  var blockChanged = false;
  var now = Date.now();
  (contacts || []).slice().forEach(function (c) {
    if (!c || isGroupContact(c)) return;
    if (c.emotionBlock) {
      var bu = Number(c.emotionBlock.until) || 0;
      if (!(bu > 0)) {
        delete c.emotionBlock;
        changed = true;
        blockChanged = true;
      } else if (bu <= now) {
        delete c.emotionBlock;
        changed = true;
        blockChanged = true;
        _emotionSystemMsg(c.id, 'TA 气消了，把你从黑名单里放了出来', now);
      }
    }
    if (c.emotionExclusive) {
      var eu = Number(c.emotionExclusive.until) || 0;
      if (!(eu > 0)) {
        delete c.emotionExclusive;
        changed = true;
      } else if (eu <= now) {
        delete c.emotionExclusive;
        changed = true;
        _emotionSystemMsg(c.id, '独占时间到了，TA 依依不舍地放开了你', now);
        if (typeof activeContactId !== 'undefined' && activeContactId === c.id && typeof toast === 'function') {
          toast('独占守护到时间了');
        }
      }
    }
  });
  if (changed) saveData();
  if (blockChanged) _emotionSyncNotify();
  if (!emotionExclusiveOwner()) _emotionRemoveBlockedModal();
  emotionSyncUi();
  return changed;
}

function emotionReleaseAll(opts) {
  opts = opts || {};
  var changed = false;
  (contacts || []).forEach(function (c) {
    if (!c || isGroupContact(c)) return;
    if (c.emotionBlock) {
      delete c.emotionBlock;
      changed = true;
      if (!opts.silent) _emotionSystemMsg(c.id, '拉黑状态已解除，消息可以正常发送了');
    }
    if (c.emotionExclusive) {
      delete c.emotionExclusive;
      changed = true;
      if (!opts.silent) _emotionSystemMsg(c.id, '独占守护已解除，你可以自由找其他梦角了');
    }
    if (c.emotionExclusiveCooldownUntil) { delete c.emotionExclusiveCooldownUntil; changed = true; }
    if (c.emotionTakeoverLast) { delete c.emotionTakeoverLast; changed = true; }
  });
  emotionCloseAllModals();
  if (changed) saveData();
  _emotionSyncNotify();
  emotionSyncUi();
  return changed;
}

function emotionCloseAllModals() {
  _emotionRemoveRequestModal();
  _emotionRemoveConditionModal();
  _emotionRemoveBlockedModal();
  _emotionCloseMask('emotion-takeover-mask');
}

function emotionPurgeContact(contactId) {
  if (!contactId) return;
  if (_emotionRequestCid === contactId) _emotionRemoveRequestModal();
  if (_emotionConditionCid === contactId) _emotionRemoveConditionModal();
  if (_emotionBlockedOwnerId === contactId || _emotionBlockedTargetId === contactId) _emotionRemoveBlockedModal();
}

function emotionOnSettingsChanged(key, on) {
  if (on) return;
  var changed = false;
  if (key === 'emotionBlockEnabled') {
    (contacts || []).slice().forEach(function (c) {
      if (c && !isGroupContact(c) && c.emotionBlock) { delete c.emotionBlock; changed = true; }
    });
  } else if (key === 'emotionExclusiveEnabled') {
    (contacts || []).slice().forEach(function (c) {
      if (c && !isGroupContact(c) && c.emotionExclusive) { delete c.emotionExclusive; changed = true; }
    });
    _emotionRemoveBlockedModal();
    _emotionRemoveRequestModal();
    _emotionRemoveConditionModal();
  }
  if (changed) saveData();
  if (changed) _emotionSyncNotify();
  emotionSyncUi();
}

// ---------- 聊天页字幕与横幅 ----------
function emotionSubtitleFor(c) {
  if (!c || isGroupContact(c)) return '';
  if (emotionBlockActive(c)) return '气头上，拒收消息中…';
  if (emotionExclusiveActive(c)) return '独占守护中…';
  return '';
}

function emotionSyncUi() {
  var c = (typeof activeContactId !== 'undefined' && activeContactId) ? _emotionContact(activeContactId) : null;
  var blockActive = !!(c && emotionBlockActive(c));
  var exclActive = !!(c && emotionExclusiveActive(c));
  var banner = document.getElementById('chat-emotion-banner');
  if (banner) {
    if (!c || (!blockActive && !exclActive)) {
      banner.style.display = 'none';
    } else {
      banner.style.display = '';
      var textEl = document.getElementById('emotion-banner-text');
      var btnBlock = banner.querySelector('[data-emotion-act="release-block"]');
      var btnExcl = banner.querySelector('[data-emotion-act="release-exclusive"]');
      if (blockActive) {
        if (textEl) textEl.textContent = (c.name || 'TA') + ' 正在气头上，拒收了你的消息 · 剩余 ' +
          _emotionRemainText(c.emotionBlock.until - Date.now());
        if (btnBlock) btnBlock.style.display = '';
        if (btnExcl) btnExcl.style.display = 'none';
      } else {
        var cond = c.emotionExclusive.condition ? ' · 「' + c.emotionExclusive.condition + '」' : '';
        if (textEl) textEl.textContent = (c.name || 'TA') + ' 正在独占守护你' + cond + ' · 剩余 ' +
          _emotionRemainText(c.emotionExclusive.until - Date.now());
        if (btnBlock) btnBlock.style.display = 'none';
        if (btnExcl) btnExcl.style.display = '';
      }
    }
  }
  if (c && !isGroupContact(c) && typeof DOMElements !== 'undefined' && DOMElements.chatHeadStatus) {
    var typing = (typeof _typingSavedStatus !== 'undefined' && _typingSavedStatus !== null);
    if (!typing) {
      var baseSub = (typeof darkroomSubtitleFor === 'function') ? darkroomSubtitleFor(c) : '';
      DOMElements.chatHeadStatus.textContent = emotionSubtitleFor(c) || baseSub ||
        ((typeof statusTextFor === 'function') ? statusTextFor(c.id) : '');
    }
  }
}

function initEmotion() {
  var banner = document.getElementById('chat-emotion-banner');
  if (banner && !banner.__emotionBound) {
    banner.__emotionBound = true;
    banner.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-emotion-act]') : null;
      if (!btn) return;
      var c = _emotionContact(activeContactId);
      if (!c || isGroupContact(c)) return;
      if (btn.dataset.emotionAct === 'release-block') {
        if (typeof confirmModal === 'function') {
          confirmModal('解除拉黑', '要提前解除 ' + (c.name || 'TA') + ' 的拉黑吗？解除后消息可以正常发送。', function () {
            if (emotionBlockRelease(c.id, { text: '你解除了拉黑，消息可以正常发送了' }) && typeof toast === 'function') {
              toast('已解除拉黑');
            }
          });
        } else {
          emotionBlockRelease(c.id, { text: '你解除了拉黑，消息可以正常发送了' });
        }
      } else if (btn.dataset.emotionAct === 'release-exclusive') {
        if (typeof confirmModal === 'function') {
          confirmModal('结束独占守护', '要提前结束 ' + (c.name || 'TA') + ' 的独占守护吗？结束后可以自由私聊其他梦角。', function () {
            if (emotionExclusiveRelease(c.id, { text: '你结束了独占守护，可以自由找其他梦角了' }) && typeof toast === 'function') {
              toast('已结束独占守护');
            }
          });
        } else {
          emotionExclusiveRelease(c.id, { text: '你结束了独占守护，可以自由找其他梦角了' });
        }
      }
    });
  }
  if (_emotionTimer) clearInterval(_emotionTimer);
  _emotionTimer = setInterval(function () {
    try { emotionTick(); } catch (e) {}
  }, 15000);
  emotionTick();
}

window.emotionBlockState = emotionBlockState;
window.emotionBlockActive = emotionBlockActive;
window.emotionBlocksProactive = emotionBlocksProactive;
window.emotionBlocksReply = emotionBlocksReply;
window.emotionMarkRejected = emotionMarkRejected;
window.emotionStartBlock = emotionStartBlock;
window.emotionBlockRelease = emotionBlockRelease;
window.emotionRejectClick = emotionRejectClick;
window.emotionExclusiveState = emotionExclusiveState;
window.emotionExclusiveActive = emotionExclusiveActive;
window.emotionExclusiveOwner = emotionExclusiveOwner;
window.emotionEngageExclusive = emotionEngageExclusive;
window.emotionExclusiveRelease = emotionExclusiveRelease;
window.emotionShowExclusiveRequest = emotionShowExclusiveRequest;
window.emotionResolveExclusiveRefuse = emotionResolveExclusiveRefuse;
window.emotionShowExclusiveCondition = emotionShowExclusiveCondition;
window.emotionBegRelease = emotionBegRelease;
window.emotionGuardOpenChat = emotionGuardOpenChat;
window.emotionShowTakeover = emotionShowTakeover;
window.emotionOnUserTextSend = emotionOnUserTextSend;
window.emotionTick = emotionTick;
window.emotionReleaseAll = emotionReleaseAll;
window.emotionCloseAllModals = emotionCloseAllModals;
window.emotionPurgeContact = emotionPurgeContact;
window.emotionOnSettingsChanged = emotionOnSettingsChanged;
window.emotionSubtitleFor = emotionSubtitleFor;
window.emotionSyncUi = emotionSyncUi;
window.initEmotion = initEmotion;
