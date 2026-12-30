/* ============ 字卡传讯 · 视频通话（UI 与规则照搬 chat/js/features/call.js） ============ */
/* 结构：来电全屏毛玻璃卡片 272px / 通话悬浮可拖拽可缩放窗口（4 档尺寸）/ 最小化药丸
   尺寸预设：迷你 160×240 · 小 220×350 · 标准 280×440（默认）· 大 360×560
   规则：见文件末尾 RULES 注释                                                          */

(function () {
  var KEY_POS = 'callWindowPos', KEY_SIZE = 'callWindowSize', KEY_PILL_POS = 'callPillPos';
  var KEY_LIVE = 'callLiveSession';

  var S = {
    active: false, isPartnerCall: false, startTime: null, elapsed: 0,
    activeSince: null,  // 本次通话（含连接中）开始的本地时间，用来判定到点来电是否发生在通话中
    connectingTimer: null, incomingTimer: null, partnerHangupTimer: null,
    partnerHangupScheduled: false, rafId: null, minimized: false, contactId: null,
    incomingCid: null,   // 正在响铃的来电者（与正在通话的 contactId 分开）
    immersive: false, size: null, pos: null, pillPos: null,
    dragOff: null, dragSafe: null, resizeInit: null, pillDragOff: null, pillSafe: null
  };
  // 最近结束的通话区间（同一位梦角到点的后台闹钟可能延迟到挂断后才被 drain 到）
  var _recentCallIntervals = [];

  function markCallInterval(cid, start, end) {
    if (!cid || !start || !end || end < start) return;
    _recentCallIntervals.push({ cid: cid, start: start, end: end });
    if (_recentCallIntervals.length > 20) _recentCallIntervals.shift();
  }

  // 正在通话的那位梦角，后台不再给 TA 排/响来电；挂断后再恢复排期
  function deferIncomingCallFor(cid, skipSave) {
    if (!cid) return;
    try {
      if (typeof partnerActivities === 'undefined' || !partnerActivities || !partnerActivities[cid]) return;
      var st = partnerActivities[cid];
      if (!st || !Object.prototype.hasOwnProperty.call(st, 'incoming-call')) return;
      var next = 0;
      if (typeof _partnerActivities !== 'undefined' && Array.isArray(_partnerActivities)) {
        _partnerActivities.forEach(function (a) {
          if (a && a.key === 'incoming-call' && typeof a.nextAt === 'function') {
            try { next = Number(a.nextAt()) || 0; } catch (e) {}
          }
        });
      }
      if (!(next > Date.now())) next = Date.now() + (15 + Math.random() * 45) * 60000;
      st['incoming-call'] = next;
      if (!skipSave && typeof saveData === 'function') saveData();
    } catch (e) {}
  }

  function syncCallNativeAlarms() {
    // 强制同步：通话开始/结束时立刻重排原生闹钟，撤掉正在通话这位的来电通知
    try { if (typeof notifySyncNativeAlarms === 'function') notifySyncNativeAlarms(true); } catch (e) {}
  }

  function cancelStaleCallNotifications(cid) {
    if (!cid) return;
    try {
      if (window.PushBridge && typeof PushBridge.cancelForContact === 'function') PushBridge.cancelForContact(cid);
    } catch (e) {}
  }

  var MY_NAME = '我';
  var SVG_HU = '<svg viewBox="0 0 24 24" fill="none" style="display:block;width:100%;height:100%;">'
    + '<path d="M6.6 10.8c1.4 2.8 3.7 5.1 6.5 6.5l2.2-2.2c.28-.27.68-.36 1.03-.24 1.1.37 2.3.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1C10.56 21 3 13.44 3 4c0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.28.2 2.5.57 3.57.11.35.03.74-.24 1.02L6.6 10.8z" fill="white"/>'
    + '<line x1="21" y1="3" x2="3" y2="21" stroke="white" stroke-width="2.4" stroke-linecap="round"/>'
    + '</svg>';

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  // 当前安全区（状态栏 / 刘海 / 手势条）。通过临时探针读取 CSS 变量，
  // 兼容 Capacitor 内联的 --safe-area-inset-* 和浏览器里的 env()。
  function safeInsets() {
    var probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;left:-9999px;top:-9999px;visibility:hidden;pointer-events:none;' +
      'padding:var(--safe-top,0px) var(--safe-right,0px) var(--safe-bottom,0px) var(--safe-left,0px);';
    document.body.appendChild(probe);
    var cs = getComputedStyle(probe);
    var out = {
      top: parseFloat(cs.paddingTop) || 0,
      right: parseFloat(cs.paddingRight) || 0,
      bottom: parseFloat(cs.paddingBottom) || 0,
      left: parseFloat(cs.paddingLeft) || 0
    };
    probe.remove();
    return out;
  }

  function fmt(ms) {
    var s = Math.floor(ms / 1000), m = Math.floor(s / 60), h = Math.floor(m / 60);
    return h > 0
      ? h + ':' + String(m % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0')
      : String(m).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }

  // ---------- 通话闪退恢复：live session ----------
  // 接通后把开始时间、梦角、最小化/沉浸状态写进 Storage，并每 10 秒心跳一次。
  // App 被系统杀掉或强制退出后，下次启动会按真实开始时间接续计时，而不是丢通话。
  var _lastCallHeartbeat = 0;
  function writeCallSession(force) {
    if (!S.active || !S.startTime || !S.contactId) return;
    var now = Date.now();
    if (!force && now - _lastCallHeartbeat < 10000) return;
    _lastCallHeartbeat = now;
    try {
      Storage.set(KEY_LIVE, {
        v: 1,
        contactId: S.contactId,
        startTs: S.startTime,
        heartbeatTs: now,
        isPartnerCall: !!S.isPartnerCall,
        minimized: !!S.minimized,
        immersive: !!S.immersive
      });
    } catch (e) {}
  }
  function clearCallSession() {
    _lastCallHeartbeat = 0;
    try { Storage.remove(KEY_LIVE); } catch (e) {}
  }
  // 还没恢复的闪退现场（Storage 里存着 live session）：也算"已和这位梦角在通话中"，
  // 避免启动恢复前的空档里又弹同一位的来电。
  function liveSessionCid() {
    try {
      var s = Storage.get(KEY_LIVE);
      return (s && s.contactId) ? String(s.contactId) : '';
    } catch (e) { return ''; }
  }
  function inCallWith(cid) {
    if (!cid) return false;
    cid = String(cid);
    if (S.active && S.contactId && String(S.contactId) === cid) return true;
    if (!S.active && liveSessionCid() === cid) return true;
    return false;
  }

  function theContact() { return memberById(S.contactId) || getActiveContact(); }
  function theName() { var c = theContact(); return (c && c.name) || '对方'; }
  function myName() { return settings.myName ? settings.myName : MY_NAME; }

  // ---------- DOM ----------
  function inject() {
    if (document.getElementById('call-feature-root')) return;
    var root = document.createElement('div');
    root.id = 'call-feature-root';
    root.innerHTML =
      '<div id="call-incoming-overlay">' +
        '<img id="call-inc-bg-img" class="call-inc-bg" src="" alt="">' +
        '<div class="call-inc-card">' +
          '<div class="call-inc-ring">' +
            '<div class="call-inc-avatar" id="call-inc-avatar"><i class="fas fa-user"></i></div>' +
          '</div>' +
          '<div class="call-inc-name" id="call-inc-name">对方</div>' +
          '<div class="call-inc-sub"><span class="call-inc-sub-dot"></span><span>邀请您进行视频通话</span></div>' +
          '<div class="call-inc-actions">' +
            '<button class="call-inc-btn call-inc-reject" id="call-inc-reject">' +
              '<span class="call-inc-circle">' + SVG_HU + '</span><span class="call-inc-lbl">拒绝</span></button>' +
            '<button class="call-inc-btn call-inc-accept" id="call-inc-accept">' +
              '<span class="call-inc-circle"><svg viewBox="0 0 24 24" fill="none" style="display:block;width:100%;height:100%;">' +
              '<path d="M6.6 10.8c1.4 2.8 3.7 5.1 6.5 6.5l2.2-2.2c.28-.27.68-.36 1.03-.24 1.1.37 2.3.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1C10.56 21 3 13.44 3 4c0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.28.2 2.5.57 3.57.11.35.03.74-.24 1.02L6.6 10.8z" fill="white"/>' +
              '</svg></span><span class="call-inc-lbl">接听</span></button>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div id="call-window">' +
        '<div id="call-window-inner">' +
          '<div id="call-window-bg">' +
            '<div class="call-bg-grad"></div>' +
            '<div class="call-orb call-orb-1"></div>' +
            '<div class="call-orb call-orb-2"></div>' +
            '<div class="call-orb call-orb-3"></div>' +
            '<img id="call-bg-img" src="" alt="">' +
          '</div>' +
          '<div class="call-overlay"></div>' +
          '<div id="call-window-header">' +
            '<div class="call-badge"><span class="call-rec-dot"></span>' +
              '<span class="call-timer-txt" id="call-timer-display">00:00</span></div>' +
            '<div class="call-top-btns">' +
              '<button class="call-top-btn" id="call-size-preset-toggle" title="调整大小"><i class="fas fa-expand-alt"></i></button>' +
              '<button class="call-top-btn" id="call-minimize-btn" title="最小化"><i class="fas fa-minus"></i></button>' +
            '</div>' +
          '</div>' +
          '<div id="call-connecting-state">' +
            '<div class="call-av-wrap"><div class="call-av-pulse"></div><div class="call-av-pulse2"></div>' +
              '<div class="call-avatar" id="call-conn-avatar"><i class="fas fa-user"></i></div></div>' +
            '<div class="call-name" id="call-conn-name">对方</div>' +
            '<div style="font-size:11px;color:rgba(255,255,255,.4);display:flex;align-items:center;gap:5px;">' +
              '<i class="fas fa-video" style="font-size:9px;"></i> 正在连接</div>' +
            '<div class="call-conn-dots"><span></span><span></span><span></span></div>' +
          '</div>' +
          '<div id="call-window-body">' +
            '<div class="call-av-wrap"><div class="call-av-pulse"></div><div class="call-av-pulse2"></div>' +
              '<div class="call-avatar" id="call-win-avatar"><i class="fas fa-user"></i></div></div>' +
            '<div class="call-name" id="call-win-name">通话中</div>' +
            '<div class="call-wave"><span></span><span></span><span></span><span></span><span></span></div>' +
          '</div>' +
          '<button class="call-util-btn" id="call-immersive-btn" title="沉浸模式"><i class="fas fa-eye-slash"></i></button>' +
          '<button class="call-util-btn" id="call-bg-btn" title="更换背景"><i class="fas fa-image"></i></button>' +
          '<input type="file" id="call-bg-file-input" accept="image/*,.gif">' +
          '<div id="call-window-controls">' +
            '<button class="call-hangup-btn" id="call-hangup-btn">' + SVG_HU + '</button></div>' +
        '</div>' +
        '<div id="call-resize-handle"></div>' +
      '</div>' +

      '<div id="call-size-presets">' +
        '<button class="call-size-btn" data-w="160" data-h="240"><i class="fas fa-compress-alt"></i>迷你</button>' +
        '<button class="call-size-btn" data-w="220" data-h="350"><i class="fas fa-minus-square"></i>小</button>' +
        '<button class="call-size-btn" data-w="280" data-h="440"><i class="fas fa-square"></i>标准</button>' +
        '<button class="call-size-btn" data-w="360" data-h="560"><i class="fas fa-expand"></i>大</button>' +
      '</div>' +

      '<div id="call-mini-pill">' +
        '<div class="call-mini-av" id="call-mini-av"><i class="fas fa-user"></i></div>' +
        '<div class="call-mini-info">' +
          '<div class="call-mini-name" id="call-mini-name">通话中</div>' +
          '<div class="call-mini-time" id="call-mini-timer">00:00</div></div>' +
        '<span class="call-mini-dot"></span>' +
        '<button class="call-mini-hangup" id="call-mini-hangup">' + SVG_HU + '</button>' +
      '</div>';
    document.body.appendChild(root);

    document.getElementById('call-inc-accept').addEventListener('click', acceptIncoming);
    document.getElementById('call-inc-reject').addEventListener('click', rejectIncoming);
    document.getElementById('call-hangup-btn').addEventListener('click', endCall);
    document.getElementById('call-mini-hangup').addEventListener('click', function (e) { e.stopPropagation(); endCall(); });
    document.getElementById('call-minimize-btn').addEventListener('click', minimizeWindow);
    document.getElementById('call-mini-pill').addEventListener('click', function (e) {
      if (e.target.closest('.call-mini-hangup')) return;
      restoreWindow();
    });
    document.getElementById('call-immersive-btn').addEventListener('click', toggleImmersive);
    document.getElementById('call-size-preset-toggle').addEventListener('click', function (e) {
      e.stopPropagation();
      var p = document.getElementById('call-size-presets');
      var r = document.getElementById('call-window').getBoundingClientRect();
      var ins = safeInsets();
      var wasOpen = p.classList.contains('open');
      p.classList.toggle('open');
      if (!wasOpen) {
        var pw = p.offsetWidth || 150, ph = p.offsetHeight || 150;
        var left = Math.max(ins.left + 8, Math.min(r.right - 150, window.innerWidth - ins.right - pw - 8));
        var top = r.bottom + 6;
        if (top + ph > window.innerHeight - ins.bottom - 8) {
          top = Math.max(ins.top + 8, r.top - ph - 6);
        }
        p.style.left = left + 'px';
        p.style.top = top + 'px';
      }
    });
    document.querySelectorAll('.call-size-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        S.size = { w: Number(b.dataset.w), h: Number(b.dataset.h) };
        Storage.set(KEY_SIZE, S.size);
        document.getElementById('call-size-presets').classList.remove('open');
        positionWindow();
      });
    });
    document.getElementById('call-bg-btn').addEventListener('click', function () {
      document.getElementById('call-bg-file-input').click();
    });
    document.getElementById('call-bg-file-input').addEventListener('change', function () {
      var f = this.files && this.files[0];
      this.value = '';
      if (!f) return;
      if (typeof MAX_IMAGE_SIZE !== 'undefined' && f.size > MAX_IMAGE_SIZE) { toast('图片请小于 ' + imageLimitLabel()); return; }
      // 裁剪是异步的：锁定发起时的梦角，通话中途被其他梦角插话也不能写错背景。
      var bgContact = theContact();
      var bgCid = bgContact && bgContact.id;
      openCropper(f, 'chatbg', function (url) {
        if (bgContact) { bgContact.callBgImage = url; saveData(); }
        if (bgCid && S.contactId === bgCid) applyBg();
      });
    });
    document.addEventListener('click', function (e) {
      var p = document.getElementById('call-size-presets');
      if (p.classList.contains('open') && !e.target.closest('#call-size-presets') && !e.target.closest('#call-size-preset-toggle')) {
        p.classList.remove('open');
      }
    });

    bindDrag();
    bindResize();
    bindPillDrag();
  }

  function fillAv(id, contact) {
    var el = document.getElementById(id);
    if (el) el.innerHTML = avatarHtml(contactAvatar(contact || theContact()));
  }
  function fillNm(id, contact) {
    var el = document.getElementById(id);
    if (el) el.textContent = (contact && contact.name) || theName();
  }

  function applyBg() {
    var img = document.getElementById('call-bg-img');
    var c = theContact();
    var src = (c && c.callBgImage) || '';
    if (img) {
      if (src) { img.src = src; img.style.display = 'block'; }
      else { img.removeAttribute('src'); img.style.display = 'none'; }
    }
  }

  // 来电卡片用自己的背景，不能借用正在通话那位的 callBgImage
  function applyIncomingBg(c) {
    var inc = document.getElementById('call-inc-bg-img');
    if (!inc) return;
    var src = (c && c.callBgImage) || '';
    if (src) { inc.src = src; inc.style.display = 'block'; }
    else { inc.removeAttribute('src'); inc.style.display = 'none'; }
  }

  function incomingContact() {
    return S.incomingCid ? (memberById(S.incomingCid) || null) : null;
  }

  // 来电铃声：按梦角播放自定义音频或默认合成铃声
  function startIncomingRing(cid) {
    try {
      if (window.Ringtone && typeof window.Ringtone.startIncoming === 'function') window.Ringtone.startIncoming(cid);
    } catch (e) {}
  }
  function stopIncomingRing() {
    try {
      if (window.Ringtone && typeof window.Ringtone.stopIncoming === 'function') window.Ringtone.stopIncoming();
    } catch (e) {}
  }

  // 挽留概率：每次触发时在 10%~40% 之间随机（写死，不提供设置项）
  function retainChance() {
    return (10 + Math.random() * 30) / 100;
  }
  var RETAIN_LINES = [
    '再让我陪你一会儿好不好…',
    '别挂，我还有话没说…',
    '就这么走了？',
    '再待五分钟…',
    '我还不想结束…'
  ];
  function retentionLine() {
    return RETAIN_LINES[Math.floor(Math.random() * RETAIN_LINES.length)];
  }

  // 陪伴模块正在陪伴的梦角（跨类型：陪伴中来电时用）
  function companionActiveCid() {
    try {
      if (window.CompanionFeature && typeof window.CompanionFeature.getActiveContactId === 'function') {
        return window.CompanionFeature.getActiveContactId();
      }
    } catch (e) {}
    var page = document.getElementById('companion-page');
    if (page && page.classList.contains('active')) return window._companionCid || null;
    return null;
  }

  function positionWindow() {
    var win = document.getElementById('call-window');
    if (!win) return;
    if (!S.size || typeof S.size.w !== 'number' || typeof S.size.h !== 'number') {
      S.size = { w: 280, h: 440 };
      Storage.set(KEY_SIZE, S.size);
    }
    win.style.width = S.size.w + 'px';
    win.style.height = S.size.h + 'px';
    var ins = safeInsets();
    if (S.pos) {
      win.style.left = clamp(S.pos.x, ins.left, Math.max(ins.left, window.innerWidth - ins.right - S.size.w)) + 'px';
      win.style.top = clamp(S.pos.y, ins.top, Math.max(ins.top, window.innerHeight - ins.bottom - S.size.h)) + 'px';
      win.style.right = 'auto'; win.style.bottom = 'auto';
    } else {
      win.style.right = Math.max(16, ins.right + 8) + 'px';
      win.style.top = Math.max(72, ins.top + 8) + 'px';
      win.style.left = 'auto'; win.style.bottom = 'auto';
    }
  }
  function positionPill() {
    var pill = document.getElementById('call-mini-pill');
    if (!pill) return;
    if (S.pillPos) {
      var ins = safeInsets();
      pill.style.left = clamp(S.pillPos.x, ins.left, Math.max(ins.left, window.innerWidth - ins.right - (pill.offsetWidth || 180))) + 'px';
      pill.style.top = clamp(S.pillPos.y, ins.top, Math.max(ins.top, window.innerHeight - ins.bottom - (pill.offsetHeight || 50))) + 'px';
      pill.style.right = 'auto'; pill.style.bottom = 'auto';
    }
  }

  // ---------- 拖拽 / 缩放（chat 用 _bindDrag，这里用 pointer 事件等价实现） ----------
  function bindDrag() {
    var win = document.getElementById('call-window');
    var head = document.getElementById('call-window-header');
    if (!win || !head) return;
    head.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.call-top-btn')) return;
      head.setPointerCapture(e.pointerId);
      S.dragOff = { x: e.clientX, y: e.clientY };
      S.dragSafe = safeInsets();
      head.style.cursor = 'grabbing';
    });
    head.addEventListener('pointermove', function (e) {
      if (!S.dragOff) return;
      var ins = S.dragSafe || safeInsets();
      win.style.left = clamp(S.pos ? S.pos.x + (e.clientX - S.dragOff.x) : e.clientX - S.dragOff.x, ins.left, Math.max(ins.left, window.innerWidth - ins.right - win.offsetWidth)) + 'px';
      win.style.top = clamp(S.pos ? S.pos.y + (e.clientY - S.dragOff.y) : e.clientY - S.dragOff.y, ins.top, Math.max(ins.top, window.innerHeight - ins.bottom - win.offsetHeight)) + 'px';
      win.style.right = 'auto'; win.style.bottom = 'auto';
    });
    function end(e) {
      if (!S.dragOff) return;
      S.dragOff = null;
      S.dragSafe = null;
      head.style.cursor = '';
      var r = win.getBoundingClientRect();
      S.pos = { x: r.left, y: r.top };
      Storage.set(KEY_POS, S.pos);
    }
    head.addEventListener('pointerup', end);
    head.addEventListener('pointercancel', end);
  }

  function bindResize() {
    var h = document.getElementById('call-resize-handle');
    var win = document.getElementById('call-window');
    if (!h || !win) return;
    h.addEventListener('pointerdown', function (e) {
      e.stopPropagation();
      h.setPointerCapture(e.pointerId);
      var r = win.getBoundingClientRect();
      S.resizeInit = { ex: e.clientX, ey: e.clientY, w: r.width, h: r.height };
    });
    h.addEventListener('pointermove', function (e) {
      if (!S.resizeInit) return;
      S.size.w = clamp(S.resizeInit.w + (e.clientX - S.resizeInit.ex), 160, 600);
      S.size.h = clamp(S.resizeInit.h + (e.clientY - S.resizeInit.ey), 240, 720);
      win.style.width = S.size.w + 'px';
      win.style.height = S.size.h + 'px';
    });
    function end() {
      if (!S.resizeInit) return;
      S.resizeInit = null;
      Storage.set(KEY_SIZE, S.size);
    }
    h.addEventListener('pointerup', end);
    h.addEventListener('pointercancel', end);
  }

  function bindPillDrag() {
    var pill = document.getElementById('call-mini-pill');
    if (!pill) return;
    pill.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.call-mini-hangup')) return;
      pill.setPointerCapture(e.pointerId);
      var r = pill.getBoundingClientRect();
      S.pillDragOff = { x: e.clientX - r.left, y: e.clientY - r.top };
      S.pillSafe = safeInsets();
    });
    pill.addEventListener('pointermove', function (e) {
      if (!S.pillDragOff) return;
      var ins = S.pillSafe || safeInsets();
      pill.style.left = clamp(e.clientX - S.pillDragOff.x, ins.left, Math.max(ins.left, window.innerWidth - ins.right - pill.offsetWidth)) + 'px';
      pill.style.top = clamp(e.clientY - S.pillDragOff.y, ins.top, Math.max(ins.top, window.innerHeight - ins.bottom - pill.offsetHeight)) + 'px';
      pill.style.right = 'auto'; pill.style.bottom = 'auto';
    });
    function end() {
      if (!S.pillDragOff) return;
      S.pillDragOff = null;
      S.pillSafe = null;
      var r = pill.getBoundingClientRect();
      S.pillPos = { x: r.left, y: r.top };
      Storage.set(KEY_PILL_POS, S.pillPos);
    }
    pill.addEventListener('pointerup', end);
    pill.addEventListener('pointercancel', end);
  }

  // ---------- 通话记录 ----------
  function callEvent(icon, label, detail, durSec, missed, cidOverride) {
    var cid = cidOverride || S.contactId || activeContactId;
    if (!cid) return;
    if (typeof recordCall === 'function') recordCall(cid, 'video', { duration: durSec || 0, missed: !!missed });
    addMessage({
      id: newId(), contactId: cid, sender: null, text: label,
      image: null, voice: null, timestamp: Date.now(), status: 'read',
      favorited: false, recalled: false, replyTo: null, type: 'call',
      icon: icon || 'fa-video', detail: detail || null
    }, { silent: true });
  }

  // ---------- 计时 ----------
  function tick() {
    if (!S.active || !S.startTime) return;
    S.elapsed = Date.now() - S.startTime;
    writeCallSession();
    var t = fmt(S.elapsed);
    var a = document.getElementById('call-timer-display');
    var b = document.getElementById('call-mini-timer');
    if (a) a.textContent = t;
    if (b) b.textContent = t;

    // 对方"动摇时刻"整通电话只评估一次
    if (!S.partnerHangupScheduled) {
      S.partnerHangupScheduled = true;
      var lo = 2 * 60 * 1000, hi = 4 * 60 * 60 * 1000;
      S.partnerHangupTimer = setTimeout(partnerHangupCheck, lo + Math.random() * (hi - lo));
    }
    S.rafId = requestAnimationFrame(tick);
  }

  function partnerHangupCheck() {
    if (!S.active || !S.startTime) return;
    var dur = Date.now() - S.startTime;
    if (dur < 2 * 60 * 1000) return;
    var bucket = dur < 3600000 ? 1 : (dur < 10800000 ? 2 : 3);
    var prob = bucket === 1 ? 0.15 : (bucket === 2 ? 0.35 : 0.45);
    if (Math.random() < prob) {
      var elapsed = dur;
      if (!tearDown()) return;
      callEvent('fa-phone-slash', theName() + ' 挂断了通话', fmt(elapsed), Math.floor(elapsed / 1000), false);
    }
  }

  function tearDown() {
    if (!S.active) return false;
    markCallInterval(S.contactId, S.activeSince || S.startTime || Date.now(), Date.now());
    S.active = false;
    S.activeSince = null;
    S.startTime = null;
    S.partnerHangupScheduled = false;
    // 一并收掉任何残留来电（遮罩、定时器、S.incomingCid、铃声），保证挂断一定彻底
    hideIncoming();
    if (S.rafId) { cancelAnimationFrame(S.rafId); S.rafId = null; }
    [S.connectingTimer, S.partnerHangupTimer].forEach(function (t) { if (t) clearTimeout(t); });
    S.connectingTimer = S.partnerHangupTimer = null;
    ['call-window', 'call-mini-pill', 'call-incoming-overlay'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.classList.remove('visible');
    });
    var sp = document.getElementById('call-size-presets');
    if (sp) sp.classList.remove('open');
    var win = document.getElementById('call-window');
    if (win) win.classList.remove('immersive');
    S.immersive = false;
    var ib = document.getElementById('call-immersive-btn');
    if (ib) { ib.classList.remove('active'); ib.querySelector('i').className = 'fas fa-eye-slash'; }
    clearCallSession();
    syncCallNativeAlarms();
    return true;
  }

  function endCall() {
    if (!S.active) {
      // 状态异常时（例如只剩来电遮罩）也要能点挂断清理干净
      hideIncoming();
      if (S.connectingTimer) { clearTimeout(S.connectingTimer); S.connectingTimer = null; }
      if (S.partnerHangupTimer) { clearTimeout(S.partnerHangupTimer); S.partnerHangupTimer = null; }
      if (S.rafId) { cancelAnimationFrame(S.rafId); S.rafId = null; }
      var w0 = document.getElementById('call-window');
      var p0 = document.getElementById('call-mini-pill');
      if (w0) w0.classList.remove('visible');
      if (p0) p0.classList.remove('visible');
      return;
    }
    // 用真实开始时间算时长，避免 requestAnimationFrame 被后台暂停时 S.elapsed 仍是旧值
    var dur = S.startTime ? (Date.now() - S.startTime) : (S.elapsed || 0);
    if (!tearDown()) return;
    callEvent('fa-video', '视频通话已结束', fmt(dur), Math.floor(dur / 1000), false);
  }

  // ---------- 发起 / 接听 ----------
  function startCall(isPartner, contactId) {
    inject();
    if (S.incomingCid) hideIncoming();
    var c = contactId ? memberById(contactId) : getActiveContact();
    if (!c || isGroupContact(c)) { toast('还没有梦角'); return; }
    // 已和同一位在通话/连接中：无论点 📹 还是重复接听，都只唤回当前窗口，绝不重开/重置计时
    if (S.active) {
      if (!isPartner || String(S.contactId) === String(c.id)) { restoreWindow(); return; }
      // 接听另一位来电时正常走 switchCall；这里兜底直接切人前先结束旧通话
      endCall();
    }

    S.active = true;
    S.activeSince = Date.now();
    S.startTime = null;
    S.elapsed = 0;
    S.isPartnerCall = !!isPartner;
    S.partnerHangupScheduled = false;
    S.minimized = false;
    S.contactId = c.id;
    // 清掉可能残留的上一通计时器，避免旧连接回调干扰新通话
    if (S.rafId) { cancelAnimationFrame(S.rafId); S.rafId = null; }
    if (S.partnerHangupTimer) { clearTimeout(S.partnerHangupTimer); S.partnerHangupTimer = null; }
    if (S.connectingTimer) { clearTimeout(S.connectingTimer); S.connectingTimer = null; }
    deferIncomingCallFor(c.id);
    cancelStaleCallNotifications(c.id);
    syncCallNativeAlarms();

    var win = document.getElementById('call-window');
    var conn = document.getElementById('call-connecting-state');
    var body = document.getElementById('call-window-body');
    if (win) win.classList.add('visible');
    if (conn) conn.classList.add('visible');
    if (body) body.style.display = 'none';
    win && win.classList.remove('immersive');
    S.immersive = false;

    ['call-conn-avatar', 'call-win-avatar', 'call-mini-av'].forEach(function (id) { fillAv(id); });
    ['call-conn-name', 'call-win-name', 'call-mini-name'].forEach(function (id) { fillNm(id); });
    applyBg();
    positionWindow();

    var t = document.getElementById('call-timer-display');
    if (t) t.textContent = '00:00';

    if (S.connectingTimer) clearTimeout(S.connectingTimer);

    if (!isPartner && Math.random() < 0.35) {
      var rejectDelay = 4000 + Math.random() * 8000;
      S.connectingTimer = setTimeout(function () {
        if (!S.active) return;
        var nm = theName();
        if (!tearDown()) return;
        var cn = document.getElementById('call-connecting-state');
        if (cn) cn.classList.remove('visible');
        var bd = document.getElementById('call-window-body');
        if (bd) bd.style.display = '';
        var labels = [
          nm + ' 未接听',
          nm + ' 正在忙，无法接听',
          nm + ' 拒绝了通话',
          nm + ' 暂时无法接听'
        ];
        callEvent('fa-phone-slash', labels[Math.floor(Math.random() * labels.length)], null, 0, true);
      }, rejectDelay);
    } else {
      S.connectingTimer = setTimeout(function () {
        if (!S.active) return;
        S.startTime = Date.now();
        if (conn) conn.classList.remove('visible');
        if (body) body.style.display = '';
        writeCallSession(true);
        tick();
      }, 1400 + Math.random() * 1400);
    }
  }

  // ---------- 梦角来电 ----------
  // 来电者单独记在 S.incomingCid 里，不再借用 S.active / S.contactId：
  // 这样正在和 A 通话时，B 仍然可以打进来，而 A 的通话状态不会被覆盖。
  function hideIncoming() {
    if (S.incomingTimer) { clearTimeout(S.incomingTimer); S.incomingTimer = null; }
    S.incomingCid = null;
    var ov = document.getElementById('call-incoming-overlay');
    if (ov) ov.classList.remove('visible');
    stopIncomingRing();
  }

  function rejectIncoming() {
    var c = incomingContact();
    var cid = S.incomingCid;
    hideIncoming();
    if (!cid || !c) return;
    callEvent('fa-phone-slash', myName() + '拒绝了 ' + (c.name || '对方') + ' 的通话', null, 0, true, cid);
  }

  function acceptIncoming() {
    var c = incomingContact();
    var cid = S.incomingCid;
    // 先彻底收掉来电层/铃声/超时，任何残留状态都不能卡住接听或挂断
    hideIncoming();
    if (!cid || !c) return;
    // 同一位梦角已经在通话/连接中：不重开、不重置计时，只把当前通话窗唤回来
    if (S.active) {
      if (String(S.contactId) === String(cid)) { restoreWindow(); return; }
      switchCall(cid);
      return;
    }
    var compCid = companionActiveCid();
    // 正在陪另一位（跨类型）：接受来电会结束陪伴
    if (compCid && compCid !== cid) {
      switchCompanionToCall(cid, compCid);
      return;
    }
    startCall(true, cid);
  }

  function switchCall(nextCid) {
    var currentCid = S.contactId;
    var current = currentCid ? memberById(currentCid) : null;
    var next = memberById(nextCid) || null;
    var currentName = (current && current.name) || '对方';
    var nextName = (next && next.name) || '对方';
    // 还在连接中就不算"正在通电话"，直接切换；接通后才可能挽留
    if (S.active && S.startTime && Math.random() < retainChance()) {
      showRetentionPrompt({
        name: currentName,
        avatarHtml: avatarHtml(contactAvatar(current)),
        line: retentionLine(),
        caption: '要留下继续通话吗？',
        stayText: '留下继续通话',
        leaveText: '还是接 ' + nextName + ' 的来电',
        onStay: function () {
          recordMissedIncoming(nextCid, Date.now());
          toast('你留在了和 ' + currentName + ' 的通话中');
        },
        onLeave: function () {
          endCall();
          startCall(true, nextCid);
        }
      });
      return;
    }
    endCall();
    startCall(true, nextCid);
  }

  function switchCompanionToCall(nextCid, compCid) {
    var comp = compCid ? memberById(compCid) : null;
    var compName = (comp && comp.name) || '对方';
    var next = memberById(nextCid) || null;
    var nextName = (next && next.name) || '对方';
    function leave() {
      try {
        if (window.CompanionFeature && typeof window.CompanionFeature.closePage === 'function') {
          window.CompanionFeature.closePage();
        }
      } catch (e) {}
      startCall(true, nextCid);
    }
    if (Math.random() < retainChance()) {
      showRetentionPrompt({
        name: compName,
        avatarHtml: avatarHtml(contactAvatar(comp)),
        line: retentionLine(),
        caption: '要留下继续陪伴吗？',
        stayText: '留下继续陪伴',
        leaveText: '还是接 ' + nextName + ' 的来电',
        onStay: function () {
          recordMissedIncoming(nextCid, Date.now());
          toast('你留在了和 ' + compName + ' 的陪伴中');
        },
        onLeave: leave
      });
      return;
    }
    leave();
  }

  // 返回 true 表示这位梦角的来电确实在响（或本来就在响）；false 表示被拦截/未展示。
  function showIncomingCall(contactId) {
    inject();
    // 明确传了 id 就必须能查到联系人，不能再回落到当前聊天对象（否则会弹错人/弹到正在通话的那位）
    var c = (contactId === undefined || contactId === null || contactId === '')
      ? getActiveContact()
      : memberById(contactId);
    if (!c || isGroupContact(c)) return false;
    if (typeof darkroomBlocks === 'function' && darkroomBlocks(c.id)) return false;  // 小黑屋反省中不接来电
    // 同一位梦角已经有通话（含闪退后还没恢复的 live session）：绝不再来一次电
    if (inCallWith(c.id)) return false;
    if (document.getElementById('companion-incoming-overlay')) return false; // 陪伴邀请全屏层正开着，别叠两层
    var ov = document.getElementById('call-incoming-overlay');
    if (!ov) return false;
    if (S.incomingCid) {
      // 已经有一通来电正在响：同一位保持现状（不重置超时/铃声），另一位不叠两层
      if (String(S.incomingCid) === String(c.id) && ov.classList.contains('visible')) return true;
      if (ov.classList.contains('visible')) return false;
      hideIncoming(); // 只剩残留状态（遮罩已不在显示），先清干净再展示新来电
    }
    var compCid = companionActiveCid();
    if (compCid && compCid === c.id) return false;   // 正在陪同一位，不用再打电话过来

    S.incomingCid = c.id;
    fillAv('call-inc-avatar', c);
    fillNm('call-inc-name', c);
    applyIncomingBg(c);
    ov.classList.add('visible');
    startIncomingRing(c.id);
    if (S.incomingTimer) clearTimeout(S.incomingTimer);

    var autoRejectChance = 0.30;
    if (Math.random() < autoRejectChance) {
      var rejectDelay = 4000 + Math.random() * 6000;
      S.incomingTimer = setTimeout(function () {
        if (S.incomingCid !== c.id) return;
        hideIncoming();
        var labels = [
          c.name + ' 的来电，' + myName() + '未接听',
          myName() + '拒绝了 ' + c.name + ' 的通话',
          '错过了 ' + c.name + ' 的来电',
          myName() + '暂时无法接听 ' + c.name + ' 的通话'
        ];
        callEvent('fa-phone-slash', labels[Math.floor(Math.random() * labels.length)], null, 0, true, c.id);
      }, rejectDelay);
    } else {
      S.incomingTimer = setTimeout(function () {
        if (S.incomingCid !== c.id) return;
        hideIncoming();
        callEvent('fa-phone-slash', myName() + '未接听 ' + c.name + ' 的来电', null, 0, true, c.id);
      }, 60000);
    }
    return true;
  }

  // 后台通知补投递：通知里已经提示"来电"，回到前台时如果已经错过，
  // 就补一条未接来电记录，保证通知和聊天/通话记录对得上。
  function recordMissedIncoming(contactId, at) {
    var c = contactId ? memberById(contactId) : null;
    if (!c || isGroupContact(c)) return;
    if (typeof darkroomBlocks === 'function' && darkroomBlocks(contactId)) return;  // 小黑屋不记未接来电
    var ts = Number(at) || Date.now();
    if (typeof recordCall === 'function') {
      recordCall(contactId, 'video', { duration: 0, missed: true, ts: ts });
    }
    addMessage({
      id: newId(), contactId: contactId, sender: null,
      text: '错过了 ' + (c.name || '对方') + ' 的来电',
      image: null, voice: null, timestamp: ts, status: 'read',
      favorited: false, recalled: false, replyTo: null, type: 'call',
      icon: 'fa-phone-slash', detail: null
    }, { silent: true });
  }

  function minimizeWindow() {
    S.minimized = true;
    var w = document.getElementById('call-window');
    if (w) w.classList.remove('visible');
    var p = document.getElementById('call-mini-pill');
    if (p) { p.classList.add('visible'); positionPill(); }
    writeCallSession(true);
  }
  function restoreWindow() {
    S.minimized = false;
    var p = document.getElementById('call-mini-pill');
    if (p) p.classList.remove('visible');
    var w = document.getElementById('call-window');
    if (w) { positionWindow(); w.classList.add('visible'); }
    writeCallSession(true);
  }

  // ---------- 启动时恢复未挂断的通话 ----------
  function restoreCallSession() {
    var session = Storage.get(KEY_LIVE);
    if (!session || !session.contactId || !session.startTs) return false;
    var c = (typeof memberById === 'function') ? memberById(session.contactId) : null;
    if (!c || isGroupContact(c)) { clearCallSession(); return false; }
    if (settings && settings.callFeatureEnabled === false) { clearCallSession(); return false; }
    if (S.active) return false;

    inject();
    // 恢复前把可能正在响的来电（遮罩/定时器/S.incomingCid/铃声）彻底清掉：
    // 否则同一位的来电会残留状态，恢复后既继续响铃又挡住后面的来电。
    hideIncoming();
    if (S.connectingTimer) { clearTimeout(S.connectingTimer); S.connectingTimer = null; }
    if (S.partnerHangupTimer) { clearTimeout(S.partnerHangupTimer); S.partnerHangupTimer = null; }
    if (S.rafId) { cancelAnimationFrame(S.rafId); S.rafId = null; }
    S.active = true;
    S.contactId = c.id;
    S.startTime = Math.min(Number(session.startTs) || Date.now(), Date.now());
    S.activeSince = S.startTime;
    S.elapsed = Math.max(0, Date.now() - S.startTime);
    S.isPartnerCall = !!session.isPartnerCall;
    S.partnerHangupScheduled = false;
    S.minimized = !!session.minimized;
    S.immersive = !!session.immersive;
    S.connectingTimer = null;
    S.incomingTimer = null;
    deferIncomingCallFor(c.id, true);
    cancelStaleCallNotifications(c.id);
    syncCallNativeAlarms();

    var win = document.getElementById('call-window');
    var conn = document.getElementById('call-connecting-state');
    var body = document.getElementById('call-window-body');
    var pill = document.getElementById('call-mini-pill');
    if (conn) conn.classList.remove('visible');
    if (body) body.style.display = '';
    if (win) {
      win.classList.toggle('immersive', S.immersive);
      win.classList.add('visible');
    }
    var ib = document.getElementById('call-immersive-btn');
    if (ib) {
      ib.classList.toggle('active', S.immersive);
      ib.querySelector('i').className = S.immersive ? 'fas fa-eye' : 'fas fa-eye-slash';
    }
    ['call-conn-avatar', 'call-win-avatar', 'call-mini-av'].forEach(function (id) { fillAv(id); });
    ['call-conn-name', 'call-win-name', 'call-mini-name'].forEach(function (id) { fillNm(id); });
    applyBg();
    positionWindow();
    if (S.minimized) {
      if (win) win.classList.remove('visible');
      if (pill) { pill.classList.add('visible'); positionPill(); }
    } else if (pill) {
      pill.classList.remove('visible');
    }

    tick();
    writeCallSession(true);
    return true;
  }

  function scheduleCallRestore() {
    var tries = 0;
    function attempt() {
      var session = Storage.get(KEY_LIVE);
      if (!session || !session.contactId || !session.startTs) return;
      var c = (typeof memberById === 'function') ? memberById(session.contactId) : null;
      // 等 loadAllData 把联系人读出来；联系人确实被删了则最多等 10 秒后清理
      if (!c && tries < 20) { tries++; setTimeout(attempt, 500); return; }
      if (!c) { clearCallSession(); return; }
      if (restoreCallSession() && typeof toast === 'function') toast('通话已恢复，计时已接续');
    }
    setTimeout(attempt, 1500);
  }
  function toggleImmersive() {
    S.immersive = !S.immersive;
    var w = document.getElementById('call-window');
    if (w) w.classList.toggle('immersive', S.immersive);
    var b = document.getElementById('call-immersive-btn');
    if (b) {
      b.classList.toggle('active', S.immersive);
      b.querySelector('i').className = S.immersive ? 'fas fa-eye' : 'fas fa-eye-slash';
    }
  }

  // ---------- 随机来电：登记为"每位梦角各自独立"的活动 ----------
  // chat companion.js scheduleRandomInvite 的数字：每 15~60 分钟检查一次 → 25% 概率发起。
  // 原实现是单个全局定时器 + 取当前梦角，等于只有"正在聊天的那位"会打来；
  // 现在每位梦角各自排期、各自掷骰子，A 的来电不会占用 B 的排期。
  // 注：chat 里这一步之后还有 50% 概率改走陪伴邀请；本项目没有 companion 模块，
  //     所以触发即视为视频通话。
  registerPartnerActivity({
    key: 'incoming-call',
    nextAt: function () { return Date.now() + (15 + Math.random() * 45) * 60000; },
    chance: function () { return 25; },
    enabled: function (c) { return settings.callFeatureEnabled !== false; },
    run: function (c) { showIncomingCall(c.id); }
  });

  window.CallFeature = {
    start: function () { startCall(false); },
    showIncomingCall: showIncomingCall,
    recordMissedIncoming: recordMissedIncoming,
    startCall: startCall,
    end: endCall,
    restoreWindow: restoreWindow,
    isActive: function () { return S.active; },
    // 当前正在通话/连接中的梦角（没有通话时为 null）
    getActiveContactId: function () { return S.active ? (S.contactId || null) : null; },
    // 闪退恢复前也把 live session 里的梦角视为通话中（原生排期/补投递都要跳过 TA 的来电）
    getLiveCallContactId: function () { return liveSessionCid() || null; },
    getPendingIncomingId: function () { return S.incomingCid || null; },
    // 某个时刻是否正和这位梦角通话/连接中（含刚挂断一瞬的宽限，用于丢弃通话期间到点的来电事件）
    wasInCallAt: function (cid, ts) {
      if (!cid) return false;
      if (inCallWith(cid)) return true;
      var t = Number(ts) || 0;
      for (var i = _recentCallIntervals.length - 1; i >= 0; i--) {
        var it = _recentCallIntervals[i];
        if (it.cid !== cid) continue;
        if (!t || (t >= it.start - 60000 && t <= it.end + 60000)) return true;
      }
      return false;
    },
    // 闪退恢复
    restoreSession: restoreCallSession,
    clearSession: clearCallSession
  };

  // 旋转屏幕 / 状态栏高度变化后，别让悬浮窗或迷你条停在安全区外
  window.addEventListener('resize', function () {
    if (!S.active) return;
    if (S.minimized) positionPill(); else positionWindow();
  });

  // 退到后台 / 页面被关闭前再写一次心跳，尽量把最后状态留在本地
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') writeCallSession(true);
  });
  window.addEventListener('pagehide', function () { writeCallSession(true); });

  // 等 loadAllData 读完联系人后再恢复（联系人被删时自动清理）
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scheduleCallRestore);
  } else {
    scheduleCallRestore();
  }
})();
