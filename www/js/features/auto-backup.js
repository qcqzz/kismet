/* ============ 𝓚𝓲𝓼𝓶𝓮𝓽 · 应用私有目录自动备份 ============
 * WebView 的 IndexedDB / localStorage 在系统清理、清除应用数据时会被一起清掉，
 * navigator.storage.persist() 在 Android WebView 里也拿不到。这里在 App 私有目录
 * （getExternalFilesDir/backups）每天留一份完整备份：
 * - 不需要存储权限，不弹授权框；
 * - 升级 App、清除 WebView 数据都不会删掉；
 * - 只保留最近 3 份，数据页可查看并从自动备份恢复。
 * 浏览器环境自动跳过（没有原生插件）。
 */
var AutoBackup = (function () {
  'use strict';

  var FOLDER = 'backups';
  var KEEP = 3;
  var INTERVAL_MS = 24 * 60 * 60 * 1000;
  var INFO_KEY = 'autoBackupInfo';
  var _busy = false;

  function plugin() {
    return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.ExportPlugin) || null;
  }

  function supported() {
    var p = plugin();
    return !!(p && typeof p.openPrivateSave === 'function' &&
      typeof p.listPrivateFiles === 'function' && typeof p.readPrivateChunk === 'function');
  }

  function info() {
    var v = null;
    try { v = Storage.get(INFO_KEY); } catch (e) {}
    return (v && typeof v === 'object') ? v : {};
  }

  function _saveInfo(v) {
    try { Storage.set(INFO_KEY, v); } catch (e) {}
  }

  function _pad(n) { return n < 10 ? '0' + n : '' + n; }
  function _stamp(ms) {
    var d = new Date(ms || Date.now());
    return d.getFullYear() + _pad(d.getMonth() + 1) + _pad(d.getDate()) + '-' +
      _pad(d.getHours()) + _pad(d.getMinutes()) + _pad(d.getSeconds());
  }
  function fmtTime(ms) {
    if (!ms) return '还没有自动备份';
    try { return new Date(ms).toLocaleString(); } catch (e) { return '未知时间'; }
  }
  function fmtBytes(n) {
    if (typeof _scFmtBytes === 'function') return _scFmtBytes(n);
    n = Number(n) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }

  function list() {
    if (!supported()) return Promise.resolve([]);
    return plugin().listPrivateFiles({ folder: FOLDER }).then(function (res) {
      var files = (res && res.files) || [];
      return files.filter(function (f) {
        return f && /\.json$/i.test(f.name || '');
      }).sort(function (a, b) {
        return (Number(b.mtime) || 0) - (Number(a.mtime) || 0);
      });
    }).catch(function (e) {
      console.warn('[autobackup] 列出备份失败:', e);
      return [];
    });
  }

  function _write(blob, fileName) {
    var p = plugin();
    var token = null;
    return p.openPrivateSave({ fileName: fileName, folder: FOLDER }).then(function (res) {
      token = res && res.token;
      if (!token) throw new Error('openPrivateSave 未返回 token');
      var offset = 0;
      function next() {
        if (offset >= blob.size) return Promise.resolve();
        var end = Math.min(blob.size, offset + _EXPORT_CHUNK_BYTES);
        var slice = blob.slice(offset, end);
        offset = end;
        return _blobSliceToBase64(slice).then(function (b64) {
          return p.writeChunk({ token: token, data: b64 });
        }).then(next);
      }
      return next().then(function () { return p.finishSave({ token: token }); });
    }).then(function (res) {
      token = null;
      return { ok: true, path: (res && res.path) || '', name: fileName };
    }).catch(function (e) {
      if (token) { try { p.abortSave({ token: token }); } catch (e2) {} }
      throw e;
    });
  }

  function _prune() {
    return list().then(function (files) {
      if (files.length <= KEEP) return 0;
      var p = plugin();
      var old = files.slice(KEEP);
      return Promise.all(old.map(function (f) {
        return p.deletePrivateFile({ path: f.path }).catch(function () {});
      })).then(function () { return old.length; });
    });
  }

  function backupNow(opts) {
    opts = opts || {};
    if (!supported()) {
      if (!opts.silent) toast('当前环境不支持自动备份（仅 Android App）');
      return Promise.resolve(null);
    }
    if (_busy) {
      if (!opts.silent) toast('备份正在进行中');
      return Promise.resolve(null);
    }
    _busy = true;
    if (!opts.silent) toast('正在整理自动备份…');
    return Promise.resolve().then(function () {
      return buildBackupData();
    }).then(function (data) {
      var blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
      var name = 'auto-' + _stamp() + '.json';
      return _write(blob, name).then(function (r) {
        var v = { lastAt: Date.now(), lastSize: blob.size, name: name, path: r.path };
        _saveInfo(v);
        return _prune().then(function (removed) {
          v.removed = removed;
          return v;
        });
      });
    }).then(function (v) {
      _busy = false;
      if (!opts.silent) toast('自动备份已保存（' + fmtBytes(v.lastSize) + '）');
      return v;
    }).catch(function (e) {
      _busy = false;
      console.warn('[autobackup] 备份失败:', e);
      if (!opts.silent) toast('自动备份失败：' + ((e && e.message) || e));
      return null;
    });
  }

  function maybeAuto() {
    if (!supported()) return Promise.resolve(null);
    if (document.visibilityState === 'hidden') return Promise.resolve(null);
    var v = info();
    // 没有备份（首次安装 / 备份被删）立即做一份；否则每天最多一份
    if (Number(v.lastAt) && Date.now() - Number(v.lastAt) < INTERVAL_MS) return Promise.resolve(null);
    return backupNow({ silent: true });
  }

  // 分块读取 + 流式 UTF-8 解码，避免一次性把大备份整包读进内存 / 截断多字节字符
  function readText(path) {
    if (!supported()) return Promise.reject(new Error('当前环境不支持读取自动备份'));
    var p = plugin();
    var CHUNK = 512 * 1024;
    var offset = 0;
    var decoder = new TextDecoder('utf-8');
    var parts = [];
    return new Promise(function (resolve, reject) {
      function step() {
        p.readPrivateChunk({ path: path, offset: offset, length: CHUNK }).then(function (res) {
          var b64 = (res && res.data) || '';
          var bin = b64 ? atob(b64) : '';
          if (bin) {
            var bytes = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            parts.push(decoder.decode(bytes, { stream: !(res && res.eof) }));
          }
          offset += bin.length;
          if (res && res.eof) { resolve(parts.join('')); return; }
          if (!bin) { reject(new Error('读取备份中断，请重试')); return; }
          step();
        }).catch(reject);
      }
      step();
    });
  }

  function restore(file) {
    if (!file || !file.path) return Promise.reject(new Error('备份文件不存在'));
    return readText(file.path).then(function (text) {
      var data;
      try { data = JSON.parse(text); } catch (e) { throw new Error('自动备份内容损坏'); }
      if (!data || data.app !== 'zikka-chuanxun') throw new Error('不是有效的 𝓚𝓲𝓼𝓶𝓮𝓽 备份');
      return data;
    });
  }

  // ---------- 从自动备份里找回图片库缺失的图片 ----------
  // 备份 JSON 里的图片是内联 dataURL（没有 id），而图片 id 是「内容哈希 + 长度」，
  // 所以能按 id 反查：只对长度匹配的字符串做哈希，避免把几百 MB 全部重算一遍。
  function _missingImageIds() {
    if (typeof ImageStore === 'undefined' || typeof _collectImageRefs !== 'function') {
      return Promise.resolve([]);
    }
    var refs = {};
    function collect(v) {
      var set = new Set();
      try { _collectImageRefs(v, set); } catch (e) { return; }
      set.forEach(function (id) { refs[id] = 1; });
    }
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf(APP_PREFIX) !== 0) continue;
        try { collect(JSON.parse(localStorage.getItem(k))); } catch (e) {}
      }
    } catch (e) {}
    var archP = (typeof MessageArchive !== 'undefined' && MessageArchive.loadAll)
      ? MessageArchive.loadAll().catch(function () { return {}; })
      : Promise.resolve({});
    return archP.then(function (arch) {
      Object.keys(arch || {}).forEach(function (cid) { collect(arch[cid]); });
      return ImageStore.keys().then(function (keys) {
        var have = {};
        (keys || []).forEach(function (id) { have[id] = 1; });
        return Object.keys(refs).filter(function (id) { return !have[id]; });
      });
    });
  }

  function _walkInlineMedia(node, byLen, found, wanted) {
    if (typeof node === 'string') {
      if (node.length <= 256 || !/^data:(image|video|audio)\//i.test(node)) return;
      if (!byLen[node.length]) return;
      var id = (typeof _imageRefId === 'function') ? _imageRefId(node) : '';
      if (id && wanted[id] && !found[id]) found[id] = node;
      return;
    }
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i++) _walkInlineMedia(node[i], byLen, found, wanted);
      return;
    }
    if (node && typeof node === 'object') {
      for (var k in node) {
        if (Object.prototype.hasOwnProperty.call(node, k)) {
          _walkInlineMedia(node[k], byLen, found, wanted);
        }
      }
    }
  }

  function recoverMissingImages() {
    if (!supported()) return Promise.resolve({ checked: 0, recovered: 0, remaining: 0 });
    return _missingImageIds().then(function (missing) {
      if (!missing.length) return { checked: 0, recovered: 0, remaining: 0 };
      var wanted = {};
      var byLen = {};
      missing.forEach(function (id) {
        wanted[id] = 1;
        var pos = id.lastIndexOf('_');
        var len = parseInt(id.slice(pos + 1), 36);
        if (len > 0) {
          if (!byLen[len]) byLen[len] = 1;
        }
      });

      return list().then(function (files) {
        if (!files.length) {
          return { checked: missing.length, recovered: 0, remaining: missing.length };
        }
        var found = {};
        var index = 0;

        function nextFile() {
          if (index >= files.length || Object.keys(found).length >= missing.length) return Promise.resolve();
          var f = files[index++];
          // 超大备份整包读进内存会拖垮低内存机型；宁可跳过让用户手动恢复。
          if (Number(f.size) > 300 * 1024 * 1024) return nextFile();
          return readText(f.path).then(function (text) {
            var data;
            try { data = JSON.parse(text); } catch (e) { return nextFile(); }
            _walkInlineMedia(data, byLen, found, wanted);
            return nextFile();
          }).catch(function () { return nextFile(); });
        }

        return nextFile().then(function () {
          var ids = Object.keys(found);
          if (!ids.length) {
            return { checked: missing.length, recovered: 0, remaining: missing.length };
          }
          // 串行写入，避免大图片同时解码占满内存
          var recovered = 0;
          var i = 0;
          function putNext() {
            if (i >= ids.length) return Promise.resolve();
            var id = ids[i++];
            return ImageStore.put(id, found[id]).then(function () {
              recovered++;
              delete found[id];
            }, function () {
              delete found[id];
            }).then(putNext);
          }
          return putNext().then(function () {
            return {
              checked: missing.length,
              recovered: recovered,
              remaining: Math.max(0, missing.length - recovered)
            };
          });
        });
      });
    }).catch(function (e) {
      console.warn('[autobackup] 恢复缺失图片失败:', e);
      return { checked: 0, recovered: 0, remaining: 0 };
    });
  }

  if (document && document.addEventListener) {
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') setTimeout(maybeAuto, 3000);
    });
  }
  // 长期停留在前台时也每天检查一次（定时器被节流也没关系，下次启动会补上）
  setInterval(maybeAuto, 6 * 60 * 60 * 1000);

  return {
    supported: supported,
    list: list,
    backupNow: backupNow,
    maybeAuto: maybeAuto,
    readText: readText,
    restore: restore,
    recoverMissingImages: recoverMissingImages,
    info: info,
    fmtBytes: fmtBytes,
    fmtTime: fmtTime
  };
})();
window.AutoBackup = AutoBackup;
