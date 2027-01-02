/* ============ 字卡传讯 · 本地存储层 ============ */

// ---------------- 图片附件库（IndexedDB） ----------------
// 头像、表情包、聊天图片、朋友圈配图、照片墙等都以 dataURL 形式保存在状态里。
// dataURL 体积约为原图的 1.3 倍，直接写 localStorage（约 5–10MB）很快就会写满；
// 写满后 setItem 抛异常，旧代码只是 console.warn，重开 App 就发现表情包 / 朋友圈 /
// 上传的图片全丢了。现在 localStorage 里只保存 "idbimg://<id>" 引用，
// 图片本体放进 IndexedDB（容量按磁盘计算），启动时再换回 dataURL，
// 渲染与备份导出逻辑完全不用改。
var IMG_REF_PREFIX = 'idbimg://';
var IMG_LOST_DATA_URL = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240">' +
  '<rect width="240" height="240" fill="#f3f3f3"/>' +
  '<text x="120" y="125" font-size="18" fill="#9a9a9a" text-anchor="middle">图片已丢失</text></svg>'
);

// 引用还在、但图片库暂时读不到时，不能把真正的 idbimg://<id> 换成灰图再存回去：
// 那样一次读库失败就会把引用永久毁掉，之后图片库恢复也找不回来。
// 这里给灰图加一个 #<id> 片段（data URL 的 fragment 不参与解码，仍显示灰图），
// 内存里显示灰图，落盘时再还原成 idbimg://<id>，下次启动还有机会恢复。
var IMG_LOST_FRAGMENT = '#';
function _lostImageUrl(id) {
  return IMG_LOST_DATA_URL + IMG_LOST_FRAGMENT + String(id || '');
}
function _lostImageId(s) {
  if (typeof s !== 'string') return null;
  var prefix = IMG_LOST_DATA_URL + IMG_LOST_FRAGMENT;
  if (s.indexOf(prefix) !== 0) return null;
  return s.slice(prefix.length) || null;
}

// ---------------- 大文件防护 ----------------
// 图片真正危险的是「解码」而不是文件本身：30MB 以内的 PNG 也可能是一亿像素，
// 直接塞进 <img> / canvas 会把低内存机型打崩。所有上传入口统一走
// encodeImageFile：文件大小 → 头部尺寸 → 等比压缩 → 输出大小四道闸。
// 音频 / 视频则限制单文件体积，并在写入后做一次读回校验。
var MEDIA_LIMITS = {
  imageBytes: (typeof MAX_IMAGE_SIZE !== 'undefined' ? MAX_IMAGE_SIZE : 30 * 1024 * 1024),
  imagePixels: 40 * 1000 * 1000,
  imageOutputBytes: 2 * 1024 * 1024,
  audioBytes: 100 * 1024 * 1024,
  videoBytes: 500 * 1024 * 1024
};

function _mediaError(message, cause) {
  var e = new Error(message);
  if (cause) e.cause = cause;
  return e;
}

// IndexedDB 的报错名对用户不友好，统一翻成人话
function _mediaErrorText(e) {
  var name = e && e.name;
  if (name === 'QuotaExceededError') return '存储空间不足，请先清理一些图片或音频';
  if (name === 'AbortError') return '写入被中断，请重试';
  if (name === 'InvalidStateError') return '数据库状态异常，请重试';
  if (name === 'VersionError') return '数据库版本冲突，请重启 App 后再试';
  return (e && e.message) || '未知错误';
}

function _be32(v, o) {
  return ((v[o] << 24) | (v[o + 1] << 16) | (v[o + 2] << 8) | v[o + 3]) >>> 0;
}
function _le16(v, o) { return v[o] | (v[o + 1] << 8); }
function _le24(v, o) { return v[o] | (v[o + 1] << 8) | (v[o + 2] << 16); }
function _le32(v, o) {
  return (v[o] | (v[o + 1] << 8) | (v[o + 2] << 16) | (v[o + 3] << 24)) >>> 0;
}

// 只读文件头就能拿到尺寸：避免为了判断“是不是超大图”而先解码整张图。
function _parseImageSize(v) {
  if (!v || v.length < 24) return null;
  // PNG
  if (v[0] === 0x89 && v[1] === 0x50 && v[2] === 0x4e && v[3] === 0x47) {
    return { w: _be32(v, 16), h: _be32(v, 20), type: 'png' };
  }
  // GIF
  if (v[0] === 0x47 && v[1] === 0x49 && v[2] === 0x46) {
    return { w: _le16(v, 6), h: _le16(v, 8), type: 'gif' };
  }
  // BMP
  if (v[0] === 0x42 && v[1] === 0x4d) {
    return { w: _le32(v, 18), h: Math.abs(_le32(v, 22) | 0), type: 'bmp' };
  }
  // WebP
  if (v[0] === 0x52 && v[1] === 0x49 && v[2] === 0x46 && v[3] === 0x46 &&
      v[8] === 0x57 && v[9] === 0x45 && v[10] === 0x42 && v[11] === 0x50) {
    var fourcc = String.fromCharCode(v[12], v[13], v[14], v[15]);
    if (fourcc === 'VP8X' && v.length >= 30) {
      return { w: _le24(v, 24) + 1, h: _le24(v, 27) + 1, type: 'webp' };
    }
    if (fourcc === 'VP8L' && v.length >= 25) {
      var b0 = v[21], b1 = v[22], b2 = v[23], b3 = v[24];
      return {
        w: 1 + (((b1 & 0x3f) << 8) | b0),
        h: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)),
        type: 'webp'
      };
    }
    if (fourcc === 'VP8 ' && v.length >= 30) {
      return { w: _le16(v, 26) & 0x3fff, h: _le16(v, 28) & 0x3fff, type: 'webp' };
    }
  }
  // JPEG：扫 SOF 帧头（跳过缩略图 / 无尺寸的段）
  if (v[0] === 0xff && v[1] === 0xd8) {
    var i = 2;
    while (i + 9 < v.length) {
      if (v[i] !== 0xff) { i++; continue; }
      var m = v[i + 1];
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      var len = (v[i + 2] << 8) | v[i + 3];
      if (len < 2) break;
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return {
          w: (v[i + 7] << 8) | v[i + 8],
          h: (v[i + 5] << 8) | v[i + 6],
          type: 'jpeg'
        };
      }
      i += 2 + len;
    }
  }
  return null;
}

function _readImageSize(file) {
  return new Promise(function (resolve) {
    try {
      var r = new FileReader();
      r.onload = function () {
        try { resolve(_parseImageSize(new Uint8Array(r.result))); }
        catch (e) { resolve(null); }
      };
      r.onerror = function () { resolve(null); };
      r.readAsArrayBuffer(file.slice(0, 256 * 1024));
    } catch (e) { resolve(null); }
  });
}

function _loadImageElement(file) {
  return new Promise(function (resolve, reject) {
    var url = null, settled = false;
    var img = new Image();
    try { img.decoding = 'async'; } catch (e) {}
    function finish(ok, val) {
      if (settled) return;
      settled = true;
      // 图片已经解码完成，objectURL 可以立刻释放，避免整张原图长期占内存
      if (url) { try { URL.revokeObjectURL(url); } catch (e) {} }
      if (ok) resolve(val); else reject(val);
    }
    img.onload = function () { finish(true, img); };
    img.onerror = function () { finish(false, _mediaError('图片读取失败，请换一张试试')); };
    try {
      url = URL.createObjectURL(file);
      img.src = url;
    } catch (e) {
      finish(false, _mediaError('图片读取失败：' + _mediaErrorText(e), e));
    }
  });
}

// 把已经解码的图源画到 canvas 并编码；输出超过上限时自动降质量 / 缩小。
function _encodeImageCanvas(source, sw, sh, opts) {
  var max = Math.max(1, Number(opts.max) || 1080);
  var scale = Math.min(1, max / Math.max(sw || 1, sh || 1));
  var w = Math.max(1, Math.round((sw || max) * scale));
  var h = Math.max(1, Math.round((sh || max) * scale));
  var mime = opts.keepAlpha ? 'image/webp' : 'image/jpeg';
  var quality = typeof opts.quality === 'number' ? opts.quality : 0.82;
  var maxBytes = Number(opts.maxOutputBytes) || MEDIA_LIMITS.imageOutputBytes;

  for (var attempt = 0; attempt < 4; attempt++) {
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');
    if (!ctx) throw _mediaError('当前设备无法处理这张图片');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // JPEG 不支持透明：先铺白底，否则透明区会变成黑块
    if (!opts.keepAlpha) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }
    try { ctx.drawImage(source, 0, 0, w, h); }
    catch (e) {
      canvas.width = 1; canvas.height = 1;
      throw _mediaError('图片解码失败，请换一张试试', e);
    }

    var out = '';
    try { out = canvas.toDataURL(mime, quality); }
    catch (e) { out = ''; }
    canvas.width = 1;
    canvas.height = 1;
    if (!out || out.indexOf('data:image/') !== 0) {
      throw _mediaError('图片压缩失败，请换一张试试');
    }

    var comma = out.indexOf(',');
    var bytes = Math.round((out.length - comma - 1) * 3 / 4);
    if (bytes <= maxBytes || attempt === 3) return out;

    // 仍然太大：先降质量，两轮后再小幅缩小尺寸
    quality = Math.max(0.5, quality - 0.12);
    if (attempt >= 1) {
      w = Math.max(1, Math.round(w * 0.85));
      h = Math.max(1, Math.round(h * 0.85));
    }
  }
  throw _mediaError('图片压缩失败，请换一张试试');
}

// 统一图片入口：file -> dataURL。opts:
//   max  最长边（默认 1080）  quality 质量（默认 0.82）
//   keepAlpha 保留透明（表情包用）  maxBytes 输出上限（默认 2MB）
function encodeImageFile(file, opts) {
  opts = opts || {};
  if (!file || !file.size) return Promise.reject(_mediaError('没有选择图片'));
  if (file.type && file.type.indexOf('image/') !== 0) {
    return Promise.reject(_mediaError('请选择图片文件'));
  }
  var maxInput = Number(opts.maxInputBytes) || MEDIA_LIMITS.imageBytes;
  if (file.size > maxInput) {
    return Promise.reject(_mediaError('图片请小于 ' + Math.round(maxInput / 1024 / 1024) + 'MB'));
  }

  return _readImageSize(file).then(function (dim) {
    var pixels = dim && dim.w && dim.h ? dim.w * dim.h : 0;
    var maxPixels = Number(opts.maxPixels) || MEDIA_LIMITS.imagePixels;

    if (pixels > maxPixels) {
      // 超大像素图：先按目标尺寸让浏览器缩放解码，避免整张图进 canvas
      var max = Math.max(1, Number(opts.max) || 1080);
      var scale = Math.min(1, max / Math.max(dim.w, dim.h));
      var rw = Math.max(1, Math.round(dim.w * scale));
      var rh = Math.max(1, Math.round(dim.h * scale));
      if (typeof createImageBitmap === 'function') {
        return createImageBitmap(file, {
          resizeWidth: rw,
          resizeHeight: rh,
          resizeQuality: 'high'
        }).then(function (bmp) {
          try { return _encodeImageCanvas(bmp, rw, rh, opts); }
          finally { try { bmp.close(); } catch (e) {} }
        }, function () {
          throw _mediaError('图片尺寸过大（' + dim.w + '×' + dim.h + '），请先裁剪或缩小后再上传');
        });
      }
      throw _mediaError('图片尺寸过大（' + dim.w + '×' + dim.h + '），请先裁剪或缩小后再上传');
    }

    return _loadImageElement(file).then(function (img) {
      return _encodeImageCanvas(
        img,
        img.naturalWidth || img.width,
        img.naturalHeight || img.height,
        opts
      );
    });
  });
}

function _idbOpenErrorText(label) {
  return label + '打开失败';
}

var ImageStore = {
  db: null,
  open: function () {
    if (ImageStore.db) return Promise.resolve(ImageStore.db);
    return new Promise(function (resolve, reject) {
      if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB 不可用')); return; }
      var req = indexedDB.open('kismet_images', 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('images')) db.createObjectStore('images');
      };
      req.onblocked = function () { reject(_mediaError('图片库被其他页面占用，请关掉多余的窗口')); };
      req.onsuccess = function () {
        var db = req.result;
        // 版本升级 / 外部删除时主动放手，避免后续写入全部失败
        db.onversionchange = function () {
          try { db.close(); } catch (e) {}
          if (ImageStore.db === db) ImageStore.db = null;
        };
        ImageStore.db = db;
        resolve(db);
      };
      req.onerror = function () { reject(req.error || new Error(_idbOpenErrorText('图片库'))); };
    });
  },
  put: function (id, dataUrl) {
    if (!id) return Promise.reject(_mediaError('图片 id 为空'));
    if (typeof dataUrl !== 'string' || dataUrl.indexOf('data:') !== 0) {
      return Promise.reject(_mediaError('图片数据无效'));
    }
    return ImageStore.open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var settled = false;
        var timer = setTimeout(function () {
          finish(false, _mediaError('图片写入超时，请重试'));
        }, 25000);
        function finish(ok, val) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (ok) resolve(val); else reject(val);
        }
        var tx;
        try { tx = db.transaction('images', 'readwrite'); }
        catch (e) { finish(false, _mediaError('图片写入失败：' + _mediaErrorText(e), e)); return; }
        tx.objectStore('images').put(dataUrl, id);
        tx.oncomplete = function () {
          // 读回校验只比较长度，不再复制一份大字符串；写丢了就交给上层回退内联保存
          var check;
          try { check = db.transaction('images').objectStore('images').get(id); }
          catch (e) { finish(false, _mediaError('图片写入后校验失败：' + _mediaErrorText(e), e)); return; }
          check.onsuccess = function () {
            var v = check.result;
            if (typeof v !== 'string' || v.length !== dataUrl.length) {
              finish(false, _mediaError('图片写入后校验失败，已改为内联保存'));
            } else {
              finish(true);
            }
          };
          check.onerror = function () {
            finish(false, _mediaError('图片写入后无法读回：' + _mediaErrorText(check.error), check.error));
          };
        };
        tx.onerror = function () { finish(false, _mediaError('图片写入失败：' + _mediaErrorText(tx.error), tx.error)); };
        tx.onabort = function () { finish(false, _mediaError('图片写入中止：' + _mediaErrorText(tx.error), tx.error)); };
      });
    });
  },
  get: function (id) {
    return ImageStore.open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var req = db.transaction('images').objectStore('images').get(id);
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { reject(req.error); };
      });
    });
  },
  getMany: function (ids) {
    return ImageStore.open().then(function (db) {
      return new Promise(function (resolve) {
        var out = {};
        if (!ids || !ids.length) { resolve(out); return; }
        var left = ids.length;
        var tx = db.transaction('images');
        var store = tx.objectStore('images');
        ids.forEach(function (id) {
          var req = store.get(id);
          req.onsuccess = function () {
            if (req.result) out[id] = req.result;
            if (--left === 0) resolve(out);
          };
          req.onerror = function () { if (--left === 0) resolve(out); };
        });
        tx.onabort = function () { resolve(out); };
      });
    });
  },
  keys: function () {
    return ImageStore.open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var req = db.transaction('images').objectStore('images').getAllKeys();
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { reject(req.error); };
      });
    });
  },
  del: function (id) {
    return ImageStore.open().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction('images', 'readwrite');
        tx.objectStore('images').delete(id);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { resolve(); };
        tx.onabort = function () { resolve(); };
      });
    });
  }
};

// 53 位字符串哈希（cyrb53）：用来给图片内容生成稳定 id，同一张图只存一份
function _imgHash(str) {
  var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (var i = 0; i < str.length; i++) {
    var ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

var _imgIdByString = (typeof Map !== 'undefined') ? new Map() : null;
// dataURL 很长，Map 的 key 会把整张图一直留在内存里；只缓存最近几 MB，
// 超出后淘汰最老的，重复图片仍能靠哈希得到同一个 id。
var _imgIdCacheOrder = [];
var _imgIdCacheBytes = 0;
var IMG_ID_CACHE_MAX_BYTES = 4 * 1024 * 1024;

function _cacheImgId(dataUrl, id) {
  if (!_imgIdByString || _imgIdByString.has(dataUrl)) return;
  _imgIdByString.set(dataUrl, id);
  _imgIdCacheOrder.push(dataUrl);
  _imgIdCacheBytes += dataUrl.length;
  while (_imgIdCacheBytes > IMG_ID_CACHE_MAX_BYTES && _imgIdCacheOrder.length > 1) {
    var old = _imgIdCacheOrder.shift();
    if (_imgIdByString.delete(old)) _imgIdCacheBytes -= old.length;
  }
}

var _imgPersisted = (typeof Set !== 'undefined') ? new Set() : null;
// 本次启动后新写入的图片：GC 一律不删，避免和进行中的保存抢跑
var _sessionWritten = (typeof Set !== 'undefined') ? new Set() : null;

function _imageRefId(dataUrl) {
  var cached = _imgIdByString && _imgIdByString.get(dataUrl);
  if (cached) return cached;
  var id = 'i' + _imgHash(dataUrl) + '_' + dataUrl.length.toString(36);
  _cacheImgId(dataUrl, id);
  return id;
}

function _isExternalImage(s) {
  if (typeof s !== 'string' || s.length <= 256) return false;
  // 灰图（含带 id 片段的丢失占位图）不是用户图片，不能写进图片库
  if (s.indexOf(IMG_LOST_DATA_URL) === 0) return false;
  return /^data:(image|video|audio)\//i.test(s);
}

function _isPlainObject(v) {
  return v && typeof v === 'object' && Object.prototype.toString.call(v) === '[object Object]';
}

// 把值复制一份，长 dataURL 换成引用；图片本体收集到 pending 里等写 IndexedDB。
// 原对象保持不变——内存里继续用 dataURL，界面渲染不受影响。
//
// safeValue 是「崩溃安全版」：本次新出现、还没写进 IndexedDB 的图片保持内联，
// 已经落库的图片仍然用引用。这样即使写完 localStorage 后进程立刻被杀，
// 新图片和文字也都还在，下次启动会再迁移到 IndexedDB。
function _externalizeValue(value) {
  var pending = [];
  var pendingIds = {};

  function walk(node, keepNewInline) {
    if (typeof node === 'string') {
      // 丢失占位图带 #<id>：落盘时还原成引用，避免把灰图存成正式内容
      var lostId = _lostImageId(node);
      if (lostId) return IMG_REF_PREFIX + lostId;
      if (_isExternalImage(node)) {
        var id = _imageRefId(node);
        var known = !!(_imgPersisted && _imgPersisted.has(id));
        if (!known && !pendingIds[id]) {
          pendingIds[id] = true;
          pending.push({ id: id, data: node });
        }
        // 新图片在安全版里保留原文，避免“引用已写、图片还没落库”导致重开变灰图
        if (keepNewInline && !known) return node;
        return IMG_REF_PREFIX + id;
      }
      return node;
    }
    if (Array.isArray(node)) {
      var arr = new Array(node.length);
      for (var i = 0; i < node.length; i++) arr[i] = walk(node[i], keepNewInline);
      return arr;
    }
    if (_isPlainObject(node)) {
      var out = {};
      for (var k in node) {
        if (Object.prototype.hasOwnProperty.call(node, k)) out[k] = walk(node[k], keepNewInline);
      }
      return out;
    }
    return node;
  }

  var refValue = walk(value, false);
  var safeValue = pending.length ? walk(value, true) : refValue;
  return { value: refValue, safeValue: safeValue, pending: pending };
}

function _hasInlineImage(node) {
  if (typeof node === 'string') return _isExternalImage(node);
  if (Array.isArray(node)) {
    for (var i = 0; i < node.length; i++) {
      if (_hasInlineImage(node[i])) return true;
    }
    return false;
  }
  if (_isPlainObject(node)) {
    for (var k in node) {
      if (Object.prototype.hasOwnProperty.call(node, k) && _hasInlineImage(node[k])) return true;
    }
  }
  return false;
}

function _collectImageRefs(node, set) {  if (typeof node === 'string') {
    if (node.indexOf(IMG_REF_PREFIX) === 0) {
      set.add(node.slice(IMG_REF_PREFIX.length));
    } else {
      var lostId = _lostImageId(node);
      if (lostId) set.add(lostId);
    }
  } else if (Array.isArray(node)) {
    for (var i = 0; i < node.length; i++) _collectImageRefs(node[i], set);
  } else if (_isPlainObject(node)) {
    for (var k in node) {
      if (Object.prototype.hasOwnProperty.call(node, k)) _collectImageRefs(node[k], set);
    }
  }
}

// 统计已经存成灰图占位的地方（旧版本「读库失败 → 灰图写回存档」留下的）
function _countLostImages(node) {
  var n = 0;
  function walk(v) {
    if (typeof v === 'string') {
      if (v.indexOf(IMG_LOST_DATA_URL) === 0) n++;
      return;
    }
    if (Array.isArray(v)) {
      for (var i = 0; i < v.length; i++) walk(v[i]);
      return;
    }
    if (_isPlainObject(v)) {
      for (var k in v) {
        if (Object.prototype.hasOwnProperty.call(v, k)) walk(v[k]);
      }
    }
  }
  walk(node);
  return n;
}

// 启动时把引用换回 dataURL。只改对象内部，不换引用——各模块在脚本加载阶段
// 从 Storage.get 拿到的数组 / 对象会一起变成完整图片。
function _hydrateImageRefs(node, map) {
  if (typeof node === 'string') {
    if (node.indexOf(IMG_REF_PREFIX) === 0) {
      var id = node.slice(IMG_REF_PREFIX.length);
      return map[id] || _lostImageUrl(id);
    }
    return node;
  }
  if (Array.isArray(node)) {
    for (var i = 0; i < node.length; i++) node[i] = _hydrateImageRefs(node[i], map);
    return node;
  }
  if (_isPlainObject(node)) {
    for (var k in node) {
      if (Object.prototype.hasOwnProperty.call(node, k)) node[k] = _hydrateImageRefs(node[k], map);
    }
    return node;
  }
  return node;
}

function _isStoredImageValue(s) {
  return typeof s === 'string' && /^(data:(image|video|audio)\/|https?:|blob:)/i.test(s);
}

// settings / homeProfile 在 loadAllData() 里是用 Object.assign 复制出来的新对象，
// 启动时 _hydrateImageRefs 只把 Storage 缓存里的那一份（对象原地修改）换成了 dataURL。
// 不同步回全局变量的话：界面拿到的还是 idbimg://（背景 / 头像显示不回来），
// 紧接着的 saveData() 还会把这些引用原样写回去甚至写成空串，图片就永久丢了。
function _syncHydratedGlobals() {
  var cache = Storage._cache || {};
  try {
    if (typeof settings !== 'undefined' && settings && cache.settings && cache.settings !== settings) {
      Object.keys(cache.settings).forEach(function (k) {
        var v = cache.settings[k];
        if (_isStoredImageValue(v) && settings[k] !== v) settings[k] = v;
      });
    }
  } catch (e) {}
  try {
    if (typeof homeProfile !== 'undefined' && homeProfile && cache.homeProfile && cache.homeProfile !== homeProfile) {
      Object.keys(cache.homeProfile).forEach(function (k) {
        var v = cache.homeProfile[k];
        if (_isStoredImageValue(v) && homeProfile[k] !== v) homeProfile[k] = v;
      });
    }
  } catch (e) {}
}

function hydrateAllImages() {
  var keys = [];
  try {
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k && k.indexOf(APP_PREFIX) === 0) keys.push(k.slice(APP_PREFIX.length));
    }
  } catch (e) {}
  var values = keys.map(function (key) { return Storage.get(key); });
  var refs = new Set();
  values.forEach(function (v) { _collectImageRefs(v, refs); });
  if (!refs.size) return Promise.resolve({ total: 0, missing: 0 });
  var ids = Array.from(refs);

  function applyMap(map) {
    var missing = 0;
    ids.forEach(function (id) {
      if (!map[id]) missing++;
      else if (_imgPersisted) _imgPersisted.add(id);   // 已在库里，重写时不必再写一遍
    });
    keys.forEach(function (key, i) {
      var before = values[i];
      var after = _hydrateImageRefs(before, map);
      values[i] = after;
      if (after === before) return;
      // 对象 / 数组是原地修改；顶层字符串（homeBoxBg、momentsCover 等）需要写回缓存
      try { Storage._cache[key] = after; } catch (e) {}
      // 这些全局变量在脚本加载时已经拿到了旧字符串，这里顺手换掉，
      // 否则主页 / 朋友圈背景会显示 idbimg:// 文本。
      if (typeof after === 'string' && typeof window !== 'undefined' && window[key] === before) {
        try { window[key] = after; } catch (e) {}
      }
    });
    _syncHydratedGlobals();
    return { total: ids.length, missing: missing };
  }

  return ImageStore.getMany(ids).then(applyMap).catch(function (e) {
    console.warn('[storage] 读取图片库失败:', e);
    // 读不到本体也要把引用换掉，否则界面会显示一串 idbimg:// 文本
    return applyMap({});
  });
}

// 清理不再被任何存档引用的图片（删除表情 / 消息 / 朋友圈后，图库不会无限膨胀）
// 图片清理健康快照：记录上一次「确认健康」时的引用数 / 归档规模。
// 若某次扫描发现引用或归档断崖式下跌（例如主数据没读出来、归档读取失败），
// 绝不能把图库当成全是孤儿清空，直接跳过本次清理，把问题留给自检提示。
var GC_HEALTH_KEY = 'kismet_image_gc_health';
var _gcState = { lastAt: 0, blocked: '', reason: '', refs: 0, archiveThreads: 0, images: 0 };
function _gcReadHealth() {
  try {
    var v = JSON.parse(localStorage.getItem(GC_HEALTH_KEY) || 'null');
    return (v && typeof v === 'object') ? v : null;
  } catch (e) { return null; }
}
function _gcResetHealth() {
  try { localStorage.removeItem(GC_HEALTH_KEY); } catch (e) {}
  _gcState = { lastAt: 0, blocked: '', reason: '', refs: 0, archiveThreads: 0, images: 0 };
  try { window.__kismetGcBlocked = ''; } catch (e) {}
}
function _gcBlock(reason) {
  _gcState.blocked = Date.now() + '|' + reason;
  _gcState.reason = reason;
  try { window.__kismetGcBlocked = _gcState.blocked; } catch (e) {}
  console.warn('[storage] 跳过图片清理：' + reason);
  return 0;
}

function gcImageStore() {
  // 存档还没就绪时不做清理：此时 localStorage / 归档可能还没读完，引用集合不完整。
  if (!window.__kismetDataReady) return Promise.resolve(0);
  // 先等正在进行的图片搬运结束，否则刚写入的引用可能还没落到 localStorage，
  // 这次 GC 会把它们当成孤儿删掉。
  var ready = (typeof Storage !== 'undefined' && Storage.flush) ? Storage.flush() : Promise.resolve();
  return ready.then(function () {
    // 还要把待写入 / 正在写入的完整聊天归档冲刷并等完：旧消息的图片引用只存在于
    // 归档里时，如果归档还没落盘就扫描，会把仍被引用的图片当孤儿删掉。
    try {
      return Promise.resolve(_flushMessageArchive()).catch(function () {});
    } catch (e) { return null; }
  }).then(function () {
    return Promise.resolve(_archiveChain).catch(function () {});
  }).then(function () {
    // 完整聊天记录存在 IndexedDB，里面也有图片引用；漏掉它会把旧消息里的图删掉。
    // 归档读取失败必须是「跳过清理」而不是当成空归档，否则引用会缺失。
    if (typeof MessageArchive === 'undefined') return { ok: true, archive: {} };
    return MessageArchive.loadAll().then(function (archive) {
      return { ok: true, archive: archive || {} };
    }, function () {
      return { ok: false, archive: {} };
    });
  }).then(function (res) {
    if (!res || !res.ok) return _gcBlock('聊天归档读取失败，无法确认图片引用');
    var archive = res.archive || {};
    // 注意：要从 localStorage 的原始存档里找引用。内存里的值此时已经换回 dataURL，
    // 用内存值判断会把所有图片都当成“没人用”而误删。
    var refs = new Set();
    var scanOk = true;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf(APP_PREFIX) !== 0) continue;
        try { _collectImageRefs(JSON.parse(localStorage.getItem(k)), refs); } catch (e) {}
      }
    } catch (e) { scanOk = false; }
    if (!scanOk) return _gcBlock('读取 localStorage 存档失败');

    var archiveThreads = 0, archiveMsgs = 0;
    Object.keys(archive).forEach(function (cid) {
      _collectImageRefs(archive[cid], refs);
      var a = archive[cid];
      if (Array.isArray(a) && a.length) {
        archiveThreads++;
        archiveMsgs += a.length;
      }
    });

    var realMain = _hasRealMainData(contacts, messagesByContact);
    var userCleared = _isUserClearedFlag();
    var prev = _gcReadHealth();
    var blockReason = '';
    if (!realMain && !userCleared) {
      blockReason = '主数据为空或尚未确认';
    } else if (prev && !userCleared) {
      var prevRefs = Number(prev.refs) || 0;
      var prevThreads = Number(prev.threads) || 0;
      var prevMsgs = Number(prev.archiveMsgs) || 0;
      if (prevRefs >= 6 && refs.size < prevRefs * 0.35) {
        blockReason = '图片引用骤降（' + refs.size + ' / ' + prevRefs + '）';
      } else if (prevThreads >= 4 && archiveThreads < prevThreads * 0.5) {
        blockReason = '归档会话骤降（' + archiveThreads + ' / ' + prevThreads + '）';
      } else if (prevMsgs >= 40 && archiveMsgs < prevMsgs * 0.5) {
        blockReason = '归档消息骤降（' + archiveMsgs + ' / ' + prevMsgs + '）';
      }
    }
    if (blockReason) return _gcBlock(blockReason);

    return ImageStore.keys().then(function (ids) {
      ids = Array.isArray(ids) ? ids : [];
      function finish(removed) {
        var health = {
          refs: refs.size, threads: archiveThreads, archiveMsgs: archiveMsgs,
          images: ids.length, at: Date.now()
        };
        try { localStorage.setItem(GC_HEALTH_KEY, JSON.stringify(health)); } catch (e) {}
        _gcState = {
          lastAt: health.at, blocked: '', reason: '',
          refs: health.refs, archiveThreads: health.threads, images: health.images
        };
        try { window.__kismetGcBlocked = ''; } catch (e) {}
        return removed;
      }
      var orphans = ids.filter(function (id) {
        return !refs.has(id) && !(_sessionWritten && _sessionWritten.has(id));
      });
      if (!orphans.length) return finish(0);
      return Promise.all(orphans.map(function (id) { return ImageStore.del(id); })).then(function () {
        console.log('[storage] 已清理 ' + orphans.length + ' 张未引用图片');
        return finish(orphans.length);
      });
    }).catch(function (e) {
      return _gcBlock('读取图片库失败：' + ((e && e.message) || e));
    });
  }).catch(function () { return 0; });
}

var _quotaWarned = false;
// 最近写入失败的存档键：自检 / 数据页据此提示“改动没存上”，后续写成功会自动清掉
var _storageFailedKeys = {};
function _storageWarn(key, e) {
  console.warn('[storage] 保存失败:', key, e);
  _storageFailedKeys[key] = Date.now();
  if (_quotaWarned) return;
  _quotaWarned = true;
  if (typeof toast === 'function') toast('本地存储空间不足，最新修改未能保存，请先导出备份并清理空间');
  setTimeout(function () { _quotaWarned = false; }, 6000);
}
function _storageClearFailure(key) { delete _storageFailedKeys[key]; }

var _storageSeq = {};
var _pendingJobs = [];

// silent=true 用于“稍后还会写一份更小版本”的临时写入：失败时只记日志，不打扰用户
function _writeKey(key, value, silent) {
  var text;
  try {
    text = JSON.stringify(value);
  } catch (e) {
    console.warn('[storage] 序列化 ' + key + ' 失败:', e);
    if (!silent) _storageWarn(key, e);
    return false;
  }
  try {
    localStorage.setItem(APP_PREFIX + key, text);
    _storageClearFailure(key);
    return true;
  } catch (e) {
    console.warn('[storage] 写入 ' + key + ' 失败:', key, e);
    if (!silent) _storageWarn(key, e);
    return false;
  }
}

// 图片统一串行写入 IndexedDB：一次上传多张或同时保存多个键时，
// 不让几十张大图同时写库挤爆内存；单张失败自动重试一次（配额 / 库损坏除外）。
var _imagePutChain = Promise.resolve();
function _queueImagePut(id, dataUrl) {
  var run = function () {
    return ImageStore.put(id, dataUrl).catch(function (e) {
      // 原始 DOMException 挂在 cause 上，外层 _mediaError 的 name 永远是 Error
      var name = (e && e.name) || '';
      var causeName = e && e.cause && e.cause.name;
      if ((!name || name === 'Error') && causeName) name = causeName;
      if (name === 'QuotaExceededError' || name === 'VersionError' || name === 'InvalidStateError') throw e;
      return new Promise(function (resolve) { setTimeout(resolve, 180); }).then(function () {
        return ImageStore.put(id, dataUrl);
      });
    });
  };
  var p = _imagePutChain.catch(function () {}).then(run);
  _imagePutChain = p.catch(function () {});
  return p;
}
function _putPendingImages(pending) {
  var i = 0;
  function next() {
    if (i >= pending.length) return Promise.resolve();
    var item = pending[i++];
    return _queueImagePut(item.id, item.data).then(function () {
      if (_imgPersisted) _imgPersisted.add(item.id);
      if (_sessionWritten) _sessionWritten.add(item.id);
      return next();
    });
  }
  return next();
}

// 先确保图片写进 IndexedDB，再写 localStorage 的引用版；
// 图片没存成功就保留内联安全版，实在不行再回退整份内联保存，尽量不丢数据。
// 关键顺序：先同步写一份「安全版」（新图片仍内联），再异步搬图片、换成引用版。
// 返回 Promise<boolean>：true 表示当前版本已安全落盘，false 表示彻底写不进去。
function _persistKey(key, value) {
  var seq = (_storageSeq[key] || 0) + 1;
  _storageSeq[key] = seq;
  var result;
  try {
    result = _externalizeValue(value);
  } catch (e) {
    _storageWarn(key, e);
    return Promise.resolve(false);
  }

  if (!result.pending.length) {
    // 没有新图片要写：同步落盘，保持和旧版一样的行为（关 App 也不会丢最后一条）
    if (_storageSeq[key] === seq) return Promise.resolve(_writeKey(key, result.value));
    return Promise.resolve(true);
  }

  // 1) 先同步尝试写安全版：文字 + 新图片都不会因为进程被杀而消失。
  // 安全版可能偏大，配额紧张时静默失败（不刷提示）；等图片成功入库后再换成更小的引用版。
  // 注意：安全版写失败时不要立刻改写成引用版。此时图片还没进 IndexedDB，
  // 写引用等于留下“有引用、没图片”的死链，重开 App 就会一片灰图。
  var safeWritten = false;
  if (_storageSeq[key] === seq) {
    safeWritten = _writeKey(key, result.safeValue, true);
  }

  // 2) 串行把新图片搬进 IndexedDB，成功后把 localStorage 换成引用版腾空间
  var job = _putPendingImages(result.pending).then(function () {
    if (_storageSeq[key] !== seq) return true;   // 已有更新的写入，放弃这一份
    var refWritten = _writeKey(key, result.value, safeWritten);
    if (refWritten) return true;
    if (safeWritten) {
      // 引用版没写进去，但安全版已在盘上：磁盘上的数据仍是完整可用的，不打扰用户
      console.warn('[storage] 引用版写入失败，保留内联安全版:', key);
      return true;
    }
    return false;
  }).catch(function (e) {
    if (_storageSeq[key] !== seq) return true;
    console.warn('[storage] 图片库写入失败:', key, e);
    // 安全版已经落盘（新图内联、旧图引用），它本身就是完整数据，不需要再写更大的全内联版
    if (safeWritten) return true;
    // 安全版没写成，图片库也失败：退回旧做法把完整内容直接写进 localStorage。
    // 能写进去就还能保住数据；实在写不进去（配额满）才提示用户。
    try {
      localStorage.setItem(APP_PREFIX + key, JSON.stringify(value));
      _storageClearFailure(key);
      console.warn('[storage] 已回退到内联保存:', key);
      return true;
    } catch (e2) {
      _storageWarn(key, e2);
      console.warn('[storage] 内联回退也失败:', key, e2);
      return false;
    }
  });

  _pendingJobs.push(job);
  function removeJob() {
    var i = _pendingJobs.indexOf(job);
    if (i >= 0) _pendingJobs.splice(i, 1);
  }
  job.then(removeJob, removeJob);
  return job;
}

// 通用 IndexedDB 占用统计：条数 + 粗略字节数（字符串按字符数，Blob 按 size）
function _idbStoreStats(dbName, storeName) {
  return new Promise(function (resolve) {
    var out = { count: 0, bytes: 0, max: 0, maxKey: '' };
    if (typeof indexedDB === 'undefined') { resolve(out); return; }
    var req;
    try { req = indexedDB.open(dbName, 1); } catch (e) { resolve(out); return; }
    req.onupgradeneeded = function () {
      var db = req.result;
      if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName);
    };
    req.onerror = function () { resolve(out); };
    req.onsuccess = function () {
      var db = req.result;
      function finish() { try { db.close(); } catch (e) {} resolve(out); }
      try {
        if (!db.objectStoreNames.contains(storeName)) { finish(); return; }
        var tx = db.transaction(storeName, 'readonly');
        var cur = tx.objectStore(storeName).openCursor();
        cur.onsuccess = function () {
          var c = cur.result;
          if (!c) return;
          out.count++;
          var v = c.value;
          var bytes = 0;
          if (typeof v === 'string') bytes = v.length;
          else if (v && typeof v.size === 'number') bytes = v.size;
          else { try { bytes = JSON.stringify(v).length; } catch (e) {} }
          out.bytes += bytes;
          if (bytes > out.max) { out.max = bytes; out.maxKey = String(c.key || ''); }
          c.continue();
        };
        tx.oncomplete = finish;
        tx.onerror = finish;
        tx.onabort = finish;
      } catch (e) { finish(); }
    };
  });
}

var Storage = {
  _cache: {},
  get: function (key) {
    if (Object.prototype.hasOwnProperty.call(this._cache, key)) return this._cache[key];
    var val = null;
    try {
      var raw = localStorage.getItem(APP_PREFIX + key);
      val = raw === null ? null : JSON.parse(raw);
    } catch (e) { val = null; }
    this._cache[key] = val;
    return val;
  },
  set: function (key, value) {
    // 同一会话内的读写一律走内存，避免异步落盘期间读到旧值
    this._cache[key] = value;
    // Promise<boolean>：true 已安全落盘，false 表示配额不足 / 写入失败未保存
    return _persistKey(key, value);
  },
  // 等所有正在进行的图片搬运 / 写入结束（导入备份、切后台前用）
  flush: function () {
    if (!_pendingJobs.length) return Promise.resolve();
    return Promise.all(_pendingJobs.map(function (job) {
      return job.catch(function () {});
    }));
  },
  // 数据页用：统计 localStorage / 图片库 / 聊天归档 / 音频 / 陪伴数据的占用
  stats: function () {
    var out = {
      localStorage: { keys: 0, bytes: 0 },
      images: { count: 0, bytes: 0, refs: 0, missing: 0, lost: 0, max: 0 },
      archive: { threads: 0, messages: 0, bytes: 0 },
      audio: { count: 0, bytes: 0, max: 0 },
      companion: { count: 0, bytes: 0, max: 0 },
      pending: _pendingJobs.length
    };
    var refs = new Set();
    var rawValues = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf(APP_PREFIX) !== 0) continue;
        var raw = localStorage.getItem(k) || '';
        out.localStorage.keys++;
        out.localStorage.bytes += (k.length + raw.length) * 2;
        try { rawValues.push(JSON.parse(raw)); } catch (e) {}
      }
    } catch (e) {}
    rawValues.forEach(function (v) { _collectImageRefs(v, refs); });

    var archiveP = (typeof MessageArchive !== 'undefined')
      ? MessageArchive.loadAll().catch(function () { return {}; })
      : Promise.resolve({});

    return Promise.all([
      _idbStoreStats('kismet_images', 'images'),
      _idbStoreStats('kismet_audio', 'tracks'),
      _idbStoreStats('kismet_companion', 'kv'),
      archiveP
    ]).then(function (res) {
      var img = res[0] || { count: 0, bytes: 0 };
      out.images.count = img.count;
      out.images.bytes = img.bytes;
      out.images.max = img.max || 0;
      out.audio = res[1] || out.audio;
      out.companion = res[2] || out.companion;
      var archive = res[3] || {};
      Object.keys(archive).forEach(function (cid) {
        var arr = archive[cid];
        if (!Array.isArray(arr)) return;
        out.archive.threads++;
        out.archive.messages += arr.length;
        try { out.archive.bytes += JSON.stringify(arr).length; } catch (e) {}
      });
      return ImageStore.keys().then(function (keys) {
        var have = Object.create(null);
        (keys || []).forEach(function (id) { have[id] = 1; });
        out.images.refs = refs.size;
        Object.keys(refs).forEach(function (id) {
          // 保存的是引用、图片库里却没有 → 已损坏 / 待恢复
          if (!have[id]) out.images.missing++;
        });
        // localStorage / 归档里已经存成灰图的（旧版本留下的）
        out.images.lost = _countLostImages(rawValues) + _countLostImages(archive);
        out.pending = _pendingJobs.length;
        return out;
      }, function () {
        out.images.refs = refs.size;
        return out;
      });
    }).catch(function () { return out; });
  },
  // 数据页「检查并修复图片」：重新读图片库、把内存里的引用换回图片，
  // 再把存档统一重写一遍（丢失占位会还原成 idbimg:// 引用）。
  repairImages: function () {
    var self = this;
    return hydrateAllImages().then(function (stat) {
      try { self.repersistAll(); } catch (e) {}
      return self.flush().then(function () { return stat || { total: 0, missing: 0 }; });
    });
  },
  remove: function (key) {
    delete this._cache[key];
    _storageClearFailure(key);
    // 让还在进行中的旧写入失效，避免删除后又被异步任务写回来
    _storageSeq[key] = (_storageSeq[key] || 0) + 1;
    try { localStorage.removeItem(APP_PREFIX + key); } catch (e) {}
  },
  // 把 localStorage 里所有键重写一遍：历史版本直接塞在里面的 dataURL
  // 会在这时迁移到 IndexedDB，localStorage 占用随之大幅下降。
  repersistAll: function () {
    var self = this;
    var keys = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(APP_PREFIX) === 0) keys.push(k.slice(APP_PREFIX.length));
      }
    } catch (e) {}
    keys.forEach(function (key) {
      if (!Object.prototype.hasOwnProperty.call(self._cache, key)) return;
      // 只重写还带着内联图片的键；已经全是引用的键不用无谓地再写一遍
      if (_hasInlineImage(self._cache[key])) self.set(key, self._cache[key]);
    });
  },
  gcImages: gcImageStore,
  gcState: function () {
    return {
      lastAt: _gcState.lastAt, blocked: _gcState.blocked, reason: _gcState.reason,
      refs: _gcState.refs, archiveThreads: _gcState.archiveThreads, images: _gcState.images,
      health: _gcReadHealth()
    };
  },
  resetGcHealth: _gcResetHealth,
  // 主数据写保护状态（自检 / 数据页只读查询）
  mainDataState: _mainDataState,
  // 最近写入失败（多半是 localStorage 配额满）的键，后续写成功会自动移除
  failedKeys: function () { return Object.keys(_storageFailedKeys); }
};

// ---------------- 聊天记录归档（IndexedDB） ----------------
// localStorage 只保留最近 300 条，作为快速启动和最后的兜底；
// 完整聊天记录另存 IndexedDB，启动时合并回来，避免重开 App 后旧消息被截断。
var MESSAGE_ARCHIVE_KEEP = 300;
// localStorage 只是兜底缓存，不能把全部配额占满：图片引用 / 表情 / 字卡 / 设置都要留空间。
// 各会话最近 300 条按落盘后的估算大小合计超过预算时，自动缩小每会话保留条数；
// 完整记录始终在 IndexedDB 归档里，启动时会合并回来。
var MESSAGE_CACHE_MAX_CHARS = 1200 * 1000;
var MessageArchive = {
  db: null,
  open: function () {
    if (MessageArchive.db) return Promise.resolve(MessageArchive.db);
    return new Promise(function (resolve, reject) {
      if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB 不可用')); return; }
      var req = indexedDB.open('kismet_messages', 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('threads')) db.createObjectStore('threads');
      };
      req.onblocked = function () { reject(new Error('聊天归档库被其他页面占用')); };
      req.onsuccess = function () {
        var db = req.result;
        db.onversionchange = function () {
          try { db.close(); } catch (e) {}
          if (MessageArchive.db === db) MessageArchive.db = null;
        };
        MessageArchive.db = db;
        resolve(req.result);
      };
      req.onerror = function () { reject(req.error || new Error('聊天记录库打开失败')); };
    });
  },
  loadAll: function () {
    return MessageArchive.open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var out = {};
        var tx = db.transaction('threads', 'readonly');
        var store = tx.objectStore('threads');
        var req = store.openCursor();
        req.onsuccess = function () {
          var cur = req.result;
          if (!cur) return;
          var val = cur.value;
          if (val && Array.isArray(val.messages)) out[cur.key] = val.messages;
          cur.continue();
        };
        req.onerror = function () { reject(req.error); };
        tx.oncomplete = function () { resolve(out); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  },
  save: function (threads, removed) {
    return MessageArchive.open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('threads', 'readwrite');
        var store = tx.objectStore('threads');
        Object.keys(threads || {}).forEach(function (cid) {
          store.put({ messages: threads[cid], updatedAt: Date.now() }, cid);
        });
        (removed || []).forEach(function (cid) { store.delete(cid); });
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error || new Error('聊天记录写入中止')); };
      });
    });
  }
};

var _msgSig = Object.create(null);
// loadAllData() 里修正过多少条旧时间戳：交给 hydrateMessages() 触发一次落盘
var _timestampsFixed = 0;
var _archiveTimer = null;
var _archiveChain = Promise.resolve();

function _sigText(v) {
  if (v == null) return '';
  if (typeof v === 'string') {
    // 图片 dataURL 很大，但同一张图的头尾特征 + 长度足以识别内容变化，不必每次整串哈希
    if (v.length > 160) return v.length + ':' + v.slice(0, 48) + ':' + v.slice(-48);
    return v;
  }
  if (typeof v !== 'object') return String(v);
  try { return JSON.stringify(v); } catch (e) { return String(v); }
}

function _messageSig(arr) {
  var h = 2166136261;
  function feed(s) {
    for (var j = 0; j < s.length; j++) {
      h ^= s.charCodeAt(j);
      h = Math.imul(h, 16777619);
    }
  }
  for (var i = 0; i < arr.length; i++) {
    var m = arr[i] || {};
    // 除大字段外的所有字段都参与签名（type / status / openedAt / rqAnswers /
    // inviteData 等状态变化都会触发归档更新，避免 localStorage 裁掉旧消息后
    // 归档里的旧状态又被合并回来）。
    var rest = {};
    Object.keys(m).forEach(function (k) {
      if (k !== 'image' && k !== 'voice') rest[k] = m[k];
    });
    var body = '';
    try { body = JSON.stringify(rest); } catch (e) { body = String(rest); }
    feed(body);
    feed('|img:' + (m.image ? (typeof m.image === 'string' ? 's' + m.image.length + ':' + m.image.slice(0, 32) + ':' + m.image.slice(-32) : _sigText(m.image)) : '0'));
    feed('|voice:' + (m.voice ? _sigText(m.voice) : '0'));
    feed('\u0001');
  }
  return arr.length + ':' + (h >>> 0);
}

// 归档前把图片换成 IndexedDB 引用，避免完整聊天记录里再存一份 base64。
// 图片写失败时退回内联归档，宁可占空间也不能让旧消息变灰图。
function saveMessageArchive(threads, removed) {
  var pending = [];
  var pendingIds = Object.create(null);
  var out = {};
  try {
    Object.keys(threads || {}).forEach(function (cid) {
      var r = _externalizeValue(threads[cid]);
      out[cid] = r.value;
      r.pending.forEach(function (item) {
        if (!pendingIds[item.id]) { pendingIds[item.id] = true; pending.push(item); }
      });
    });
  } catch (e) {
    console.warn('[storage] 归档图片整理失败，改为内联:', e);
    Object.keys(threads || {}).forEach(function (cid) { out[cid] = threads[cid]; });
    return MessageArchive.save(out, removed);
  }
  var writeImages = pending.length ? _putPendingImages(pending) : Promise.resolve();
  return writeImages.catch(function (e) {
    console.warn('[storage] 归档图片写入失败，改为内联:', e);
    Object.keys(threads || {}).forEach(function (cid) { out[cid] = threads[cid]; });
  }).then(function () {
    return MessageArchive.save(out, removed);
  });
}

// 串行化归档写入：旧一次归档（例如还在等图片写库）不能晚于新一次落盘，
// 否则旧快照会把新状态覆盖回去。
function _queueArchiveSave(threads, removed) {
  var p = _archiveChain.catch(function () {}).then(function () {
    return saveMessageArchive(threads, removed);
  });
  _archiveChain = p.catch(function () {});
  return p;
}

function _flushMessageArchive() {
  if (_archiveTimer) { clearTimeout(_archiveTimer); _archiveTimer = null; }
  var threads = {};
  var removed = [];
  var map = messagesByContact || {};
  Object.keys(map).forEach(function (cid) {
    var arr = Array.isArray(map[cid]) ? map[cid] : [];
    var sig = _messageSig(arr);
    if (_msgSig[cid] !== sig) {
      threads[cid] = arr.slice();
      _msgSig[cid] = sig;
    }
  });
  Object.keys(_msgSig).forEach(function (cid) {
    if (!Object.prototype.hasOwnProperty.call(map, cid)) {
      delete _msgSig[cid];
      removed.push(cid);
    }
  });
  if (!Object.keys(threads).length && !removed.length) return Promise.resolve();
  return _queueArchiveSave(threads, removed).catch(function (e) {
    // 写失败就把签名清掉，下次保存重试；localStorage 里仍有最近 300 条
    Object.keys(threads).forEach(function (cid) { delete _msgSig[cid]; });
    console.warn('[storage] 聊天记录归档失败:', e);
  });
}

function _scheduleMessageArchive() {
  if (_archiveTimer) return;
  _archiveTimer = setTimeout(function () {
    _archiveTimer = null;
    _flushMessageArchive();
  }, 1200);
}

// 删除梦角 / 清空聊天时立刻把归档一起删掉。
// 只清 localStorage 的话，重开 App 时归档会把旧消息合并回来，看起来像“删不掉”。
function dropMessageArchive(cid) {
  if (!cid) return Promise.resolve();
  delete _msgSig[cid];
  if (typeof MessageArchive === 'undefined') return Promise.resolve();
  return _queueArchiveSave({}, [cid]).catch(function (e) {
    console.warn('[storage] 删除聊天归档失败:', e);
  });
}

function _legacyMessageKey(m) {
  if (!m) return '';
  if (m.id != null) return 'id:' + m.id;
  // 不带 timestamp / 已读状态等可变字段：旧消息的时间戳在启动时可能被修正，
  // 归档里还是修正前的旧值，带上时间会导致同一条无 id 消息每次启动都被再拼一份。
  return 'lg:' + String(m.sender || '') + '|' +
    String(m.senderId || '') + '|' + String(m.type || 'normal') + '|' +
    String(m.text || '') + '|' +
    (m.image ? _sigText(m.image) : '') + '|' + (m.voice ? _sigText(m.voice) : '');
}

// 启动时把 IndexedDB 里的完整记录和 localStorage 的最近记录合并。
// 同一条消息以 localStorage 里的版本为准（可能刚改过撤回/收藏状态）。
function hydrateMessages() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(false);
  return MessageArchive.loadAll().then(function (archive) {
    // 归档里存的是图片引用，先换回 dataURL，否则旧消息会显示 idbimg:// 文本
    var refs = new Set();
    Object.keys(archive).forEach(function (cid) { _collectImageRefs(archive[cid], refs); });
    var ids = Array.from(refs);
    var mapP = ids.length
      ? ImageStore.getMany(ids).catch(function () { return {}; })
      : Promise.resolve({});
    return mapP.then(function (map) {
      // 这些图片本来就在 IndexedDB 里，标记一下，避免下次保存又把 dataURL 重写一遍
      Object.keys(map || {}).forEach(function (id) {
        if (map[id] && _imgPersisted) _imgPersisted.add(id);
      });
      var changed = false;
      var contactIds = Object.create(null);
      (Array.isArray(contacts) ? contacts : []).forEach(function (c) {
        if (c && c.id != null) contactIds[c.id] = true;
      });
      // 会话列表读不出来（空数组）时不清理归档，避免一次读取失败误删全部聊天记录。
      contactIds.__loaded = !!(Array.isArray(contacts) && contacts.length);
      var stale = [];
      Object.keys(archive).forEach(function (cid) {
        var archived = archive[cid];
        if (!Array.isArray(archived) || !archived.length) return;
        var hasKey = Object.prototype.hasOwnProperty.call(messagesByContact, cid);
        var current = hasKey && Array.isArray(messagesByContact[cid]) ? messagesByContact[cid] : null;
        // 只有会话真的被删除时才丢弃归档。
        // 不能把「localStorage 里当前记录为空」当成用户主动清空：localStorage 写入失败、
        // 存档被系统清掉、或者只是还没合并时，这里都会是空数组；旧逻辑会顺手把
        // IndexedDB 里的完整归档也删掉，表现为重开一次 App 聊天记录全没了。
        // 真正的「清空聊天记录」会直接调用 dropMessageArchive()，不需要靠空数组推断。
        // 另外，会话列表本身没读出来时（contacts 为空）也绝不能按“已删除会话”清理，
        // 否则一次 localStorage 读取失败会把所有聊天归档一起删掉。
        if (!hasKey && !contactIds[cid] && contactIds.__loaded) {
          stale.push(cid);
          return;
        }
        if (!current) current = [];
        if (ids.length) _hydrateImageRefs(archived, map);
        // 用归档的签名做基线：合并后如果没有新消息，就不必马上重写整段记录
        _msgSig[cid] = _messageSig(archived);
        var seenIds = Object.create(null);
        var legacyCounts = Object.create(null);
        current.forEach(function (m) {
          if (!m) return;
          if (m.id != null) { seenIds[m.id] = true; return; }
          var lk = _legacyMessageKey(m);
          legacyCounts[lk] = (legacyCounts[lk] || 0) + 1;
        });
        // 旧版本可能存在没有 id 的消息：只按 id 判重会让它们每次启动都被
        // 重新拼进当前记录，越开越多。没有 id 的按内容指纹 + 出现次数抵消。
        var archivedKept = [];
        archived.forEach(function (m) {
          if (!m) return;
          if (m.id != null) {
            if (seenIds[m.id]) return;
            archivedKept.push(m);
            return;
          }
          var lk = _legacyMessageKey(m);
          if (legacyCounts[lk] > 0) {
            legacyCounts[lk]--;
            return;
          }
          archivedKept.push(m);
        });
        var merged = archivedKept.concat(current);
        merged.sort(function (a, b) {
          return (Number(a && a.timestamp) || 0) - (Number(b && b.timestamp) || 0);
        });
        if (merged.length !== current.length) {
          messagesByContact[cid] = merged;
          changed = true;
        }
      });
      if (_normalizeTimestamps()) changed = true;
      if (_timestampsFixed) {
        _timestampsFixed = 0;
        changed = true;
      }
      // 归一化后再排一次序：归档里的旧时间戳在合并时还可能是字符串，
      // 当时会按 0 排到最前面，修正后需要重新按真实时间排列。
      if (changed) {
        Object.keys(messagesByContact).forEach(function (cid) {
          var arr = messagesByContact[cid];
          if (!Array.isArray(arr)) return;
          arr.sort(function (a, b) {
            return (Number(a && a.timestamp) || 0) - (Number(b && b.timestamp) || 0);
          });
        });
      }
      if (stale.length) {
        stale.forEach(function (cid) { delete _msgSig[cid]; });
        _queueArchiveSave({}, stale).catch(function (e) {
          console.warn('[storage] 清理过期聊天归档失败:', e);
        });
      }
      return changed;
    });
  }).catch(function (e) {
    console.warn('[storage] 聊天记录恢复失败:', e);
    return false;
  });
}

// 浏览器/WebView 允许时申请持久化存储，降低系统在空间紧张时清掉数据的概率
function ensurePersistentStorage() {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      return navigator.storage.persist().catch(function () { return false; });
    }
  } catch (e) {}
  return Promise.resolve(false);
}

// 旧版本部分模块把 timestamp 写成了 Date 对象，存进 localStorage 后变成 ISO 字符串。
// 字符串时间戳会让“按时间排序”和 lastTime 相减失效，启动时统一转回毫秒数。
function _epochMs(n) {
  if (!isFinite(n)) return null;
  // 10 位是秒（旧接口 / 手写数据常见），13 位才是毫秒。别把 2001 年的秒当成 1970 年。
  if (n > 1000000000 && n < 100000000000) return Math.round(n * 1000);
  return n;
}

function _timestampMs(value) {
  if (typeof value === 'number') return _epochMs(value);
  if (value instanceof Date) {
    var dt = value.getTime();
    return isFinite(dt) ? dt : null;
  }
  if (typeof value === 'string') {
    var s = value.trim();
    if (!s) return null;
    var n = Number(s);
    if (isFinite(n)) return _epochMs(n);
    var t = Date.parse(s);
    if (isFinite(t)) return t;
    t = Date.parse(s.replace(/-/g, '/'));
    if (isFinite(t)) return t;
  }
  return null;
}

// 合理时间范围：2000-01-01 ~ 当前时间 + 7 天。超出范围的 timestamp 基本是
// 旧版本写入失败留下的 NaN / 0 / 错误字符串；继续留着会让消息排到 1970 年，
// 也会让「最近聊天时间」显示成负数。这里直接按前后消息补一个合理时间。
var _TS_MIN = 946684800000;
function _isSaneTimestamp(ms, now) {
  return typeof ms === 'number' && isFinite(ms) && ms >= _TS_MIN && ms <= now + 7 * 86400000;
}

function _normalizeTimestamps() {
  var changed = 0;
  var now = Date.now();
  var contactLast = {};
  (Array.isArray(contacts) ? contacts : []).forEach(function (c) {
    if (c && c.id != null) contactLast[c.id] = _timestampMs(c.lastTime);
  });

  Object.keys(messagesByContact || {}).forEach(function (cid) {
    var arr = messagesByContact[cid];
    if (!Array.isArray(arr) || !arr.length) return;

    // 先标出哪些消息的时间可用，再给坏时间找前后参照，避免边修边算导致连锁错误。
    var sane = new Array(arr.length);
    for (var i = 0; i < arr.length; i++) {
      var m = arr[i];
      var parsed = (m && typeof m === 'object') ? _timestampMs(m.timestamp) : null;
      sane[i] = _isSaneTimestamp(parsed, now);
      if (sane[i] && parsed !== m.timestamp) {
        m.timestamp = parsed;
        changed++;
      }
    }

    for (var j = 0; j < arr.length; j++) {
      if (sane[j]) continue;
      var msg = arr[j];
      if (!msg || typeof msg !== 'object') continue;
      var prev = null, next = null;
      for (var p = j - 1; p >= 0; p--) {
        if (sane[p]) { prev = _timestampMs(arr[p].timestamp); break; }
      }
      for (var n2 = j + 1; n2 < arr.length; n2++) {
        if (sane[n2]) { next = _timestampMs(arr[n2].timestamp); break; }
      }
      var fixed;
      if (prev != null && next != null && next > prev) fixed = prev + Math.min(1000, Math.round((next - prev) / 2));
      else if (prev != null) fixed = prev + 1000;
      else if (next != null) fixed = next - 1000;
      else if (_isSaneTimestamp(contactLast[cid], now)) fixed = contactLast[cid];
      else fixed = now - (arr.length - j) * 1000;
      if (!_isSaneTimestamp(fixed, now)) fixed = now;
      msg.timestamp = fixed;
      sane[j] = true;
      changed++;
    }

    // 不在这里强行保证单调：合并归档时数组可能还没排序，
    // 按当前位置硬改会把本来正确、只是顺序靠后的旧消息时间改坏。
    // 调用方会在归一化之后统一按 timestamp 排序。
  });

  (Array.isArray(contacts) ? contacts : []).forEach(function (c) {
    if (!c || typeof c !== 'object') return;
    var ms = _timestampMs(c.lastTime);
    if (ms === null || !_isSaneTimestamp(ms, now)) ms = 0;
    var arr = messagesByContact[c.id];
    var max = 0;
    if (Array.isArray(arr)) {
      arr.forEach(function (m) {
        var t = m && _timestampMs(m.timestamp);
        if (_isSaneTimestamp(t, now) && t > max) max = t;
      });
    }
    if (max > ms) ms = max;
    if (ms !== c.lastTime) {
      c.lastTime = ms;
      changed++;
    }
  });
  return changed;
}

// 字卡条目统一成字符串：早期版本/坏备份可能把对象、数字混进字卡池，
// 这类条目在列表里会显示成 [object Object]，按文本匹配也删不掉。
// 读取时先转成可显示的文本，空条目直接丢弃；下次 saveData 落盘时存档自然修复。
function _cardTextOf(raw) {
  if (raw == null) return '';
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'number' || typeof raw === 'boolean') return String(raw);
  if (typeof raw === 'object') {
    if (typeof raw.text === 'string') return raw.text;
    if (typeof raw.value === 'string') return raw.value;
    if (typeof raw.name === 'string') return raw.name;
    try {
      var s = JSON.stringify(raw);
      return s === '{}' ? '' : s;
    } catch (e) { return ''; }
  }
  return String(raw);
}
function _normalizeCardPool(list) {
  if (!Array.isArray(list)) return [];
  var out = [];
  list.forEach(function (raw) {
    var t = _cardTextOf(raw).trim();
    if (t) out.push(t);
  });
  return out;
}

// ===== 主数据写保护闸门（防丢档） =====
// Android WebView 被系统杀掉后重启，存在「存档还没读完 / 读到空占位 / 初始化期间空内存回写」的窗口。
// 一旦空联系人、空消息被写回存档，真正的数据就被永久覆盖。这里集中判定并在写入前拦住。
var _mainDataConfirmed = false;   // 本次启动是否确实从存档里读到了真实主数据
var _userClearedData = false;     // 用户主动清空过数据：仅此时允许把空主数据写回去
var USER_CLEARED_KEY = 'kismet_user_cleared_data';

function _isUserClearedFlag() {
  try { return localStorage.getItem(USER_CLEARED_KEY) === '1'; } catch (e) { return false; }
}
function markUserClearedData() {
  try { localStorage.setItem(USER_CLEARED_KEY, '1'); } catch (e) {}
  _userClearedData = true;
}
function clearUserClearedData() {
  try { localStorage.removeItem(USER_CLEARED_KEY); } catch (e) {}
  _userClearedData = false;
}
function _hasRealContacts(list) {
  if (!Array.isArray(list) || !list.length) return false;
  for (var i = 0; i < list.length; i++) {
    var c = list[i];
    if (c && typeof c === 'object' && c.id != null && String(c.id) !== '') return true;
  }
  return false;
}
function _hasRealMessages(map) {
  if (!map || typeof map !== 'object') return false;
  var keys;
  try { keys = Object.keys(map); } catch (e) { return false; }
  for (var i = 0; i < keys.length; i++) {
    var arr = map[keys[i]];
    if (Array.isArray(arr) && arr.length) return true;
  }
  return false;
}
function _hasRealMainData(contactsList, msgsMap) {
  try { return _hasRealContacts(contactsList) || _hasRealMessages(msgsMap); }
  catch (e) { return false; }
}
// 是否允许把主数据写入持久层：有真实数据就放行（并清掉「用户已清空」标记）；
// 用户主动清空过也放行（否则清不掉）；其余空数据一律禁止覆盖。
function _canWriteMainData() {
  try {
    if (_hasRealMainData(contacts, messagesByContact)) {
      if (_userClearedData || _isUserClearedFlag()) clearUserClearedData();
      return true;
    }
    if (_isUserClearedFlag()) { _userClearedData = true; return true; }
    return false;
  } catch (e) { return false; }
}
function _mainDataState() {
  return {
    ready: !!window.__kismetDataReady,
    confirmed: !!_mainDataConfirmed,
    userCleared: !!(_userClearedData || _isUserClearedFlag()),
    real: _hasRealMainData(contacts, messagesByContact),
    suspended: (typeof _savingSuspended !== 'undefined') && !!_savingSuspended
  };
}

function loadAllData() {
  var savedSettings = Storage.get('settings');
  var savedContacts = Storage.get('contacts');
  var savedMsgs = Storage.get('messagesByContact');
  var savedReplyPool = Storage.get('replyPool');

  settings = Object.assign({}, DEFAULT_SETTINGS, savedSettings || {});

  // 迁移：老版本「正在输入…」不带主语，单聊现在仿微信显示在标题栏，补上「对方」
  if (settings.typingText === '正在输入…') settings.typingText = '对方正在输入…';
  // 迁移：气泡 CSS 改成「预设 / 自定义二选一」之前的老存档里没有 bubbleMode，
  // 但很可能已经存了手写 CSS。那份 CSS 就是当时的意图，不能因为新字段默认值是
  // 'preset' 就被悄悄忽略——而且自定义模式下才渲染输入框，忽略之后用户在界面
  // 上根本看不到自己写的东西，只会觉得「运用不了」。所以有 CSS 就判为自定义模式。
  if (!savedSettings || typeof savedSettings.bubbleMode === 'undefined') {
    if (settings.bubbleCss) settings.bubbleMode = 'custom';
  }

  // 主页数据
  homeProfile = Object.assign({}, DEFAULT_HOME, Storage.get('homeProfile') || {});
  // 用户头像和梦角同源：现在只认上传的图片。老存档里的默认 emoji 在这里清掉，
  // 渲染时 myAvatar() 自然落到灰色人形占位图。只改内存，随下次 saveData() 落盘。
  // 注意：idbimg:// 引用和「已丢失」占位图也是有效存档，必须留着等图片库恢复；
  // 以前这里把它们一并清空，下次 saveData 就把引用写成空串，头像再也找不回来。
  if (homeProfile.avatar && typeof isImageSrc === 'function' && !isImageSrc(homeProfile.avatar)) {
    var _avatarRef = homeProfile.avatar.indexOf(IMG_REF_PREFIX) === 0;
    var _avatarLost = (typeof _lostImageId === 'function') && _lostImageId(homeProfile.avatar);
    if (!_avatarRef && !_avatarLost) homeProfile.avatar = '';
  }
  anniversaries = Array.isArray(Storage.get('anniversaries')) ? Storage.get('anniversaries') : [];
  musicTracks = Array.isArray(Storage.get('musicTracks')) && Storage.get('musicTracks').length
    ? Storage.get('musicTracks')
    : DEFAULT_TRACKS.map(function (t) { return Object.assign({}, t); });
  var savedPhotos = Storage.get('photoWall');
  photoWall = Array.isArray(savedPhotos) && savedPhotos.length === 6
    ? savedPhotos
    : [null, null, null, null, null, null];
  homeBoxBg = Storage.get('homeBoxBg') || null;
  weatherNow = Storage.get('weatherNow');

  // 朋友圈：动态流 + 自定义背景
  var savedMoments = Storage.get('momentsData');
  momentsData = (savedMoments && typeof savedMoments === 'object') ? savedMoments : {};
  if (!Array.isArray(momentsData.posts)) momentsData.posts = [];
  if (typeof momentsData.partnerNext === 'undefined') momentsData.partnerNext = null;
  momentsData.posts.forEach(function (p) {
    if (!p || typeof p !== 'object') return;
    if (!Array.isArray(p.comments)) p.comments = [];
    if (!Array.isArray(p.images)) p.images = [];
    if (p.userLiked === undefined) p.userLiked = false;
    if (p.partnerLiked === undefined) p.partnerLiked = false;
    // 梦角之间的互相点赞 / 待结算互动
    if (!Array.isArray(p.partnerLikes)) p.partnerLikes = [];
    if (!Array.isArray(p.pendingSocial)) p.pendingSocial = [];
  });
  momentsCover = Storage.get('momentsCover') || null;
  var savedCovers = Storage.get('momentsCovers');
  momentsCovers = (savedCovers && typeof savedCovers === 'object') ? savedCovers : {};

  // 头像 / 朋友圈背景图库（每个梦角独立）+ 自主更换的下次时间
  var savedAvas = Storage.get('contactAvatars');
  contactAvatars = (savedAvas && typeof savedAvas === 'object') ? savedAvas : {};
  var savedCGalleries = Storage.get('contactCovers');
  contactCovers = (savedCGalleries && typeof savedCGalleries === 'object') ? savedCGalleries : {};
  var savedBub = Storage.get('contactBubbles');
  contactBubbles = (savedBub && typeof savedBub === 'object') ? savedBub : {};
  var savedSwap = Storage.get('autoSwapNext');
  autoSwapNext = (savedSwap && typeof savedSwap === 'object') ? savedSwap : {};
  var savedActs = Storage.get('partnerActivities');
  partnerActivities = (savedActs && typeof savedActs === 'object') ? savedActs : {};

  // 反向问卷：用户自定义问卷模板（聊天记录生成的题目不落模板，只随消息保存）
  var savedRqs = Storage.get('reverseQuestionnaires');
  reverseQuestionnaires = (typeof normalizeReverseQuestionnaires === 'function')
    ? normalizeReverseQuestionnaires(savedRqs)
    : (Array.isArray(savedRqs) ? savedRqs : []);

  // 查岗：我查 TA / TA 查我的记录 + 梦角查岗时随机挑用的查岗语
  var savedCheckinRecords = Storage.get('checkinRecords');
  checkinRecords = (typeof normalizeCheckinRecords === 'function')
    ? normalizeCheckinRecords(savedCheckinRecords)
    : (Array.isArray(savedCheckinRecords) ? savedCheckinRecords : []);
  var savedCheckinPhrases = Storage.get('checkinPhrases');
  checkinPhrases = (typeof normalizeCheckinPhrases === 'function')
    ? normalizeCheckinPhrases(savedCheckinPhrases)
    : (Array.isArray(savedCheckinPhrases) && savedCheckinPhrases.length
        ? savedCheckinPhrases
        : ((typeof CHECKIN_DEFAULT_PHRASES !== 'undefined' && Array.isArray(CHECKIN_DEFAULT_PHRASES))
            ? CHECKIN_DEFAULT_PHRASES.slice() : []));

  // 学语：按梦角保存的开关 / 概率 / 理卡频率 / 学语句与回收站 + 待补发的主动理卡排期
  var savedInspire = Storage.get('inspireData');
  inspireData = (typeof normalizeInspireData === 'function')
    ? normalizeInspireData(savedInspire)
    : ((savedInspire && typeof savedInspire === 'object' && savedInspire.roles) ? savedInspire : { roles: {} });
  var savedPendingInspire = Storage.get('pendingInspireAsks');
  pendingInspireAsks = (typeof normalizePendingInspireAsks === 'function')
    ? normalizePendingInspireAsks(savedPendingInspire)
    : (Array.isArray(savedPendingInspire) ? savedPendingInspire : []);

  // 情绪字卡：内部数据结构统一由模块归一化（缺省 = 全关 / 空卡池）
  var savedMood = Storage.get('moodData');
  moodData = (typeof normalizeMoodData === 'function')
    ? normalizeMoodData(savedMood)
    : ((savedMood && typeof savedMood === 'object') ? savedMood : { roles: {}, base: { custom: { mood: [], heart: [], intent: [] }, off: { mood: {}, heart: {}, intent: {} }, customOff: { mood: {}, heart: {}, intent: {} } }, recalls: [], chatCount: 0, specialLast: 0, heartHistory: [] });

  contacts = Array.isArray(savedContacts) ? savedContacts : [];

  // 老版本把聊天 / 通话背景存在全局 settings 里，所有梦角共用一张。
  // 升级时一次性复制给现有会话（含群聊），然后清空全局字段；
  // 之后每个会话只认自己的 chatBgImage / callBgImage，互不影响。
  if (settings.chatBgImage || settings.callBgImage) {
    var _oldChatBg = settings.chatBgImage;
    var _oldCallBg = settings.callBgImage;
    contacts.forEach(function (c) {
      if (_oldChatBg && !c.chatBgImage) c.chatBgImage = _oldChatBg;
      if (_oldCallBg && !c.callBgImage) c.callBgImage = _oldCallBg;
    });
    settings.chatBgImage = '';
    settings.callBgImage = '';
  }
  contacts.forEach(function (c) {
    if (typeof c.chatBgImage !== 'string') c.chatBgImage = '';
    if (typeof c.callBgImage !== 'string') c.callBgImage = '';
  });

  messagesByContact = (savedMsgs && typeof savedMsgs === 'object') ? savedMsgs : {};

  // 旧版本部分模块把 timestamp 存成了 Date 对象，落盘后变成 ISO 字符串；
  // 字符串会让按时间排序、lastTime 相减失效，启动时统一转回毫秒数。
  _timestampsFixed = _normalizeTimestamps();

  // 基础字卡库（全员可用）：基础 + 自定义（自定义单独存，便于增删）
  // 内置字卡库不并入 replyPool：由 effectiveBaseReplies() 按整包开关动态合并，避免混进用户存档与导出
  var customReplies = Storage.get('customReplies');
  replyPool = BUILTIN_REPLIES.concat(_normalizeCardPool(customReplies));
  var savedBuiltinLib = Storage.get('builtinReplyLibrary');
  builtinReplyEnabled = !!(savedBuiltinLib && savedBuiltinLib.enabled === true);

  // 专属字卡库分区 { contactId: [...] }——每个梦角建号时同步生成
  var savedPools = Storage.get('contactReplyPools');
  contactReplyPools = (savedPools && typeof savedPools === 'object') ? savedPools : {};
  Object.keys(contactReplyPools).forEach(function (cid) {
    contactReplyPools[cid] = _normalizeCardPool(contactReplyPools[cid]);
  });

  // 字卡库分组 / 屏蔽（与 chat 一致：分组、屏蔽均为独立结构，条目本身仍是字符串）
  replyGroups = Array.isArray(Storage.get('replyGroups')) ? Storage.get('replyGroups') : [];
  var savedPoolGroups = Storage.get('poolGroups');
  poolGroups = (savedPoolGroups && typeof savedPoolGroups === 'object') ? savedPoolGroups : {};
  disabledReplies = Array.isArray(Storage.get('disabledReplies')) ? Storage.get('disabledReplies') : [];
  var savedDisabledPool = Storage.get('disabledPoolReplies');
  disabledPoolReplies = (savedDisabledPool && typeof savedDisabledPool === 'object') ? savedDisabledPool : {};

  // 表情包：基础（全员）+ 专属（只对对应梦角）
  var savedStk = Storage.get('stickerLibrary');
  stickerLibrary = Array.isArray(savedStk) ? savedStk : [];
  var savedCStk = Storage.get('contactStickers');
  contactStickers = (savedCStk && typeof savedCStk === 'object') ? savedCStk : {};

  // 我的表情库 / 表情分组也是全局数组，必须在任何可能落盘的保存之前从存档恢复。
  // 之前只在 initStickers() 里读取，而启动时 hydrateMessages()/退后台可能先触发 saveData 或 flushSave，
  // 会把尚未初始化的空数组写回存档，导致表情包偶尔被清空。
  if (typeof myStickerLibrary !== 'undefined') {
    var savedMyStk = Storage.get('myStickerLibrary');
    myStickerLibrary = Array.isArray(savedMyStk) ? savedMyStk : [];
  }
  if (typeof myStickerGroups !== 'undefined') {
    var savedMyStkGrp = Storage.get('myStickerGroups');
    myStickerGroups = Array.isArray(savedMyStkGrp) ? savedMyStkGrp : [];
  }

  // 语音条（只做专属；音频本体在 IndexedDB 的 AudioStore，这里只存元数据）
  var savedVoice = Storage.get('voiceLibrary');
  voiceLibrary = (savedVoice && typeof savedVoice === 'object') ? savedVoice : {};

  // 拍一拍：TA的 / 我的，基础 + 专属两级
  var savedPP = Storage.get('partnerPokes');
  partnerPokes = Array.isArray(savedPP) ? savedPP : [];
  var savedMP = Storage.get('myPokes');
  myPokes = Array.isArray(savedMP) ? savedMP : [];
  var savedCP = Storage.get('contactPokes');
  contactPokes = (savedCP && typeof savedCP === 'object') ? savedCP : {};

  // 状态字卡：基础 + 专属；当前状态按梦角独立保存
  var savedStatusLib = Storage.get('statusLibrary');
  statusLibrary = Array.isArray(savedStatusLib) ? savedStatusLib : [];
  var savedStatusPools = Storage.get('contactStatusPools');
  contactStatusPools = (savedStatusPools && typeof savedStatusPools === 'object') ? savedStatusPools : {};
  var savedStatus = Storage.get('contactStatus');
  contactStatus = (savedStatus && typeof savedStatus === 'object') ? savedStatus : {};

  // 信箱：每位梦角一份（见 letters.js）
  var savedEnv = Storage.get('envelopeData');
  envelopeData = (savedEnv && typeof savedEnv === 'object') ? savedEnv : {};
  contacts.forEach(function (c) {
    if (isGroupContact(c)) return;
    if (!envelopeData[c.id] || typeof envelopeData[c.id] !== 'object') {
      envelopeData[c.id] = { outbox: [], inbox: [] };
    }
    if (!Array.isArray(envelopeData[c.id].outbox)) envelopeData[c.id].outbox = [];
    if (!Array.isArray(envelopeData[c.id].inbox)) envelopeData[c.id].inbox = [];
  });

  // 通话记录（梦角资料页 → 历史通话）
  var savedCalls = Storage.get('callLogs');
  callLogs = (savedCalls && typeof savedCalls === 'object') ? savedCalls : {};

  // 初始化各联系人消息数组 + 专属字卡库分区
  contacts.forEach(function (c) {
    if (!Array.isArray(messagesByContact[c.id])) messagesByContact[c.id] = [];
    if (!Array.isArray(contactReplyPools[c.id])) contactReplyPools[c.id] = [];
    if (!Array.isArray(poolGroups[c.id])) poolGroups[c.id] = [];
    if (!Array.isArray(disabledPoolReplies[c.id])) disabledPoolReplies[c.id] = [];
    if (!Array.isArray(callLogs[c.id])) callLogs[c.id] = [];
    if (!Array.isArray(contactAvatars[c.id])) contactAvatars[c.id] = [];
    if (!Array.isArray(contactCovers[c.id])) contactCovers[c.id] = [];
    if (!Array.isArray(contactStickers[c.id])) contactStickers[c.id] = [];
    if (!Array.isArray(voiceLibrary[c.id])) voiceLibrary[c.id] = [];
    if (!contactPokes[c.id]) contactPokes[c.id] = { partner: [], mine: [] };
    if (!Array.isArray(contactPokes[c.id].partner)) contactPokes[c.id].partner = [];
    if (!Array.isArray(contactPokes[c.id].mine)) contactPokes[c.id].mine = [];
    if (!autoSwapNext[c.id]) autoSwapNext[c.id] = { avatar: 0, cover: 0 };
    if (!partnerActivities[c.id]) partnerActivities[c.id] = {};
    // 头像只认图库：老存档里的 emoji 头像在这里被清掉，图库为空就落到灰色占位图。
    // 这里只改内存，不存盘，等下次正常 saveData() 一起落盘。
    if (typeof syncAvatarToLibrary === 'function') syncAvatarToLibrary(c, false);
  });

  // 主数据确认：只有确实从存档里读到了会话或消息，才认为本次启动拿到了真实数据；
  // 读到空结构 / 纯默认值时不算，之后的 write 闸门会拦住空内存回写。
  _mainDataConfirmed = _hasRealMainData(savedContacts, savedMsgs);
  _userClearedData = _isUserClearedFlag();
  if (_mainDataConfirmed && _userClearedData) clearUserClearedData();
  // 全新安装：三个主键从未落过盘，没有旧存档可被覆盖；放行空状态保存（设置页改主题等），
  // 等创建第一位梦角后真实数据出现，_canWriteMainData 会自动清掉这个标记。
  if (savedContacts == null && savedMsgs == null && savedSettings == null) {
    markUserClearedData();
    _userClearedData = true;
  }
  window.__kismetMainDataConfirmed = _mainDataConfirmed;

  // 标记存档已就绪：冷启动时原生 onResume 可能比页面初始化更早调 drain，
  // 那时联系人还是空的，待补消息会因为找不到会话被整条丢掉。
  window.__kismetDataReady = true;
}

var _saveTimer = null;
var _saveFirstAt = 0;
var SAVE_DEBOUNCE = 300;
var SAVE_MAX_WAIT = 1200;

function _put(key, value) {
  try {
    if (typeof value === 'undefined') return;
    Storage.set(key, value);
  } catch (e) {
    // 任何一个键写失败都不能拖垮整次保存：其他键继续落盘
    console.warn('[storage] 保存 ' + key + ' 失败:', e);
  }
}

// 估算消息缓存真正落盘时的大小：图片落盘前会换成 idbimg:// 引用，
// 这里按引用长度计，避免内存里的大 dataURL 让预算被误算得很大。
function _cacheJsonLen(v) {
  if (typeof v === 'string') {
    if (_lostImageId(v) || _isExternalImage(v)) return IMG_REF_PREFIX.length + 40;
    return v.length + 2;
  }
  if (typeof v === 'number' || typeof v === 'boolean') return String(v).length;
  if (v == null) return 4;
  if (Array.isArray(v)) {
    var arrLen = 2;
    for (var i = 0; i < v.length; i++) arrLen += _cacheJsonLen(v[i]) + 1;
    return arrLen;
  }
  if (typeof v === 'object') {
    var objLen = 2;
    for (var k in v) {
      if (Object.prototype.hasOwnProperty.call(v, k)) {
        objLen += k.length + 3 + _cacheJsonLen(v[k]) + 1;
      }
    }
    return objLen;
  }
  return 8;
}

function trimMessagesForCache(map) {
  map = (map && typeof map === 'object') ? map : {};
  var cids = Object.keys(map);
  function build(limit) {
    var res = {};
    for (var i = 0; i < cids.length; i++) {
      var cid = cids[i];
      var arr = map[cid];
      res[cid] = Array.isArray(arr) ? arr.slice(-limit) : [];
    }
    return res;
  }
  var keep = MESSAGE_ARCHIVE_KEEP;
  var out = build(keep);
  var size = _cacheJsonLen(out);
  while (size > MESSAGE_CACHE_MAX_CHARS && keep > 1) {
    keep = Math.max(1, Math.floor(keep / 2));
    out = build(keep);
    size = _cacheJsonLen(out);
  }
  if (size > MESSAGE_CACHE_MAX_CHARS && cids.length > 1) {
    // 极端情况（例如单条消息本身就很长）：按最近消息时间只保留能放下的最近会话
    function lastTs(cid) {
      var arr = map[cid];
      if (!Array.isArray(arr) || !arr.length) return 0;
      var m = arr[arr.length - 1];
      return Number(m && m.timestamp) || 0;
    }
    var ranked = cids.slice().sort(function (a, b) { return lastTs(b) - lastTs(a); });
    var slim = {};
    var used = 0;
    for (var j = 0; j < ranked.length; j++) {
      var id = ranked[j];
      var part = out[id];
      var len = _cacheJsonLen(part) + String(id).length + 4;
      if (used > 0 && used + len > MESSAGE_CACHE_MAX_CHARS) {
        slim[id] = [];
      } else {
        slim[id] = part;
        used += len;
      }
    }
    out = slim;
  }
  return out;
}

function _trimmedMessages() {
  // localStorage 只留最近 300 条做快速启动，总量超预算时自动再缩；
  // 完整记录由 MessageArchive 另存，启动时合并回来。
  return trimMessagesForCache(messagesByContact || {});
}

// 真正写盘：每个键独立 try/catch，避免某个异常导致后面的数据全部没保存
function _writeAllData() {
  if (_savingSuspended) return;
  // 存档尚未恢复完就把空全局写回去会误清数据（例如启动页刚出现就被切到后台）
  if (!window.__kismetDataReady) return;
  // 主数据写保护：内存里拿不到真实存档时（空存档 / 读取失败 / 尚未确认），整轮跳过，
  // 不能拿一堆默认值把 localStorage 里的真数据覆盖掉。
  if (!_canWriteMainData()) {
    console.warn('[storage] 主数据尚未确认（空存档），已跳过本次保存');
    return;
  }
  _put('settings', settings);
  _put('contacts', contacts);
  _put('messagesByContact', _trimmedMessages());
  _scheduleMessageArchive();

  _put('callLogs', callLogs);
  try { if (typeof saveEnvelopeData === 'function') saveEnvelopeData(); } catch (e) {
    console.warn('[storage] 保存信箱失败:', e);
  }
  var custom = (replyPool || []).filter(function (r) { return BUILTIN_REPLIES.indexOf(r) === -1; });
  _put('customReplies', custom);
  _put('contactReplyPools', contactReplyPools);
  _put('replyGroups', replyGroups);
  _put('poolGroups', poolGroups);
  _put('builtinReplyLibrary', { enabled: !!builtinReplyEnabled });
  _put('disabledReplies', disabledReplies);
  _put('disabledPoolReplies', disabledPoolReplies);
  _put('stickerLibrary', stickerLibrary);
  _put('contactStickers', contactStickers);
  _put('voiceLibrary', voiceLibrary);
  _put('partnerPokes', partnerPokes);
  _put('myPokes', myPokes);
  _put('contactPokes', contactPokes);
  _put('statusLibrary', statusLibrary);
  _put('contactStatusPools', contactStatusPools);
  _put('contactStatus', contactStatus);
  // 主页数据
  _put('homeProfile', homeProfile);
  _put('anniversaries', anniversaries);
  _put('musicTracks', musicTracks);
  _put('photoWall', photoWall);
  _put('homeBoxBg', homeBoxBg);
  _put('weatherNow', weatherNow);
  // 朋友圈
  _put('momentsData', momentsData);
  _put('momentsCover', momentsCover);
  _put('momentsCovers', momentsCovers);
  _put('contactAvatars', contactAvatars);
  _put('contactCovers', contactCovers);
  _put('contactBubbles', contactBubbles);
  _put('autoSwapNext', autoSwapNext);
  _put('partnerActivities', partnerActivities);
  _put('reverseQuestionnaires', reverseQuestionnaires);
  _put('checkinRecords', checkinRecords);
  _put('checkinPhrases', checkinPhrases);
  _put('inspireData', inspireData);
  _put('pendingInspireAsks', pendingInspireAsks);
  _put('moodData', moodData);
  // 表情包另有一份独立保存逻辑；这里一起写，避免某些路径只改了内存
  if (typeof myStickerLibrary !== 'undefined') _put('myStickerLibrary', myStickerLibrary);
  if (typeof myStickerGroups !== 'undefined') _put('myStickerGroups', myStickerGroups);
}

// 恢复备份期间暂停保存：恢复是直接写 localStorage 的，
// 如果此时 beforeunload / 定时器再按旧内存写一遍，会把刚恢复的数据覆盖回去。
var _savingSuspended = false;
function suspendSaving() {
  _savingSuspended = true;
  clearTimeout(_saveTimer);
  _saveTimer = null;
  _saveFirstAt = 0;
}
function resumeSaving() {
  _savingSuspended = false;
}

// 防抖保存，但最多等 1.2 秒：连续操作不会无限推迟落盘。
// 消息和会话列表先同步写一份：即使进程在防抖结束前被杀，聊天内容也不会丢。
function saveData() {
  if (_savingSuspended) return;
  // 启动加载完成前、或内存主数据为空且不在「用户主动清空」状态时，禁止回写覆盖存档。
  if (!window.__kismetDataReady) return;
  if (!_canWriteMainData()) return;
  _put('messagesByContact', _trimmedMessages());
  _put('contacts', contacts);
  var now = Date.now();
  if (!_saveFirstAt) _saveFirstAt = now;
  clearTimeout(_saveTimer);
  var wait = Math.min(SAVE_DEBOUNCE, Math.max(0, _saveFirstAt + SAVE_MAX_WAIT - now));
  _saveTimer = setTimeout(function () {
    _saveTimer = null;
    _saveFirstAt = 0;
    _writeAllData();
  }, wait);
}

// 立即保存：切后台 / 关页面 / 导入前调用。localStorage 部分同步写完，
// 图片搬运和聊天归档继续在后台进行。
function flushSave() {
  if (_savingSuspended) return Promise.resolve();
  // 切后台 / 关页面触发得最早，同样要过就绪与主数据闸门，避免空内存落盘。
  if (!window.__kismetDataReady) return Promise.resolve();
  if (!_canWriteMainData()) return Promise.resolve();
  clearTimeout(_saveTimer);
  _saveTimer = null;
  _saveFirstAt = 0;
  _writeAllData();
  var archiveP = _flushMessageArchive();
  try { if (typeof saveEnvelopeData === 'function') saveEnvelopeData(); } catch (e) {}
  // 图片搬运和完整聊天归档都等它写完（导出备份时需要真正完整的数据）
  return Promise.all([
    Storage.flush(),
    Promise.resolve(archiveP).catch(function () {})
  ]);
}

window.saveDataNow = flushSave;

// 页面被隐藏 / 关闭时兜底保存。Android 上 WebView 可能在 300ms 内被杀，
// 只靠 saveData 的防抖会丢掉最后一条消息。
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'hidden') {
    try { flushSave(); } catch (e) { console.warn('[storage] 切后台保存失败:', e); }
  }
});
window.addEventListener('pagehide', function () {
  try { flushSave(); } catch (e) {}
});
window.addEventListener('beforeunload', function () {
  try { flushSave(); } catch (e) {}
});
