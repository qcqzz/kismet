/* ============ 字卡传讯 · 网易云账号（扫码登录） ============ */
/*
 * 只在 Capacitor APK 内可用：
 *   - 网易云的 weapi 接口不接受跨域请求，浏览器预览会被 CORS 拦；
 *   - 登录态是 HttpOnly Cookie，网页 JS 读不到。
 * APK 里通过 CapacitorHttp 原生请求绕过 CORS，并手动保存 MUSIC_U。
 *
 * 登录使用扫码，不接触账号密码。接口参数用网易云公开的 weapi 规则加密：
 * AES-128-CBC 两层 + RSA(no padding) 加密随机密钥。
 */
(function (global) {
  'use strict';

  var KEY_ACC = 'neteaseAccount';
  var KEY_COOKIE = 'neteaseCookie';
  var KEY_SESSION = 'neteaseSession';

  var PRESET_KEY = '0CoJUm6Qyw8W8jud';
  var IV = '0102030405060708';
  var PUB_KEY = '010001';
  var MODULUS = '00e0b509f6259df8642dbc35662901477df22677ec152b5ff68ace615bb7b725152b3ab17a876aea8a5aa76d2e417629ec4ee341f56135fccf695280104e0312ecbda92557c93870114af6c9d05c4f7f0c3685b7a46bee255932575cce10b424d813cfe4875d3e82047b97ddef52741d546b8e289dc6935b3ece0462db0a22b8e7';

  var _acc = Storage.get(KEY_ACC) || null;
  // 有 MUSIC_U 才算登录；但 CapacitorHttp 不一定把 Set-Cookie 暴露给 JS，
  // 所以再记一个「已用账号接口验证过」的会话标记，避免每次都被误判成未登录。
  var _session = !!Storage.get(KEY_SESSION);
  var _cookies = {};
  var _jarSynced = false;
  var _lastPollCode = null;
  var _lastError = '';
  (function () {
    var saved = Storage.get(KEY_COOKIE);
    if (saved && typeof saved === 'object') { _cookies = saved; return; }
    if (typeof saved === 'string' && saved) {
      try { _cookies = JSON.parse(saved) || {}; } catch (e) { _cookies = {}; }
    }
  })();

  function base() { return global.__NETEASE_BASE__ || 'https://music.163.com'; }

  function delay(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  // ---------- 原生请求 ----------
  function nativeHttp() {
    try {
      if (global.CapacitorHttp && typeof global.CapacitorHttp.post === 'function') return global.CapacitorHttp;
      var p = global.Capacitor && global.Capacitor.Plugins && global.Capacitor.Plugins.CapacitorHttp;
      if (p && typeof p.post === 'function') return p;
    } catch (e) {}
    return null;
  }

  function available() { return !!(nativeCookiePlugin() || nativeHttp()); }

  function headerGet(headers, name) {
    if (!headers) return '';
    var low = String(name).toLowerCase();
    for (var k in headers) {
      if (String(k).toLowerCase() === low) return headers[k];
    }
    return '';
  }

  // ---------- Cookie ----------
  function saveCookies() { Storage.set(KEY_COOKIE, _cookies); _jarSynced = false; }

  function absorbCookies(raw) {
    var list = Array.isArray(raw) ? raw : [String(raw || '')];
    var changed = false;
    list.forEach(function (line) {
      // 一行里可能有多个 cookie，且各自带 Path / HttpOnly 等属性
      var chunks = String(line || '').split(/,(?=\s*[A-Za-z_][\w-]*=)/);
      chunks.forEach(function (chunk) {
        chunk.split(';').forEach(function (pair) {
          var m = /^\s*([A-Za-z_][\w-]*)=([^;]*)\s*$/.exec(pair);
          if (!m) return;
          var k = m[1], v = m[2];
          if (k !== 'MUSIC_U' && k !== '__csrf' && k !== 'NMTID') return;
          if (!v) return;
          if (_cookies[k] !== v) { _cookies[k] = v; changed = true; }
        });
      });
    });
    if (changed) saveCookies();
  }

  function cookieHeader() {
    // 没有 MUSIC_U 时不手动带 Cookie：此时会话在原生 CookieJar 里，
    // 只带半截 __csrf 反而可能把完整 Cookie 覆盖掉。交给系统自动附加。
    if (!_cookies.MUSIC_U) return '';
    var parts = [];
    ['MUSIC_U', '__csrf', 'NMTID'].forEach(function (k) {
      if (_cookies[k]) parts.push(k + '=' + _cookies[k]);
    });
    return parts.join('; ');
  }

  function cookieValue(name) { return _cookies[name] || ''; }

  // 只要拿到 MUSIC_U 就说明账号已经登上了，昵称头像属于「资料」，可以慢慢补。
  // _session 是「账号接口已经验证成功」的标记：MUSIC_U 是 HttpOnly，
  // 有的机型上 CapacitorHttp 不会把 Set-Cookie 回传给 JS，但原生 CookieJar
  // 已经拿到了，账号接口能正常返回资料，这时也要算已登录。
  function loggedIn() { return !!_cookies.MUSIC_U || !!_session; }

  function setSession(on) {
    on = !!on;
    if (_session === on) return;
    _session = on;
    if (on) Storage.set(KEY_SESSION, true);
    else Storage.remove(KEY_SESSION);
  }

  // 直接读 WebView 的 CookieJar（含 HttpOnly 的 MUSIC_U）。
  // 由原生 NeteaseCookie 插件提供；旧版本 APK 没有这个插件时静默跳过。
  function nativeCookiePlugin() {
    try {
      if (global.NeteaseCookie && typeof global.NeteaseCookie.get === 'function') return global.NeteaseCookie;
      var cap = global.Capacitor;
      if (!cap || !cap.Plugins || !cap.Plugins.NeteaseCookie) return null;
      // 旧 APK / 插件注册失败时不要拿到一个“看起来存在、调用就报错”的代理
      if (typeof cap.isPluginAvailable === 'function' && !cap.isPluginAvailable('NeteaseCookie')) return null;
      var p = cap.Plugins.NeteaseCookie;
      if (p && typeof p.get === 'function') return p;
    } catch (e) {}
    return null;
  }

  // 把本地保存的 Cookie 补写回原生 CookieJar。
  // 重装 / 清 WebView 数据 / CookieJar 被系统清掉时，只靠内存里的 MUSIC_U 也能恢复。
  function syncJar() {
    if (_jarSynced) return Promise.resolve();
    var p = nativeCookiePlugin();
    if (!p || typeof p.set !== 'function' || !_cookies.MUSIC_U) {
      _jarSynced = true;
      return Promise.resolve();
    }
    return Promise.resolve(p.set({ url: base(), cookie: cookieHeader() })).then(function () {
      _jarSynced = true;
    }).catch(function () {
      _jarSynced = true;
    });
  }

  function absorbFromCookieJar() {
    var p = nativeCookiePlugin();
    if (!p) return Promise.resolve(loggedIn());
    return syncJar().then(function () {
      return p.get({ url: base() });
    }).then(function (res) {
      var raw = res && (res.cookie || res.value);
      if (typeof raw === 'string' && raw) absorbCookies(raw);
      // 刚从 CookieJar 读出来的，不需要再回写
      _jarSynced = true;
      return loggedIn();
    }).catch(function () { return loggedIn(); });
  }

  // ---------- 请求 ----------
  function httpRequest(method, path, body) {
    var b = base();
    var headers = {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Referer': b + '/',
      'Origin': b,
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
    };
    var cookie = cookieHeader();
    if (cookie) headers['Cookie'] = cookie;

    return syncJar().then(function () {
      // 优先走自己的原生通道：它会显式返回 Set-Cookie，
      // 不依赖 CapacitorHttp 是否把 HttpOnly Cookie 暴露给 JS。
      var np = nativeCookiePlugin();
      if (np && typeof np.request === 'function') {
        return Promise.resolve(np.request({
          url: b + path,
          method: method,
          headers: headers,
          data: body == null ? null : body
        })).then(function (res) {
          if (res && res.setCookie) absorbCookies(res.setCookie);
          absorbCookies(headerGet(res && res.headers, 'set-cookie'));
          // 原生层请求结束后直接回读 CookieJar，防止某些机型丢 Set-Cookie
          if (res && (res.jarCookie || res.cookie)) absorbCookies(res.jarCookie || res.cookie);
          var data = res && res.data;
          if (typeof data === 'string') {
            try { data = JSON.parse(data); } catch (e) { data = null; }
          }
          return data || {};
        });
      }

      var ch = nativeHttp();
      if (ch) {
        var opts = {
          url: b + path,
          headers: headers,
          connectTimeout: 15000,
          readTimeout: 15000
        };
        if (body != null) opts.data = body;
        var fn = method === 'GET' ? ch.get : ch.post;
        if (typeof fn !== 'function') { opts.method = method; fn = ch.request; }
        return Promise.resolve(fn.call(ch, opts)).then(function (res) {
          absorbCookies(headerGet(res && res.headers, 'set-cookie'));
          var data = res && res.data;
          if (typeof data === 'string') {
            try { data = JSON.parse(data); } catch (e) { data = null; }
          }
          return data || {};
        });
      }

      // 浏览器预览：仅用于开发期验证协议，登录态拿不到
      if (!global.__NETEASE_ALLOW_WEB__) return Promise.reject(new Error('native only'));
      var init = { method: method, headers: headers, credentials: 'omit' };
      if (body != null) init.body = body;
      return fetch(b + path, init).then(function (r) { return r.json(); });
    }).catch(function (e) {
      _lastError = (e && e.message) || String(e);
      throw e;
    });
  }

  function httpPost(path, body) { return httpRequest('POST', path, body); }

  // 明文表单接口：不加密、不校验 csrf。当前网易云网页版扫码登录走这套更稳，
  // 加密接口只作为兜底。
  function formBody(obj) {
    var parts = [];
    var src = obj || {};
    for (var k in src) {
      if (!Object.prototype.hasOwnProperty.call(src, k)) continue;
      if (src[k] == null) continue;
      parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(src[k]));
    }
    return parts.join('&');
  }
  function plainPost(path, data) { return httpRequest('POST', path, formBody(data)); }

  // ---------- weapi 加密 ----------
  var SECRET_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  function randSecret() {
    var s = '';
    for (var i = 0; i < 16; i++) s += SECRET_CHARS.charAt(Math.floor(Math.random() * SECRET_CHARS.length));
    return s;
  }

  function bufToB64(buf) {
    var bytes = new Uint8Array(buf);
    var str = '';
    var step = 0x8000;
    for (var i = 0; i < bytes.length; i += step) {
      str += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    }
    return btoa(str);
  }

  function aesB64(text, key) {
    var enc = new TextEncoder();
    return crypto.subtle.importKey('raw', enc.encode(key), { name: 'AES-CBC' }, false, ['encrypt'])
      .then(function (k) {
        return crypto.subtle.encrypt({ name: 'AES-CBC', iv: enc.encode(IV) }, k, enc.encode(text));
      })
      .then(bufToB64);
  }

  // RSA 无填充：把倒序密钥塞进 128 字节，再做模幂
  function rsaEncrypt(text) {
    var reversed = String(text).split('').reverse().join('');
    var hex = '';
    for (var i = 0; i < reversed.length; i++) {
      hex += ('00' + reversed.charCodeAt(i).toString(16)).slice(-2);
    }
    var m = BigInt('0x' + MODULUS);
    var e = BigInt('0x' + PUB_KEY);
    var x = BigInt('0x' + hex) % m;
    var r = BigInt(1);
    while (e > BigInt(0)) {
      if (e & BigInt(1)) r = (r * x) % m;
      x = (x * x) % m;
      e >>= BigInt(1);
    }
    var out = r.toString(16);
    while (out.length < 256) out = '0' + out;
    return out;
  }

  function weapiBody(obj) {
    var secret = randSecret();
    return aesB64(JSON.stringify(obj), PRESET_KEY).then(function (once) {
      return aesB64(once, secret);
    }).then(function (params) {
      return 'params=' + encodeURIComponent(params) + '&encSecKey=' + encodeURIComponent(rsaEncrypt(secret));
    });
  }

  function api(path, data) {
    var csrf = cookieValue('__csrf') || '';
    var payload = {};
    var src = data || {};
    for (var k in src) {
      if (Object.prototype.hasOwnProperty.call(src, k)) payload[k] = src[k];
    }
    // csrf_token 要放进加密后的 body，放 query 网易云读不到，会被当成没有校验令牌
    if (csrf) payload.csrf_token = csrf;
    return weapiBody(payload).then(function (body) {
      var sep = path.indexOf('?') >= 0 ? '&' : '?';
      return httpPost(path + sep + 'csrf_token=' + encodeURIComponent(csrf), body);
    });
  }

  // ---------- 登录 ----------
  function qrFrom(d) {
    if (d && d.code === 200 && d.unikey) {
      return { key: d.unikey, url: 'https://music.163.com/login?codekey=' + d.unikey };
    }
    return null;
  }

  function startQr() {
    // 网易云网页版现在用 type: 3（PC 扫码），明文接口优先，失败再用加密接口
    return plainPost('/api/login/qrcode/unikey', { type: 3 }).then(function (d) {
      var r = qrFrom(d);
      if (r) return r;
      return api('/weapi/login/qrcode/unikey', { type: 3 }).then(function (d2) {
        var r2 = qrFrom(d2);
        if (r2) return r2;
        throw new Error('unikey failed');
      });
    }).catch(function () {
      return api('/weapi/login/qrcode/unikey', { type: 1 }).then(function (d3) {
        var r3 = qrFrom(d3);
        if (r3) return r3;
        throw new Error('unikey failed');
      });
    });
  }

  // 个别接口会把 cookie 一并塞进响应体
  function absorbCookieField(d) {
    if (!d || typeof d !== 'object') return;
    var raw = d.cookie || d.cookies || '';
    if (typeof raw === 'string' && raw) absorbCookies(raw);
    if (Array.isArray(raw)) absorbCookies(raw);
  }

  function pollQrOnce(key) {
    function handle(d) {
      absorbCookieField(d);
      var code = d && d.code;
      _lastPollCode = (typeof code === 'number') ? code : null;
      if (code === 803) return 'ok';
      if (code === 802) return 'scanned';
      if (code === 800) return 'expired';
      return 'waiting';
    }
    return plainPost('/api/login/qrcode/client/login', { key: key, type: 3 })
      .then(handle)
      .catch(function () {
        return api('/weapi/login/qrcode/client/login', { key: key, type: 3 }).then(handle);
      })
      .catch(function () {
        return api('/weapi/login/qrcode/client/login', { key: key, type: 1 }).then(handle);
      });
  }

  function pollQr(key) {
    return pollQrOnce(key).then(function (st) {
      if (st === 'ok') {
        // 803 之后先从 WebView CookieJar 补读一次：MUSIC_U 是 HttpOnly，
        // 响应头里经常拿不到，但原生 CookieHandler 一定已经写进去了。
        return absorbFromCookieJar().then(function () {
          if (loggedIn()) return 'ok';
          // 有的账号 MUSIC_U 会晚一拍才下发
          return delay(700).then(function () {
            return absorbFromCookieJar().then(function () {
              if (loggedIn()) return 'ok';
              return pollQrOnce(key).then(function () {
                return absorbFromCookieJar().then(function () { return 'ok'; });
              }, function () {
                return absorbFromCookieJar().then(function () { return 'ok'; });
              });
            });
          });
        });
      }
      // 已扫码时也顺手读一次，个别账号在这一步就开始下发 cookie
      if (st === 'scanned') {
        return absorbFromCookieJar().then(function () { return 'scanned'; });
      }
      return st;
    });
  }

  // ---------- 账号资料 ----------
  function saveAcc(acc) {
    if (!acc) return null;
    // 昵称/头像拿不到时别把上一条可用资料冲掉
    if (!acc.nickname && _acc && _acc.nickname) acc.nickname = _acc.nickname;
    if (!acc.avatar && _acc && _acc.avatar) acc.avatar = _acc.avatar;
    if (!acc.userId && _acc && _acc.userId) acc.userId = _acc.userId;
    _acc = acc;
    Storage.set(KEY_ACC, _acc);
    return _acc;
  }

  function accFrom(d) {
    if (!d || typeof d !== 'object') return null;
    var p = d.profile || (d.account && d.account.profile) || null;
    if (!p) return null;
    return {
      nickname: p.nickname || '',
      avatar: p.avatarUrl || p.avatar || '',
      userId: p.userId || (d.account && d.account.id) || '',
      vipType: p.vipType || 0
    };
  }

  function userDetail(id) {
    if (!id) return Promise.resolve(null);
    return httpRequest('GET', '/api/v1/user/detail/' + encodeURIComponent(id)).then(function (d) {
      var p = d && d.profile;
      if (!p) return null;
      return saveAcc({
        nickname: p.nickname || '',
        avatar: p.avatarUrl || '',
        userId: p.userId || id,
        vipType: p.vipType || 0
      });
    }).catch(function () { return null; });
  }

  // 明文接口：不做 weapi 加密和 csrf 校验，作为加密接口的兜底
  function fetchProfilePlain() {
    return httpRequest('GET', '/api/nuser/account/get').then(function (d) {
      var acc = accFrom(d);
      if (acc && acc.nickname) return saveAcc(acc);
      var id = (acc && acc.userId) || (d && d.account && d.account.id);
      if (id) {
        return userDetail(id).then(function (full) { return full || (acc ? saveAcc(acc) : null); });
      }
      return acc ? saveAcc(acc) : null;
    }).catch(function () { return null; });
  }

  function fetchProfile() {
    return api('/weapi/w/nuser/account/get', {}).then(function (d) {
      var acc = accFrom(d);
      if (acc) return saveAcc(acc);
      return fetchProfilePlain();
    }).catch(function () { return fetchProfilePlain(); });
  }

  // 刚登录时资料接口偶尔要等一会儿才认这个 session，失败就隔一会儿再试
  var _syncing = null;
  var _profileStale = false;

  // 强制验证：不看本地登录标记，直接问账号接口。扫码刚完成时尤其重要——
  // 此时 MUSIC_U 可能还没被 JS 读到，但原生 CookieJar 已经有会话了。
  function verifyLogin(tries) {
    var left = typeof tries === 'number' ? tries : 3;
    function attempt(n) {
      return fetchProfilePlain().then(function (acc) {
        if (acc) { setSession(true); return acc; }
        // 明文接口偶尔不认，再用加密接口试一次
        return fetchProfile().then(function (acc2) {
          if (acc2) { setSession(true); return acc2; }
          if (n <= 1) return null;
          return delay(900).then(function () { return attempt(n - 1); });
        });
      });
    }
    return absorbFromCookieJar().then(function () {
      // 只要 CookieJar 里已经有 MUSIC_U，就先认登录；昵称头像可以稍后补
      if (_cookies.MUSIC_U) setSession(true);
      return attempt(left);
    });
  }

  function syncProfile(tries, force) {
    if (_syncing) return _syncing;
    if (!force && !loggedIn()) return Promise.resolve(null);
    var left = typeof tries === 'number' ? tries : 3;
    function attempt(n) {
      return fetchProfile().then(function (acc) {
        if (acc) { setSession(true); return acc; }
        if (n <= 1 || !loggedIn()) return null;
        return delay(1200).then(function () { return attempt(n - 1); });
      });
    }
    _syncing = attempt(left).then(function (acc) {
      _syncing = null;
      _profileStale = !acc && loggedIn();
      return acc;
    }, function () {
      _syncing = null;
      _profileStale = loggedIn();
      return null;
    });
    return _syncing;
  }

  function profileStale() { return _profileStale; }

  // 已经登录但还没昵称头像时，静默补一次资料
  function warmProfile() {
    // 本地标记丢了但 CookieJar 里还有登录态：静默补一次，避免显示成未登录
    if (!loggedIn()) {
      return absorbFromCookieJar().then(function (ok) {
        if (!ok) return null;
        return verifyLogin(1);
      });
    }
    if (_acc && _acc.nickname) return Promise.resolve(_acc);
    return verifyLogin(1).then(function (acc) {
      return acc || syncProfile(1, true);
    });
  }

  // 登录诊断：真机上如果还是显示未登录，用它确认卡在哪一步。
  function diagnose() {
    var p = nativeCookiePlugin();
    var out = {
      plugin: !!p,
      available: available(),
      canRequest: !!(p && typeof p.request === 'function'),
      canSet: !!(p && typeof p.set === 'function'),
      canWebLogin: !!(p && typeof p.openLogin === 'function'),
      hasMusicU: !!_cookies.MUSIC_U,
      cookieLength: cookieHeader().length,
      session: _session,
      loggedIn: loggedIn(),
      lastPollCode: _lastPollCode,
      lastError: _lastError
    };
    if (p && typeof p.diagnose === 'function') {
      return Promise.resolve(p.diagnose({ url: base() })).then(function (r) {
        out.jar = r;
        return out;
      }).catch(function (e) {
        out.jarError = (e && e.message) || String(e);
        return out;
      });
    }
    return Promise.resolve(out);
  }

  // 备用登录：在 APP 内打开网易云官方网页登录，登录成功后会写入同一个 CookieJar。
  // 扫码接口抽风（拿不到 MUSIC_U）时用这个几乎一定能登上。
  function webLogin() {
    var p = nativeCookiePlugin();
    if (!p || typeof p.openLogin !== 'function') {
      return Promise.reject(new Error('当前版本不支持网页登录'));
    }
    return Promise.resolve(p.openLogin({ url: base() })).then(function (res) {
      if (res && (res.cookie || res.jarCookie)) absorbCookies(res.cookie || res.jarCookie);
      return absorbFromCookieJar();
    }).then(function () {
      if (_cookies.MUSIC_U) setSession(true);
      return verifyLogin(2);
    }).then(function (acc) {
      if (_cookies.MUSIC_U) setSession(true);
      return acc || (_cookies.MUSIC_U ? { nickname: '', avatar: '', userId: '', vipType: 0 } : null);
    });
  }

  function logout() {
    _acc = null;
    _cookies = {};
    _jarSynced = false;
    _lastPollCode = null;
    _lastError = '';
    setSession(false);
    Storage.remove(KEY_ACC);
    Storage.remove(KEY_COOKIE);
    // 原生 CookieJar 里也清掉，否则自动附加的 MUSIC_U 会让“退出”形同虚设
    var p = nativeCookiePlugin();
    if (p && typeof p.clear === 'function') {
      try { Promise.resolve(p.clear({})).catch(function () {}); } catch (e) {}
    }
  }

  function pickUrl(d) {
    var item = d && d.data && d.data[0];
    if (!item || !item.url) return '';
    // freeTrialInfo 表示只有 30 秒试听片段；宁可交给完整音源，也不要播一半就停
    if (item.freeTrialInfo) return '';
    return item.url;
  }

  function songUrl(id) {
    if (!id || !loggedIn()) return Promise.resolve('');
    return api('/weapi/song/enhance/player/url/v1', {
      ids: '[' + id + ']',
      level: 'exhigh',
      encodeType: 'flac'
    }).then(function (d) {
      var u = pickUrl(d);
      if (u) return u;
      // 没有无损/高音质时退回标准音质
      return api('/weapi/song/enhance/player/url/v1', {
        ids: '[' + id + ']',
        level: 'standard',
        encodeType: 'mp3'
      }).then(pickUrl).catch(function () { return ''; });
    }).catch(function () { return ''; });
  }

  // ---------- 二维码 ----------
  function qrSvg(text) {
    try {
      if (typeof global.qrcode !== 'function') return '';
      var qr = global.qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      return qr.createSvgTag(5, 2);
    } catch (e) {
      return '';
    }
  }

  global.NeteaseAccount = {
    available: available,
    account: function () { return _acc; },
    loggedIn: loggedIn,
    cookie: function () { return cookieHeader(); },
    startQr: startQr,
    pollQr: pollQr,
    verifyLogin: verifyLogin,
    webLogin: webLogin,
    diagnose: diagnose,
    fetchProfile: fetchProfile,
    syncProfile: syncProfile,
    warmProfile: warmProfile,
    profileStale: profileStale,
    logout: logout,
    songUrl: songUrl,
    qrSvg: qrSvg
  };
})(window);
