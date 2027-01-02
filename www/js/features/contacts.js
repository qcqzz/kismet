/* ============ 字卡传讯 · 梦角列表（仿微信会话列表，联系人统称"梦角"） ============ */

function groupAvatarHtml(c) {
  // 群头像只由用户手动设置：自定义图优先，否则固定默认群头像；
  // 不再拼接成员头像（成员头像自动更换时群头像不会跟着变）。
  var custom = !!(typeof groupAvatarImage === 'function' && groupAvatarImage(c));
  return '<div class="contact-avatar group-ava' + (custom ? ' has-custom' : '') + '">' +
    avatarHtml(contactAvatar(c)) + '</div>';
}

function renderContactList() {
  var list = DOMElements.contactList;
  if (!list) return;

  var keyword = (DOMElements.contactSearch && DOMElements.contactSearch.value || '').trim();
  var shown = contacts.filter(function (c) {
    return !keyword || c.name.indexOf(keyword) !== -1;
  });

  if (shown.length === 0) {
    list.innerHTML = '<div class="empty-state"><div class="es-icon"><i class="fas fa-comment-dots"></i></div><div class="es-title">' +
      (keyword ? '没有匹配的梦角' : '还没有梦角，点右上角＋新建') + '</div></div>';
    return;
  }

  // 按最近消息时间倒序
  shown.sort(function (a, b) { return (b.lastTime || 0) - (a.lastTime || 0); });

  list.innerHTML = '';
  shown.forEach(function (c) {
    var msgs = messagesByContact[c.id] || [];
    var last = msgs[msgs.length - 1];
    var group = isGroupContact(c);
    var preview = '还没有消息';
    if (last) {
      var who = '';
      if (group && last.sender === 'partner') {
        var m = last.senderId ? memberById(last.senderId) : null;
        who = (m ? m.name : '梦角') + ': ';
      }
      if (last.recalled) preview = (last.sender === 'user' ? '你' : '对方') + '撤回了一条消息';
      else if (last.type === 'system') preview = last.text;
      else if (last.type === 'redpacket') preview = who + '[红包]';
      else if (last.type === 'invite') {
        var _id = last.inviteData || {};
        preview = who + '[' + (_id.kind === 'cinema' ? '观影邀请' : (_id.kind === 'music' ? '一起听' : '游戏邀请')) + ']';
      }
      else if (last.type === 'reverse-questionnaire') preview = who + '[反向问卷] ' + (last.rqTitle || last.text || '');
      else if (last.type === 'reverse-result') preview = '我: [问卷结果] ' + (last.rqTitle || last.text || '');
      else if (last.type === 'inspire-ask') preview = who + '[学语] ' + (last.text || '');
      else if (last.image) preview = who + '[图片]';
      else if (last.voice) preview = who + '[语音]';
      else preview = (last.sender === 'user' ? '我: ' : who) + last.text;
    }

    var row = document.createElement('div');
    row.className = 'contact-row';
    row.innerHTML =
      (group ? groupAvatarHtml(c) : '<div class="contact-avatar">' + avatarHtml(contactAvatar(c)) + '</div>') +
      '<div class="contact-mid">' +
        '<div class="contact-name">' + escapeHtml(c.name) + '</div>' +
        '<div class="contact-last">' + escapeHtml(preview) + '</div>' +
      '</div>' +
      '<div class="contact-right">' +
        '<span class="contact-time">' + contactTimeLabel(c.lastTime) + '</span>' +
        (c.unread ? '<span class="contact-unread">' + c.unread + '</span>' : '') +
      '</div>';
    row.addEventListener('click', function () { openChat(c.id); });
    list.appendChild(row);
  });
}

function openChat(contactId) {
  // 独占守护：被某位梦角独占时，不能私聊其他梦角（群聊默认放行）
  if (typeof emotionGuardOpenChat === 'function' && emotionGuardOpenChat(contactId) === false) return;
  var prevContactId = activeContactId;
  // 陪伴页是全屏覆盖层。陪伴中点其他梦角的通知/横幅时，如果只改 activeContactId，
  // 陪伴页还停在原来的梦角上面，后续回复会发错人；这里先正常结束当前陪伴，
  // 再进入通知指向的那位梦角。
  try {
    var compCid = (window.CompanionFeature && typeof window.CompanionFeature.getActiveContactId === 'function')
      ? window.CompanionFeature.getActiveContactId() : null;
    if (compCid && compCid !== contactId
        && typeof window.CompanionFeature.closePage === 'function') {
      window.CompanionFeature.closePage();
    }
  } catch (e) {}

  activeContactId = contactId;
  var contact = getActiveContact();
  // 群聊到期禁言先恢复并补系统提示，再渲染头部与消息
  if (isGroupContact(contact) && typeof _pruneGroupMutes === 'function') {
    _pruneGroupMutes(contact, true);
  }

  // 小黑屋：先结算已到期的黑屋（可能刚过期，需要在活动 tick 之前放出来并重排）
  if (typeof darkroomTick === 'function') darkroomTick();
  // 梦角各自独立的概率活动：头像/背景自主更换、红包、来电、主动来信（每位梦角各自排期）
  if (typeof partnerActivityTick === 'function') partnerActivityTick();
  // 信件状态推进：送达 / 到点回信
  if (typeof envelopeTick === 'function') envelopeTick();

  // 清除未读
  contact.unread = 0;
  saveData();
  updateNavBadge();
  // 消息在聊天里已经读过了，顺手把通知栏里这位梦角的旧通知清掉；
  // 否则通知还挂着，点回来却看不到任何新消息。
  try {
    if (window.PushBridge && typeof PushBridge.cancelForContact === 'function') {
      PushBridge.cancelForContact(contactId);
    }
  } catch (e) {}

  // 切会话时先收掉上一位的「正在输入…」，否则上一条回复结束时
  // hideTyping 会把上一位的状态写进新会话的标题栏
  if (typeof hideTyping === 'function') hideTyping();

  // 引用的是上一位梦角的消息。切到别的梦角后必须清掉，
  // 否则下一条消息会把别人的引用一起带过去。
  if (prevContactId && prevContactId !== contactId
      && typeof hideReplyPreview === 'function') {
    hideReplyPreview();
  }

  // 更新聊天头部
  DOMElements.chatHeadName.textContent = contact.name;
  if (isGroupContact(contact)) {
    DOMElements.chatHeadStatus.textContent = groupMemberNamesText(contact);
  } else {
    var dkSub = (typeof darkroomSubtitleFor === 'function') ? darkroomSubtitleFor(contact) : '';
    var emoSub = (typeof emotionSubtitleFor === 'function') ? emotionSubtitleFor(contact) : '';
    DOMElements.chatHeadStatus.textContent = emoSub || dkSub || ((typeof statusTextFor === 'function')
      ? statusTextFor(contactId) : '');
  }
  showView('chat');
  // 群聊禁言提示条（全员禁言 / 个别成员禁言）与到期自动恢复定时器
  if (typeof syncGroupMuteUi === 'function') {
    syncGroupMuteUi(isGroupContact(contact) ? contact : null);
  }
  // 小黑屋提示条 / 倒计时 / 副标题
  if (typeof darkroomSyncUi === 'function') darkroomSyncUi();
  // 反向小黑屋：进入正在关人的梦角聊天时盖上全屏遮罩
  if (typeof reverseDarkroomSyncUi === 'function') reverseDarkroomSyncUi();
  // 情绪玩法：拉黑拒收 / 独占守护的聊天页横幅与状态提示
  if (typeof emotionSyncUi === 'function') emotionSyncUi();
  // 每位梦角的气泡样式各自独立，切到谁就套谁的
  if (typeof applyChatBackground === 'function') applyChatBackground(contactId);
  if (typeof applyBubbleCss === 'function') applyBubbleCss(contactId);
  renderAllMessages();
  if (typeof hideAllPopups === 'function') hideAllPopups();
  // 回到会话时如果还有未发出的回复且已读回执已显示，继续显示「正在输入」
  if (typeof _replyTypingSync === 'function') _replyTypingSync(contactId, false);
}

function initContacts() {
  // ＋ → 新建梦角 / 发起群聊
  document.getElementById('btn-add-contact').addEventListener('click', function () {
    showSheet('添加', [
      { label: '<i class="fas fa-user-plus"></i> 新建梦角', act: 'new' },
      { label: '<i class="fas fa-users"></i> 发起群聊', act: 'group' },
      { label: '取消', act: 'cancel', cancel: true }
    ], function (act) {
      if (act === 'new') createNewContact();
      else if (act === 'group') openGroupCreateModal();
    });
  });

  DOMElements.contactSearch.addEventListener('input', renderContactList);

  document.getElementById('btn-chat-back').addEventListener('click', function () {
    hideTyping();
    showView('contacts');
    renderContactList();
    if (typeof updateNavBadge === 'function') updateNavBadge();
  });

  // 聊天页右上角 ⋯ → 梦角资料次级页（contactinfo.js）
  document.getElementById('btn-chat-info').addEventListener('click', function () {
    if (typeof openContactInfo === 'function') openContactInfo();
  });

  // 群聊禁言提示条：点击进入群成员页管理禁言
  var muteBanner = document.getElementById('chat-mute-banner');
  if (muteBanner) {
    muteBanner.addEventListener('click', function () {
      var c = getActiveContact();
      if (!isGroupContact(c)) return;
      if (typeof openContactInfo === 'function') openContactInfo();
      if (typeof renderContactInfo === 'function') renderContactInfo('members');
    });
  }
}

function createNewContact() {
  promptModal('新建梦角', '给对方起个名字', '', function (name) {
    if (!name) return;
    var c = {
      id: 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      type: 'dream',
      name: name,
      handle: '',              // 第二页资料卡名字下面的 @，空 = 跟随昵称
      avatar: '',              // 头像只认图库，图库空 = 灰色占位图；上传第一张会自动换上
      signature: '',
      unread: 0,
      lastTime: 0
    };
    contacts.push(c);
    messagesByContact[c.id] = [];
    contactAvatars[c.id] = [];
    // 同步在字卡库生成该梦角的专属分区（初始为空，由用户自定义导入）
    contactReplyPools[c.id] = [];
    saveData();
    // 清掉列表搜索词，否则新梦角可能被过滤掉，看着像没建成
    if (DOMElements.contactSearch) DOMElements.contactSearch.value = '';
    renderContactList();
    if (typeof _resetDreamSign === 'function') _resetDreamSign();
    toast('已创建梦角「' + name + '」');
    // 直接进入新梦角的聊天：有明确的界面变化，也不会在长列表里找不到新建的那一位
    openChat(c.id);
  });
}

// ---------- 发起群聊（多选梦角） ----------
function openGroupCreateModal() {
  var singles = contacts.filter(function (c) { return !isGroupContact(c); });
  if (!singles.length) { toast('先新建一位梦角，再发起群聊'); return; }

  var mask = document.createElement('div');
  mask.className = 'modal-mask';
  mask.innerHTML =
    '<div class="modal-box gc-box">' +
      '<div class="m-title">发起群聊</div>' +
      '<input type="text" id="gc-name" placeholder="群聊名称（留空自动取名）">' +
      '<div class="gc-list">' +
        singles.map(function (c) {
          return '<label class="gc-item">' +
            '<input type="checkbox" value="' + c.id + '">' +
            '<span class="gc-ava">' + avatarHtml(contactAvatar(c)) + '</span>' +
            '<span class="gc-nm">' + escapeHtml(c.name) + '</span>' +
          '</label>';
        }).join('') +
      '</div>' +
      '<div class="m-actions">' +
        '<button class="m-btn-cancel">取消</button>' +
        '<button class="m-btn-ok">创建群聊</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(mask);
  mask.querySelector('.m-btn-cancel').onclick = function () { mask.remove(); };
  mask.querySelector('.m-btn-ok').onclick = function () {
    var picked = Array.prototype.slice.call(mask.querySelectorAll('input[type=checkbox]:checked'))
      .map(function (el) { return el.value; });
    if (picked.length < 1) { toast('至少选择一位梦角'); return; }
    var name = mask.querySelector('#gc-name').value.trim();
    if (!name) {
      name = picked.map(function (id) { var m = memberById(id); return m ? m.name : ''; })
        .filter(Boolean).slice(0, 3).join('、') + (picked.length > 3 ? ' 等' : '') + '的群';
    }
    var g = {
      id: 'g_' + Date.now(),
      type: 'group',
      name: name,
      members: picked,
      avatar: '',
      signature: '',
      unread: 0,
      lastTime: 0
    };
    contacts.push(g);
    messagesByContact[g.id] = [{ id: newId(), contactId: g.id, sender: null, type: 'system',
      text: '你创建了群聊「' + name + '」', timestamp: Date.now(), status: 'read',
      favorited: false, recalled: false, replyTo: null }];
    saveData();
    mask.remove();
    renderContactList();
    toast('群聊「' + name + '」已创建');
    openChat(g.id);
  };
}

// ---------- 群成员管理（增加 / 移出，保留历史消息，至少保留 1 位） ----------
function addGroupSystemMessage(group, text) {
  if (!group || !text) return;
  addMessage({
    id: newId(), contactId: group.id, sender: null, type: 'system',
    text: text, timestamp: Date.now(), status: 'read',
    favorited: false, recalled: false, replyTo: null
  });
}

// 成员变动后同步聊天头部副标题和会话列表；正在输入中则更新结束后要恢复的原文
function _refreshGroupUi(group) {
  if (!group) return;
  if (activeContactId === group.id && DOMElements.chatHeadStatus) {
    var names = groupMemberNamesText(group);
    if (typeof _typingSavedStatus !== 'undefined' && _typingSavedStatus !== null) {
      _typingSavedStatus = names;
    } else {
      DOMElements.chatHeadStatus.textContent = names;
    }
  }
  if (typeof renderContactList === 'function') renderContactList();
  if (typeof syncGroupMuteUi === 'function') syncGroupMuteUi(group);
}

function addGroupMembers(group, ids) {
  if (!isGroupContact(group) || !Array.isArray(ids) || !ids.length) return 0;
  var current = getGroupMemberIds(group);
  var added = [];
  ids.forEach(function (id) {
    var m = memberById(id);
    if (!m || isGroupContact(m) || current.indexOf(id) !== -1) return;
    current.push(id);
    added.push(m);
  });
  if (!added.length) return 0;
  group.members = current;
  var names = added.map(function (m) { return m.name || '梦角'; }).join('、');
  addGroupSystemMessage(group, '你邀请 ' + names + ' 加入了群聊');
  _refreshGroupUi(group);
  return added.length;
}

function removeGroupMember(group, id) {
  if (!isGroupContact(group)) return false;
  var current = getGroupMemberIds(group);
  if (current.indexOf(id) === -1) return false;
  if (current.length <= 1) { toast('群聊至少保留 1 位成员'); return false; }
  var m = memberById(id);
  group.members = current.filter(function (x) { return x !== id; });
  // 移出群聊时自动清除该成员的禁言状态与管理员身份
  if (group.mutedMembers && typeof group.mutedMembers === 'object') delete group.mutedMembers[id];
  if (group.adminMuted && typeof group.adminMuted === 'object') delete group.adminMuted[id];
  if (Array.isArray(group.adminIds)) group.adminIds = group.adminIds.filter(function (x) { return x !== id; });
  addGroupSystemMessage(group, '你将 ' + ((m && m.name) || '成员') + ' 移出了群聊');
  _refreshGroupUi(group);
  return true;
}

// ---------- 群聊禁言操作（单个成员 / 全员；管理员禁言） ----------
function muteGroupMember(group, id, until, label) {
  if (!isGroupContact(group)) return false;
  if (getGroupMemberIds(group).indexOf(id) === -1) return false;
  if (typeof _pruneGroupMutes === 'function') _pruneGroupMutes(group, true);
  // 管理员施加的禁言不能通过重新禁言覆盖成可手动解除
  if (isGroupMemberMutedByAdmin(group, id) && _isMuteActive(getMemberMuteUntil(group, id))) return false;
  var u = _muteUntilOf(until);
  if (u === null) u = 0;
  _groupMutedMap(group)[id] = u;
  if (group.adminMuted && typeof group.adminMuted === 'object') {
    delete group.adminMuted[id];
    if (!Object.keys(group.adminMuted).length) delete group.adminMuted;
  }
  var m = memberById(id);
  var name = (m && m.name) || '成员';
  addGroupSystemMessage(group, '你将 ' + name + ' 禁言了 ' + (label || _muteUntilText(u)));
  _refreshGroupUi(group);
  return true;
}

function unmuteGroupMember(group, id) {
  if (!isGroupContact(group)) return false;
  var map = _groupMutedMap(group);
  if (!Object.prototype.hasOwnProperty.call(map, id)) return false;
  // 管理员施加的禁言不能手动解除，只能到期自动恢复
  if (isGroupMemberMutedByAdmin(group, id) && _isMuteActive(getMemberMuteUntil(group, id))) return false;
  delete map[id];
  if (group.adminMuted && Object.prototype.hasOwnProperty.call(group.adminMuted, id)) delete group.adminMuted[id];
  var m = memberById(id);
  addGroupSystemMessage(group, ((m && m.name) || '成员') + ' 的禁言已解除');
  _refreshGroupUi(group);
  return true;
}

function setGroupAllMute(group, until, label) {
  if (!isGroupContact(group)) return false;
  if (typeof _pruneGroupMutes === 'function') _pruneGroupMutes(group, true);
  var u = _muteUntilOf(until);
  if (u === null) u = 0;
  group.muteAllUntil = u;
  addGroupSystemMessage(group, '你开启了全员禁言（' + (label || _muteUntilText(u)) + '）');
  _refreshGroupUi(group);
  return true;
}

function clearGroupAllMute(group) {
  if (!isGroupContact(group)) return false;
  if (!Object.prototype.hasOwnProperty.call(group, 'muteAllUntil')) return false;
  delete group.muteAllUntil;
  addGroupSystemMessage(group, '全员禁言已解除');
  _refreshGroupUi(group);
  return true;
}

// ---------- 群内管理员身份 ----------
function setGroupAdmin(group, id, makeAdmin) {
  if (!isGroupContact(group)) return false;
  if (!id || getGroupMemberIds(group).indexOf(id) === -1) return false;
  var list = groupAdminIds(group);
  var has = list.indexOf(id) !== -1;
  var next = !!makeAdmin;
  if (has === next) return false;
  if (next) list.push(id);
  else list = list.filter(function (x) { return x !== id; });
  group.adminIds = list;
  var m = memberById(id);
  var name = (m && m.name) || '成员';
  addGroupSystemMessage(group, next ? ('你将 ' + name + ' 设为管理员') : ('你取消了 ' + name + ' 的管理员身份'));
  _refreshGroupUi(group);
  return true;
}

// 管理员禁言其他成员：写入与手动禁言相同的 mutedMembers，并用 adminMuted 标记不可手动解除
function adminMuteGroupMember(group, adminId, targetId, until, label) {
  if (!isGroupContact(group)) return false;
  if (!isGroupAdmin(group, adminId)) return false;
  var memberIds = getGroupMemberIds(group);
  if (memberIds.indexOf(adminId) === -1) return false;
  if (isGroupMemberMuted(group, adminId)) return false;
  if (!targetId || targetId === adminId || memberIds.indexOf(targetId) === -1) return false;
  if (isGroupMemberMuted(group, targetId)) return false;
  var u = _muteUntilOf(until);
  if (u === null || u <= Date.now()) return false;
  _groupMutedMap(group)[targetId] = u;
  _groupAdminMutedMap(group)[targetId] = true;
  var admin = memberById(adminId);
  var target = memberById(targetId);
  addGroupSystemMessage(group, ((admin && admin.name) || '管理员') + ' 将 ' +
    ((target && target.name) || '成员') + ' 禁言了 ' + (label || _muteUntilText(u)));
  _refreshGroupUi(group);
  return true;
}

// 管理员禁言用户：只对所在群生效，不能手动解除，到期自动恢复
function adminMuteGroupUser(group, adminId, until, label) {
  if (!isGroupContact(group)) return false;
  if (!isGroupAdmin(group, adminId)) return false;
  if (getGroupMemberIds(group).indexOf(adminId) === -1) return false;
  if (isGroupMemberMuted(group, adminId)) return false;
  if (isGroupUserMuted(group)) return false;
  var u = _muteUntilOf(until);
  if (u === null || u <= Date.now()) return false;
  group.userMuteUntil = u;
  group.userMutedBy = adminId;
  var admin = memberById(adminId);
  addGroupSystemMessage(group, ((admin && admin.name) || '管理员') + ' 将你禁言了 ' + (label || _muteUntilText(u)));
  _refreshGroupUi(group);
  return true;
}

function _groupAdminMuteTargets(group, adminId) {
  var targets = [];
  getGroupMemberIds(group).forEach(function (id) {
    if (id === adminId) return;
    if (isGroupMemberMuted(group, id)) return;
    targets.push({ kind: 'member', id: id });
  });
  if (!isGroupUserMuted(group)) targets.push({ kind: 'user' });
  return targets;
}

// 管理员回复互动后的概率触发：每次机会在 3%~10% 之间随机取本次概率，
// 命中后随机禁言一位其他未禁言成员或用户，时长从 10 分钟~6 小时中随机。
function _maybeGroupAdminMute(group, adminId, chatId) {
  if (!isGroupContact(group) || !adminId) return false;
  if (!contacts.some(function (c) { return c && c.id === group.id; })) return false;
  if (typeof _pruneGroupMutes === 'function') _pruneGroupMutes(group, true);
  if (!isGroupAdmin(group, adminId)) return false;
  if (getGroupMemberIds(group).indexOf(adminId) === -1) return false;
  if (isGroupMemberMuted(group, adminId)) return false;
  var targets = _groupAdminMuteTargets(group, adminId);
  if (!targets.length) return false;
  var chance = randomBetween(GROUP_ADMIN_MUTE_CHANCE_MIN, GROUP_ADMIN_MUTE_CHANCE_MAX);
  if (Math.random() * 100 >= chance) return false;
  var target = randomOf(targets);
  var dur = randomOf(GROUP_MUTE_DURATIONS);
  if (!dur) return false;
  var until = Date.now() + dur.minutes * 60000;
  var admin = memberById(adminId);
  var adminName = (admin && admin.name) || '管理员';
  var ok = false;
  if (target.kind === 'user') {
    ok = adminMuteGroupUser(group, adminId, until, dur.label);
    if (ok && activeContactId === group.id) {
      toast(adminName + ' 将你禁言了（' + dur.label + '）');
    }
  } else {
    ok = adminMuteGroupMember(group, adminId, target.id, until, dur.label);
    if (ok && activeContactId === group.id) {
      var tm = memberById(target.id);
      toast(adminName + ' 将 ' + ((tm && tm.name) || '成员') + ' 禁言了（' + dur.label + '）');
    }
  }
  if (ok) {
    var ciView = document.getElementById('view-contactinfo');
    if (activeContactId === group.id && typeof _ciSub !== 'undefined' && _ciSub === 'members'
        && ciView && ciView.classList.contains('active') && typeof renderContactInfo === 'function') {
      renderContactInfo('members');
    }
  }
  return ok;
}

// 梦角/群聊的操作集合（梦角资料页「聊天设置」分组逐行调用）
function chatInfoAction(act) {
  var contact = getActiveContact();
  if (!contact) return;
  var group = isGroupContact(contact);
  // 操作后重绘梦角资料页（改名/换头像/清空后副标题与统计会变）
  var refresh = function () {
    if (typeof renderContactInfo === 'function') renderContactInfo();
  };

  if (act === 'favs') {
    _settingsReturnView = 'contactinfo';      // 记住来路，返回时回梦角资料页而不是主页
    showView('settings');
    renderSettings('favs');
  } else if (act === 'pool') {
    _settingsReturnView = 'contactinfo';
    showView('settings');
    renderSettings('pool:' + contact.id);
  } else if (act === 'members') {
    // 群成员管理页（资料页三级页）：可查看成员、邀请新成员、移出成员
    if (typeof renderContactInfo === 'function') {
      renderContactInfo('members');
    } else {
      var ids = getGroupMemberIds(contact);
      showSheet('群成员（' + ids.length + '）', ids.map(function (id) {
        var m = memberById(id);
        return { label: m ? (avatarText(contactAvatar(m), ' ') + ' ' + m.name) : '已删除', act: 'm_' + id };
      }).concat([{ label: '取消', act: 'cancel', cancel: true }]), function (ma) {
        if (ma.indexOf('m_') === 0) openChat(ma.slice(2));
      });
    }
  } else if (act === 'rename') {
    promptModal(group ? '修改群聊名称' : '修改昵称', '', contact.name, function (v) {
      if (!v) return;
      contact.name = v;
      saveData();
      DOMElements.chatHeadName.textContent = v;
      renderContactList();
      refresh();
      if (typeof renderHome === 'function') renderHome();
      toast('已修改');
    });
  } else if (act === 'handle') {
    // 第二页资料卡名字下面的 @ 用户名；留空就跟随昵称
    promptModal('修改用户名', '显示在资料卡名字下面，留空跟随昵称', contact.handle || contact.name, function (v) {
      contact.handle = String(v || '').trim().replace(/^@+/, '');
      saveData();
      refresh();
      if (typeof renderHome === 'function') renderHome();
      toast('已修改');
    });
  } else if (act === 'clear') {
    confirmModal('清空聊天记录', '将清空与「' + contact.name + '」的全部聊天记录，确定吗？', function () {
      messagesByContact[contact.id] = [];
      // 完整记录归档也要一起删，否则重开 App 会把清掉的记录合并回来
      if (typeof dropMessageArchive === 'function') dropMessageArchive(contact.id);
      if (typeof moodDropRecalls === 'function') moodDropRecalls(contact.id);
      // 通知账本里属于该会话的已排期 / 待补录 / 归档记录同步清掉
      if (typeof notifyPurgeContactLedger === 'function') {
        try { notifyPurgeContactLedger(contact.id, { reason: 'clear' }); } catch (e) {}
      }
      saveData();
      // 清空后重新同步原生排期，避免旧闹钟继续为这个会话弹通知
      try { if (typeof notifySyncNativeAlarms === 'function') notifySyncNativeAlarms(true); } catch (e) {}
      renderAllMessages();
      refresh();
      toast('已清空');
    }, { danger: true });
  } else if (act === 'del') {
    confirmModal(group ? '解散群聊' : '删除梦角',
      group
        ? '将解散「' + contact.name + '」并删除群聊记录（各位梦角保留）'
        : '将删除「' + contact.name + '」、其全部聊天记录与专属字卡库，确定吗？',
      function () {
        contacts = contacts.filter(function (c) { return c.id !== contact.id; });
        // 删除梦角后，把 TA 从所有群聊成员名单里清掉，避免留下失效成员
        contacts.forEach(function (x) {
          if (isGroupContact(x) && Array.isArray(x.members)) {
            x.members = x.members.filter(function (mid) { return mid !== contact.id; });
          }
          if (isGroupContact(x) && x.mutedMembers && typeof x.mutedMembers === 'object') {
            delete x.mutedMembers[contact.id];
          }
          if (isGroupContact(x) && x.adminMuted && typeof x.adminMuted === 'object') {
            delete x.adminMuted[contact.id];
          }
          if (isGroupContact(x) && Array.isArray(x.adminIds)) {
            x.adminIds = x.adminIds.filter(function (mid) { return mid !== contact.id; });
          }
        });
        purgeContactData(contact.id, contact);
        // 删掉最后一位联系人后内存里已经没有主数据：明确标记为用户主动清空，
        // 否则主数据写保护会把这次删除当成「空存档」拦下来，删不掉。
        if (!contacts.length && typeof markUserClearedData === 'function') markUserClearedData();
        saveData();
        // 同步原生排期，把已删除梦角/解散群聊的旧闹钟从系统里清掉
        try { if (typeof notifySyncNativeAlarms === 'function') notifySyncNativeAlarms(true); } catch (e) {}
        activeContactId = null;
        if (typeof syncGroupMuteUi === 'function') syncGroupMuteUi(null);
        showView('contacts');
        renderContactList();
        if (typeof _resetDreamSign === 'function') _resetDreamSign();
        if (typeof updateNavBadge === 'function') updateNavBadge();
        toast(group ? '已解散' : '已删除');
      }, { danger: true });
  }
}

// 删除梦角 / 解散群聊时，清掉所有按会话 id 存的旁路数据。
// 单独抽出来，方便「清空全部联系人」这类场景复用同一套清理规则。
function purgeContactData(contactId, contactObj) {
  if (!contactId) return;
  // 自定义来电铃声存在音频库里，删除梦角时一并回收
  var rtContact = contactObj || (Array.isArray(contacts) ? contacts.filter(function (x) { return x && x.id === contactId; })[0] : null);
  if (rtContact && rtContact.callRingtone && rtContact.callRingtone.audioId &&
      typeof AudioStore !== 'undefined' && AudioStore.del) {
    try { AudioStore.del(rtContact.callRingtone.audioId); } catch (e) {}
  }
  delete messagesByContact[contactId];
  if (typeof dropMessageArchive === 'function') dropMessageArchive(contactId);
  delete contactReplyPools[contactId];
  delete poolGroups[contactId];
  delete disabledPoolReplies[contactId];
  delete callLogs[contactId];
  delete contactAvatars[contactId];
  delete contactCovers[contactId];
  delete contactBubbles[contactId];
  delete contactStickers[contactId];
  // 语音条音频在 IndexedDB 里，记录删掉后也把音频清掉，避免越攒越多
  if (Array.isArray(voiceLibrary[contactId])) {
    (voiceLibrary[contactId] || []).forEach(function (v) {
      if (v && v.audioId && typeof AudioStore !== 'undefined' && AudioStore.del) {
        try { AudioStore.del(v.audioId); } catch (e) {}
      }
    });
  }
  delete voiceLibrary[contactId];
  delete contactPokes[contactId];
  delete contactStatusPools[contactId];
  delete contactStatus[contactId];
  delete envelopeData[contactId];   // 信箱也是按梦角存的
  // 影院 / 音乐厅数据也按梦角存；删梦角时顺手把本地大影片一起回收
  if (window.EntertainmentApp && typeof EntertainmentApp.purgeContact === 'function') {
    try { EntertainmentApp.purgeContact(contactId); } catch (e) {}
  }
  delete autoSwapNext[contactId];
  delete partnerActivities[contactId];
  if (typeof checkinPurgeContact === 'function') checkinPurgeContact(contactId);
  if (typeof emotionPurgeContact === 'function') emotionPurgeContact(contactId);
  if (typeof inspirePurgeContact === 'function') { try { inspirePurgeContact(contactId); } catch (e) {} }
  if (typeof moodPurgeContact === 'function') { try { moodPurgeContact(contactId); } catch (e) {} }
  // 通知账本：清掉这位梦角/这个会话的排期 tag、待补录日志、去重与归档记录
  if (typeof notifyPurgeContactLedger === 'function') {
    try { notifyPurgeContactLedger(contactId, { reason: 'delete' }); } catch (e) {}
  }
  delete momentsCovers[contactId];
  if (settings.homeContactId === contactId) settings.homeContactId = null;
  if (typeof momentsFilterId !== 'undefined' && momentsFilterId === contactId) momentsFilterId = null;
  if (typeof _poolSelContact !== 'undefined' && _poolSelContact === contactId) _poolSelContact = null;
}
