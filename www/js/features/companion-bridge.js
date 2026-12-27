/* ============ 𝓚𝓲𝓼𝓶𝓮𝓽 · 陪伴桥接层 ============
 * 陪伴模块从 chat 移植过来，这里补上 Kismet 的存储、通知、聊天事件和入口流程。
 * 所有陪伴数据按梦角分开存：key = <base>__<contactId>。
 */
(function () {
  'use strict';

  // ---------- IndexedDB 键值库（兼容 localforage 的最小接口） ----------
  var DB_NAME = 'kismet_companion';
  var STORE = 'kv';
  var _dbPromise = null;

  function openDB() {
    if (_dbPromise) return _dbPromise;
    _dbPromise = new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    return _dbPromise;
  }

  function store(mode) {
    return openDB().then(function (db) {
      return db.transaction(STORE, mode).objectStore(STORE);
    });
  }

  var CompanionStore = {
    getItem: function (key) {
      return store('readonly').then(function (s) {
        return new Promise(function (resolve, reject) {
          var r = s.get(key);
          r.onsuccess = function () { resolve(r.result === undefined ? null : r.result); };
          r.onerror = function () { reject(r.error); };
        });
      });
    },
    setItem: function (key, value) {
      return store('readwrite').then(function (s) {
        return new Promise(function (resolve, reject) {
          var tx = s.transaction;
          // 必须等事务真正提交成功再 resolve：只等 request.onsuccess 时，
          // 进程被杀 / 页面被冻结可能丢掉还没提交的最后一次写入。
          tx.oncomplete = function () { resolve(value); };
          tx.onerror = function () { reject(tx.error || new Error('陪伴数据写入失败')); };
          tx.onabort = function () { reject(tx.error || new Error('陪伴数据写入中止')); };
          try { s.put(value, key); } catch (e) { reject(e); }
        });
      });
    },
    removeItem: function (key) {
      return store('readwrite').then(function (s) {
        return new Promise(function (resolve, reject) {
          var tx = s.transaction;
          tx.oncomplete = function () { resolve(); };
          tx.onerror = function () { reject(tx.error || new Error('陪伴数据删除失败')); };
          tx.onabort = function () { reject(tx.error || new Error('陪伴数据删除中止')); };
          try { s.delete(key); } catch (e) { reject(e); }
        });
      });
    },
    keys: function () {
      return store('readonly').then(function (s) {
        return new Promise(function (resolve, reject) {
          var r = s.getAllKeys();
          r.onsuccess = function () { resolve(r.result || []); };
          r.onerror = function () { reject(r.error); };
        });
      });
    }
  };

  window.CompanionStore = CompanionStore;
  window.localforage = CompanionStore;

  // ---------- 当前正在陪伴的梦角 ----------
  window._companionCid = null;

  // 指定梦角的键（异步上传/补录时当前梦角可能已经切走，需要写回原来那位）
  window.getStorageKeyFor = function (base, cid) {
    return String(base) + '__' + (cid || 'default');
  };
  window.getStorageKey = function (base) {
    return window.getStorageKeyFor(base, window._companionCid);
  };

  // 陪伴模块沿用的通知函数名
  window.showNotification = function (msg, type, ms) {
    if (typeof toast === 'function') toast(String(msg || ''));
  };

  window._companionContact = function () {
    var id = window._companionCid;
    if (!id || typeof memberById !== 'function') return null;
    return memberById(id);
  };

  // 陪伴事件写回聊天（和通话记录同一种样式）
  // cidOverride：给"其他梦角发来的邀请/错过的邀请"指定留痕对象，
  // 不能借用当前正在陪伴的那位。
  window._addCallEventFor = function (cid, icon, label, detail) {
    cid = cid || window._companionCid || (typeof activeContactId !== 'undefined' ? activeContactId : null);
    if (!cid || typeof addMessage !== 'function') return;
    addMessage({
      id: (typeof newId === 'function' ? newId() : String(Date.now())),
      contactId: cid,
      sender: null,
      text: label,
      image: null,
      voice: null,
      timestamp: Date.now(),
      status: 'read',
      favorited: false,
      recalled: false,
      replyTo: null,
      type: 'call',
      icon: icon || 'fa-hand-holding-heart',
      detail: detail || null
    }, { silent: true });
  };
  window._addCallEvent = function (icon, label, detail) {
    return window._addCallEventFor(null, icon, label, detail);
  };

  // 梦角主动邀请：前台由全屏邀请负责，后台走系统通知
  window._sendPartnerNotification = function (title, body, cid) {
    cid = cid || window._companionCid;
    if (!cid) return;
    var focused = false;
    try {
      focused = document.visibilityState === 'visible' &&
        (typeof document.hasFocus !== 'function' || document.hasFocus());
    } catch (e) { focused = false; }
    if (focused) return;
    if (typeof notifyDeliver === 'function') {
      notifyDeliver(cid, title, body, 'companion');
    }
  };

  // ---------- 梦角列表 / 选择 ----------
  function dreamContacts() {
    if (typeof contacts === 'undefined' || !Array.isArray(contacts)) return [];
    return contacts.filter(function (c) {
      return c && !(typeof isGroupContact === 'function' && isGroupContact(c));
    });
  }

  function esc(s) {
    return (typeof escapeHtml === 'function')
      ? escapeHtml(String(s == null ? '' : s))
      : String(s == null ? '' : s);
  }

  function pickContact(done) {
    var list = dreamContacts();
    if (!list.length) {
      if (typeof toast === 'function') toast('还没有梦角，先去消息页新建一位吧');
      return;
    }
    if (!window.CompanionNav) { done(list[0].id); return; }

    var items = list.map(function (c) {
      var ava = (typeof contactAvatar === 'function' && typeof avatarHtml === 'function')
        ? avatarHtml(contactAvatar(c))
        : '<i class="fas fa-user"></i>';
      return '<button class="c-pick-item" type="button" data-cid="' + esc(c.id) + '">' +
        '<span class="c-pick-avatar">' + ava + '</span>' +
        '<span class="c-pick-main">' +
          '<span class="c-pick-name">' + esc(c.name || '梦角') + '</span>' +
          '<span class="c-pick-sub">一起学习 · 工作 · 运动 · 睡觉</span>' +
        '</span>' +
        '<i class="fas fa-chevron-right c-pick-chevron"></i>' +
      '</button>';
    }).join('');

    var html = '<div class="c-picker-intro">' +
        '<div class="c-pi-icon"><i class="fas fa-hand-holding-heart"></i></div>' +
        '<div class="c-pi-title">想和谁一起待一会儿？</div>' +
        '<div class="c-pi-sub">选一位梦角，进入只属于你们的陪伴空间</div>' +
      '</div>' +
      '<div class="c-pick-list">' + items + '</div>';

    window.CompanionNav.open('companion-pick-screen', {
      title: '陪伴',
      subtitle: '选择一位梦角',
      html: html,
      onMount: function (el) {
        el.querySelectorAll('.c-pick-item').forEach(function (btn) {
          btn.addEventListener('click', function () {
            // 选梦角层留在下面，返回时可以回到这里
            done(btn.getAttribute('data-cid'));
          });
        });
      }
    });
  }

  async function loadFor(cid) {
    window._companionCid = cid;
    if (window.CompanionFeature && typeof window.CompanionFeature.selectContact === 'function') {
      await window.CompanionFeature.selectContact(cid);
    }
  }

  async function startFor(cid) {
    await loadFor(cid);
    if (window.CompanionFeature && typeof window.CompanionFeature.openModal === 'function') {
      window.CompanionFeature.openModal();
    }
  }

  async function diaryFor(cid) {
    await loadFor(cid);
    if (typeof window.openCompanionDiary === 'function') window.openCompanionDiary();
  }

  async function mediaFor(cid) {
    await loadFor(cid);
    var el = document.getElementById('companion-manager-modal');
    if (!el) return;
    if (!window.CompanionNav) {
      el.classList.add('active');
      if (window.CompanionFeature && typeof window.CompanionFeature.renderManagers === 'function') {
        window.CompanionFeature.renderManagers();
      }
      if (typeof window.renderDiaryBgGallery === 'function') window.renderDiaryBgGallery();
      return;
    }
    window.CompanionNav.open('companion-manager-modal', {
      onMount: function () {
        if (window.CompanionFeature && typeof window.CompanionFeature.renderManagers === 'function') {
          window.CompanionFeature.renderManagers();
        }
        if (typeof window.renderDiaryBgGallery === 'function') window.renderDiaryBgGallery();
      }
    });
  }

  // 从陪伴主页进入具体功能：主页层级留在下面，返回时可以逐级退回去
  function startFlow(cid) {
    startFor(cid);
  }

  async function companionStats(cid) {
    var empty = { count: 0, dur: 0 };
    try {
      var list = await CompanionStore.getItem('companionDiary__' + cid);
      if (!Array.isArray(list)) return empty;
      var normal = list.filter(function (e) { return e && !e.missed; });
      var dur = normal.reduce(function (s, e) { return s + (e.duration || 0); }, 0);
      return { count: normal.length, dur: dur };
    } catch (e) {
      return empty;
    }
  }

  function fmtTotalDur(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    var mins = Math.floor(sec / 60);
    if (mins >= 60) {
      var h = (mins / 60).toFixed(1);
      if (h.endsWith('.0')) h = h.slice(0, -2);
      return h + ' 小时';
    }
    return mins + ' 分钟';
  }

  async function openHome(cid) {
    var c = (typeof memberById === 'function') ? memberById(cid) : null;
    if (!c) return;
    await loadFor(cid);
    if (!window.CompanionNav) { startFor(cid); return; }

    var stats = await companionStats(cid);
    var ava = (typeof contactAvatar === 'function' && typeof avatarHtml === 'function')
      ? avatarHtml(contactAvatar(c))
      : '<i class="fas fa-user"></i>';

    var html = '<div class="c-home-hero">' +
        '<div class="c-home-avatar">' + ava + '</div>' +
        '<div class="c-home-name">' + esc(c.name || '梦角') + '</div>' +
        '<div class="c-home-quote">今天也想和你一起待一会儿。</div>' +
        '<div class="c-home-stats">' +
          '<span class="c-home-stat">陪伴 <b>' + stats.count + '</b> 次</span>' +
          '<span class="c-home-stat">累计 <b>' + fmtTotalDur(stats.dur) + '</b></span>' +
        '</div>' +
      '</div>' +
      '<div class="c-home-actions">' +
        '<button class="c-home-action primary" type="button" data-act="start">' +
          '<span class="c-ha-icon"><i class="fas fa-hand-holding-heart"></i></span>' +
          '<span class="c-ha-main"><span class="c-ha-title">发起陪伴</span><span class="c-ha-sub">选一个场景，一起待一会儿</span></span>' +
          '<i class="fas fa-chevron-right c-pick-chevron"></i>' +
        '</button>' +
        '<button class="c-home-action" type="button" data-act="diary">' +
          '<span class="c-ha-icon"><i class="fas fa-book"></i></span>' +
          '<span class="c-ha-main"><span class="c-ha-title">陪伴记录</span><span class="c-ha-sub">翻翻属于你们的日程本</span></span>' +
          '<i class="fas fa-chevron-right c-pick-chevron"></i>' +
        '</button>' +
        '<button class="c-home-action" type="button" data-act="media">' +
          '<span class="c-ha-icon"><i class="fas fa-images"></i></span>' +
          '<span class="c-ha-main"><span class="c-ha-title">背景 / 语音 / 白噪音</span><span class="c-ha-sub">为每个场景准备专属氛围</span></span>' +
          '<i class="fas fa-chevron-right c-pick-chevron"></i>' +
        '</button>' +
      '</div>';

    window.CompanionNav.open('companion-home-screen', {
      title: '陪伴',
      subtitle: c.name || '梦角',
      html: html,
      onMount: function (el) {
        var startBtn = el.querySelector('[data-act="start"]');
        var diaryBtn = el.querySelector('[data-act="diary"]');
        var mediaBtn = el.querySelector('[data-act="media"]');
        if (startBtn) startBtn.addEventListener('click', function () { startFlow(cid); });
        if (diaryBtn) diaryBtn.addEventListener('click', function () { diaryFor(cid); });
        if (mediaBtn) mediaBtn.addEventListener('click', function () { mediaFor(cid); });
      }
    });
  }

  // 第二页「陪伴」入口
  window.openCompanionEntry = function () {
    var list = dreamContacts();
    if (!list.length) {
      if (typeof toast === 'function') toast('还没有梦角，先去消息页新建一位吧');
      return;
    }
    pickContact(openHome);
  };

  // 通知横幅 / 系统通知点进来
  window.openCompanionFor = function (cid) {
    if (cid) { openHome(cid); return; }
    window.openCompanionEntry();
  };

  // ---------- 随机主动邀请（由 companion.js 调用） ----------
  var _randomBusy = false;
  function activeCompanionCid() {
    try {
      if (window.CompanionFeature && typeof window.CompanionFeature.getActiveContactId === 'function') {
        return window.CompanionFeature.getActiveContactId();
      }
    } catch (e) {}
    return null;
  }
  function activeCallCid() {
    try {
      if (window.CallFeature && typeof window.CallFeature.getActiveContactId === 'function') {
        return window.CallFeature.getActiveContactId();
      }
    } catch (e) {}
    return null;
  }
  // candidateCid 是这次要邀请的梦角：同一位正在陪伴/通话时不重复打扰，
  // 另一位则允许插话（跨类型也允许，接受后由陪伴页处理结束与挽留）。
  function companionInviteBlocked(candidateCid) {
    if (candidateCid && typeof darkroomBlocks === 'function' && darkroomBlocks(candidateCid)) return true;  // 小黑屋反省中不邀请
    if (window.CompanionNav && (
        window.CompanionNav.isOpen('companion-pick-screen') ||
        window.CompanionNav.isOpen('companion-home-screen') ||
        window.CompanionNav.isOpen('companion-scene-screen') ||
        window.CompanionNav.isOpen('companion-time-screen')
    )) return true;
    if (document.querySelector('#companion-inviting-overlay, #companion-incoming-overlay, #companion-modal-dynamic, #setup-modal-dynamic, #time-modal-dynamic, .companion-transition')) return true;
    var compCid = activeCompanionCid();
    if (compCid && (!candidateCid || candidateCid === compCid)) return true;
    var callCid = activeCallCid();
    if (callCid && (!candidateCid || candidateCid === callCid)) return true;
    if (typeof window._cinemaShouldBlockInterruptions === 'function' && window._cinemaShouldBlockInterruptions()) return true;
    return false;
  }

  // cid 为空时随机挑一位；有 cid 就邀请指定梦角（后台原生闹钟用这一条）。
  async function inviteFor(cid, mode) {
    if (_randomBusy) return;
    var list = dreamContacts();
    if (!list.length) return;
    var c = null;
    if (cid) {
      for (var i = 0; i < list.length; i++) if (list[i].id === cid) { c = list[i]; break; }
    }
    if (!c) c = list[Math.floor(Math.random() * list.length)];
    if (!c) return;
    if (companionInviteBlocked(c.id)) return;
    _randomBusy = true;
    try {
      // 正忙时不切数据：邀请卡片用候选梦角自己的名字/头像，
      // 等用户真的接受、当前陪伴结束后再 loadFor，避免中途把 _companionCid 换掉。
      var compCid = activeCompanionCid();
      var callCid = activeCallCid();
      var busy = (compCid && compCid !== c.id) || (callCid && callCid !== c.id);
      if (!busy) await loadFor(c.id);
      if (window.CompanionFeature && typeof window.CompanionFeature.openIncoming === 'function') {
        window.CompanionFeature.openIncoming(mode, c.id);
      }
    } catch (e) {
      console.warn('[companion] 随机邀请失败', e);
    } finally {
      _randomBusy = false;
    }
  }

  window.CompanionEntry = {
    randomInvite: function () { return inviteFor(null); },
    inviteFor: inviteFor
  };

  // ---------- 素材管理界面 ----------
  function closeManager() {
    if (window.CompanionNav && window.CompanionNav.isOpen('companion-manager-modal')) {
      window.CompanionNav.back();
      return;
    }
    var modal = document.getElementById('companion-manager-modal');
    if (modal) modal.classList.remove('active');
  }

  document.addEventListener('DOMContentLoaded', function () {
    var modal = document.getElementById('companion-manager-modal');
    if (!modal) return;
    var close = document.getElementById('companion-manager-close');
    if (close) close.addEventListener('click', closeManager);
  });
})();
