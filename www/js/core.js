/* ============ 字卡传讯 · 核心引擎 ============ */
/* 规则完全对齐 chat：延迟回复队列 / 已读回执 / 已读不回 / 对方撤回3% / 拍一拍3% / 斜杠指令 */

// ---------- 工具 ----------
function escapeHtml(str) {
  if (!str) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function formatTimeHM(ts) {
  var d = new Date(ts);
  var h = d.getHours(), m = d.getMinutes(), s = d.getSeconds();
  var fmt = (typeof settings !== 'undefined' && settings.timestampFormat) || 'HH:mm';
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  if (fmt === 'off') return '';
  if (fmt === 'HH:mm:ss') return pad(h) + ':' + pad(m) + ':' + pad(s);
  if (fmt === 'h:mm A' || fmt === 'h:mm:ss A') {
    var ap = h >= 12 ? 'PM' : 'AM';
    var h12 = h % 12; if (h12 === 0) h12 = 12;
    return h12 + ':' + pad(m) + (fmt === 'h:mm:ss A' ? ':' + pad(s) : '') + ' ' + ap;
  }
  return pad(h) + ':' + pad(m);
}

function formatDayLabel(ts) {
  var d = new Date(ts), now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  var day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  var diff = (today - day) / 86400000;
  var hm = formatTimeHM(ts);
  if (diff === 0) return ('今天 ' + hm).trim();
  if (diff === 1) return ('昨天 ' + hm).trim();
  if (diff < 7) return (['周日','周一','周二','周三','周四','周五','周六'][d.getDay()] + ' ' + hm).trim();
  return (formatMsgDate(ts) + ' ' + hm).trim();
}

// 日期部分：当年显示 03/05，跨年显示 2024/03/05（月日补零）
function formatMsgDate(ts) {
  var d = new Date(ts), now = new Date();
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  return (d.getFullYear() === now.getFullYear() ? '' : d.getFullYear() + '/') +
    pad(d.getMonth() + 1) + '/' + pad(d.getDate());
}

// 消息气泡下方的时间戳：按设置决定是否带日期，后接时间格式；时间格式设为 off 时整段隐藏
function formatMsgTimestamp(ts) {
  var hm = formatTimeHM(ts);
  if (!hm) return '';
  var showDate = !(typeof settings !== 'undefined' && settings && settings.timestampShowDate === false);
  return showDate ? (formatMsgDate(ts) + ' ' + hm) : hm;
}

function contactTimeLabel(ts) {
  if (!ts) return '';
  var d = new Date(ts), now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  var day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  var diff = (today - day) / 86400000;
  if (diff === 0) return formatTimeHM(ts);
  if (diff === 1) return '昨天';
  if (diff < 7) return ['日','一','二','三','四','五','六'][d.getDay()];
  return (d.getMonth() + 1) + '/' + d.getDate();
}

function sameDay(a, b) {
  var da = new Date(a), db = new Date(b);
  return da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth() && da.getDate() === db.getDate();
}

function toast(text, ms) {
  var el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(function () { el.remove(); }, ms || 1800);
}

function randomBetween(min, max) { return min + Math.random() * (max - min); }

function getActiveContact() {
  return contacts.find(function (c) { return c.id === activeContactId; }) || contacts[0];
}

// ---------- 头像渲染 ----------
// 头像可以是 emoji，也可以是上传的图片（dataURL / http）；凡是输出 HTML 的地方都要走这里，
// 否则 dataURL 会被当成一串文字直接显示出来
function isImageSrc(v) {
  return typeof v === 'string' && /^(data:image\/|https?:|blob:)/.test(v);
}

function avatarHtml(v, fallback) {
  if (isImageSrc(v)) return '<img src="' + escapeHtml(v) + '" alt="">';
  return escapeHtml(v || fallback || '🌷');
}

// 纯文本场景（弹层条目等）没有 img 可用，图片用一个符号占位
function avatarText(v, fallback) {
  if (isImageSrc(v)) return '🖼';
  return v || fallback || '';
}

// ---------- 梦角的图库行为（头像 / 朋友圈背景） ----------
// 图库按梦角各自独立：'avatar' = 头像库，'cover' = 朋友圈背景库
function galleryFor(kind, contactId) {
  var lib = (kind === 'avatar' ? contactAvatars : contactCovers)[contactId];
  return Array.isArray(lib) ? lib : [];
}

// 把图库里的某张图应用给梦角
function applyGalleryImage(contact, kind, dataUrl) {
  if (!contact || !dataUrl) return;
  if (kind === 'avatar') {
    contact.avatar = dataUrl;
    if (typeof _resetDreamSign === 'function') _resetDreamSign();
  } else {
    momentsCovers[contact.id] = dataUrl;
  }
  saveData();
}

// 群聊自定义头像：只有用户手动上传的图片才算数，不走图库也不自动更换。
// 存在 c.avatar 上，随联系人一起备份；空 / 非图片时回落到固定默认群头像。
function groupAvatarImage(c) {
  if (!isGroupContact(c)) return '';
  return isImageSrc(c.avatar) ? c.avatar : '';
}

// 梦角头像只来自图库：图库里挑一张，图库空就是灰色占位图。
// 所有要显示梦角头像的地方都必须走这里，不要直接读 c.avatar ——
// c.avatar 只是"当前戴着库里哪张"的记号，可能为空、也可能是老存档里的 emoji。
// 群聊头像直接由用户控制：设了自定义图就用它，否则固定默认群头像，不随机变化。
function contactAvatar(c) {
  if (!c) return DREAM_AVATAR_PLACEHOLDER;
  if (isGroupContact(c)) return groupAvatarImage(c) || GROUP_AVATAR_PLACEHOLDER;
  var lib = galleryFor('avatar', c.id);
  if (!lib.length) return DREAM_AVATAR_PLACEHOLDER;
  // 当前记号还指着库里某张就用它，否则回落到第一张
  return lib.indexOf(c.avatar) >= 0 ? c.avatar : lib[0];
}

// 用户自己的头像。没设过就走和梦角一样的灰色人形占位图，
// 别再各处硬编码 🐧 / 🙂 / 空串，几种默认会长得不一样。
function myAvatar() {
  return (homeProfile && homeProfile.avatar) || DREAM_AVATAR_PLACEHOLDER;
}

// 图库增删之后把 c.avatar 对齐到库里（传 true 一并存盘）。
// 图库空了就把记号清空，渲染时自然落到占位图。
function syncAvatarToLibrary(contact, doSave) {
  if (!contact || isGroupContact(contact)) return;
  var lib = galleryFor('avatar', contact.id);
  if (!lib.length) contact.avatar = '';
  else if (lib.indexOf(contact.avatar) < 0) contact.avatar = lib[0];
  else return;                       // 已经指着库里某张，不用动
  if (doSave && typeof _resetDreamSign === 'function') _resetDreamSign();
  if (doSave) saveData();
}

// 发推荐：梦角按 20%~80% 浮动概率同意；无论同意与否，这张图都留在图库里可以再发
function sendImageRecommend(contact, kind, dataUrl) {
  if (!contact || !dataUrl) return;
  var min = Number(settings.partnerRecAcceptMin) || 20;
  var max = Number(settings.partnerRecAcceptMax) || 80;
  var chance = randomBetween(min, max);
  var accepted = Math.random() * 100 < chance;
  var what = kind === 'avatar' ? '头像' : '朋友圈背景';

  if (accepted) {
    applyGalleryImage(contact, kind, dataUrl);
    toast(contact.name + ' 接受了你的推荐 · 换上了新' + what);
  } else {
    toast(contact.name + ' 婉拒了这次推荐 · 图还在图库里');
  }
  if (typeof renderContactList === 'function') renderContactList();
  if (typeof renderAllMessages === 'function') renderAllMessages();
  if (typeof renderMoments === 'function' && momentsFilterId === contact.id) renderMoments();
}

// ---------- 每位梦角各自独立的概率活动（登记表） ----------
// 原则：任何"梦角自发"的行为都走这里。每位梦角的排期、冷却、计数完全独立，
// 新增活动只需 registerPartnerActivity 注册一条，自动按梦角隔离，无需改别处。
var _partnerActivities = [];

function registerPartnerActivity(spec) {
  // key 唯一；重复注册视为覆盖（便于开发期热调）
  _partnerActivities = _partnerActivities.filter(function (a) { return a.key !== spec.key; });
  _partnerActivities.push(spec);
}

function partnerActivityState(contactId) {
  if (!partnerActivities[contactId]) partnerActivities[contactId] = {};
  return partnerActivities[contactId];
}

// 到期判定 + 概率 + 重新排期（无论是否触发都排下一轮，与 chat 一致）
function partnerActivityTick() {
  // 原生待投递队列正在补状态：此时先不推进到期活动，
  // 等 drain 把后台已经弹过通知的活动处理完再统一结算，避免重复触发。
  if (window.__kisDrainingNative) return [];
  var now = Date.now();
  var fired = [];
  contacts.forEach(function (c) {
    if (isGroupContact(c)) return;                 // 群聊没有"梦角自发"行为
    // 小黑屋反省期间暂停该梦角的一切主动行为；放出来时再统一重排
    if (typeof darkroomBlocks === 'function' && darkroomBlocks(c.id)) return;
    // 情绪玩法：被拉黑拒收期间，TA 不会主动找你
    if (typeof emotionBlocksProactive === 'function' && emotionBlocksProactive(c.id)) return;
    var st = partnerActivityState(c.id);
    _partnerActivities.forEach(function (a) {
      if (a.enabled && !a.enabled(c)) return;
      if (!st[a.key]) {
        // 活动可提供 firstAt：首次（或新装该版本后第一次）用更近的排期，之后再按 nextAt 正常间隔
        st[a.key] = (typeof a.firstAt === 'function') ? a.firstAt() : a.nextAt();
        saveData();
        return;
      }
      if (now < st[a.key]) return;
      if (Math.random() * 100 < a.chance(c)) {
        try { a.run(c); fired.push(c.name + ':' + a.key); } catch (e) { console.warn('[activity]', a.key, e); }
      }
      st[a.key] = a.nextAt();
    });
  });
  if (fired.length) saveData();
  return fired;
}

// ---------- 梦角自主更换头像 / 朋友圈背景 ----------
// 登记为两条独立活动，各自排期；间隔在 3~30 天之间随机，到点后按 0~100% 概率真正换
function _swapIntervalMs() {
  var min = Math.max(3, Math.min(30, Number(settings.partnerAutoSwapMinDays) || 3));
  var max = Math.max(min, Math.min(30, Number(settings.partnerAutoSwapMaxDays) || 30));
  return Math.round(randomBetween(min, max) * 86400000);
}
function _swapChance() {
  return Math.max(0, Math.min(100, Number(settings.partnerAutoSwapChance) || 0));
}

registerPartnerActivity({
  key: 'autoswap-avatar',
  nextAt: function () { return Date.now() + _swapIntervalMs(); },
  chance: function () { return _swapChance(); },
  enabled: function () { return settings.partnerAutoSwapEnabled; },
  run: function (c) {
    var lib = galleryFor('avatar', c.id);
    if (lib.length < 2) return;                     // 少于 2 张没有"换"的意义
    applyGalleryImage(c, 'avatar', randomOf(lib));  // 完全随机，可能选回当前这张
  }
});

registerPartnerActivity({
  key: 'autoswap-cover',
  nextAt: function () { return Date.now() + _swapIntervalMs(); },
  chance: function () { return _swapChance(); },
  enabled: function () { return settings.partnerAutoSwapEnabled; },
  run: function (c) {
    var lib = galleryFor('cover', c.id);
    if (lib.length < 2) return;
    applyGalleryImage(c, 'cover', randomOf(lib));
  }
});

window.partnerActivityTick = partnerActivityTick;

function activeMessages() {
  return messagesByContact[activeContactId] || [];
}

function _myName() { return (settings && settings.myName) ? settings.myName : '我'; }
function _partnerName() {
  var c = getActiveContact();
  return (c && c.name) ? c.name : '对方';
}

// 通用模态（对齐 chat showModal / hideModal）
function showModal(el, focusEl) {
  if (!el) return;
  el.classList.add('open');
  if (focusEl) setTimeout(function () { try { focusEl.focus(); } catch (e) {} }, 60);
}
window.showModal = showModal;
function hideModal(el) {
  if (!el) return;
  el.classList.remove('open');
}
window.hideModal = hideModal;

// ---------- 群聊 / 梦角 ----------
function isGroupContact(c) { return !!(c && c.type === 'group'); }

function memberById(id) {
  return contacts.find(function (c) { return c.id === id; }) || null;
}

// 群聊中仍然存在的成员 id 列表（成员被删除梦角后自动剔除）
function getGroupMemberIds(group) {
  if (!isGroupContact(group)) return [];
  return (group.members || []).filter(function (id) { return !!memberById(id); });
}

// 群聊标题栏副标题：仿微信直接列出成员昵称（“小语、阿墨”），不显示人数
function groupMemberNamesText(group) {
  return getGroupMemberIds(group).map(function (id) {
    var m = memberById(id);
    return m ? String(m.name || '').trim() : '';
  }).filter(Boolean).join('、');
}

// ---------- 群聊禁言（单个成员 / 全员；支持定时与手动解除） ----------
// 数据结构：
//   group.mutedMembers = { contactId: untilTs }（0 = 直到手动解除，旧存档兼容）
//   group.adminMuted   = { contactId: true }（管理员施加的禁言，不能手动解除）
//   group.muteAllUntil = untilTs（字段不存在 = 未开启；0 = 直到手动解除，旧存档兼容）
//   group.userMuteUntil = untilTs（管理员禁言用户，只对所在群生效，不能手动解除）
//   group.userMutedBy  = adminContactId
//   group.adminIds     = [contactId]（群内管理员，可概率禁言其他成员或用户）
// 到期后自动恢复；到期与解除都会插入系统提示并随存档/备份持久化。
var GROUP_MUTE_DURATIONS = [
  { minutes: 10, label: '10 分钟' },
  { minutes: 20, label: '20 分钟' },
  { minutes: 30, label: '30 分钟' },
  { minutes: 60, label: '1 小时' },
  { minutes: 120, label: '2 小时' },
  { minutes: 180, label: '3 小时' },
  { minutes: 240, label: '4 小时' },
  { minutes: 300, label: '5 小时' },
  { minutes: 360, label: '6 小时' }
];
// 管理员在群里回复互动时，每次获得一次出手机会，本次概率在 3%~10% 之间随机
var GROUP_ADMIN_MUTE_CHANCE_MIN = 3;
var GROUP_ADMIN_MUTE_CHANCE_MAX = 10;

function _groupMutedMap(group) {
  if (!group) return {};
  if (!group.mutedMembers || typeof group.mutedMembers !== 'object' || Array.isArray(group.mutedMembers)) {
    group.mutedMembers = {};
  }
  return group.mutedMembers;
}

function _groupAdminMutedMap(group) {
  if (!group) return {};
  if (!group.adminMuted || typeof group.adminMuted !== 'object' || Array.isArray(group.adminMuted)) {
    group.adminMuted = {};
  }
  return group.adminMuted;
}

function isGroupMemberMutedByAdmin(group, id) {
  if (!isGroupContact(group) || !id) return false;
  var m = group.adminMuted;
  return !!(m && typeof m === 'object' && !Array.isArray(m) && m[id]);
}

// 群内管理员身份：只认仍在群里的成员
function groupAdminIds(group) {
  if (!isGroupContact(group) || !Array.isArray(group.adminIds)) return [];
  var memberIds = getGroupMemberIds(group);
  var out = [];
  group.adminIds.forEach(function (id) {
    if (id && memberIds.indexOf(id) !== -1 && out.indexOf(id) === -1) out.push(id);
  });
  return out;
}

function isGroupAdmin(group, id) {
  return !!id && groupAdminIds(group).indexOf(id) !== -1;
}

function _muteUntilOf(v) {
  if (v === null || v === undefined || v === '') return null;
  var n = Number(v);
  if (!isFinite(n) || n < 0) return null;
  return n;
}

function getMemberMuteUntil(group, id) {
  if (!isGroupContact(group) || !id) return null;
  var map = _groupMutedMap(group);
  if (!Object.prototype.hasOwnProperty.call(map, id)) return null;
  return _muteUntilOf(map[id]);
}

function getGroupAllMuteUntil(group) {
  if (!isGroupContact(group)) return null;
  if (!Object.prototype.hasOwnProperty.call(group, 'muteAllUntil')) return null;
  return _muteUntilOf(group.muteAllUntil);
}

function getGroupUserMuteUntil(group) {
  if (!isGroupContact(group) || !Object.prototype.hasOwnProperty.call(group, 'userMuteUntil')) return null;
  return _muteUntilOf(group.userMuteUntil);
}

function isGroupUserMuted(group, now) {
  return _isMuteActive(getGroupUserMuteUntil(group), now);
}

function _isMuteActive(until, now) {
  if (until === null) return false;
  now = (typeof now === 'number') ? now : Date.now();
  return until === 0 || until > now;
}

function isGroupAllMuted(group, now) {
  return _isMuteActive(getGroupAllMuteUntil(group), now);
}

function isGroupMemberMuted(group, id, now) {
  if (!isGroupContact(group)) return false;
  now = (typeof now === 'number') ? now : Date.now();
  if (isGroupAllMuted(group, now)) return true;
  if (!id) return false;
  return _isMuteActive(getMemberMuteUntil(group, id), now);
}

// 用户在群聊里被管理员禁言时的统一拦截：提示解禁时间并返回 true。
// 只影响该群聊的发言/互动，其他会话不受影响。
function blockGroupUserAction(group) {
  if (!isGroupContact(group)) return false;
  _pruneGroupMutes(group, true);
  if (!isGroupUserMuted(group)) return false;
  toast('你正在禁言中，' + _muteUntilText(getGroupUserMuteUntil(group)) + ' 才能发言');
  return true;
}

function _muteClock(ts) {
  var d = new Date(ts);
  var p = function (n) { return n < 10 ? '0' + n : '' + n; };
  return p(d.getHours()) + ':' + p(d.getMinutes());
}

// 展示用：定时显示到点时间，0 表示直到手动解除
function _muteUntilText(until) {
  if (!until) return '直到手动解除';
  return '至 ' + _muteClock(until);
}

// 清理已到期的禁言；withSystemMsg=true 时按到期项插入系统提示
function _pruneGroupMutes(group, withSystemMsg) {
  if (!isGroupContact(group)) return false;
  var now = Date.now();
  var changed = false;
  var map = _groupMutedMap(group);
  var adminMap = (group.adminMuted && typeof group.adminMuted === 'object' && !Array.isArray(group.adminMuted))
    ? group.adminMuted : null;
  Object.keys(map).forEach(function (id) {
    var until = _muteUntilOf(map[id]);
    if (until === null) {
      delete map[id];
      if (adminMap && Object.prototype.hasOwnProperty.call(adminMap, id)) delete adminMap[id];
      changed = true;
      return;
    }
    if (until > 0 && until <= now) {
      delete map[id];
      if (adminMap && Object.prototype.hasOwnProperty.call(adminMap, id)) delete adminMap[id];
      changed = true;
      if (withSystemMsg && typeof addGroupSystemMessage === 'function') {
        var m = memberById(id);
        if (m) addGroupSystemMessage(group, (m.name || '成员') + ' 的禁言已解除');
      }
    }
  });
  if (adminMap) {
    var orphan = false;
    Object.keys(adminMap).forEach(function (id) {
      if (!Object.prototype.hasOwnProperty.call(map, id)) {
        delete adminMap[id];
        orphan = true;
      }
    });
    if (orphan) {
      changed = true;
      if (!Object.keys(adminMap).length) delete group.adminMuted;
    }
  }
  var allUntil = getGroupAllMuteUntil(group);
  if (allUntil !== null && allUntil > 0 && allUntil <= now) {
    delete group.muteAllUntil;
    changed = true;
    if (withSystemMsg && typeof addGroupSystemMessage === 'function') {
      addGroupSystemMessage(group, '全员禁言已解除');
    }
  }
  // 用户被管理员禁言到期：自动恢复该群发言并提示
  if (Object.prototype.hasOwnProperty.call(group, 'userMuteUntil')) {
    var userUntil = _muteUntilOf(group.userMuteUntil);
    var userExpired = userUntil !== null && userUntil > 0 && userUntil <= now;
    if (userUntil === null || userExpired) {
      delete group.userMuteUntil;
      if (Object.prototype.hasOwnProperty.call(group, 'userMutedBy')) delete group.userMutedBy;
      changed = true;
      if (userExpired) {
        if (withSystemMsg && typeof addGroupSystemMessage === 'function') {
          addGroupSystemMessage(group, '你的禁言已解除');
        }
        if (activeContactId === group.id && typeof toast === 'function') {
          toast('你的禁言已解除，可以发言了');
        }
      }
    }
  }
  if (changed && typeof saveData === 'function') saveData();
  return changed;
}

function _nextGroupMuteExpiry(group) {
  if (!isGroupContact(group)) return 0;
  var now = Date.now();
  var next = 0;
  var map = _groupMutedMap(group);
  Object.keys(map).forEach(function (id) {
    var until = _muteUntilOf(map[id]);
    if (until !== null && until > now && (next === 0 || until < next)) next = until;
  });
  var allUntil = getGroupAllMuteUntil(group);
  if (allUntil !== null && allUntil > now && (next === 0 || allUntil < next)) next = allUntil;
  var userUntil = getGroupUserMuteUntil(group);
  if (userUntil !== null && userUntil > now && (next === 0 || userUntil < next)) next = userUntil;
  return next;
}

function _groupMuteBannerText(group) {
  if (!isGroupContact(group)) return '';
  var now = Date.now();
  var parts = [];
  var userUntil = getGroupUserMuteUntil(group);
  if (_isMuteActive(userUntil, now)) {
    parts.push('你被禁言中 · ' + _muteUntilText(userUntil));
  }
  var allUntil = getGroupAllMuteUntil(group);
  if (_isMuteActive(allUntil, now)) {
    parts.push('全员禁言中 · ' + _muteUntilText(allUntil));
  } else {
    var names = [];
    getGroupMemberIds(group).forEach(function (id) {
      var until = getMemberMuteUntil(group, id);
      if (!_isMuteActive(until, now)) return;
      var m = memberById(id);
      names.push((m && m.name ? m.name : '成员') + '（' + _muteUntilText(until) + '）');
    });
    if (names.length) {
      var shown = names.length > 2 ? (names.slice(0, 2).join('、') + ' 等 ' + names.length + ' 人') : names.join('、');
      parts.push('禁言中：' + shown);
    }
  }
  if (!parts.length) return '';
  return parts.join(' · ') + ' · 点击管理';
}

// 聊天页顶部的禁言提示条 + 到期自动恢复定时器（只跟踪当前打开的群聊）
var _groupMuteTimer = null;
function syncGroupMuteUi(group) {
  if (_groupMuteTimer) { clearTimeout(_groupMuteTimer); _groupMuteTimer = null; }
  var banner = document.getElementById('chat-mute-banner');
  var valid = isGroupContact(group) && contacts.some(function (c) { return c.id === group.id; });
  if (!valid) {
    if (banner) { banner.style.display = 'none'; banner.textContent = ''; }
    return;
  }
  if (banner) {
    if (activeContactId === group.id) {
      var txt = _groupMuteBannerText(group);
      if (txt) { banner.textContent = txt; banner.style.display = ''; }
      else { banner.style.display = 'none'; banner.textContent = ''; }
    } else {
      banner.style.display = 'none';
      banner.textContent = '';
    }
  }
  var next = _nextGroupMuteExpiry(group);
  if (!next) return;
  _groupMuteTimer = setTimeout(function () {
    _groupMuteTimer = null;
    var g = contacts.find(function (c) { return c.id === group.id; });
    if (!g || !isGroupContact(g)) return;
    _pruneGroupMutes(g, true);
    if (typeof _refreshGroupUi === 'function') _refreshGroupUi(g);
    else syncGroupMuteUi(g);
    var ciView = document.getElementById('view-contactinfo');
    if (activeContactId === g.id && typeof _ciSub !== 'undefined' && _ciSub === 'members'
        && ciView && ciView.classList.contains('active') && typeof renderContactInfo === 'function') {
      renderContactInfo('members');
    }
  }, Math.max(200, Math.min(next - Date.now() + 60, 2147483000)));
}

// ---------- 群聊 @ 与成员互相引用 ----------
// 引用预览文本：文字优先，其次语音 / 图片 / 表情，和输入栏引用保持一致
function quoteTextOf(msg) {
  if (!msg) return '';
  if (msg.recalled) return '（已撤回）';
  if (msg.text) return msg.text;
  if (msg.voice) return '[语音]';
  if (msg.image) return msg.isSticker ? '[表情]' : '[图片]';
  return '[消息]';
}

// 引用某条消息时记录发送者名字：群聊里要能看清引用的是哪位成员
function quoteSenderNameOf(msg) {
  if (!msg) return '';
  if (msg.sender === 'user') return '我';
  var m = msg.senderId ? memberById(msg.senderId) : null;
  if (m && m.name) return m.name;
  var c = getActiveContact();
  if (isGroupContact(c)) return '梦角';
  return (c && c.name) || '对方';
}

// 用户引用某条消息时存进 msg.replyTo 的引用对象
function buildUserQuote(msg) {
  if (!msg) return null;
  return {
    text: quoteTextOf(msg),
    sender: msg.sender === 'user' ? 'user' : 'partner',
    senderId: msg.senderId || null,
    senderName: quoteSenderNameOf(msg)
  };
}

// 用户引用群成员消息时，让被引用的那位成员优先回复
function replyTargetsFor(cid, quote) {
  var out = [];
  if (!quote || quote.sender !== 'partner' || !quote.senderId) return out;
  var g = contacts.find(function (c) { return c.id === cid; }) || null;
  if (!isGroupContact(g)) return out;
  if (getGroupMemberIds(g).indexOf(quote.senderId) !== -1) out.push(quote.senderId);
  return out;
}

// 选图 / 录音是异步的：开始时就快照一份引用对象，避免中途切会话后丢发送者信息
function snapshotReplyTarget(q) {
  if (!q) return null;
  var isRawMsg = !!(q.timestamp || q.voice || q.image || q.type || q.contactId);
  if (isRawMsg) return buildUserQuote(q);
  return {
    text: q.text || (q.voice ? '[语音]' : (q.image ? '[图片]' : '[消息]')),
    sender: q.sender,
    senderId: q.senderId || null,
    senderName: q.senderName || ''
  };
}

// 输入栏引用预览里显示的名字
function replyPreviewName(msg) {
  if (!msg) return '';
  if (msg.sender === 'user') return '我';
  var m = msg.senderId ? memberById(msg.senderId) : null;
  if (m && m.name) return m.name;
  var c = getActiveContact();
  return (c && c.name) || '对方';
}

// 从群聊文本里解析出被 @ 的成员 id（按出现顺序，去重）
function extractMentionIds(text, group) {
  var out = [];
  if (!text || !isGroupContact(group)) return out;
  var names = [];
  getGroupMemberIds(group).forEach(function (id) {
    var m = memberById(id);
    var nm = m ? String(m.name || '').trim() : '';
    if (nm) names.push({ id: id, name: nm });
  });
  names.sort(function (a, b) { return b.name.length - a.name.length; });
  var i = 0;
  while (i < text.length) {
    var ch = text.charAt(i);
    if (ch === '@' || ch === '＠') {
      var hit = null;
      for (var k = 0; k < names.length; k++) {
        if (text.substr(i + 1, names[k].name.length) === names[k].name) { hit = names[k]; break; }
      }
      if (hit) {
        if (out.indexOf(hit.id) === -1) out.push(hit.id);
        i += 1 + hit.name.length;
        continue;
      }
    }
    i++;
  }
  return out;
}

// 渲染 @成员：命中当前群成员（或消息里记录的 mentions）就高亮
function formatMentionHtml(text, contact, msg) {
  text = text || '';
  if (!isGroupContact(contact)) return escapeHtml(text);
  var names = [];
  var seen = {};
  function addName(nm) {
    nm = String(nm || '').trim();
    if (!nm || seen[nm]) return;
    seen[nm] = 1;
    names.push(nm);
  }
  if (msg && Array.isArray(msg.mentions)) {
    msg.mentions.forEach(function (id) {
      var m = memberById(id);
      if (m) addName(m.name);
    });
  }
  getGroupMemberIds(contact).forEach(function (id) {
    var m = memberById(id);
    if (m) addName(m.name);
  });
  if (!names.length) return escapeHtml(text);
  names.sort(function (a, b) { return b.length - a.length; });
  var html = '';
  var i = 0;
  while (i < text.length) {
    var ch = text.charAt(i);
    if (ch === '@' || ch === '＠') {
      var hit = '';
      for (var k = 0; k < names.length; k++) {
        if (text.substr(i + 1, names[k].length) === names[k]) { hit = names[k]; break; }
      }
      if (hit) {
        html += '<span class="mention-tag">' + escapeHtml(ch + hit) + '</span>';
        i += 1 + hit.length;
        continue;
      }
    }
    var c = text.charAt(i);
    if (c === '&') html += '&amp;';
    else if (c === '<') html += '&lt;';
    else if (c === '>') html += '&gt;';
    else if (c === '"') html += '&quot;';
    else if (c === "'") html += '&#39;';
    else html += c;
    i++;
  }
  return html;
}

// 气泡顶部的引用框：带引用对象的名字，老消息没有名字时按旧样式只显示内容
function quoteBoxHtml(msg, contact) {
  var q = msg && msg.replyTo;
  if (!q) return '';
  var name = q.senderName || '';
  if (!name) {
    if (q.sender === 'user') name = '我';
    else if (q.sender === 'partner' && !isGroupContact(contact)) name = (contact && contact.name) || '';
  }
  return '<div class="quote-box">' +
    (name ? '<span class="quote-name">' + escapeHtml(name) + '：</span>' : '') +
    escapeHtml(q.text || '') + '</div>';
}

function makePartnerQuote(target) {
  if (!target) return null;
  var name = '';
  if (target.sender === 'user') name = '你';
  else {
    var m = target.senderId ? memberById(target.senderId) : null;
    name = (m && m.name) || '梦角';
  }
  return {
    text: quoteTextOf(target),
    sender: target.sender === 'user' ? 'user' : 'partner',
    senderId: target.senderId || null,
    senderName: name
  };
}

// 单聊 / 群聊里给梦角挑一条可引用的最近消息（别人的文字 / 语音 / 图片消息）。
// 群聊：被 @ 或被引用时，第一条回复优先引用触发它的那条消息。
// 单聊：用户发言后的第一条回复 30% 引用最近一条用户文字消息；用户引用梦角消息时必引用用户这条。
function pickPartnerQuote(chatId, senderId, opts) {
  opts = opts || {};
  if (settings.quoteReplyEnabled === false) return null;
  var contact = contacts.find(function (c) { return c.id === chatId; });
  if (!contact) return null;
  if (!isGroupContact(contact)) {
    // 陪伴页点空白处触发的静默回复不引用用户消息
    if (window._companionSilentTrigger) return null;
    var um = opts.userMsg;
    var userMsg = (um && um.sender === 'user') ? um : null;
    var userText = userMsg ? String(userMsg.text || '').trim() : '';
    if (opts.preferUserMsg && userMsg && (userMsg.replyTo || userText)) return makePartnerQuote(userMsg);
    var chanceSingle = typeof opts.chance === 'number' ? opts.chance : 0.3;
    if (Math.random() >= chanceSingle) return null;
    var listSingle = messagesByContact[chatId] || [];
    var recentUser = [];
    for (var si = listSingle.length - 1; si >= 0 && recentUser.length < 10; si--) {
      var sm = listSingle[si];
      if (!sm || sm.sender !== 'user' || sm.recalled) continue;
      if (sm.type && sm.type !== 'normal') continue;
      if (!sm.text) continue;
      recentUser.push(sm);
    }
    if (!recentUser.length) return null;
    return makePartnerQuote(recentUser[Math.floor(Math.random() * recentUser.length)]);
  }
  var list = messagesByContact[chatId] || [];
  var memberIds = getGroupMemberIds(contact);
  function eligible(m) {
    if (!m || m.type === 'system' || m.type === 'call' || m.recalled) return false;
    if (m.type && m.type !== 'normal') return false;
    if (!m.text && !m.voice && !m.image) return false;
    if (senderId && m.sender === 'partner' && m.senderId === senderId) return false;
    if (m.sender === 'partner' && m.senderId && memberIds.indexOf(m.senderId) === -1) return false;
    // 被禁言成员的历史消息不再被其他成员拿来引用，避免间接让 TA 冒泡
    if (m.sender === 'partner' && m.senderId && isGroupMemberMuted(contact, m.senderId)) return false;
    return true;
  }
  if (opts.preferUserMsg && opts.userMsg && eligible(opts.userMsg)) {
    var inList = list.some(function (m) {
      return m === opts.userMsg || (m && opts.userMsg && m.id === opts.userMsg.id);
    });
    if (inList) return makePartnerQuote(opts.userMsg);
  }
  var chance = typeof opts.chance === 'number' ? opts.chance : 0.55;
  if (Math.random() >= chance) return null;
  var cands = [];
  for (var i = list.length - 1; i >= 0 && i >= list.length - 12; i--) {
    if (eligible(list[i])) cands.push(list[i]);
  }
  if (!cands.length) return null;
  return makePartnerQuote(cands[Math.floor(Math.random() * cands.length)]);
}

// 双层字卡池：基础库（全员，含启用时的内置字卡库）+ 该梦角专属库，过滤掉被屏蔽的条目
function poolFor(contactId) {
  var base = (typeof effectiveBaseReplies === 'function') ? effectiveBaseReplies() : replyPool;
  var pool = base.concat(contactReplyPools[contactId] || []);
  var blocked = (Array.isArray(disabledReplies) ? disabledReplies : [])
    .concat((disabledPoolReplies && Array.isArray(disabledPoolReplies[contactId])) ? disabledPoolReplies[contactId] : []);
  if (!blocked.length) return pool;
  return pool.filter(function (t) { return blocked.indexOf(t) === -1; });
}

// 表情包池：基础（全员通用）+ 该梦角专属，与主字卡同样两级合并
function stickersFor(contactId) {
  return stickerLibrary.concat((contactStickers && contactStickers[contactId]) || []);
}

// 语音条池：只做专属，基础库没有语音条
function voiceFor(contactId) {
  return (voiceLibrary && Array.isArray(voiceLibrary[contactId])) ? voiceLibrary[contactId] : [];
}

// 拍一拍池：side = 'partner'（TA的拍一拍，梦角拍用户）| 'mine'（我的拍一拍，用户拍梦角）
// 同样两级合并；专属那份只对对应梦角生效。
function pokesFor(contactId, side) {
  var base = side === 'mine' ? myPokes : partnerPokes;
  var own = ((contactPokes && contactPokes[contactId]) || {})[side] || [];
  return (base || []).concat(own);
}

// 首页展示的梦角（设置里"首页梦角展示"，未选则第一个）
function getHomeContact() {
  if (settings.homeContactId) {
    var picked = memberById(settings.homeContactId);
    if (picked && !isGroupContact(picked)) return picked;
  }
  var singles = contacts.filter(function (c) { return !isGroupContact(c); });
  return singles[0] || contacts[0] || null;
}

// ---------- 消息 ----------
function newId() { return Date.now() * 100 + Math.floor(Math.random() * 100); }

// 延迟投递的回复可能在排队期间被删掉梦角 / 解散群，投递前确认会话还在
function contactAlive(contactId) {
  return !!contacts.some(function (c) { return c.id === contactId; });
}

function addMessage(msg, opts) {
  opts = opts || {};
  var cid = msg.contactId || activeContactId;
  if (!messagesByContact[cid]) messagesByContact[cid] = [];
  messagesByContact[cid].push(msg);

  // 更新会话列表元数据
  var contact = contacts.find(function (c) { return c.id === cid; });
  if (contact) {
    // 情绪玩法：拉黑拒收期间，用户发出的消息（文字 / 图片 / 语音）统一打上拒收标记
    if (msg.sender === 'user' && typeof emotionMarkRejected === 'function' && emotionMarkRejected(contact)) {
      msg.rejected = true;
    }
    // 补投递的离线 / 后台消息时间可能早于现有最后一条，lastTime 只前进不后退，
    // 否则会话列表会因此把最近聊过的梦角排到后面。
    var msgTs = Number(msg.timestamp) || Date.now();
    if (!(Number(contact.lastTime) >= msgTs)) contact.lastTime = msgTs;
    if (msg.sender === 'partner' && cid !== activeContactId && !opts.silent) {
      contact.unread = (contact.unread || 0) + 1;
      if (typeof renderContactList === 'function') renderContactList();
      if (typeof updateNavBadge === 'function') updateNavBadge();
    }
  }

  // 情绪字卡：梦角普通文字消息（回复 / 主动 / 离线补投）在气泡下方挂情绪 / 心意 / 交流意图小字卡
  if (typeof moodAttach === 'function') {
    try { moodAttach(msg, cid); } catch (e) {}
  }

  saveData();

  // 统一通知收口：梦角发来的消息在这里决定"弹横幅还是系统通知"（见 features/notify.js）
  if (!opts.silent && !opts.fromOffline && typeof notifyChatMessage === 'function') {
    notifyChatMessage(msg);
  }

  // 仅当消息属于当前聊天时渲染
  if (cid === activeContactId && typeof renderNewMessage === 'function') {
    renderNewMessage(msg);
    scrollToBottomIfNear();
  }

  // 陪伴页同步：梦角 / 用户在陪伴中发的普通消息也显示在陪伴气泡里
  if (msg.type === 'normal') {
    try {
      if (msg.sender === 'user' && typeof window._onUserMessage === 'function') window._onUserMessage(msg);
      if (msg.sender !== 'user' && typeof window._onPartnerMessage === 'function') window._onPartnerMessage(msg);
    } catch (e) { console.warn('[companion hook]', e); }
  }

  return msg;
}

// ---------- 渲染（微信式） ----------
// 旧版本的表情包消息没有 isSticker 标记（在数据里和普通照片一样只有 image），
// 渲染时拿表情库反查一次，历史消息也能按表情包样式显示。
// 结果缓存起来，避免每条消息都重新遍历上百张图片的 dataURL。
var _stickerSrcSet = null;
function resetStickerSrcCache() { _stickerSrcSet = null; }
function _stickerSrcMap() {
  if (_stickerSrcSet) return _stickerSrcSet;
  _stickerSrcSet = Object.create(null);
  function add(list) {
    (list || []).forEach(function (s) {
      if (!s) return;
      var src = s.src || s.url || s.dataUrl;
      if (src) _stickerSrcSet[src] = 1;
    });
  }
  if (typeof myStickerLibrary !== 'undefined') add(myStickerLibrary);
  if (typeof stickerLibrary !== 'undefined') add(stickerLibrary);
  if (typeof contactStickers !== 'undefined' && contactStickers) {
    Object.keys(contactStickers).forEach(function (k) { add(contactStickers[k]); });
  }
  return _stickerSrcSet;
}
function isStickerMsg(msg) {
  if (!msg || !msg.image) return false;
  if (msg.isSticker) return true;
  // 纯图片才可能是表情包；带文字的是"图 + 说明"，保持普通图片气泡
  if (msg.text) return false;
  return !!_stickerSrcMap()[msg.image];
}

function _envelopeSVG() {
  return '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7.5l9 6 9-6"/></svg>';
}

// 红包消息卡片
function _redpacketCardHTML(msg) {
  var greeting = (msg && msg.text) ? String(msg.text) : '恭喜发财，大吉大利';
  var amount = '¥' + Number((msg && msg.amount) || 0).toFixed(2);
  var time = formatTimeHM(msg && msg.timestamp);
  var opened = !!(msg && msg.opened);
  var status = opened
    ? '<span class="redpacket-card-check"><i class="fas fa-check"></i></span>已领取'
    : '<span class="redpacket-card-check empty"><i class="fas fa-clock"></i></span>待领取';
  return '<div class="redpacket-card" data-id="' + msg.id + '">'
    + '<div class="redpacket-card-main">'
    +   '<span class="redpacket-card-env">' + _envelopeSVG() + '</span>'
    +   '<span class="redpacket-card-title">红包</span>'
    +   '<div class="redpacket-card-amount">' + escapeHtml(amount) + '</div>'
    +   '<div class="redpacket-card-greeting">' + escapeHtml(greeting) + '</div>'
    + '</div>'
    + '<div class="redpacket-card-foot">'
    +   '<span class="redpacket-card-status">' + status + '</span>'
    +   '<span class="redpacket-card-time">' + escapeHtml(time) + '</span>'
    + '</div>'
    + '</div>';
}

// 问问你问题/回答卡片
function _questionCardHTML(msg) {
  var q = escapeHtml(msg.question || msg.text || '');
  var opts = Array.isArray(msg.options) ? msg.options : [];
  var answered = Array.isArray(msg.answer) && msg.answer.length > 0;
  var modeTag = (msg.choiceMode === 'multiple')
    ? '<span class="question-mode-tag">多选</span>'
    : '<span class="question-mode-tag">单选</span>';
  var icon = answered ? '<i class="fas fa-envelope-open-text"></i>' : '<i class="fas fa-seedling"></i>';
  var marks = ['A','B','C','D','E','F','G','H','I','J'];
  var isIdxAnswer = answered && msg.answer.every(function (a) {
    var n = (typeof a === 'number') ? a : (typeof a === 'string' && a.trim() !== '' ? Number(a) : NaN);
    return Number.isInteger(n) && n >= 0 && n < opts.length;
  });
  var optsHtml = '';
  for (var i = 0; i < opts.length; i++) {
    var label = marks[i] || (i + 1);
    var v = escapeHtml(opts[i]);
    var cls = 'question-option';
    var check = '';
    if (answered) {
      var chosen = isIdxAnswer ? (msg.answer.indexOf(i) > -1) : (msg.answer.indexOf(opts[i]) > -1);
      if (chosen) { cls += ' chosen'; check = '<span class="question-opt-check"><i class="fas fa-check"></i></span>'; }
    }
    optsHtml += '<div class="' + cls + '"><span class="question-opt-tag">' + label + '</span><span class="question-opt-text">' + v + '</span>' + check + '</div>';
  }
  var answerLine = '';
  if (answered) {
    var shown = isIdxAnswer
      ? msg.answer.map(function (idx) { return opts[idx] != null ? String(opts[idx]) : ''; }).join('、')
      : msg.answer.map(function (a) { return String(a); }).join('、');
    // 群聊作答卡标明是哪位成员选的；单聊沿用「TA 的选择」
    var answerWho = 'TA';
    if (msg.sender !== 'user' && msg.senderId && typeof memberById === 'function') {
      var answerMember = memberById(msg.senderId);
      if (answerMember && answerMember.name) answerWho = answerMember.name;
    }
    var whoLabel = (answerWho === 'TA') ? 'TA 的选择' : (escapeHtml(answerWho) + '的选择');
    answerLine = '<div class="question-answer-line"><span class="question-answer-label">' + whoLabel + '</span><span class="question-answer-val">' + escapeHtml(shown) + '</span></div>';
  }
  return '<div class="question-card' + (answered ? ' question-card-answer' : '') + '" data-id="' + msg.id + '">'
    + '<div class="question-card-q"><span class="question-card-icon">' + icon + '</span><span class="question-card-text">' + q + '</span>' + modeTag + '</div>'
    + '<div class="question-card-sep"></div>'
    + '<div class="question-card-options">' + optsHtml + '</div>'
    + answerLine
    + '</div>';
}

function buildMsgRow(msg) {
  var row = document.createElement('div');
  if (msg && msg.id != null) row.dataset.id = msg.id;
  var contact = getActiveContact();

  if (msg.type === 'call') {
    var callRow = document.createElement('div');
    callRow.className = 'msg-row system call-row';
    if (msg.id != null) callRow.dataset.id = msg.id;
    callRow.innerHTML = '<div class="call-chip">' +
      '<i class="fas ' + escapeHtml(msg.icon || 'fa-video') + '"></i>' +
      '<span>' + escapeHtml(msg.text || '') + '</span>' +
      (msg.detail ? '<em>' + escapeHtml(msg.detail) + '</em>' : '') +
      '</div>';
    return callRow;
  }

  if (msg.type === 'system') {
    row.className = 'msg-row system';
    row.innerHTML = '<div class="sys-text">' + escapeHtml(msg.text) + '</div>';
    return row;
  }

  var isUser = msg.sender === 'user';

  // 撤回提示：和拍一拍一样，用中间的小框，不再显示成左右气泡
  if (msg.recalled) {
    row.className = 'msg-row system';
    row.innerHTML = '<div class="sys-text">' + (isUser ? '你撤回了一条消息' : '对方撤回了一条消息') + '</div>';
    return row;
  }

  row.className = 'msg-row ' + (isUser ? 'user' : 'partner')
    + (msg.type === 'redpacket' ? ' rp-row'
      : (msg.type === 'question' ? ' question-row'
        : ((msg.type === 'reverse-questionnaire' || msg.type === 'reverse-result') ? ' rq-row'
          : (msg.type === 'inspire-ask' ? ' ins-ask-row' : ''))));
  if (msg.id != null) row.dataset.id = msg.id;

  // 群聊中伙伴消息带发送者（头像 + 昵称行，微信群样式）
  var senderContact = isUser ? null
    : (msg.senderId ? memberById(msg.senderId) : contact);
  if (!isUser && msg.senderId && !senderContact) senderContact = contact;

  // 头像展示：总开关 + 每条消息开关（关闭时仅首条显示，微信式）
  var showAvatar = settings.showChatAvatar !== false;
  if (showAvatar && !settings.showEveryAvatar) {
    var list = activeMessages();
    var idx = list.indexOf(msg);
    if (idx > 0) {
      var prev = list[idx - 1];
      if (prev && prev.sender === msg.sender && prev.senderId === msg.senderId) showAvatar = false;
    }
  }
  var avatarHtml_ = showAvatar
    ? (isUser
        // 用户自己的头像跟首页资料设置走（homeProfile.avatar），没设过就是灰色占位图
        ? '<div class="msg-avatar">' + avatarHtml(myAvatar()) + '</div>'
        : '<div class="msg-avatar">' + avatarHtml(contactAvatar(senderContact)) + '</div>')
    : '<div class="msg-avatar msg-avatar-hidden"></div>';

  var nameLine = (!isUser && (isGroupContact(contact) || settings.showPartnerName))
    ? '<div class="msg-name">' + escapeHtml((senderContact && senderContact.name) || '梦角') + '</div>'
    : '';

  var body;
  var inner = '';
    if (msg.replyTo) {
      inner += quoteBoxHtml(msg, contact);
    }
    if (msg.type === 'inspire-ask') {
      inner += (typeof window.inspireAskCardHtml === 'function')
        ? window.inspireAskCardHtml(msg)
        : escapeHtml(msg.text || '');
    } else if (msg.type === 'redpacket') {
      inner += _redpacketCardHTML(msg);
    } else if (msg.type === 'question') {
      inner += _questionCardHTML(msg);
    } else if (msg.type === 'reverse-questionnaire') {
      inner += (typeof window.reverseQuestionnaireCardHTML === 'function') ? window.reverseQuestionnaireCardHTML(msg) : '';
    } else if (msg.type === 'reverse-result') {
      inner += (typeof window.reverseResultCardHTML === 'function') ? window.reverseResultCardHTML(msg) : '';
    } else if (msg.type === 'invite') {
      inner += (window.InviteCenter && InviteCenter.renderCard) ? InviteCenter.renderCard(msg) : '';
    } else if (msg.image) {
      inner += '<img class="chat-img" src="' + msg.image + '" alt="">';
    } else if (msg.voice) {
      inner += voiceHtml(msg);
    } else {
      // 拼音 / 英文打字：只在聊天气泡里给梦角的文字消息排版；
      // 实际复制 / 搜索 / 会话预览 / 通知 / 存储仍使用 msg.text 的纯文字
      var pinyinHtml = '';
      if (!isUser && msg.pinyinTyping && senderContact && typeof pinyinRubyHtml === 'function') {
        pinyinHtml = pinyinRubyHtml(msg, senderContact);
      }
      var englishHtml = '';
      if (!isUser && msg.englishTyping && senderContact && typeof englishTypingHtml === 'function') {
        englishHtml = englishTypingHtml(msg, senderContact);
      }
      var textHtml = englishHtml || pinyinHtml || formatMentionHtml(msg.text, contact, msg);
      // 学语化用：在气泡里正文下方加一行小灰字，标明日期与来源
      if (!isUser && msg.inspire && typeof window.inspireTagText === 'function') {
        var _insTag = window.inspireTagText(msg.inspire);
        if (_insTag) textHtml += '<div class="ins-tag">' + escapeHtml(_insTag) + '</div>';
      }
      // 情绪字卡：正文下方横排小字卡（撤回后变成可展开的占位）
      if (!isUser && msg.mxCards && msg.mxCards.length && typeof window.moodChipsHtml === 'function') {
        textHtml += window.moodChipsHtml(msg);
      }
      inner += textHtml;
    }
    var bubbleCls = 'bubble';
    if (msg.type === 'redpacket') bubbleCls += ' rp-card-bubble';
    else if (msg.type === 'question') bubbleCls += ' question-bubble';
    else if (msg.type === 'reverse-questionnaire' || msg.type === 'reverse-result') bubbleCls += ' rq-card-bubble';
    else if (msg.type === 'invite') bubbleCls += ' invite-card-bubble';
    else if (msg.type === 'inspire-ask') bubbleCls += ' ins-ask-bubble';
    // 表情包：微信式，不要气泡外框（见 styles.css 的 .sticker-bubble）
    else if (msg.image && isStickerMsg(msg)) bubbleCls += ' sticker-bubble';
    else {
      // 兼容别名：外面抄来的 / AI 生成的 CSS 常用 .message-sent / .message-received
      // 指代"我发的""对方发的"，而本项目的叫法是 .msg-row.user / .msg-row.partner。
      // 把别名挂在气泡元素上，那类 CSS 就能原样贴进「自定义 CSS」里用，
      // 连 ::before / ::after 装饰（.message-sent::after 之类）也能对上。
      // 只给文字气泡加——红包 / 问问你 是透明卡片容器，套上渐变边框会直接坏掉。
      bubbleCls += isUser ? ' message-sent' : ' message-received';
    }
    body = '<div class="' + bubbleCls + '">' + inner + '</div>';

  var favMark = msg.favorited ? '<span class="fav-mark"><i class="fas fa-heart"></i></span>' : '';
  var readMark = '';
  if (isUser && settings.readReceiptEnabled && !msg.rejected) {
    if (settings.readReceiptStyle === 'text') {
      readMark = '<span class="read-mark">' + (msg.status === 'read' ? '已读' : '已发送') + '</span>';
    } else {
      readMark = '<span class="read-mark read-ico">' + (msg.status === 'read' ? '<i class="fas fa-check-double"></i>' : '<i class="fas fa-check"></i>') + '</span>';
    }
  }
  var rejectMark = msg.rejected
    ? '<button type="button" class="msg-reject" title="消息被拒收" aria-label="消息被拒收">!</button>'
    : '';
  var rejectTip = msg.rejected
    ? '<div class="reject-tip">消息已发出，但被对方拒收了</div>'
    : '';

  row.innerHTML = avatarHtml_ +
    '<div class="bubble-wrap">' + nameLine + body + rejectTip +
      '<div class="msg-meta">' + rejectMark + favMark +
        '<span class="ts">' + escapeHtml(formatMsgTimestamp(msg.timestamp)) + '</span>' + readMark +
      '</div>' +
    '</div>';

  // 点击红色 ! 弹出解除拉黑确认（由情绪玩法模块处理）
  var rejectBtn = row.querySelector('.msg-reject');
  if (rejectBtn) {
    rejectBtn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (typeof emotionRejectClick === 'function') {
        emotionRejectClick(msg.contactId || (getActiveContact() && getActiveContact().id), msg.id);
      }
    });
  }

  // 长按气泡（文字 / 图片 / 表情 / 语音）→ 操作菜单；长按松手后补发的 click 要吞掉，
  // 否则图片/表情会紧接着弹出看图、文字会重复打开菜单。
  var _rowLongPressAt = 0;
  var _consumeLongPress = function () {
    if (_rowLongPressAt && Date.now() - _rowLongPressAt < 800) {
      _rowLongPressAt = 0;
      return true;
    }
    return false;
  };
  var bubble = row.querySelector('.bubble');
  if (bubble) {
    var _lpTimer = null, _lpX = 0, _lpY = 0, _lpId = null, _lpTouchAt = 0;
    var _lpClear = function (e) {
      if (e && e.pointerId !== undefined && _lpId !== null && e.pointerId !== _lpId) return;
      if (_lpTimer) { clearTimeout(_lpTimer); _lpTimer = null; }
      _lpId = null;
    };
    var _lpSkip = (msg.type === 'invite' || msg.type === 'reverse-questionnaire' ||
      msg.type === 'reverse-result' || msg.type === 'question' || msg.type === 'redpacket' ||
      msg.type === 'inspire-ask');
    var _lpOpen = function () {
      if (_lpTimer) { clearTimeout(_lpTimer); _lpTimer = null; }
      _lpId = null;
      if (_lpSkip) return;
      if (_rowLongPressAt && Date.now() - _rowLongPressAt < 350) return;
      _rowLongPressAt = Date.now();
      try { if (navigator.vibrate) navigator.vibrate(12); } catch (err) {}
      openActionSheet(msg);
    };
    bubble.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch' || e.pointerType === 'pen') _lpTouchAt = Date.now();
      if (_lpSkip) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target && e.target.closest && e.target.closest('button, a, input, textarea, select')) return;
      _lpClear();
      _lpX = e.clientX; _lpY = e.clientY;
      _lpId = e.pointerId;
      _lpTimer = setTimeout(function () {
        _lpTimer = null;
        if (_lpId === null) return;
        _lpOpen();
      }, 550);
    });
    bubble.addEventListener('pointermove', function (e) {
      if (!_lpTimer) return;
      if (_lpId !== null && e.pointerId !== undefined && e.pointerId !== _lpId) return;
      if (Math.abs(e.clientX - _lpX) > 10 || Math.abs(e.clientY - _lpY) > 10) _lpClear();
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) {
      bubble.addEventListener(ev, _lpClear);
    });
    bubble.addEventListener('contextmenu', function (e) {
      // 触屏长按时系统会先弹自己的选字 / 保存图片菜单（部分 WebView 还会先发 pointercancel
      // 把上面的定时器取消掉）：这里拦下系统菜单，并当作长按直接打开我们的操作菜单。
      if (_lpTouchAt && Date.now() - _lpTouchAt < 2500) {
        e.preventDefault();
        _lpOpen();
        _lpTouchAt = 0;
      }
    });
  }

  // 点击气泡 → 操作菜单（红包点击拆开；问问你卡片进操作菜单便于删除）
  if (bubble) {
    bubble.addEventListener('click', function (e) {
      if (_consumeLongPress()) return;
      // 邀请卡 / 反向问卷卡片 / 学语理卡卡：按钮自己处理，点空白处不弹消息操作菜单
      if (msg.type === 'invite' || msg.type === 'reverse-questionnaire' || msg.type === 'reverse-result' ||
          msg.type === 'inspire-ask') return;
      if (msg.type === 'redpacket' && !msg.recalled) {
        e.stopPropagation();
        if (window.TransferFeature && typeof window.TransferFeature.openRedpacket === 'function') {
          window.TransferFeature.openRedpacket(msg.id);
        }
        return;
      }
      openActionSheet(msg);
    });
  }
  // 图片点击放大
  var img = row.querySelector('.chat-img');
  if (img) {
    img.addEventListener('click', function (e) {
      // 长按松手后的补发 click 也要拦住冒泡，否则会继续触发气泡的单击菜单
      if (_consumeLongPress()) { e.stopPropagation(); return; }
      e.stopPropagation();
      openImageViewer(msg.image);
    });
  }
  // 语音条点击播放
  var vbar = row.querySelector('.voice-bar');
  if (vbar) {
    vbar.addEventListener('click', function (e) {
      if (_consumeLongPress()) { e.stopPropagation(); return; }
      e.stopPropagation();
      playVoiceMsg(vbar);
    });
  }
  // 双击梦角头像 → 我的拍一拍（拍的是这条消息的发送者，群里即那一位成员）
  if (!isUser && msg.sender === 'partner') {
    var ava = row.querySelector('.msg-avatar');
    if (ava) ava.addEventListener('dblclick', function (e) {
      e.stopPropagation();
      openMyPokePicker(msg.senderId || null);
    });
  }
  // 学语理卡卡：绑定 改 / 删 / 留着 按钮（不冒泡到气泡）
  if (msg.type === 'inspire-ask' && typeof window.inspireBindAskRow === 'function') {
    window.inspireBindAskRow(row, msg);
  }
  // 情绪字卡撤回占位：点击展开 / 收起原文（不冒泡到气泡菜单）
  if (!isUser && msg.mxCards && msg.mxCards.length && msg.retractedMood && typeof window.moodBindRow === 'function') {
    window.moodBindRow(row, msg);
  }
  return row;
}

function renderNewMessage(msg) {
  var stream = DOMElements.chatStream;
  if (!stream) return;
  var list = activeMessages();
  var prev = list[list.length - 2];
  if (!prev || !sameDay(prev.timestamp, msg.timestamp)) {
    var divider = document.createElement('div');
    divider.className = 'day-divider';
    divider.innerHTML = '<span>' + escapeHtml(formatDayLabel(msg.timestamp)) + '</span>';
    stream.appendChild(divider);
  }
  // 移除空状态
  var empty = stream.querySelector('.empty-state');
  if (empty) empty.remove();
  stream.appendChild(buildMsgRow(msg));
}

function renderAllMessages(opts) {
  var stream = DOMElements.chatStream;
  if (!stream) return;
  var keepScroll = (opts && typeof opts.keepScroll === 'number') ? opts.keepScroll : null;
  stream.innerHTML = '';
  var list = activeMessages();
  if (list.length === 0) {
    stream.innerHTML =
      '<div class="empty-state">' +
        '<div class="es-icon"><i class="fas fa-envelope"></i></div>' +
        '<div class="es-title">和对方还没有消息</div>' +
        '<div class="es-desc">发出第一张字卡吧</div>' +
      '</div>';
    return;
  }
  list.forEach(function (msg, i) {
    if (i === 0 || !sameDay(list[i - 1].timestamp, msg.timestamp)) {
      var divider = document.createElement('div');
      divider.className = 'day-divider';
      divider.innerHTML = '<span>' + escapeHtml(formatDayLabel(msg.timestamp)) + '</span>';
      stream.appendChild(divider);
    }
    stream.appendChild(buildMsgRow(msg));
  });
  // 撤回后留在原地：别把正在看的那条消息顶走，撤回提示就出现在它原来的位置
  if (keepScroll !== null) stream.scrollTop = keepScroll;
  else scrollToBottomIfNear(true);
}

function scrollToBottomIfNear(force) {
  var stream = DOMElements.chatStream;
  if (!stream) return;
  var near = stream.scrollHeight - stream.scrollTop - stream.clientHeight < 180;
  if (force || near) {
    requestAnimationFrame(function () { stream.scrollTop = stream.scrollHeight; });
  }
}

function updateReadMarksDOM() {
  var stream = DOMElements.chatStream;
  if (!stream) return;
  var rows = stream.querySelectorAll('.msg-row.user');
  rows.forEach(function (row) {
    var id = Number(row.dataset.id);
    var msg = activeMessages().find(function (m) { return m.id === id; });
    var el = row.querySelector('.read-mark');
    if (msg && el) {
      if (settings.readReceiptStyle === 'text') {
        el.classList.remove('read-ico');
        el.textContent = msg.status === 'read' ? '已读' : '已发送';
      } else {
        el.classList.add('read-ico');
        el.innerHTML = msg.status === 'read' ? '<i class="fas fa-check-double"></i>' : '<i class="fas fa-check"></i>';
      }
    }
  });
}

// ---------- 发送（含斜杠指令，对齐 chat） ----------
function sendMessage(textOverride, type, contactIdOverride) {
  type = type || 'normal';
  var cid = contactIdOverride || activeContactId;
  var text = textOverride || DOMElements.messageInput.value.trim();
  if (!text && type === 'normal') return;
  if (!cid) return;
  // 反向小黑屋期间只能敲门和在专属面板哄 TA，普通消息不通过
  if (typeof reverseDarkroomBlocks === 'function' && reverseDarkroomBlocks(cid)) return;

  // 用户在群聊里被管理员禁言：该群禁止发言（草稿保留，不移除输入内容）
  var contactForMsg = contacts.find(function (c) { return c.id === cid; }) || null;
  var groupForMsg = isGroupContact(contactForMsg) ? contactForMsg : null;
  if (groupForMsg && blockGroupUserAction(groupForMsg)) return;

  // 斜杠指令（chat 同款）
  if (text && text.startsWith('/') && type === 'normal') {
    var cmd = text.replace(/\s+/g, '').toLowerCase();
    if (cmd === '/测试拍一拍' || cmd === '/testpoke') {
      DOMElements.messageInput.value = '';
      if (typeof updateSendBtnState === 'function') updateSendBtnState();
      triggerPartnerPoke(null, cid);
      return;
    }
    if (cmd === '/测试状态更新' || cmd === '/teststatus') {
      DOMElements.messageInput.value = '';
      if (typeof updateSendBtnState === 'function') updateSendBtnState();
      changePartnerStatus();
      return;
    }
    if (cmd === '/测试撤回' || cmd === '/testrecall') {
      DOMElements.messageInput.value = '';
      if (typeof updateSendBtnState === 'function') updateSendBtnState();
      triggerPartnerRecall(cid);
      return;
    }
  }

  // 情绪玩法：拉黑拒收 / 独占请求 / 顶号弹窗的发送后判定（仅单聊普通文字）
  var emotionPlan = null;
  if (type === 'normal' && contactForMsg && !isGroupContact(contactForMsg)
      && typeof emotionOnUserTextSend === 'function') {
    try { emotionPlan = emotionOnUserTextSend(contactForMsg, text); } catch (e) { emotionPlan = null; }
  }

  var mentionIds = groupForMsg ? extractMentionIds(text, groupForMsg) : [];
  var replyTarget = (currentReplyTo && settings.quoteReplyEnabled !== false)
    ? buildUserQuote(currentReplyTo) : null;

  DOMElements.messageInput.value = '';
  DOMElements.messageInput.style.height = 'auto';
  if (typeof updateSendBtnState === 'function') updateSendBtnState();

  var msg = {
    id: newId(),
    contactId: cid,
    sender: type === 'system' ? null : 'user',
    text: text || '',
    image: null,
    voice: null,
    timestamp: Date.now(),
    status: 'sent',
    favorited: false,
    recalled: false,
    mentions: mentionIds.length ? mentionIds : null,
    replyTo: replyTarget,
    type: type
  };
  if (emotionPlan && emotionPlan.rejected) msg.rejected = true;

  // 群聊里被 @ 的成员必回；引用某位成员的消息时，也由被引用的成员来回
  var replyTargets = mentionIds.slice();
  replyTargetsFor(cid, replyTarget).forEach(function (id) {
    if (replyTargets.indexOf(id) === -1) replyTargets.push(id);
  });

  currentReplyTo = null;
  if (typeof hideReplyPreview === 'function') hideReplyPreview();

  addMessage(msg);

  // 学语采集：只拾取普通用户文字（单聊按该梦角开关，群聊写给所有已开启的梦角）
  if (type === 'normal' && msg.sender === 'user' && !msg.rejected && typeof inspireCapture === 'function') {
    try {
      if (groupForMsg) inspireCapture(text, 'group', null);
      else inspireCapture(text, 'chat', cid);
    } catch (e) {}
  }

  if (emotionPlan) {
    if (emotionPlan.requestExclusive && typeof emotionShowExclusiveRequest === 'function') {
      setTimeout(function () {
        if (!contactAlive(cid)) return;
        // 极端情况下请求卡片没能弹出（期间已开启独占 / 被拉黑等），别把这条回复一直挂起
        if (!emotionShowExclusiveRequest(cid) && typeof triggerDelayedReply === 'function') {
          triggerDelayedReply(true, cid, {});
        }
      }, 500 + Math.round(Math.random() * 400));
    }
    if (emotionPlan.takeover && typeof emotionShowTakeover === 'function') {
      setTimeout(function () {
        if (contactAlive(cid)) emotionShowTakeover(cid);
      }, 650 + Math.round(Math.random() * 400));
    }
    if (typeof emotionSyncUi === 'function') emotionSyncUi();
  }

  if (type === 'normal') {
    playSound('my_send');
    if (!(emotionPlan && (emotionPlan.rejected || emotionPlan.deferReply))) {
      triggerDelayedReply(true, cid, { targets: replyTargets, mentions: mentionIds, userMsg: msg });
    }
    if (typeof toggleBatchMode === 'function' && isBatchMode) {
      // 批量模式下不清空逻辑已由 addToBatch 处理
    }
  }
}

// ---------- 已读即开始「正在输入」（直到回复发出） ----------
// 每条没有走「已读不回」的回复登记一个令牌：
//   receipt  → 已读回执已显示，立刻开始「正在输入」
//   started  → 未开已读回执时沿用旧节奏：回复延迟到点开始
//   done     → 回复已发出或被取消（小黑屋 / 拉黑 / 撤回 / 拍一拍等）
// 同一会话还有未发完的回复时保持显示，最后一条发出后才收起。
var _replyTypingTokens = {};
var _replyTypingOwned = null;   // 当前「正在输入」由本机制显示时的会话 id
function _replyTypingBegin(cid, expectReceipt) {
  if (!cid) return null;
  var t = { cid: cid, receipt: false, started: false, done: false, expectReceipt: !!expectReceipt };
  if (!_replyTypingTokens[cid]) _replyTypingTokens[cid] = [];
  _replyTypingTokens[cid].push(t);
  return t;
}
function _replyTypingEligible(cid) {
  var list = _replyTypingTokens[cid];
  if (!list) return false;
  for (var i = 0; i < list.length; i++) {
    var t = list[i];
    if (t && !t.done && (t.receipt || t.started)) return true;
  }
  return false;
}
function _replyTypingSync(cid, allowHide) {
  if (!cid || cid !== activeContactId) return;
  if (_replyTypingEligible(cid)) {
    if (_typingSavedStatus === null) {
      showTyping();
      if (_typingSavedStatus !== null) _replyTypingOwned = cid;
    }
    return;
  }
  if (_typingSavedStatus === null) {
    if (_replyTypingOwned === cid) _replyTypingOwned = null;
    return;
  }
  if (allowHide && _replyTypingOwned === cid) {
    hideTyping();
    _replyTypingOwned = null;
  }
}
function _replyTypingMarkReceipt(cid) {
  var list = _replyTypingTokens[cid];
  if (!list || !list.length) return;
  for (var i = 0; i < list.length; i++) {
    if (list[i] && !list[i].done) list[i].receipt = true;
  }
  _replyTypingSync(cid, false);
}
function _replyTypingEnd(token) {
  if (!token || token.done) return;
  token.done = true;
  var cid = token.cid;
  var list = _replyTypingTokens[cid];
  if (list) {
    for (var i = list.length - 1; i >= 0; i--) {
      if (list[i] === token || (list[i] && list[i].done)) list.splice(i, 1);
    }
    if (!list.length) delete _replyTypingTokens[cid];
  }
  _replyTypingSync(cid, true);
}
function _replyTypingDropQueue(token) {
  if (token) _replyTypingEnd(token);
  drainReplyQueue();
}

// ---------- 延迟回复引擎（对齐 chat 的 _triggerDelayedReply / simulateReply） ----------
function triggerDelayedReply(isUserMessage, contactIdOverride, opts) {
  if (!settings.replyEnabled) return false;
  // 真实用户消息一定要清掉陪伴静默标志，否则回聊天发消息时仍会跳过引用回复
  if (isUserMessage) window._companionSilentTrigger = false;
  opts = opts || {};
  var replyCid = contactIdOverride || activeContactId;
  if (!replyCid) return false;
  // 情绪玩法：被拉黑拒收期间，用户消息不会触发回复，也不标已读
  if (isUserMessage && typeof emotionBlocksReply === 'function' && emotionBlocksReply(replyCid)) return false;

  // 已读回执：1.5~4s 后用户消息标为已读。
  // 必须按发消息时锁定的会话加已读，不能在延迟期间跟着 activeContactId 跑。
  if (isUserMessage && settings.readReceiptEnabled) {
    setTimeout(function () {
      var changed = false;
      var receiptList = messagesByContact[replyCid] || [];
      receiptList.forEach(function (m) {
        if (m.sender === 'user' && m.status !== 'read') { m.status = 'read'; changed = true; }
      });
      if (changed && replyCid === activeContactId) updateReadMarksDOM();
      // 消息显示已读的同一刻开始「正在输入」；已读不回没有登记回复令牌，不会触发
      _replyTypingMarkReceipt(replyCid);
    }, randomBetween(1500, 4000));
  }

  // 群聊里被 @ 的成员 / 被引用消息的成员：必回，不走「已读不回」。
  // 只接受发起时仍在该群里的成员，避免期间被移出后还继续冒泡；
  // 被禁言（含全员禁言）的成员不回复，并给用户明确提示，不悄悄吞掉。
  // 被 @ 的消息本身仍然按正常消息触发回复（随机成员照常回），
  // 被 @ 的成员只是额外获得「一定会回复」的保证；纯引用仍由被引用成员指定回复。
  var replyContact = contacts.find(function (c) { return c.id === replyCid; }) || null;
  var replyGroup = isGroupContact(replyContact) ? replyContact : null;
  if (replyGroup) _pruneGroupMutes(replyGroup, true);
  var hasMention = false;
  if (isUserMessage && replyGroup) {
    var mentionSource = (Array.isArray(opts.mentions) && opts.mentions.length)
      ? opts.mentions
      : ((opts.userMsg && Array.isArray(opts.userMsg.mentions)) ? opts.userMsg.mentions : []);
    hasMention = mentionSource.length > 0;
  }
  var targets = [];
  if (isUserMessage && replyGroup && Array.isArray(opts.targets)) {
    var memberIds = getGroupMemberIds(replyGroup);
    var mutedNames = [];
    opts.targets.forEach(function (id) {
      if (!id || memberIds.indexOf(id) === -1) return;
      if (isGroupMemberMuted(replyGroup, id)) {
        var mm = memberById(id);
        var mn = (mm && mm.name) || '成员';
        if (mutedNames.indexOf(mn) === -1) mutedNames.push(mn);
        return;
      }
      if (targets.indexOf(id) === -1) targets.push(id);
    });
    if (mutedNames.length && replyCid === activeContactId) {
      toast(mutedNames.join('、') + ' 正在禁言中，不会回复');
    }
    // 纯引用指定的成员全被禁言：本次指定回复作废，不掉回随机成员回复。
    // 带 @ 的消息不受影响：被 @ 的成员不回复，但消息仍按正常消息触发回复。
    if (mutedNames.length && !targets.length && !hasMention) return false;
  }
  var queuedGuaranteed = false;
  if (targets.length) {
    targets.forEach(function (tid) {
      var tToken = _replyTypingBegin(replyCid, isUserMessage && settings.readReceiptEnabled);
      queueReply(function () {
        simulateReply(replyCid, tid, { userMsg: opts.userMsg || null, _typingToken: tToken });
      });
    });
    queuedGuaranteed = true;
    // 纯引用：只让被引用成员回复；带 @：继续往下走正常消息的随机回复流程
    if (!hasMention) return true;
  }

  // 群聊当前没有未禁言的成员（全员禁言 / 全部成员单独禁言）：不排队随机回复
  if (replyGroup) {
    var anyUnmuted = getGroupMemberIds(replyGroup).some(function (id) {
      return !isGroupMemberMuted(replyGroup, id);
    });
    if (!anyUnmuted) return queuedGuaranteed;
  }

  // 已读不回：概率为 0（或无效值）时必须进入回复队列，不能静默丢掉
  var skipChance = Math.max(0, Math.min(1, Number(settings.readNoReplyChance) || 0));
  if (isUserMessage && skipChance > 0 && Math.random() < skipChance) return queuedGuaranteed;

  var replyToken = _replyTypingBegin(replyCid, isUserMessage && settings.readReceiptEnabled);
  queueReply(function () {
    simulateReply(replyCid, null, { userMsg: opts.userMsg || null, _typingToken: replyToken });
  });
  return true;
}
window._triggerDelayedReply = triggerDelayedReply;  // 保留 chat 同名接口

function queueReply(fn) {
  replyQueue.push(fn);
  if (!isReplying) drainReplyQueue();
}

function drainReplyQueue() {
  if (replyQueue.length === 0) { isReplying = false; return; }
  isReplying = true;
  var fn = replyQueue.shift();
  // 队列里的每一条都对应一次真实的用户消息，必须各自回复。
  // 2s 防抖锁只用于挡住同一动作的重复触发；如果连发几条消息，
  // 后几条会在锁还没过期时被当成重复触发直接丢掉，表现就是
  // 「已读不回概率设为 0% 仍然已读不回」。这里先清锁再执行。
  window._simulateReplyLockUntil = 0;
  fn();
}

window.simulateReply = function (forcedChatId, forcedSenderId, opts) {
  opts = opts || {};
  var typingToken = opts._typingToken || null;
  // 防抖锁 2s（chat 同款）
  var now = Date.now();
  if (window._simulateReplyLockUntil && now < window._simulateReplyLockUntil) {
    _replyTypingDropQueue(typingToken); return;
  }
  window._simulateReplyLockUntil = now + 2000;

  // 会话要在排队时就锁定：用户可能在回复延迟期间切到别的聊天（或进入陪伴），
  // 之前只看 activeContactId 会把这位梦角的回复投到新会话里。
  var chatId = forcedChatId || activeContactId;
  if (!chatId || !contactAlive(chatId)) { _replyTypingDropQueue(typingToken); return; }
  var contact = contacts.find(function (c) { return c.id === chatId; }) || null;
  if (!contact) { _replyTypingDropQueue(typingToken); return; }
  // 小黑屋反省期间不回复（用户消息照常显示，放出来后再继续）
  if (typeof darkroomBlocks === 'function' && darkroomBlocks(chatId)) { _replyTypingDropQueue(typingToken); return; }
  // 情绪玩法：拉黑拒收期间不回复
  if (typeof emotionBlocksReply === 'function' && emotionBlocksReply(chatId)) { _replyTypingDropQueue(typingToken); return; }
  var group = isGroupContact(contact) ? contact : null;
  if (group) _pruneGroupMutes(group, true);
  var memberIds = group ? getGroupMemberIds(group) : [];
  // 指定了发送人（@点名 / 引用某位成员）时，只由这位成员回复；
  // 如果 TA 期间被移出群聊或被禁言，这次指定回复直接作废，不转给其他成员。
  var forcedId = null;
  if (group && forcedSenderId) {
    if (memberIds.indexOf(forcedSenderId) === -1) { _replyTypingDropQueue(typingToken); return; }
    if (isGroupMemberMuted(group, forcedSenderId)) { _replyTypingDropQueue(typingToken); return; }
    forcedId = forcedSenderId;
  }

  // 候选池：单聊=锁定会话的梦角（基础+专属）；群聊=各位未禁言成员（指定发送人时只有 TA）
  // 语音条也能撑起一次回复，所以"有没有内容"要把语音算进去，
  // 否则只配了语音条、没配字卡的梦角会被这里直接挡掉。
  var candidates = group ? (forcedId ? [forcedId] : memberIds) : [chatId];
  var activeCandidates = group ? candidates.filter(function (id) {
    return !isGroupMemberMuted(group, id);
  }) : candidates;
  if (group && !activeCandidates.length) { _replyTypingDropQueue(typingToken); return; }
  // 能真正产出内容的候选：只从有字卡 / 语音的成员里抽发送人。
  // 否则群聊里随机到一位没配字卡的成员时，pickReply 返回空串，
  // 消息只显示已读却没有回复，看起来和“已读不回”一样。
  var replyCapable = activeCandidates.filter(function (id) {
    return poolFor(id).length > 0 || voiceFor(id).length > 0 ||
      (typeof inspireHasUsable === 'function' && inspireHasUsable(id));
  });
  if (!replyCapable.length) {
    // 延迟回复的目标会话可能已经切走，别在当前页弹「字卡库为空」的提示
    if (chatId === activeContactId) {
      if (forcedId) {
        var fm = memberById(forcedId);
        toast(((fm && fm.name) || '该成员') + ' 的字卡库和语音条都是空的，请到设置中添加');
      } else {
        toast('字卡库和语音条都是空的，请到设置中添加');
      }
    }
    _replyTypingDropQueue(typingToken); return;
  }
  if (group && memberIds.length === 0) { _replyTypingDropQueue(typingToken); return; }

  // 梦角撤回：3% 概率（chat 同款）；@点名 / 被引用时先保证回复
  if (!forcedId && settings.partnerRecallEnabled && Math.random() < 0.03) {
    triggerPartnerRecall(chatId);
    _replyTypingDropQueue(typingToken); return;
  }
  // 拍一拍：3% 概率（群聊由未禁言的随机成员拍）；@点名 / 被引用时先保证回复
  var pokeMembers = group ? activeCandidates : [chatId];
  var canPoke = pokeMembers.some(function (id) { return pokesFor(id, 'partner').length > 0; });
  if (!forcedId && settings.pokeEnabled && canPoke && Math.random() < 0.03) {
    triggerPartnerPoke(null, chatId);
    _replyTypingDropQueue(typingToken); return;
  }
  // 状态变化：chat 的回复链里没有这一项（kismet 独有），保持默认关闭
  // 梦角主动发红包：chat 是"定时 20~50 分钟检查、8% 概率、每自然日上限 10 次"，
  // 不是"每次回复 2%"。这里改为定时调度，金额分布同样照抄 chat 的四档。
  var replyCount = Math.random() < 0.75 ? 1 : (Math.random() < 0.95 ? 2 : 3);

  var totalDelay = 0;
  var adminRolled = {};
  for (var i = 0; i < replyCount; i++) {
    totalDelay += Math.round(randomBetween(settings.replyDelayMin, settings.replyDelayMax));
    var senderId = forcedId || (group ? randomOf(replyCapable) : null);
    (function (index, delay, sId) {
      var target = sId || chatId;

      // 本条是否改发语音条（照搬 chat）：
      // 语音池非空，且（这条没有文字字卡可用 → 必发语音，或 35% 概率改发语音）
      var vPool = voiceFor(target);
      var textAvail = poolFor(target).length > 0 ||
        (typeof inspireHasUsable === 'function' && inspireHasUsable(target));
      var slotIsVoice = vPool.length > 0 && (!textAvail || Math.random() < 0.35);
      var slotVoice = slotIsVoice ? randomOf(vPool) : null;

      // 表情包：开启「表情混入消息」时 20% 概率，作为独立一条消息跟在正文后面
      var sPool = stickersFor(target);
      var slotSticker = (settings.emojiMixEnabled && sPool.length > 0 && Math.random() < 0.2)
        ? randomOf(sPool) : null;

      var shownTyping = false;
      setTimeout(function () {
        // 排队期间被关进小黑屋 / 被拉黑拒收：这条回复直接作废，不显示正在输入也不投递
        if ((typeof darkroomBlocks === 'function' && darkroomBlocks(chatId)) ||
            (typeof emotionBlocksReply === 'function' && emotionBlocksReply(chatId))) {
          if (typingToken) _replyTypingEnd(typingToken);
          if (index === replyCount - 1) drainReplyQueue();
          return;
        }
        // 微信式正在输入（群聊显示该成员头像）
        // 已经切到别的会话就不要在新会话里显示"正在输入"
        if (index === 0 && chatId === activeContactId) {
          if (!typingToken) {
            showTyping(sId ? memberById(sId) : null);
            shownTyping = true;
          } else if (typingToken.receipt || !typingToken.expectReceipt) {
            // 已读回执已显示（或本来就没开已读回执）：到点确保正在输入仍在显示
            typingToken.started = true;
            var wasTyping = _typingSavedStatus !== null;
            showTyping(sId ? memberById(sId) : null);
            if (!wasTyping && _typingSavedStatus !== null) _replyTypingOwned = chatId;
          }
        }
        setTimeout(function () {
          if (!typingToken && shownTyping && chatId === activeContactId) hideTyping();
          if ((typeof darkroomBlocks === 'function' && darkroomBlocks(chatId)) ||
              (typeof emotionBlocksReply === 'function' && emotionBlocksReply(chatId))) {
            if (typingToken) _replyTypingEnd(typingToken);
            if (index === replyCount - 1) drainReplyQueue();
            return;
          }
          // 群聊成员互相引用：回复时可以引用最近一条别人的消息；
          // 被 @ / 被引用时，第一条回复优先引用触发它的那条消息。
          // 单聊：用户引用梦角消息时第一条回复引用用户这条消息，普通发言 30% 引用最近用户消息。
          var quote = null;
          if (group) {
            quote = pickPartnerQuote(chatId, sId, {
              userMsg: opts.userMsg || null,
              preferUserMsg: index === 0 && !!forcedId
            });
          } else if (index === 0) {
            quote = pickPartnerQuote(chatId, null, {
              userMsg: opts.userMsg || null,
              preferUserMsg: !!(opts.userMsg && opts.userMsg.replyTo)
            });
          }
          var delivered = false;
          if (slotVoice) {
            deliverPartnerVoice(slotVoice, sId, chatId, quote);
            delivered = true;
          } else {
            // 学语化用优先于普通字卡与拼音 / 英文打字替换；语音与表情包仍然优先
            var inspirePick = null;
            if (!slotSticker && typeof inspirePickUse === 'function') {
              try { inspirePick = inspirePickUse(target); } catch (e) { inspirePick = null; }
            }
            if (inspirePick) {
              deliverPartnerMsg(inspirePick.content, sId, {
                contactId: chatId, replyTo: quote, inspire: inspirePick
              });
              delivered = true;
            } else {
              var text = pickReply(target);
              if (text) {
                // 拼音打字：用户发言后的普通字卡回复有概率被替换成「拼音查字典打出汉字」
                var pinyinMsg = (typeof pinyinTypingReplaceReply === 'function')
                  ? pinyinTypingReplaceReply(chatId, sId, quote, opts.userMsg) : null;
                if (pinyinMsg) {
                  delivered = true;
                } else {
                  // 英文打字：拼音没替换时再按概率替换成「随机长字母串分段修正成通顺英文短句 + 翻译」
                  var englishMsg = (typeof englishTypingReplaceReply === 'function')
                    ? englishTypingReplaceReply(chatId, sId, quote, opts.userMsg) : null;
                  if (englishMsg) {
                    delivered = true;
                  } else {
                    deliverPartnerMsg(text, sId, { contactId: chatId, replyTo: quote });
                    delivered = true;
                  }
                }
              }
            }
          }
          // 管理员梦角回复互动后，按 3%~10% 随机概率禁言一位未禁言成员或你
          if (delivered && group && sId && !adminRolled[sId]) {
            adminRolled[sId] = true;
            if (typeof _maybeGroupAdminMute === 'function' && isGroupAdmin(group, sId)) {
              _maybeGroupAdminMute(group, sId, chatId);
            }
          }
          if (slotSticker) {
            // 400~1000ms 后补一条纯图片消息
            setTimeout(function () {
              deliverPartnerSticker(slotSticker, sId, chatId);
            }, Math.round(randomBetween(400, 1000)));
          }
          // 消息真正发出后才收起「正在输入」；同一会话还有排队的回复时继续保持
          if (typingToken && index === replyCount - 1) _replyTypingEnd(typingToken);
          if (index === replyCount - 1) drainReplyQueue();
        }, Math.round(randomBetween(900, 2200)));
      }, delay);
    })(i, totalDelay, senderId);
  }
};

function randomOf(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

// 群成员被移出群聊后，已经排队但还没投递的消息不再以 TA 的身份发出来；
// 被禁言的成员同理，禁言生效后排队中的回复也不再发出。
function _groupSenderBlocked(cid, senderId) {
  var c = contacts.find(function (x) { return x.id === cid; });
  if (!c || !isGroupContact(c)) return false;
  if (!senderId) return isGroupAllMuted(c);
  if (getGroupMemberIds(c).indexOf(senderId) === -1) return true;
  return isGroupMemberMuted(c, senderId);
}

// 投递梦角消息（含音效 + 后台通知）
// opts.contactId 锁定这条消息属于哪个会话：回复是延迟投递的，
// 用户可能中途切到别的聊天，不锁的话会落到别人的对话里
function deliverPartnerMsg(text, senderId, opts) {
  if (!text) return;
  opts = opts || {};
  var cid = opts.contactId || activeContactId;
  if (!cid || !contactAlive(cid)) return;
  if (typeof darkroomBlocks === 'function' && darkroomBlocks(cid)) return;
  if (typeof emotionBlocksReply === 'function' && emotionBlocksReply(cid)) return;
  if (_groupSenderBlocked(cid, senderId)) return;
  var inspireMeta = null;
  if (opts.inspire && typeof opts.inspire === 'object') {
    inspireMeta = {
      id: opts.inspire.id || '',
      src: opts.inspire.src || 'chat',
      ts: Number(opts.inspire.ts) || 0
    };
  }
  var msg = {
    id: newId(),
    contactId: cid,
    sender: 'partner',
    senderId: senderId || null,
    text: text,
    image: null,
    voice: null,
    timestamp: Date.now(),
    status: 'read',
    favorited: false,
    recalled: false,
    replyTo: opts.replyTo || null,
    type: opts.type || 'normal'
  };
  if (inspireMeta) {
    msg.inspire = inspireMeta;
    try {
      if (inspireMeta.id && typeof inspireCommitUse === 'function') {
        inspireCommitUse(senderId || cid, inspireMeta.id);
      }
    } catch (e) {}
  }
  addMessage(msg);
  if (opts.type !== 'redpacket') playSound('partner_message');
}

// 投递语音条消息。消息里只存 audioId（指向 IndexedDB 里的音频），
// 不存音频本体，否则 localStorage 5MB 会被音频迅速撑爆。
function deliverPartnerVoice(vItem, senderId, contactId, replyTo) {
  if (!vItem) return;
  var cid = contactId || activeContactId;
  if (!cid || !contactAlive(cid)) return;
  if (typeof darkroomBlocks === 'function' && darkroomBlocks(cid)) return;
  if (typeof emotionBlocksReply === 'function' && emotionBlocksReply(cid)) return;
  if (_groupSenderBlocked(cid, senderId)) return;
  var msg = {
    id: newId(),
    contactId: cid,
    sender: 'partner',
    senderId: senderId || null,
    text: '',
    image: null,
    voice: {
      audioId: vItem.audioId || '',
      duration: Number(vItem.duration) || 0,
      text: vItem.text || ''
    },
    timestamp: Date.now(),
    status: 'read',
    favorited: false,
    recalled: false,
    replyTo: replyTo || null,
    type: 'normal'
  };
  addMessage(msg);
  playSound('partner_message');
}

// 投递表情包消息（就是一条普通图片消息）
function deliverPartnerSticker(sticker, senderId, contactId) {
  if (!sticker) return;
  var cid = contactId || activeContactId;
  if (!cid || !contactAlive(cid)) return;
  if (typeof darkroomBlocks === 'function' && darkroomBlocks(cid)) return;
  if (typeof emotionBlocksReply === 'function' && emotionBlocksReply(cid)) return;
  if (_groupSenderBlocked(cid, senderId)) return;
  var msg = {
    id: newId(),
    contactId: cid,
    sender: 'partner',
    senderId: senderId || null,
    text: '',
    image: sticker.url || sticker.dataUrl || '',
    isSticker: true,
    voice: null,
    timestamp: Date.now(),
    status: 'read',
    favorited: false,
    recalled: false,
    replyTo: null,
    type: 'normal'
  };
  addMessage(msg);
  playSound('message');
}

// ---------- 语音条：渲染 + 播放 ----------
var _voiceAudio = null;      // 当前正在播放的 <audio>
var _voiceUrls = {};         // audioId -> objectURL 缓存
var _voiceUrlOrder = [];     // 只保留最近几条，避免听过的语音越攒越占内存

// 缓存 objectURL，同时把最老的几个释放掉；正在播放的那条永远不回收
function _cacheVoiceUrl(audioId, blob) {
  if (_voiceUrls[audioId]) return _voiceUrls[audioId];
  var url = URL.createObjectURL(blob);
  _voiceUrls[audioId] = url;
  _voiceUrlOrder.push(audioId);
  while (_voiceUrlOrder.length > 6) {
    var old = _voiceUrlOrder.shift();
    if (old === audioId) { _voiceUrlOrder.push(old); break; }
    if (_voiceAudio && _voiceAudio.getAttribute('data-audio-id') === old) {
      _voiceUrlOrder.push(old);
      // 播放中的不回收，继续往后找一条可回收的
      continue;
    }
    var oldUrl = _voiceUrls[old];
    if (oldUrl) { try { URL.revokeObjectURL(oldUrl); } catch (e) {} }
    delete _voiceUrls[old];
  }
  return url;
}

function voiceHtml(msg) {
  var v = msg.voice;
  // 旧消息：voice 就是个时长字符串，没有音频
  if (typeof v === 'string') {
    return '<span class="voice-dot"><i class="fas fa-microphone"></i></span><span>' + escapeHtml(v) + '"</span>';
  }
  if (!v) return '';
  return '<div class="voice-msg" data-voice-id="' + escapeHtml(v.audioId || '') + '">' +
      '<div class="voice-bar" role="button">' +
        '<i class="fas fa-volume-up"></i>' +
        '<span class="voice-dur">' + (v.duration ? escapeHtml(String(v.duration)) + '"' : '语音') + '</span>' +
        '<div class="voice-prog"></div>' +
      '</div>' +
      (v.text ? '<div class="voice-text">' + escapeHtml(v.text) + '</div>' : '') +
    '</div>';
}

function playVoiceMsg(el) {
  var wrap = el.closest ? el.closest('.voice-msg') : null;
  if (!wrap) return;
  var audioId = wrap.getAttribute('data-voice-id');
  if (!audioId || typeof AudioStore === 'undefined') { toast('这条语音没有音频文件'); return; }

  if (_voiceAudio) {
    var same = _voiceAudio.getAttribute('data-audio-id') === audioId;
    _voiceAudio.pause();
    if (same) { resetVoiceBars(); return; }
    _voiceAudio = null;
  }
  resetVoiceBars();

  function attach(blob) {
    // 有缓存时 blob 为 null，不能直接当成“文件丢失”；只有既没缓存又没读到本体才算丢
    if (blob && !_voiceUrls[audioId]) _voiceUrls[audioId] = _cacheVoiceUrl(audioId, blob);
    if (!_voiceUrls[audioId]) { toast('语音文件已丢失'); return; }
    var a = new Audio(_voiceUrls[audioId]);
    a.setAttribute('data-audio-id', audioId);
    a.addEventListener('ended', function () { resetVoiceBars(); _voiceAudio = null; });
    a.addEventListener('timeupdate', function () {
      if (!a.duration) return;
      var bar = wrap.querySelector('.voice-bar');
      var prog = bar && bar.querySelector('.voice-prog');
      if (prog) prog.style.width = (a.currentTime / a.duration * 100) + '%';
    });
    a.play().then(function () {
      _voiceAudio = a;
      wrap.classList.add('playing');
    }).catch(function () { toast('播放失败'); });
  }
  if (_voiceUrls[audioId]) { attach(null); } else {
    AudioStore.get(audioId).then(attach).catch(function () { toast('读取语音失败'); });
  }
}

function resetVoiceBars() {
  var stream = DOMElements.chatStream;
  if (!stream) return;
  Array.prototype.forEach.call(stream.querySelectorAll('.voice-msg.playing'), function (n) {
    n.classList.remove('playing');
    var p = n.querySelector('.voice-prog');
    if (p) p.style.width = '0%';
  });
}

// 通知统一在 features/notify.js 里收口（按梦角区分标题/头像/分组，前台走横幅、后台走系统通知）

// 选回复：从双层池（基础+专属）随机（chat 自定义回复逻辑）
// poolContactId：单聊=当前梦角 id；群聊=随机到的成员 id
function pickReply(poolContactId) {
  var cid = poolContactId || activeContactId;

  var pool = poolFor(cid);
  if (!pool.length) return '';
  var text = randomOf(pool);

  // 回复拼接字卡：概率把多张字卡拼成一条（最多"最多拼接"句）
  if (settings.combineCardsEnabled && pool.length && Math.random() < 0.35) {
    var max = Math.max(1, Math.min(5, Number(settings.combineCardsMax) || 3));
    var n = 2 + Math.floor(Math.random() * Math.max(1, max - 1)); // 2..max
    var parts = [text];
    for (var p = 1; p < n; p++) parts.push(randomOf(pool));
    text = parts.join(' ');
  }

  return text;
}

// ---------- 梦角主动发红包（对齐 chat transfer.js 的调度规则） ----------
// chat：每 20~50 分钟检查一次 → 8% 概率触发 → 每自然日上限 10 次 → 金额四档随机
// 这里登记为"每位梦角各自独立"的活动：每位梦角有自己的排期和自己的每日计数。
var RP_LIMIT_PER_DAY = 10;
var _rpCounters = {};            // { contactId: { date: 'YYYY-M-D', count: n } }

function _rpToday() {
  var d = new Date();
  return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
}
function _rpCountToday(contactId) {
  var rec = _rpCounters[contactId];
  return (rec && rec.date === _rpToday()) ? rec.count : 0;
}
function _rpBumpToday(contactId) {
  var cur = _rpCountToday(contactId);
  _rpCounters[contactId] = { date: _rpToday(), count: cur + 1 };
}

// 金额四档（与 chat _randomAmount 完全一致）
function _rpRandomAmount() {
  var x = Math.random(), amt;
  if (x < 0.40) amt = 0.5 + Math.random() * 9.5;            // 0.50~9.99
  else if (x < 0.75) amt = 5 + Math.random() * 995;         // 5~1000
  else if (x < 0.91) amt = 50 + Math.random() * 1950;       // 50~2000
  else amt = 2000 + Math.random() * 18000;                  // 2000~20000
  return Math.round(amt * 100) / 100;
}

// 后台通知补投递：通知里已经说"发了红包"，回到前台必须真的落一条红包消息。
// 这里不复用活动 run()（它还会检查今日上限并延迟 900ms），直接按当时的时间补上。
function receivePartnerRedPacket(contactId, at) {
  if (!contactId || !contactAlive(contactId)) return null;
  if (typeof darkroomBlocks === 'function' && darkroomBlocks(contactId)) return null;
  if (typeof emotionBlocksReply === 'function' && emotionBlocksReply(contactId)) return null;
  var atMs = Number(at) || Date.now();
  // 去重：JS 定时器和原生补投递可能几乎同时到，同一位梦角 5 分钟内只落一个红包。
  var list = messagesByContact[contactId] || [];
  for (var i = list.length - 1; i >= 0 && i >= list.length - 20; i--) {
    var old = list[i];
    if (!old || old.type !== 'redpacket' || old.sender !== 'partner') continue;
    if (Math.abs((Number(old.timestamp) || 0) - atMs) < 5 * 60000) return null;
  }
  _rpBumpToday(contactId);
  var amt = _rpRandomAmount();
  var msg = {
    id: newId(), contactId: contactId, sender: 'partner', senderId: null,
    text: '恭喜发财，大吉大利', image: null, voice: null,
    timestamp: atMs, status: 'read', favorited: false,
    recalled: false, replyTo: null, type: 'redpacket', amount: amt
  };
  addMessage(msg, { fromOffline: true });
  return msg;
}
window.receivePartnerRedPacket = receivePartnerRedPacket;

registerPartnerActivity({
  key: 'redpacket',
  nextAt: function () { return Date.now() + (20 + Math.random() * 30) * 60000; },  // 20~50 分钟
  chance: function () { return 8; },
  enabled: function () { return settings.redPacketEnabled; },
  run: function (c) {
    if (typeof darkroomBlocks === 'function' && darkroomBlocks(c.id)) return;
    if (typeof emotionBlocksReply === 'function' && emotionBlocksReply(c.id)) return;
    if (_rpCountToday(c.id) >= RP_LIMIT_PER_DAY) return;    // 该梦角今日已满
    _rpBumpToday(c.id);
    var amt = _rpRandomAmount();
    setTimeout(function () {
      if (!contactAlive(c.id)) return;                      // 排队期间梦角被删
      if (typeof darkroomBlocks === 'function' && darkroomBlocks(c.id)) return;  // 排队期间被关进小黑屋
      if (typeof emotionBlocksReply === 'function' && emotionBlocksReply(c.id)) return;  // 排队期间被拉黑拒收
      addMessage({
        id: newId(), contactId: c.id, sender: 'partner', senderId: null,
        text: '恭喜发财，大吉大利', image: null, voice: null,
        timestamp: Date.now(), status: 'read', favorited: false,
        recalled: false, replyTo: null, type: 'redpacket', amount: amt
      });
    }, 900);                                                // chat 里也是延后 900ms 再投递
  }
});

// ---------- 对方拍一拍 / 撤回 / 状态（chat 同款事件） ----------
// TA的拍一拍：梦角拍用户。动作取「基础 + 该梦角专属」两级合并
function triggerPartnerPoke(pokeContactId, chatIdOverride) {
  var chatId = chatIdOverride || activeContactId;
  if (!chatId) return;
  if (typeof darkroomBlocks === 'function' && darkroomBlocks(chatId)) return;
  if (typeof emotionBlocksReply === 'function' && emotionBlocksReply(chatId)) return;
  var contact = contacts.find(function (c) { return c.id === chatId; }) || getActiveContact();
  if (!contact) return;
  var group = isGroupContact(contact) ? contact : null;
  var member = null;
  if (group) {
    _pruneGroupMutes(group, true);
    if (pokeContactId) {
      if (getGroupMemberIds(group).indexOf(pokeContactId) === -1) return;
      if (isGroupMemberMuted(group, pokeContactId)) return;
      member = memberById(pokeContactId);
    } else {
      var pokeCands = getGroupMemberIds(group).filter(function (id) {
        return !isGroupMemberMuted(group, id);
      });
      if (!pokeCands.length) return;
      member = memberById(randomOf(pokeCands));
    }
  } else {
    member = contact;
  }
  if (!member) return;
  var pool = pokesFor(member.id, 'partner');
  if (!pool.length) return;
  var action = randomOf(pool);
  var msg = {
    id: newId(), contactId: chatId, sender: 'system',
    senderId: group ? member.id : null,
    text: member.name + ' ' + action,
    timestamp: Date.now(), status: 'read', favorited: false, recalled: false,
    replyTo: null, type: 'system'
  };
  addMessage(msg);
  playSound('partner_poke');
  if (typeof notifyPoke === 'function') notifyPoke(chatId, member.name, action);
}

function triggerPartnerRecall(chatIdOverride) {
  var chatId = chatIdOverride || activeContactId;
  if (typeof darkroomBlocks === 'function' && darkroomBlocks(chatId)) return;
  if (typeof emotionBlocksReply === 'function' && emotionBlocksReply(chatId)) return;
  var list = (messagesByContact[chatId] || []);
  var contact = contacts.find(function (c) { return c.id === chatId; }) || null;
  var group = isGroupContact(contact) ? contact : null;
  var memberIds = null;
  if (group) {
    _pruneGroupMutes(group, true);
    memberIds = getGroupMemberIds(group);
    var hasUnmuted = memberIds.some(function (id) { return !isGroupMemberMuted(group, id); });
    if (!hasUnmuted) return;
  }
  for (var i = list.length - 1; i >= 0; i--) {
    if (list[i].sender === 'partner' && !list[i].recalled && list[i].type === 'normal') {
      // 群聊里被禁言 / 已移出成员的消息不能被 TA 撤回（群内动作同样受限）
      if (group && list[i].senderId) {
        if (memberIds.indexOf(list[i].senderId) === -1) continue;
        if (isGroupMemberMuted(group, list[i].senderId)) continue;
      }
      list[i].recalled = true;
      saveData();
      if (chatId === activeContactId) renderAllMessages();
      return;
    }
  }
  // 没有可撤回的对方消息 → 改为撤回你最近一条（全员禁言时上面已直接返回，不替成员执行动作）
  for (var j = list.length - 1; j >= 0; j--) {
    if (list[j].sender === 'user' && !list[j].recalled) {
      list[j].recalled = true;
      saveData();
      if (chatId === activeContactId) renderAllMessages();
      return;
    }
  }
}

// ---------- 梦角状态（状态字卡：基础 + 专属，每 30~60 分钟随机切换） ----------
var _statusTimer = null;

function statusPoolFor(contactId) {
  var out = [];
  var base = Array.isArray(statusLibrary) ? statusLibrary : [];
  var own = (contactId && Array.isArray(contactStatusPools[contactId])) ? contactStatusPools[contactId] : [];
  base.concat(own).forEach(function (s) {
    s = String(s == null ? '' : s).trim();
    if (s && out.indexOf(s) < 0) out.push(s);
  });
  return out;
}

function _statusRoll(contactId) {
  if (!contactId) return '';
  var pool = statusPoolFor(contactId);
  var rec = contactStatus[contactId] || (contactStatus[contactId] = {});
  var prev = rec.text || '';
  var next = pool.length ? randomOf(pool) : '';
  // 有不止一条时避免连续两次抽到同一条，否则看起来像没换
  var guard = 0;
  while (pool.length > 1 && next === prev && guard++ < 10) next = randomOf(pool);
  rec.text = next;
  rec.nextAt = Date.now() + randomBetween(30, 60) * 60000;
  return rec.text;
}

// 打开聊天时调用：到期 / 卡片被删 / 新加了卡但状态还空着 → 重抽，否则沿用
function _statusNeedsRoll(contactId) {
  var pool = statusPoolFor(contactId);
  var rec = contactStatus[contactId];
  if (!rec || !rec.nextAt || Date.now() >= rec.nextAt) return true;
  if (!rec.text && pool.length) return true;
  if (rec.text && pool.indexOf(rec.text) < 0) return true;
  return false;
}

function statusTextFor(contactId) {
  if (!contactId) return '';
  if (_statusNeedsRoll(contactId)) {
    _statusRoll(contactId);
    saveData();
  }
  return (contactStatus[contactId] && contactStatus[contactId].text) || '';
}

// 正在输入期间不要直接盖掉标题栏，先把待恢复的原文换掉
function _setStatusDom(text) {
  var el = DOMElements.chatHeadStatus;
  if (!el) return;
  // 小黑屋反省期间标题栏副标题固定显示「小黑屋里反省中…」，盖过状态卡刷新
  var ac = getActiveContact();
  if (ac && typeof darkroomSubtitleFor === 'function') {
    var dk = darkroomSubtitleFor(ac);
    if (dk) text = dk;
  }
  if (_typingSavedStatus !== null) _typingSavedStatus = text;
  else el.textContent = text;
}

function changePartnerStatus() {
  var c = getActiveContact();
  if (!c || isGroupContact(c)) return '';
  var text = _statusRoll(c.id);
  saveData();
  _setStatusDom(text);
  return text;
}

// 在字卡库里增删状态卡后调用：当前聊天如果正显示这张卡（或被删光），
// 立刻重抽 / 清空标题栏，不用等下一次 60 秒检查或重新打开聊天
function refreshActiveStatus() {
  if (!activeContactId) return;
  var c = getActiveContact();
  if (!c || isGroupContact(c)) return;
  if (_statusNeedsRoll(activeContactId)) {
    _setStatusDom(_statusRoll(activeContactId));
    saveData();
  }
}

// 每分钟检查一次：只更新当前打开的单聊，其他梦角等下次打开时补结算
function startStatusTimer() {
  if (_statusTimer) return;
  _statusTimer = setInterval(function () {
    if (!activeContactId) return;
    var c = getActiveContact();
    if (!c || isGroupContact(c)) return;
    if (_statusNeedsRoll(activeContactId)) {
      _setStatusDom(_statusRoll(activeContactId));
      saveData();
    }
  }, 60000);
}
window.startStatusTimer = startStatusTimer;
window.statusTextFor = statusTextFor;

// ---------- 正在输入（微信式：不插气泡，改标题栏） ----------
// 单聊：名字整行换成「对方正在输入…」（和微信一致）。
// 群聊：群名保留，副标题临时显示「小语正在输入…」，结束后恢复成员名单。
var _typingSavedStatus = null;   // 显示期间的副标题原文（null=未显示中）
var _typingSavedName = null;     // 显示期间的标题原文
function showTyping(memberContact) {
  if (!settings.typingIndicatorEnabled) return;
  if (typeof darkroomBlocks === 'function' && darkroomBlocks(activeContactId)) return;   // 小黑屋反省中不显示正在输入
  if (typeof emotionBlocksReply === 'function' && emotionBlocksReply(activeContactId)) return;   // 拉黑拒收中不显示正在输入
  var nameEl = DOMElements.chatHeadName;
  var el = DOMElements.chatHeadStatus;
  if (!nameEl || !el) return;
  var c = getActiveContact();
  var group = isGroupContact(c);
  if (_typingSavedStatus !== null) {
    // 群聊里从「已读」起先显示通用提示；确定发送人后补上成员名字
    if (group && memberContact && memberContact.name) el.textContent = memberContact.name + '正在输入…';
    return;   // 已在显示中
  }
  var text = settings.typingText || '对方正在输入…';

  _typingSavedName = nameEl.textContent || '';
  _typingSavedStatus = el.textContent || '';

  if (group) {
    var who = memberContact && memberContact.name ? memberContact.name : '';
    el.textContent = who ? who + '正在输入…' : text;
  } else {
    nameEl.textContent = text;
  }
  // 陪伴页同步：梦角正在输入时，陪伴页也显示同样的输入气泡
  try { if (typeof window._companionTypingHook === 'function') window._companionTypingHook(true, memberContact); } catch (e) {}
}

function hideTyping() {
  if (_typingSavedStatus === null) return;   // 没有保存值 → 保持不动
  if (DOMElements.chatHeadName && _typingSavedName !== null) {
    DOMElements.chatHeadName.textContent = _typingSavedName;
  }
  if (DOMElements.chatHeadStatus) {
    DOMElements.chatHeadStatus.textContent = _typingSavedStatus;
  }
  _typingSavedStatus = null;
  _typingSavedName = null;
  if (typeof emotionSyncUi === 'function') emotionSyncUi();
  try { if (typeof window._companionTypingHook === 'function') window._companionTypingHook(false); } catch (e) {}
}

// ---------- 主动发送（chat 节奏：开启后梦角按间隔主动找你） ----------
// 用「持久化的下一次截止时间 + 短 setTimeout 重新对齐」代替 setInterval：
//   - startAutoSend() 只是按已有截止时间重新挂定时器，不会重置倒计时；
//   - 回前台 / 启动 / 其它设置变化都不会把下一次主动消息往后推；
//   - 定时器被后台冻结、错过截止时间时，回到前台立刻补发一次，再对齐到后续整点节奏；
//   - 截止时间同时交给原生闹钟排期（见 notify.js buildNativeAlarmItems），前后台共享同一节奏。
var _autoSendTimer = null;

function _autoSendIntervalMs() {
  var minutes = Number(settings && settings.autoSendInterval);
  if (!isFinite(minutes) || minutes <= 0) minutes = 5;
  minutes = Math.max(1, Math.min(180, minutes));
  return Math.round(minutes * 60000);
}

function _persistAutoSendSettings() {
  try {
    if (window.__kismetDataReady && typeof saveData === 'function') saveData();
  } catch (e) {}
}

function _armAutoSendTimer() {
  if (_autoSendTimer) { clearTimeout(_autoSendTimer); _autoSendTimer = null; }
  if (!settings || !settings.autoSendEnabled) return;
  var due = Number(settings.autoSendNextAt) || 0;
  if (!(due > 0)) return;
  var delay = Math.max(0, due - Date.now());
  // setTimeout 的上限约 24.8 天；主动发送间隔最长 3 小时，这里仍做一次保护
  if (delay > 2147483647) delay = 2147483647;
  _autoSendTimer = setTimeout(_onAutoSendTimer, delay);
}

function _onAutoSendTimer() {
  _autoSendTimer = null;
  if (!settings || !settings.autoSendEnabled) return;
  // 原生待补队列正在补投递：等它先落地（里面可能已有后台闹钟发出的主动消息），
  // 避免同一次到点既补原生消息又由页面重复发一条。
  if ((Number(window.__kisDrainingNative) || 0) > 0) {
    _autoSendTimer = setTimeout(_onAutoSendTimer, 100);
    return;
  }
  var now = Date.now();
  var interval = _autoSendIntervalMs();
  var due = Number(settings.autoSendNextAt) || 0;
  if (!(due > 0) || due > now + interval + 1000) {
    settings.autoSendNextAt = now + interval;
    _persistAutoSendSettings();
    _armAutoSendTimer();
    return;
  }
  // 浏览器偶尔会提前几毫秒触发定时器：等到真正到点再发
  if (now + 250 < due) {
    _armAutoSendTimer();
    return;
  }

  // 小黑屋：还有可发字卡的梦角、但全都正在反省时暂停主动发送——不推进截止时间，
  // 释放时由 darkroom 调 startAutoSend() 立刻接上；这里只挂一个 60 秒兜底重试。
  var anyPool = false, anyEligible = false;
  contacts.forEach(function (c) {
    if (!c || isGroupContact(c)) return;
    var hasPool = false;
    try { hasPool = (poolFor(c.id) || []).length > 0; } catch (e) {}
    if (!hasPool) return;
    anyPool = true;
    if (!(typeof darkroomBlocks === 'function' && darkroomBlocks(c.id)) &&
        !(typeof emotionBlocksReply === 'function' && emotionBlocksReply(c.id))) anyEligible = true;
  });
  if (anyPool && !anyEligible) {
    if (_autoSendTimer) { clearTimeout(_autoSendTimer); _autoSendTimer = null; }
    _autoSendTimer = setTimeout(_onAutoSendTimer, 60000);
    return;
  }

  // 以原定截止时间为基准推算下一次，避免执行耗时/短暂卡顿让间隔越拖越长；
  // 若已经错过多个周期（例如页面被冻结），只补发这一次，下一次直接对齐到未来的整点节奏。
  var next = due + interval;
  if (next <= now) {
    next = due + (Math.floor((now - due) / interval) + 1) * interval;
  }
  settings.autoSendNextAt = next;

  try { runAutoSend(); } catch (e) { console.warn('[autoSend] 主动发送失败:', e); }
  _persistAutoSendSettings();
  _armAutoSendTimer();
  // 页面在前台时通知原生把下一格挪到新的截止时间（带前台保护间隔），
  // 防止旧的闹钟在页面刚发完后又触发一次。即使这一轮没有可发字卡，
  // 截止时间也已经推进，同样要同步，避免原生仍按旧时间排期。
  try {
    if (window.PushBridge && typeof PushBridge.isNative === 'function' && PushBridge.isNative()
        && typeof notifySyncNativeAlarms === 'function') {
      notifySyncNativeAlarms();
    }
  } catch (e) {}
}

function startAutoSend(reset) {
  if (_autoSendTimer) { clearTimeout(_autoSendTimer); _autoSendTimer = null; }
  if (!settings) return;
  if (!settings.autoSendEnabled) {
    if (settings.autoSendNextAt) {
      settings.autoSendNextAt = 0;
      _persistAutoSendSettings();
    }
    return;
  }
  var now = Date.now();
  var interval = _autoSendIntervalMs();
  var due = Number(settings.autoSendNextAt) || 0;
  // 首次开启 / 旧版本没有截止时间 / 时钟大幅回拨导致截止时间异常偏远：从现在起算一个完整间隔
  if (reset === true || !(due > 0) || !isFinite(due) || due > now + interval + 1000) {
    due = now + interval;
    settings.autoSendNextAt = due;
    _persistAutoSendSettings();
  }
  _armAutoSendTimer();
}

function stopAutoSend() {
  if (_autoSendTimer) { clearTimeout(_autoSendTimer); _autoSendTimer = null; }
}

// 主动发送开关 / 间隔改变时调用：按最新设置重新起算下一次（而不是沿用旧节奏）
var _autoSendNativeSyncTimer = null;
function autoSendResetSchedule() {
  if (!settings) return;
  stopAutoSend();
  if (!settings.autoSendEnabled) {
    settings.autoSendNextAt = 0;
    _persistAutoSendSettings();
  } else {
    settings.autoSendNextAt = Date.now() + _autoSendIntervalMs();
    _persistAutoSendSettings();
    startAutoSend();
  }
  // 拖动间隔滑条会连续触发 input，合并成一次原生排期同步，避免拖一下打几十次桥；
  // 若中途立刻切后台，app.js 的 visibilitychange 会用最新截止时间强制同步，不受影响。
  if (_autoSendNativeSyncTimer) clearTimeout(_autoSendNativeSyncTimer);
  _autoSendNativeSyncTimer = setTimeout(function () {
    _autoSendNativeSyncTimer = null;
    try {
      if (typeof notifySyncNativeAlarms === 'function') notifySyncNativeAlarms();
    } catch (e) {}
  }, 120);
}

// 原生补投递看到「后台闹钟已经按点发出的主动消息」时，把 JS 侧截止时间推进到其后，
// 防止回到前台后同一次节奏被页面再补发一条。
function autoSendNoteDelivered(at) {
  if (!settings || !settings.autoSendEnabled) return false;
  var due = Number(settings.autoSendNextAt) || 0;
  if (!(due > 0)) return false;
  at = Number(at) || 0;
  if (!(at > 0)) return false;
  // 比当前截止时间早很多：说明是更早一次节奏遗留的补投递，不应再推后当前排期
  if (at + 5000 < due) return false;
  var interval = _autoSendIntervalMs();
  var now = Date.now();
  var ref = Math.max(at, now);
  var next = due + interval;
  if (next <= ref) {
    next = due + (Math.floor((ref - due) / interval) + 1) * interval;
  }
  settings.autoSendNextAt = next;
  _persistAutoSendSettings();
  return true;
}

window.startAutoSend = startAutoSend;
window.stopAutoSend = stopAutoSend;
window.autoSendResetSchedule = autoSendResetSchedule;
window.autoSendNoteDelivered = autoSendNoteDelivered;
window._autoSendIntervalMs = _autoSendIntervalMs;

function runAutoSend() {
  if (!settings || !settings.replyEnabled) return false;
  // 只从「当前有可发字卡」的单聊里抽：以前先随机抽一位再检查字卡池，
  // 抽到空池梦角就整轮直接跳过，表现为开启主动发送却有时不触发。
  var singles = contacts.filter(function (c) {
    if (!c || isGroupContact(c)) return false;
    if (typeof darkroomBlocks === 'function' && darkroomBlocks(c.id)) return false;
    if (typeof emotionBlocksReply === 'function' && emotionBlocksReply(c.id)) return false;
    try { return (poolFor(c.id) || []).length > 0; } catch (e) { return false; }
  });
  if (!singles.length) return false;
  var c = randomOf(singles);
  var pool = poolFor(c.id);
  if (!pool.length) return false;

  var sendOne = function () {
    var text = randomOf(pool);
    // 表情混入：和正常回复一样，开启后 20% 概率补发一条字卡库表情包（对齐 chat）
    var sPool = stickersFor(c.id);
    var sticker = (settings.emojiMixEnabled && sPool.length && Math.random() < 0.2)
      ? randomOf(sPool) : null;
    var msg = {
      id: newId(),
      contactId: c.id,
      sender: 'partner',
      senderId: c.id,
      text: text,
      image: null,
      voice: null,
      timestamp: Date.now(),
      status: 'read',
      favorited: false,
      recalled: false,
      replyTo: null,
      type: 'normal'
    };
    // addMessage 自动处理：正在看该会话 → 渲染；否则 → 未读角标
    addMessage(msg);
    playSound('partner_message');
    if (sticker) {
      setTimeout(function () {
        deliverPartnerSticker(sticker, c.id, c.id);
      }, Math.round(randomBetween(400, 1000)));
    }
  };
  sendOne();
  // 15% 概率连发第二条（chat 主动发送的"发送条数"）
  if (Math.random() < 0.15) {
    setTimeout(function () {
      if (typeof contactAlive === 'function' && !contactAlive(c.id)) return;
      sendOne();
    }, randomBetween(1200, 3000));
  }
  return true;
}
