/* ============ 字卡传讯 · 输入栏（布局与功能对齐 chat） ============ */
/* 左侧：＋更多 / 切换语音   中间：输入框（可切换按住说话）   右侧：😀表情 / 发送 */

function initInputBar() {
  var input = document.getElementById('message-input');
  var moreBtn = document.getElementById('more-btn');
  var morePanel = document.getElementById('more-panel');

  // ---- 发送：回车发送（Shift+回车换行）----
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
  input.addEventListener('input', autoGrow);
  input.addEventListener('input', updateSendBtnState);
  // 群聊里直接在输入框键入 @ 弹出成员选择（不再放 @ 按钮）
  input.addEventListener('input', _handleMentionTyping);
  input.addEventListener('compositionstart', function () { _mentionComposing = true; });
  input.addEventListener('compositionend', function () { _mentionComposing = false; });
  // 微信式：点回输入框（弹键盘）时收起更多面板
  input.addEventListener('focus', function () { closeMorePanel(); });

  // ---- ＋更多面板 ----
  if (moreBtn) moreBtn.addEventListener('click', toggleMorePanel);

  if (morePanel) morePanel.addEventListener('click', function (e) {
    var item = e.target.closest('.more-item');
    if (!item) return;
    var act = item.dataset.more;
    closeMorePanel();
    if (act === 'transfer') {
      if (window.TransferFeature) window.TransferFeature.open();
    } else if (act === 'rp-record') {
      if (window.TransferFeature) window.TransferFeature.openRecord();
    } else if (act === 'ask') {
      if (window.openAskModal) window.openAskModal();
    } else if (act === 'reverse-questionnaire') {
      if (window.openReverseQuestionnaireModal) window.openReverseQuestionnaireModal();
    } else if (act === 'checkin') {
      if (window.openCheckinModal) window.openCheckinModal();
    } else if (act === 'inspire') {
      if (window.openInspirePanel) window.openInspirePanel();
    } else if (act === 'image') {
      var imgC = getActiveContact();
      if (isGroupContact(imgC) && typeof blockGroupUserAction === 'function' && blockGroupUserAction(imgC)) return;
      document.getElementById('image-input').click();
    } else if (act === 'video') {
      if (window.CallFeature) window.CallFeature.start();
    } else if (act === 'continue') {
      triggerContinue();
    } else if (act === 'darkroom') {
      var drC = getActiveContact();
      if (!drC || isGroupContact(drC)) { toast('小黑屋仅支持单聊梦角'); return; }
      if (typeof darkroomOpenSheet === 'function') darkroomOpenSheet(drC.id);
    }
  });

  // ---- 发送按钮（有文字时在输入框右侧出现）----
  var sendBtn = document.getElementById('send-btn');
  if (sendBtn) sendBtn.addEventListener('click', function () { sendMessage(); });

  // ---- 发送图片（更多面板与隐藏的 attachment-btn 均触发）----
  var imageInput = document.getElementById('image-input');
  var attachmentBtn = document.getElementById('attachment-btn');
  if (attachmentBtn) attachmentBtn.addEventListener('click', function () { imageInput.click(); });
  imageInput.addEventListener('change', function () {
    var file = this.files[0];
    this.value = '';
    if (!file) return;
    if (file.size > MAX_IMAGE_SIZE) { toast('图片不能超过' + imageLimitLabel()); return; }
    var pickContact = contacts.find(function (x) { return x.id === activeContactId; }) || null;
    if (pickContact && typeof blockGroupUserAction === 'function' && blockGroupUserAction(pickContact)) return;
    // 压缩是异步的：选图时就锁定会话和引用，中途切到别的梦角也不能发错人。
    var imageCid = activeContactId;
    var imageReplyTo = currentReplyTo ? snapshotReplyTarget(currentReplyTo) : null;
    optimizeImage(file).then(function (dataUrl) {
      sendImageMessage(dataUrl, imageCid, imageReplyTo);
    }).catch(function () { toast('图片处理失败'); });
  });

  // ---- 😊 表情 & 我的表情面板 ----
  document.getElementById('combo-btn').addEventListener('click', toggleStickerPanel);

  // ---- 语音模式（按住说话）----
  document.getElementById('voice-mic-btn').addEventListener('click', toggleVoiceMode);
  initVoiceHold();
  updateSendBtnState();

  // ---- 图片查看器关闭 ----
  var viewer = document.getElementById('img-viewer');
  if (viewer) viewer.addEventListener('click', function () { this.style.display = 'none'; });
}

// ---------- 更多面板（＋）：仿微信，面板在输入栏下方，展开时输入栏整体上抬 ----------
function _morePanelInnerHeight(panel) {
  var inner = panel.querySelector('.more-panel-inner');
  return Math.round((inner || panel).offsetHeight || 0);
}
function _stopMorePanelTimer(panel) {
  if (panel && panel._moreTimer) {
    clearTimeout(panel._moreTimer);
    panel._moreTimer = null;
  }
}

function toggleMorePanel() {
  var panel = document.getElementById('more-panel');
  var btn = document.getElementById('more-btn');
  if (!panel) return;
  var willOpen = !panel.classList.contains('open');
  if (willOpen) {
    // 打开更多面板时收起表情面板
    var sticker = document.getElementById('user-sticker-picker');
    if (sticker) sticker.classList.remove('active');
    var combo = document.getElementById('combo-btn');
    if (combo) combo.classList.remove('open');
    // 微信式：键盘开着时点 ＋ 先收起键盘，再抬出面板
    var input = document.getElementById('message-input');
    if (input && document.activeElement === input) input.blur();
  }
  _stopMorePanelTimer(panel);
  if (willOpen) {
    panel.classList.add('open');
    panel.style.height = '0px';
    void panel.offsetHeight;
    panel.style.height = _morePanelInnerHeight(panel) + 'px';
    // 过渡结束后交回 auto，字号/换行变化也不会被裁切
    panel._moreTimer = setTimeout(function () {
      panel._moreTimer = null;
      if (panel.classList.contains('open')) panel.style.height = 'auto';
    }, 300);
  } else {
    var cur = panel.getBoundingClientRect().height;
    if (cur > 0.5) {
      panel.style.height = cur + 'px';
      void panel.offsetHeight;
      panel.classList.remove('open');
      panel.style.height = '0px';
    } else {
      panel.classList.remove('open');
      panel.style.height = '0px';
    }
  }
  if (btn) btn.classList.toggle('open', willOpen);
}

function closeMorePanel(immediate) {
  var panel = document.getElementById('more-panel');
  var btn = document.getElementById('more-btn');
  if (!panel) return;
  _stopMorePanelTimer(panel);
  if (panel.classList.contains('open')) {
    if (immediate) {
      panel.style.transition = 'none';
      panel.classList.remove('open');
      panel.style.height = '0px';
      void panel.offsetHeight;
      panel.style.transition = '';
    } else {
      var cur = panel.getBoundingClientRect().height;
      if (cur > 0.5) {
        panel.style.height = cur + 'px';
        void panel.offsetHeight;
        panel.classList.remove('open');
        panel.style.height = '0px';
      } else {
        panel.classList.remove('open');
        panel.style.height = '0px';
      }
    }
  } else if (panel.style.height !== '0px') {
    panel.style.height = '0px';
  }
  if (btn) btn.classList.remove('open');
}
function dismissMorePanel() { closeMorePanel(); }
window.toggleMorePanel = toggleMorePanel;
window.closeMorePanel = closeMorePanel;
window.dismissMorePanel = dismissMorePanel;

// ---------- 我的表情面板（😀） ----------
function toggleStickerPanel() {
  var picker = document.getElementById('user-sticker-picker');
  if (!picker) return;
  var willOpen = !picker.classList.contains('active');
  closeMorePanel(true);
  picker.classList.toggle('active', willOpen);
  document.getElementById('combo-btn').classList.toggle('open', willOpen);
  if (willOpen && window.renderMyStickerPanel) window.renderMyStickerPanel();
}
window.toggleStickerPanel = toggleStickerPanel;

// 隐藏所有弹层（进入页面/切换时调用）
function hideAllPopups() {
  closeMorePanel(true);
  var sticker = document.getElementById('user-sticker-picker');
  if (sticker) sticker.classList.remove('active');
  var combo = document.getElementById('combo-btn');
  if (combo) combo.classList.remove('open');
}

// ---------- 发送图片消息 ----------
// imageCid / imageReplyTo 由选图时锁定，避免异步压缩期间切会话导致发错人。
function sendImageMessage(dataUrl, imageCid, imageReplyTo) {
  var cid = imageCid || activeContactId;
  var targetContact = contacts.find(function (x) { return x.id === cid; }) || null;
  if (typeof reverseDarkroomBlocks === 'function' && reverseDarkroomBlocks(cid)) return;
  if (targetContact && typeof blockGroupUserAction === 'function' && blockGroupUserAction(targetContact)) return;
  var quote = (imageReplyTo !== undefined) ? imageReplyTo : snapshotReplyTarget(currentReplyTo);
  var msg = {
    id: newId(), contactId: cid, sender: 'user',
    text: '', image: dataUrl, voice: null,
    timestamp: Date.now(), status: 'sent', favorited: false, recalled: false,
    replyTo: quote || null,
    type: 'normal'
  };
  // 只在还停在原会话时清引用，避免把用户已经切过去的新会话引用一起清掉。
  if (cid === activeContactId) {
    currentReplyTo = null;
    hideReplyPreview();
  }
  addMessage(msg);
  playSound('my_send');
  triggerDelayedReply(true, cid, { targets: replyTargetsFor(cid, quote), userMsg: msg });
}

// 我的拍一拍的选择入口：双击梦角消息旁的头像。
// 只有一条动作时直接发；有多条时先让你挑一个。
function openMyPokePicker(targetId) {
  var cid = targetId || activeContactId;
  var pool = pokesFor(cid, 'mine');
  if (!pool.length) {
    toast('还没有「我的拍一拍」动作，去设置里添加');
    return;
  }
  if (pool.length === 1) { doMyPoke(pool[0], targetId); return; }
  var items = pool.map(function (a, i) {
    return { label: escapeHtml(a), act: 'pk' + i };
  });
  items.push({ label: '取消', act: 'cancel', cancel: true });
  showSheet('我的拍一拍', items, function (act) {
    if (act === 'cancel') return;
    var idx = Number(String(act).replace('pk', ''));
    if (!isNaN(idx) && pool[idx]) doMyPoke(pool[idx], targetId);
  });
}

// 我的拍一拍：用户拍梦角。入口是双击梦角消息旁的头像（见 core.js buildMsgRow）。
// targetId 传入具体梦角（群里即那条消息的发送者），专属拍一拍只对对应梦角生效。
function doMyPoke(action, targetId) {
  var cid = targetId || activeContactId;
  var pool = pokesFor(cid, 'mine');
  if (!pool.length) {
    toast('还没有「我的拍一拍」动作，去设置里添加');
    return;
  }
  if (typeof reverseDarkroomBlocks === 'function' && reverseDarkroomBlocks(cid)) return;
  var activeC = getActiveContact();
  var activeGroup = isGroupContact(activeC) ? activeC : null;
  if (activeGroup && typeof blockGroupUserAction === 'function' && blockGroupUserAction(activeGroup)) return;
  var act = action || randomOf(pool);
  // 只带发起人前缀，不带接收人后缀；前缀用用户自己设置的昵称
  var who = (homeProfile && homeProfile.name) || '我';
  var msg = {
    id: newId(), contactId: activeContactId, sender: 'system',
    senderId: targetId || null,
    text: who + ' ' + act,
    timestamp: Date.now(), status: 'read', favorited: false, recalled: false,
    replyTo: null, type: 'system'
  };
  addMessage(msg);
  playSound('my_poke');

  // 群聊中目标成员被禁言 / 全员禁言：记录你的拍一拍，但 TA 不会回应
  if (activeGroup && typeof isGroupMemberMuted === 'function' && isGroupMemberMuted(activeGroup, targetId || null)) {
    var tm = targetId ? memberById(targetId) : null;
    toast((tm && tm.name ? tm.name : '对方') + ' 正在禁言中，不会回应');
    return;
  }

  // 你拍完之后梦角怎么反应：
  //   20% 拍回来；其余 80% 正常接一句。
  // 接话走的是和发普通消息同一条回复链（正在输入 → 延迟 → 字卡/表情包/语音条、
  // 可能连发多条），但不套"已读不回"那道门——否则挑了半天拍一拍却什么都没收到。
  // 反应是延迟触发的，中途切到别的会话就不补了，免得拍错人。
  var pokeChatId = activeContactId;
  if (Math.random() < 0.2) {
    setTimeout(function () {
      if (activeContactId !== pokeChatId) return;
      triggerPartnerPoke(targetId || null, pokeChatId);
    }, randomBetween(800, 2000));
  } else {
    setTimeout(function () {
      if (activeContactId !== pokeChatId) return;
      queueReply(function () { simulateReply(pokeChatId); });
    }, randomBetween(600, 1600));
  }
}

// 让对方继续说：跳过已读不回，直接排队一条回复（群聊由随机成员接着说）
function triggerContinue() {
  if (!activeContactId) return;
  if (typeof reverseDarkroomBlocks === 'function' && reverseDarkroomBlocks(activeContactId)) return;
  var chatId = activeContactId;   // 锁定发起时的会话，切走也不会发错地方
  var contact = getActiveContact();
  var group = isGroupContact(contact) ? contact : null;
  if (group && typeof blockGroupUserAction === 'function' && blockGroupUserAction(group)) return;
  var memberIds = [];
  if (group) {
    if (typeof _pruneGroupMutes === 'function') _pruneGroupMutes(group, true);
    memberIds = getGroupMemberIds(group);
    if (!memberIds.length) { toast('群里没有可说话的梦角'); return; }
    memberIds = memberIds.filter(function (id) { return !isGroupMemberMuted(group, id); });
    if (!memberIds.length) { toast('群成员都在禁言中，暂时无法回复'); return; }
  }
  var senderId = group ? randomOf(memberIds) : null;
  showTyping(senderId ? memberById(senderId) : null);
  var shownTyping = true;
  setTimeout(function () {
    if (shownTyping && chatId === activeContactId) hideTyping();
    var text = pickReply(senderId || chatId);
    if (!text) { if (chatId === activeContactId) toast('字卡库为空，请到设置中添加'); return; }
    var quote = group ? pickPartnerQuote(chatId, senderId, { chance: 0.7 }) : null;
    deliverPartnerMsg(text, senderId, { contactId: chatId, replyTo: quote });
    if (group && senderId && typeof _maybeGroupAdminMute === 'function'
        && typeof isGroupAdmin === 'function' && isGroupAdmin(group, senderId)) {
      _maybeGroupAdminMute(group, senderId, chatId);
    }
    // 表情混入：和正常回复一致，20% 概率补发一条字卡库表情包
    var sPool = stickersFor(senderId || chatId);
    if (settings.emojiMixEnabled && sPool.length && Math.random() < 0.2) {
      var sticker = randomOf(sPool);
      setTimeout(function () {
        deliverPartnerSticker(sticker, senderId, chatId);
      }, Math.round(randomBetween(400, 1000)));
    }
  }, randomBetween(1200, 3000));
}

// ---------- 语音模式 ----------
var voiceMode = false;
function toggleVoiceMode() {
  voiceMode = !voiceMode;
  var input = document.getElementById('message-input');
  var wrap = document.getElementById('voice-hold-wrap');
  var micBtn = document.getElementById('voice-mic-btn');
  var area = document.getElementById('chat-input-area');
  if (area) area.classList.toggle('voice-mode', voiceMode);
  if (voiceMode) {
    if (input) input.style.display = 'none';
    if (wrap) wrap.style.display = 'flex';
    if (micBtn) micBtn.classList.add('active');
  } else {
    if (input) input.style.display = '';
    if (wrap) wrap.style.display = 'none';
    if (micBtn) micBtn.classList.remove('active');
  }
  updateSendBtnState();
}

// 输入框有内容时，右侧才出现发送键（微信式）
function updateSendBtnState() {
  var area = document.getElementById('chat-input-area');
  var input = document.getElementById('message-input');
  if (!area || !input) return;
  var hasText = !!(input.value && input.value.trim());
  area.classList.toggle('has-text', hasText);
}
window.updateSendBtnState = updateSendBtnState;

var mediaRecorder = null, voiceChunks = [], recordStartTs = 0, cancelRecord = false;
var voiceStream = null, voiceRequesting = false, voiceSession = 0;

function _voiceStopStream(stream) {
  if (!stream) return;
  try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
}

function _voiceMime() {
  try {
    if (window.MediaRecorder && MediaRecorder.isTypeSupported) {
      if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) return 'audio/webm;codecs=opus';
      if (MediaRecorder.isTypeSupported('audio/webm')) return 'audio/webm';
      if (MediaRecorder.isTypeSupported('audio/mp4')) return 'audio/mp4';
    }
  } catch (e) {}
  return '';
}

// 把 getUserMedia 的错误翻译成用户能照着做的提示。
function _voiceErrorText(err) {
  var name = (err && err.name) || '';
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    return '麦克风权限未开启，请在系统设置 → 应用 → 𝓚𝓲𝓼𝓶𝓮𝓽 → 权限 中允许麦克风';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return '没有找到可用的麦克风';
  if (name === 'NotReadableError' || name === 'TrackStartError') return '麦克风被其他应用占用，请关闭后重试';
  if (name === 'OverconstrainedError') return '当前设备不支持这种录音参数';
  return '无法开始录音，请检查麦克风权限';
}

// 供设置页「麦克风权限」按钮调用：走一次 getUserMedia，把系统授权弹窗带出来。
function requestMicPermission() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return Promise.reject(new Error('unsupported'));
  }
  return navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
    _voiceStopStream(stream);
    return true;
  });
}

function initVoiceHold() {
  var wrap = document.getElementById('voice-hold-wrap');
  var btn = document.getElementById('voice-hold-btn');
  var label = document.getElementById('voice-hold-label');
  if (!btn || !wrap) return;

  function start(e) {
    e.preventDefault();
    if (!activeContactId) return;
    if (voiceRequesting || (mediaRecorder && mediaRecorder.state === 'recording')) return;
    var startContact = contacts.find(function (x) { return x.id === activeContactId; }) || null;
    if (startContact && typeof blockGroupUserAction === 'function' && blockGroupUserAction(startContact)) return;

    // 录音开始就锁定会话和引用：松手前可能已经切到别的梦角。
    var voiceCid = activeContactId;
    var voiceReplyTo = currentReplyTo ? snapshotReplyTarget(currentReplyTo) : null;
    var session = ++voiceSession;
    cancelRecord = false;
    voiceRequesting = true;
    recordStartTs = 0;
    wrap.classList.add('recording');
    wrap.classList.remove('cancelling');
    if (label) label.textContent = '松开 发送';

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      voiceRequesting = false;
      resetVoiceBtn();
      toast('当前系统不支持录音');
      return;
    }

    navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    }).then(function (stream) {
      // 松手 / 取消 / 又开始了新一次录音：这次拿到的流直接关掉
      if (session !== voiceSession || cancelRecord) {
        _voiceStopStream(stream);
        return;
      }
      voiceRequesting = false;
      voiceStream = stream;
      var mime = _voiceMime();
      var recordFailed = false;
      try {
        mediaRecorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      } catch (err) {
        _voiceStopStream(stream);
        voiceStream = null;
        resetVoiceBtn();
        toast('无法开始录音，请检查麦克风权限');
        return;
      }
      voiceChunks = [];
      recordStartTs = Date.now();
      mediaRecorder.ondataavailable = function (ev) {
        if (ev.data && ev.data.size) voiceChunks.push(ev.data);
      };
      mediaRecorder.onerror = function () {
        recordFailed = true;
        _voiceStopStream(stream);
        voiceStream = null;
        mediaRecorder = null;
        resetVoiceBtn();
        toast('录音失败，请重试');
      };
      mediaRecorder.onstop = function () {
        var chunks = voiceChunks.slice();
        var type = (mediaRecorder && mediaRecorder.mimeType) || mime || 'audio/webm';
        _voiceStopStream(stream);
        voiceStream = null;
        mediaRecorder = null;
        voiceChunks = [];
        if (recordFailed || cancelRecord || session !== voiceSession) return;
        if (!chunks.length) { toast('没有录到声音'); return; }
        // 录音期间若被管理员禁言，松手后也不再发出语音
        var voiceTarget = contacts.find(function (x) { return x.id === voiceCid; }) || null;
        if (voiceTarget && typeof blockGroupUserAction === 'function' && blockGroupUserAction(voiceTarget)) return;
        var dur = Math.max(1, Math.round((Date.now() - recordStartTs) / 1000));
        var blob = new Blob(chunks, { type: type });
        if (typeof AudioStore === 'undefined' || !AudioStore.put) {
          toast('当前版本不支持保存语音');
          return;
        }
        var audioId = 'u' + newId();
        var cid = voiceCid;
        // 音频本体放 IndexedDB，消息里只留 audioId，和梦角语音条保持同一种格式
        AudioStore.put(audioId, blob).then(function () {
          if (!contactAlive(cid)) return;
          if (typeof reverseDarkroomBlocks === 'function' && reverseDarkroomBlocks(cid)) return;
          var voiceMsg = {
            id: newId(), contactId: cid, sender: 'user',
            text: '', image: null,
            voice: { audioId: audioId, duration: dur, text: '' },
            timestamp: Date.now(), status: 'sent', favorited: false, recalled: false,
            replyTo: voiceReplyTo,
            type: 'normal'
          };
          addMessage(voiceMsg);
          // 只在还停在原会话时清引用，避免误清用户后来切过去的新会话引用。
          if (cid === activeContactId) hideReplyPreview();
          triggerDelayedReply(true, cid, { targets: replyTargetsFor(cid, voiceReplyTo), userMsg: voiceMsg });
        }).catch(function (e) {
          toast('保存语音失败：' + ((e && e.message) || '存储空间可能不足'));
        });
      };
      try {
        mediaRecorder.start();
      } catch (err) {
        _voiceStopStream(stream);
        voiceStream = null;
        mediaRecorder = null;
        resetVoiceBtn();
        toast('无法开始录音，请检查麦克风权限');
      }
    }).catch(function (err) {
      if (session !== voiceSession) return;
      voiceRequesting = false;
      resetVoiceBtn();
      toast(_voiceErrorText(err));
    });
  }

  function end() {
    if (!wrap.classList.contains('recording')) return;
    if (voiceRequesting) {
      // 系统授权弹窗还没回来，用户已经松手：放弃这次录音，避免授权后麦克风一直开着
      cancelRecord = true;
      voiceSession++;
      voiceRequesting = false;
      resetVoiceBtn();
      toast('请按住说话，松开发送');
      return;
    }
    resetVoiceBtn();
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      try { mediaRecorder.stop(); } catch (e) {}
    } else if (Date.now() - recordStartTs < 800) {
      toast('说话时间太短');
    }
  }

  function cancel() {
    cancelRecord = true;
    voiceSession++;
    wrap.classList.add('cancelling');
    if (voiceRequesting) voiceRequesting = false;
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      try { mediaRecorder.stop(); } catch (e) {}
    }
    if (voiceStream) {
      _voiceStopStream(voiceStream);
      voiceStream = null;
    }
    setTimeout(resetVoiceBtn, 400);
  }

  function resetVoiceBtn() {
    wrap.classList.remove('recording');
    wrap.classList.remove('cancelling');
    if (label) label.textContent = '按住 说话';
  }

  btn.addEventListener('touchstart', start, { passive: false });
  btn.addEventListener('touchend', end, { passive: false });
  btn.addEventListener('touchmove', function (e) {
    var y = e.touches[0].clientY;
    if (btn.getBoundingClientRect().top - y > 70) cancel();
  }, { passive: true });
  btn.addEventListener('mousedown', start);
  btn.addEventListener('mouseup', end);
  btn.addEventListener('mouseleave', function () {
    if (wrap.classList.contains('recording')) end();
  });
}

// ---------- 输入框自适应高度 ----------
function autoGrow() {
  this.style.height = 'auto';
  this.style.height = Math.min(this.scrollHeight, 96) + 'px';
  updateSendBtnState();
}

// ---------- 引用预览 ----------
function showReplyPreview(msg) {
  currentReplyTo = msg;
  var box = document.getElementById('reply-preview');
  if (!box) return;
  box.style.display = 'flex';
  var who = (typeof replyPreviewName === 'function')
    ? replyPreviewName(msg)
    : (msg.sender === 'user' ? '我' : (getActiveContact().name || '对方'));
  box.innerHTML =
    '<div class="rp-text"><span class="rp-label">引用 ' + escapeHtml(who) + '</span>' +
    escapeHtml(typeof quoteTextOf === 'function' ? quoteTextOf(msg) : (msg.text || (msg.voice ? '[语音]' : (msg.image ? '[图片]' : '[消息]')))) + '</div>' +
    '<button id="rp-close"><i class="fas fa-times"></i></button>';
  var close = document.getElementById('rp-close');
  if (close) close.onclick = hideReplyPreview;
}

function hideReplyPreview() {
  currentReplyTo = null;
  var box = document.getElementById('reply-preview');
  if (box) box.style.display = 'none';
}

// ---------- @ 群成员：输入框直接键入 @ 触发 ----------
var _mentionComposing = false;
var _mentionPickAnchor = null;   // { cid, start, end }：刚键入的 @ 位置，选中成员后替换它

function _handleMentionTyping(e) {
  if (_mentionComposing || (e && e.isComposing)) return;
  if (typeof voiceMode !== 'undefined' && voiceMode) return;
  var input = (e && e.target) || document.getElementById('message-input');
  if (!input) return;
  var c = getActiveContact();
  if (!isGroupContact(c)) return;
  var caret = (typeof input.selectionStart === 'number') ? input.selectionStart : input.value.length;
  if (caret <= 0) return;
  var ch = input.value.charAt(caret - 1);
  if (ch !== '@' && ch !== '＠') return;
  var data = (e && typeof e.data === 'string') ? e.data : null;
  if (data !== null) {
    var last = data.charAt(data.length - 1);
    if (last !== '@' && last !== '＠') return;
  } else if (!e || e.inputType !== 'insertText') {
    return;
  }
  openMentionPicker({ cid: c.id, start: caret - 1, end: caret });
}

function openMentionPicker(anchor) {
  _mentionPickAnchor = anchor || null;
  var c = getActiveContact();
  if (!isGroupContact(c)) { _mentionPickAnchor = null; toast('只有群聊可以 @ 成员'); return; }
  if (typeof _pruneGroupMutes === 'function') _pruneGroupMutes(c, true);
  var ids = getGroupMemberIds(c);
  if (!ids.length) { _mentionPickAnchor = null; toast('群里还没有可 @ 的成员'); return; }
  var items = ids.map(function (id) {
    var m = memberById(id);
    var nm = (m && m.name) || '梦角';
    var adminTag = (typeof isGroupAdmin === 'function' && isGroupAdmin(c, id))
      ? ' <span class="mention-admin-tag">（管理员）</span>' : '';
    var mutedTag = (typeof isGroupMemberMuted === 'function' && isGroupMemberMuted(c, id))
      ? ' <span class="mention-muted-tag">（禁言中）</span>' : '';
    return { label: escapeHtml(avatarText(contactAvatar(m), '🌷')) + '  @' + escapeHtml(nm) + adminTag + mutedTag, act: 'mn_' + id };
  });
  items.push({ label: '取消', act: 'cancel', cancel: true });
  showSheet('@ 群成员', items, function (act) {
    var pending = _mentionPickAnchor;
    _mentionPickAnchor = null;
    if (act.indexOf('mn_') !== 0) return;
    var m = memberById(act.slice(3));
    if (!m) return;
    if (typeof voiceMode !== 'undefined' && voiceMode) toggleVoiceMode();
    insertMentionIntoInput(m.name || '', pending);
  });
}

// 把 @名字 插到输入框光标位置；由键入 @ 触发时替换刚键入的那个 @，用户也可以继续打字后直接发送
function insertMentionIntoInput(name, anchor) {
  var input = document.getElementById('message-input');
  if (!input || !name) return;
  var token = '@' + name + ' ';
  var v = input.value || '';
  var start, end;
  if (anchor) {
    if (anchor.cid !== activeContactId) return;
    if (!(anchor.start >= 0 && anchor.end > anchor.start && anchor.end <= v.length)) return;
    var atChar = v.slice(anchor.start, anchor.end);
    if (atChar !== '@' && atChar !== '＠') return;
    start = anchor.start;
    end = anchor.end;
  } else {
    start = (typeof input.selectionStart === 'number') ? input.selectionStart : v.length;
    end = (typeof input.selectionEnd === 'number') ? input.selectionEnd : start;
  }
  input.value = v.slice(0, start) + token + v.slice(end);
  var pos = start + token.length;
  try { input.setSelectionRange(pos, pos); } catch (e) {}
  input.focus();
  if (typeof autoGrow === 'function') autoGrow.call(input);
}

// ---------- 图片工具 ----------
function optimizeImage(file, opts) {
  opts = opts || {};
  return encodeImageFile(file, {
    max: opts.max || 1080,
    quality: typeof opts.quality === 'number' ? opts.quality : 0.82,
    maxInputBytes: opts.maxInputBytes || (MEDIA_LIMITS && MEDIA_LIMITS.imageBytes) || MAX_IMAGE_SIZE,
    maxOutputBytes: opts.maxOutputBytes || 1500 * 1024
  });
}

function openImageViewer(src) {
  var viewer = document.getElementById('img-viewer');
  var img = document.getElementById('img-viewer-img');
  if (img) img.src = src;
  if (viewer) viewer.style.display = 'flex';
}