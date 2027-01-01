/* ============ 字卡传讯 · 应用入口 ============ */

(function () {
  'use strict';

  // 键盘弹出时 visualViewport 会比布局视口矮。Android 15+ 强制边到边布局后，
  // 部分机型 WebView 不再跟着键盘缩小，固定定位的弹窗（包括「新建梦角」的取名框）
  // 会被键盘整个盖住，看起来就像点了没反应。把可见区域写进 CSS 变量，
  // 弹窗和遮罩按可见区域居中，键盘再高也能点到按钮。
  function syncAppViewport() {
    var root = document.documentElement;
    var vv = window.visualViewport;
    var h = vv && vv.height > 50 ? vv.height : window.innerHeight;
    var top = vv && vv.height > 50 ? (vv.offsetTop || 0) : 0;
    root.style.setProperty('--app-vv-top', top + 'px');
    root.style.setProperty('--app-vv-height', h + 'px');

    // 键盘弹出：布局视口没跟着缩小时（Android 15+ 边到边），把当前页面
    // 的高度收到可见区域，输入框才会贴着键盘，而不是被整个盖住。
    var kbOpen = !!(vv && vv.height > 50 && window.innerHeight - vv.height > 80);
    if (document.body) document.body.classList.toggle('kb-open', kbOpen);

    // 键盘一出现就把聊天滚到底，省得还要手动滑到最下面
    if (kbOpen) {
      var stream = document.getElementById('chat-stream');
      if (stream && stream.offsetParent !== null) {
        requestAnimationFrame(function () { stream.scrollTop = stream.scrollHeight; });
      }
    }
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncAppViewport);
    window.visualViewport.addEventListener('scroll', syncAppViewport);
  }
  window.addEventListener('resize', syncAppViewport);
  window.addEventListener('orientationchange', syncAppViewport);
  syncAppViewport();
  window.syncAppViewport = syncAppViewport;

  // 聚焦聊天输入框后，等键盘动画结束再把消息滚到底，
  // 避免最新几条消息被键盘挡住还要手动滑。
  document.addEventListener('focusin', function (e) {
    var t = e.target;
    if (!t || t.id !== 'message-input') return;
    setTimeout(function () {
      var stream = document.getElementById('chat-stream');
      if (stream) stream.scrollTop = stream.scrollHeight;
    }, 320);
  });

  document.addEventListener('DOMContentLoaded', async function () {
    syncAppViewport();
    // 缓存 DOM
    DOMElements = {
      chatStream: document.getElementById('chat-stream'),
      chatHeadName: document.getElementById('chat-head-name'),
      chatHeadStatus: document.getElementById('chat-head-status'),
      messageInput: document.getElementById('message-input'),
      sendBtn: document.getElementById('send-btn'),
      moreBtn: document.getElementById('more-btn'),
      morePanel: document.getElementById('more-panel'),
      videocallBtn: document.getElementById('videocall-btn'),
      attachmentBtn: document.getElementById('attachment-btn'),
      imageInput: document.getElementById('image-input'),
      comboBtn: document.getElementById('combo-btn'),
      stickerPop: document.getElementById('user-sticker-picker'),
      popBody: document.getElementById('combo-content-area'),
      voiceMicBtn: document.getElementById('voice-mic-btn'),
      voiceWrap: document.getElementById('voice-hold-wrap'),
      voiceBtn: document.getElementById('voice-hold-btn'),
      voiceHint: document.getElementById('voice-rec-hint'),
      continueBtn: document.getElementById('continue-btn'),
      batchBtn: document.getElementById('batch-btn'),
      batchPreview: document.getElementById('batch-preview'),
      replyPreview: document.getElementById('reply-preview'),
      contactList: document.getElementById('contact-list'),
      contactSearch: document.getElementById('contact-search'),
      settingsBody: document.getElementById('settings-body'),
      sheetMask: document.getElementById('sheet-mask'),
      actionSheet: document.getElementById('action-sheet'),
      imgViewer: document.getElementById('img-viewer'),
      imgViewerImg: document.getElementById('img-viewer-img')
    };

    // 加载数据 + 主题
    loadAllData();
    // 申请持久化存储：系统空间紧张时不要优先清掉我们的数据
    if (typeof ensurePersistentStorage === 'function') {
      ensurePersistentStorage().catch(function () {});
    }
    // 图片本体存在 IndexedDB，启动时先把存档里的引用换回 dataURL，
    // 否则头像 / 表情包 / 朋友圈配图都会显示成一串 idbimg:// 文本。
    if (typeof hydrateAllImages === 'function') {
      try {
        var imgStat = await hydrateAllImages();
        window.__KISMET_IMG_MISSING__ = (imgStat && imgStat.missing) || 0;
        if (imgStat && imgStat.missing) console.warn('[storage] 有 ' + imgStat.missing + ' 张图片未能恢复');
      } catch (e) { console.warn('[storage] 图片恢复失败:', e); }
    }
    // 完整聊天记录存在 IndexedDB：和 localStorage 的最近 300 条合并后再渲染，
    // 避免重开 App 后旧消息被 300 条上限截断。
    if (typeof hydrateMessages === 'function') {
      try {
        // 返回 true 表示合并了旧消息或修正了旧时间戳，立即落盘一次，
        // 避免每次启动都重复修复同一批历史数据。
        var hydrated = await hydrateMessages();
        if (hydrated && typeof saveData === 'function') saveData();
      } catch (e) { console.warn('[storage] 聊天记录恢复失败:', e); }
    }
    applyBubbleTheme();
    if (typeof applyAppearance === 'function') applyAppearance();
    // 伙伴活动的首次推进放到 initNotifyKeepAlive 里，等后台待投递 drain 完再跑，
    // 避免把原生已经弹过通知的事件在启动时重复触发一次。

    // 初始化各模块
    initHome();
    initContacts();
    initContactInfo();
    if (typeof initDarkroom === 'function') initDarkroom();
    if (typeof initReverseDarkroom === 'function') initReverseDarkroom();
    if (typeof initEmotion === 'function') initEmotion();
    initStickers();
    initMoments();
    initTransfer();
    initAsk();
    initReverseQuestionnaire();
    if (typeof initCheckin === 'function') initCheckin();
    initInputBar();

    // 主动发送定时器（设置里开启时生效）
    if (typeof startAutoSend === 'function') startAutoSend();
    // 梦角状态：每 30~60 分钟从状态字卡里随机换一条
    if (typeof startStatusTimer === 'function') startStatusTimer();

    // 通知与后台保活
    initNotifyKeepAlive();

    // 学语：启动时补跑到期的主动理卡，并为已开启但尚未排期的梦角补排
    try { if (typeof inspireStartup === 'function') inspireStartup(); } catch (e) {}
    // 情绪字卡：启动时补撤遗留的撤回排期，并起定时器检查 1~3 分钟后的撤回
    try { if (typeof moodStartup === 'function') moodStartup(); } catch (e) {}

    // 历史版本把图片直接存在 localStorage 里，这里统一迁移到 IndexedDB。
    // 放到下一轮事件循环：先让界面渲染出来，再在后台慢慢搬。
    setTimeout(function () {
      try { Storage.repersistAll(); } catch (e) { console.warn('[storage] 迁移图片失败:', e); }
    }, 0);
    // 图片库里有引用、但图片本体丢失时，尝试从最近的自动备份里按内容找回。
    // 只在确实有缺失时才读备份，正常启动不会产生额外开销。
    setTimeout(function () {
      if (typeof AutoBackup === 'undefined' || typeof AutoBackup.recoverMissingImages !== 'function') return;
      if (!(Number(window.__KISMET_IMG_MISSING__) > 0)) return;
      AutoBackup.recoverMissingImages().then(function (res) {
        if (!res || !res.recovered) return;
        return Promise.resolve(typeof hydrateAllImages === 'function' ? hydrateAllImages() : null).then(function (stat) {
          if (stat) window.__KISMET_IMG_MISSING__ = stat.missing || 0;
          if (typeof hydrateMessages === 'function') return hydrateMessages();
        }).then(function () {
          if (typeof saveData === 'function') saveData();
          if (typeof renderHome === 'function') { try { renderHome(); } catch (e) {} }
          if (typeof renderContactList === 'function') { try { renderContactList(); } catch (e) {} }
          if (typeof renderAllMessages === 'function' && typeof activeContactId !== 'undefined' && activeContactId) {
            try { renderAllMessages(); } catch (e) {}
          }
          if (typeof toast === 'function') toast('已从自动备份找回 ' + res.recovered + ' 张图片');
        });
      }).catch(function (e) { console.warn('[autobackup] 恢复缺失图片失败:', e); });
    }, 9000);
    // 清理删除内容后遗留的图片，避免图库越用越大（不阻塞启动）
    setTimeout(function () {
      try { Storage.gcImages(); } catch (e) {}
    }, 15000);
    // 每天在应用私有目录留一份完整备份（仅 APK 生效，浏览器自动跳过）
    setTimeout(function () {
      if (typeof AutoBackup !== 'undefined' && AutoBackup.maybeAuto) {
        try { AutoBackup.maybeAuto(); } catch (e) { console.warn('[autobackup] 启动检查失败:', e); }
      }
    }, 12000);

    // 设置页返回：子页先回主设置，否则回主页
    document.getElementById('btn-settings-back').addEventListener('click', function () {
      if (typeof settingsBack === 'function') settingsBack();
      else { showView('home'); renderHome(); }
    });

    // 联系人列表返回按钮：回主页
    document.getElementById('btn-contacts-back').addEventListener('click', function () {
      showView('home');
      renderHome();
    });

    // 返回主页按钮（含朋友圈等动态渲染出来的返回键）：统一用事件委托，避免动态插入的按钮漏绑
    document.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest && e.target.closest('[data-back-home]');
      if (!btn) return;
      showView('home');
      renderHome();
    });

    // 底部四格导航
    bindBottomNav();

    // 全局：ESC/点击遮罩关闭弹层
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeSheet(); hideAllPopups(); }
    });

    // 默认进主页
    showView('home');

    // 上次导入备份时部分媒体没能恢复：主数据已就绪，这里补一句提示（只提示一次）
    try {
      var mediaWarn = Storage.get('lastImportMediaWarning');
      if (mediaWarn) {
        Storage.remove('lastImportMediaWarning');
        setTimeout(function () {
          if (typeof toast === 'function') toast('部分' + mediaWarn + '未能从备份恢复，其余数据已导入');
        }, 1200);
      }
    } catch (e) {}

    // 点击通知冷启动：原生暂存了目标会话，等页面脚本就绪后主动取走并跳转。
    setTimeout(function () {
      try {
        var NP = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.NotificationPlugin;
        if (!NP || typeof NP.consumeLaunchTarget !== 'function') return;
        NP.consumeLaunchTarget().then(function (res) {
          if (res && (res.cid || res.kind) && typeof window.__kismetOpenFromNotification === 'function') {
            window.__kismetOpenFromNotification(res.cid || '', res.kind || '');
          }
        }).catch(function () {});
      } catch (e) {}
    }, 400);
  });

  // ---------- 四格导航 ----------
  function bindBottomNav() {
    var nav = document.getElementById('bottom-nav');
    nav.addEventListener('click', function (e) {
      var btn = e.target.closest('.nav-item');
      if (!btn) return;
      var tab = btn.dataset.nav;

      // 点当前已激活的格 → 返回主页
      var alreadyActive = btn.classList.contains('active');
      if (alreadyActive) {
        showView('home');
        renderHome();
        return;
      }

      if (tab === 'chat') {
        showView('contacts');
        renderContactList();
      } else if (tab === 'moments') {
        showView('moments');
        renderMoments(null);      // 从导航进入：清除梦角资料页带来的按人过滤
      } else if (tab === 'letters') {
        showView('letters');
        if (typeof envelopeTick === 'function') envelopeTick();
        if (typeof renderLetters === 'function') renderLetters();
      } else if (tab === 'settings') {
        _settingsReturnView = null;   // 从导航直接进设置：没有来路可回
        showView('settings');
        renderSettings();
      }
    });
  }

  // ---------- 通知与后台保活 ----------
  function initNotifyKeepAlive() {
    // APK：拉起前台服务（状态栏常驻通知 + WakeLock + 5 分钟定时唤醒）
    var native = !!(window.ForegroundBridge && ForegroundBridge.isSupported());
    if (native && settings.keepAliveEnabled !== false) {
      try { ForegroundBridge.start(); } catch (e) {}
    }

    // 数据、聊天归档与各模块都已就绪：补跑启动期间挂起的原生 drain / sync 请求
    try { if (typeof window.__kismetNotifyReadyFlush === 'function') window.__kismetNotifyReadyFlush(); } catch (e) {}

    // 原生闹钟排期：把"未来几次梦角说话"交给 AlarmManager。
    //
    // 冷启动顺序很重要：先通知原生补投后台已经到点的事件（drain 会推进对应活动
    // 的状态），再跑伙伴活动；否则页面一启动就把后台弹过的邀约/来信/来电再触发
    // 一次，和通知栏里的那条重复。
    function _notifyMaintenanceTick(allowActivities, force) {
      var drained = null;
      try { drained = notifyDrainNativeAlarms(); } catch (e) {}
      Promise.resolve(drained).catch(function () {}).then(function () {
        // drain 是异步的，期间用户可能已经切走；后台交给原生，页面不再补投。
        var stillFocused = false;
        try {
          stillFocused = (typeof _nbFocused === 'function')
            ? _nbFocused()
            : (document.visibilityState !== 'hidden');
        } catch (e2) { stillFocused = false; }
        if (allowActivities && (stillFocused || force)) {
          try { if (typeof partnerActivityTick === 'function') partnerActivityTick(); } catch (e) {}
          try { if (typeof envelopeTick === 'function') envelopeTick(); } catch (e) {}
          try { if (typeof inspireCatchup === 'function') inspireCatchup(); } catch (e) {}
        }
        try { notifySyncNativeAlarms(); } catch (e) {}
      });
    }
    // 启动时允许推进伙伴活动（App 正打开着），但必须等 drain 完成后。
    // force=true：冷启动瞬间原生可能还没把"已聚焦"推过来，别因此漏掉首轮结算。
    _notifyMaintenanceTick(true, true);
    // 页面在前台时每分钟维护一次：补后台事件 → 推进到期活动 → 重排原生闹钟。
    // 后台不推进活动：那些事件归原生闹钟管，JS 再跑一遍会和原生通知各弹一次。
    setInterval(function () { _notifyMaintenanceTick(true); }, 60000);

    // Android 13+ 通知权限：必须在界面处于前台时申请，否则系统根本不弹窗，
    // 用户会以为"通知开着却收不到"。首次启动引导一次，之后可在设置里手动开。
    if (native && !Storage.get('notifyPermAsked')) {
      setTimeout(function () {
        try {
          notifyRequestPermission().then(function (p) {
            if (p !== 'granted') toast('通知权限未开启，可在设置 → 通知内容里重新授权');
          });
        } catch (e) {}
      }, 1200);
      Storage.set('notifyPermAsked', true);
    }

    // 原生首次启动：依次引导三个权限，缺一个后台都可能漏消息。
    // 只引导一次，之后在设置页里可以手动再开。
    if (native && !Storage.get('keepAliveGuided')) {
      setTimeout(function () {
        try {
          ForegroundBridge.isBatteryOptimized(function (ignored) {
            if (ignored) return;
            toast('为后台不漏消息，请允许本应用忽略电池优化');
            ForegroundBridge.requestBatteryOptimization();
          });
        } catch (e) {}
      }, 2500);

      setTimeout(function () {
        try {
          ForegroundBridge.requestExactAlarm(function (r) {
            if (r && r.needAction) toast('请允许「闹钟和提醒」，后台提醒才准时');
          });
        } catch (e) {}
      }, 6000);

      setTimeout(function () {
        try {
          ForegroundBridge.getManufacturer(function (brand) {
            var domestic = brand === 'xiaomi' || brand === 'huawei'
              || brand === 'oppo' || brand === 'vivo' || brand === 'meizu';
            if (!domestic) return;
            toast('为后台不漏消息，请把本应用加入自启动/后台白名单');
            ForegroundBridge.openBatterySaverGuide();
          });
        } catch (e) {}
      }, 10000);

      Storage.set('keepAliveGuided', true);
    }

    // 切后台：再拉一次前台服务（被厂商清掉时能自愈），并把数据立即落盘
    // 回前台：补投递离线队列里积压的梦角消息
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') {
        try { (typeof flushSave === 'function' ? flushSave : saveData)(); } catch (e) {}
        // 原生壳额外兜底：即使原生生命周期回调没来得及注入，页面自己也要切到后台态
        if (native) { try { window.__kismetNativeAppState(false); } catch (e) {} }
        // 切后台前把闹钟排期落定；之后再 tick 也不会重排（见 notifySyncNativeAlarms），
        // 确保系统闹钟能真正到点触发，而不是被 JS 不断往后推。
        try { notifySyncNativeAlarms(true); } catch (e) {}
        try {
          if (native && settings.keepAliveEnabled !== false) ForegroundBridge.start();
        } catch (e) {}
        return;
      }
      // 回前台：先把"后台到点弹过通知"的消息补进聊天，再重排闹钟
      if (native) { try { window.__kismetNativeAppState(true); } catch (e) {} }
      // 从系统设置返回：刷新通知权限状态（设置页打开时同步更新文案）
      try {
        if (typeof refreshNotifyPermissionUi === 'function') refreshNotifyPermissionUi();
      } catch (e) {}
      try { notifyDrainNativeAlarms(); } catch (e) {}
      // 回前台先结算小黑屋（可能后台期间已经到点，自动补上释放提示）
      try { if (typeof darkroomTick === 'function') darkroomTick(); } catch (e) {}
      // 学语：补发后台期间到期的主动理卡
      try { if (typeof inspireCatchup === 'function') inspireCatchup(); } catch (e) {}
      // 情绪字卡：回前台补处理后台期间到期的撤回
      try { if (typeof moodCatchup === 'function') moodCatchup(); } catch (e) {}
      // 回前台按持久化截止时间重新对齐主动发送（到点就立刻补发，没到点不会重置倒计时）
      try { if (typeof startAutoSend === 'function') startAutoSend(); } catch (e) {}
      try { notifySyncNativeAlarms(); } catch (e) {}
      try {
        if (window.OfflineReminder && typeof OfflineReminder.drain === 'function') OfflineReminder.drain();
      } catch (e) {}
      try { if (typeof renderContactList === 'function') renderContactList(); } catch (e) {}
      try { if (typeof updateNavBadge === 'function') updateNavBadge(); } catch (e) {}
    });
  }

  // ---------- 视图切换 ----------
  var NAV_FOR_VIEW = {
    home: null, contacts: 'chat', chat: 'chat', contactinfo: 'chat',
    moments: 'moments', letters: 'letters', settings: 'settings',
    entertainment: null, period: null, schedule: null, games: null, study: null, realm: null
  };

  window.showView = function (name) {
    document.querySelectorAll('.view').forEach(function (v) { v.classList.remove('active'); });
    var view = document.getElementById('view-' + name);
    if (view) view.classList.add('active');

    // 悬浮导航：只在主页显示；由导航键进入的界面一律隐藏导航键，靠页内返回键返回
    document.body.classList.toggle('show-nav', name === 'home');

    // 高亮当前格（聊天页属于“聊天”格）
    var tab = NAV_FOR_VIEW[name];
    document.querySelectorAll('.nav-item').forEach(function (b) {
      b.classList.toggle('active', b.dataset.nav === tab);
    });

    if (name !== 'chat') hideAllPopups();

    // 主页是全屏固定布局：隐藏时量不到高度，显示出来必须重新适配一次
    if (name === 'home' && typeof fitHomeToScreen === 'function') fitHomeToScreen();

    // 次级页面各自按需重绘（经期 / 日程 / 娱乐）
    try {
      if (name === 'period' && window.PeriodApp) PeriodApp.onShow();
      else if (name === 'schedule' && window.ScheduleApp) ScheduleApp.onShow();
      else if (name === 'entertainment' && window.EntertainmentApp) EntertainmentApp.onShow();
      else if (name === 'games' && window.GamesApp) GamesApp.onShow();
      else if (name === 'study' && window.StudyApp) StudyApp.onShow();
      else if (name === 'realm' && window.RealmApp) RealmApp.onShow();
    } catch (e) { console.warn('[showView] 页面初始化失败:', name, e); }

    // 反向小黑屋：只在对应梦角的聊天页盖全屏遮罩，离开聊天页时收起
    try { if (typeof reverseDarkroomSyncUi === 'function') reverseDarkroomSyncUi(); } catch (e) {}
  };
})();
