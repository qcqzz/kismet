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
          var r = s.put(value, key);
          r.onsuccess = function () { resolve(value); };
          r.onerror = function () { reject(r.error); };
        });
      });
    },
    removeItem: function (key) {
      return store('readwrite').then(function (s) {
        return new Promise(function (resolve, reject) {
          var r = s.delete(key);
          r.onsuccess = function () { resolve(); };
          r.onerror = function () { reject(r.error); };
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

  window.getStorageKey = function (base) {
    return String(base) + '__' + (window._companionCid || 'default');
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
  window._addCallEvent = function (icon, label, detail) {
    var cid = window._companionCid || (typeof activeContactId !== 'undefined' ? activeContactId : null);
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

  // 梦角主动邀请：前台由全屏邀请负责，后台走系统通知
  window._sendPartnerNotification = function (title, body) {
    var cid = window._companionCid;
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
    if (typeof showSheet !== 'function') { done(list[0].id); return; }
    showSheet('选择一位梦角', list.map(function (c) {
      return { label: '<i class="fas fa-user"></i> ' + esc(c.name || '梦角'), act: c.id };
    }), function (act) {
      if (act) done(act);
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
    var modal = document.getElementById('companion-manager-modal');
    if (!modal) return;
    if (window.CompanionFeature && typeof window.CompanionFeature.renderManagers === 'function') {
      window.CompanionFeature.renderManagers();
    }
    modal.classList.add('active');
    if (typeof window.renderDiaryBgGallery === 'function') window.renderDiaryBgGallery();
  }

  function openHome(cid) {
    var c = (typeof memberById === 'function') ? memberById(cid) : null;
    if (!c) return;
    if (typeof showSheet !== 'function') { startFor(cid); return; }
    showSheet((c.name || '梦角') + ' · 陪伴', [
      { label: '<i class="fas fa-hand-holding-heart"></i> 发起陪伴', act: 'start' },
      { label: '<i class="fas fa-book"></i> 陪伴记录', act: 'diary' },
      { label: '<i class="fas fa-images"></i> 背景 / 语音 / 白噪音', act: 'media' }
    ], function (act) {
      if (act === 'start') startFor(cid);
      else if (act === 'diary') diaryFor(cid);
      else if (act === 'media') mediaFor(cid);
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
  window.CompanionEntry = {
    randomInvite: async function () {
      if (_randomBusy) return;
      var list = dreamContacts();
      if (!list.length) return;
      if (document.getElementById('companion-page') &&
          document.getElementById('companion-page').classList.contains('active')) return;
      if (document.querySelector('#companion-inviting-overlay, #companion-incoming-overlay, #companion-modal-dynamic, #setup-modal-dynamic, #time-modal-dynamic, .companion-transition')) return;
      _randomBusy = true;
      try {
        var c = list[Math.floor(Math.random() * list.length)];
        await loadFor(c.id);
        if (window.CompanionFeature && typeof window.CompanionFeature.openIncoming === 'function') {
          window.CompanionFeature.openIncoming();
        }
      } catch (e) {
        console.warn('[companion] 随机邀请失败', e);
      } finally {
        _randomBusy = false;
      }
    }
  };

  // ---------- 素材管理弹窗 ----------
  function closeManager() {
    var modal = document.getElementById('companion-manager-modal');
    if (modal) modal.classList.remove('active');
  }

  document.addEventListener('DOMContentLoaded', function () {
    var modal = document.getElementById('companion-manager-modal');
    if (!modal) return;
    modal.addEventListener('click', function (e) {
      if (e.target === modal) closeManager();
    });
    var close = document.getElementById('companion-manager-close');
    if (close) close.addEventListener('click', closeManager);
  });
})();
