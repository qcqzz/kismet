/* ============ 𝓚𝓲𝓼𝓶𝓮𝓽 · 运行自检 ============
 * 设置 → 通用设置 → 运行自检
 * 只读检查：不弹系统权限、不改用户数据（只写一条临时探针，读完立即删除）。
 * 覆盖：脚本加载、DOM、localStorage / IndexedDB、存档格式、消息与会话、
 *       图片 / 语音引用、设置完整性、麦克风 / 通知 / 音频能力、未捕获异常。
 */

var _scSeq = 0;
var _scResults = [];
var _scLastGroup = null;
var _scArchiveCache = null;

function _scFmtBytes(n) {
  n = Number(n) || 0;
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
  return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB';
}

function _scPreview(arr, max) {
  var list = (arr || []).slice(0, max || 4);
  var text = list.join('、');
  if ((arr || []).length > list.length) text += ' 等 ' + arr.length + ' 项';
  return text;
}

function _scWalk(value, onString) {
  if (typeof value === 'string') { onString(value); return; }
  if (Array.isArray(value)) {
    for (var i = 0; i < value.length; i++) _scWalk(value[i], onString);
    return;
  }
  if (value && typeof value === 'object') {
    for (var k in value) {
      if (Object.prototype.hasOwnProperty.call(value, k)) _scWalk(value[k], onString);
    }
  }
}

function _scStatusLabel(status) {
  if (status === 'pass') return '正常';
  if (status === 'warn') return '注意';
  if (status === 'fail') return '异常';
  return '信息';
}

// ---------- 页面 ----------
function renderSelfCheck() {
  _settingsSub = 'selfcheck';
  var body = DOMElements.settingsBody;
  if (!body) return;
  setSettingsHeader('运行自检');

  body.innerHTML =
    '<div class="sub-back" id="sub-back">‹ 返回设置</div>' +
    '<div class="sc-tools">' +
      '<button class="sc-btn primary" id="sc-rerun">重新检测</button>' +
      '<button class="sc-btn" id="sc-copy">复制报告</button>' +
    '</div>' +
    '<div class="sc-summary" id="sc-summary">正在检测…</div>' +
    '<div id="sc-list"></div>';

  var back = body.querySelector('#sub-back');
  if (back) back.addEventListener('click', function () { settingsBack(); });
  var rerun = body.querySelector('#sc-rerun');
  if (rerun) rerun.addEventListener('click', function () { _scRun(); });
  var copy = body.querySelector('#sc-copy');
  if (copy) copy.addEventListener('click', _scCopyReport);

  _scRun();
}

function _scRun() {
  var seq = ++_scSeq;
  _scResults = [];
  _scLastGroup = null;
  _scArchiveCache = null;

  var list = document.getElementById('sc-list');
  var summary = document.getElementById('sc-summary');
  if (!list || !summary) return;
  list.innerHTML = '';
  summary.className = 'sc-summary';
  summary.textContent = '正在检测…';

  var checks = _scBuildChecks();
  var chain = Promise.resolve();
  checks.forEach(function (c) {
    chain = chain.then(function () {
      if (seq !== _scSeq) return;
      var p;
      try { p = c.run(); } catch (e) { p = Promise.reject(e); }
      return Promise.resolve(p).then(function (r) {
        if (seq !== _scSeq) return;
        _scPush(c.group, c.name, (r && r.status) || 'pass', (r && r.detail) || '');
      }, function (e) {
        if (seq !== _scSeq) return;
        _scPush(c.group, c.name, 'fail', '检测项执行失败：' + ((e && e.message) || e));
      });
    });
  });
  chain.then(function () {
    if (seq === _scSeq) _scFinish();
  });
}

function _scPush(group, name, status, detail) {
  var list = document.getElementById('sc-list');
  if (!list) return;
  if (group !== _scLastGroup) {
    var title = document.createElement('div');
    title.className = 'sc-group-title';
    title.textContent = group;
    list.appendChild(title);
    _scLastGroup = group;
  }

  _scResults.push({ group: group, name: name, status: status, detail: detail });

  var row = document.createElement('div');
  row.className = 'sc-item ' + status;
  row.innerHTML =
    '<span class="sc-dot"></span>' +
    '<div class="sc-item-main">' +
      '<div class="sc-item-name">' + escapeHtml(name) + '</div>' +
      (detail ? '<div class="sc-item-detail">' + escapeHtml(detail) + '</div>' : '') +
    '</div>' +
    '<span class="sc-tag">' + _scStatusLabel(status) + '</span>';
  list.appendChild(row);
}

function _scFinish() {
  var summary = document.getElementById('sc-summary');
  if (!summary) return;
  var pass = 0, warn = 0, fail = 0, info = 0;
  _scResults.forEach(function (r) {
    if (r.status === 'fail') fail++;
    else if (r.status === 'warn') warn++;
    else if (r.status === 'info') info++;
    else pass++;
  });
  var total = _scResults.length;
  var tail = fail
    ? '发现异常，建议把报告复制给开发者排查。'
    : (warn ? '有需要留意的项目，详情见下方。' : '未发现明显问题。');
  summary.className = 'sc-summary ' + (fail ? 'sc-bad' : (warn ? 'sc-warn' : 'sc-ok'));
  summary.innerHTML =
    '<b>共 ' + total + ' 项检测</b> · 通过 ' + pass + ' · 注意 ' + warn + ' · 异常 ' + fail +
    (info ? ' · 信息 ' + info : '') +
    '<div class="sc-summary-tail">' + tail + '</div>';
}

function _scBuildReport() {
  if (!_scResults.length) return '';
  var native = !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());
  var pass = 0, warn = 0, fail = 0, info = 0;
  _scResults.forEach(function (r) {
    if (r.status === 'fail') fail++;
    else if (r.status === 'warn') warn++;
    else if (r.status === 'info') info++;
    else pass++;
  });
  var lines = [];
  lines.push('𝓚𝓲𝓼𝓶𝓮𝓽 运行自检报告');
  lines.push('时间：' + new Date().toLocaleString());
  lines.push('环境：' + (native ? 'Android App' : '浏览器') + ' · ' + navigator.userAgent);
  lines.push('结果：共 ' + _scResults.length + ' 项，通过 ' + pass + '，注意 ' + warn +
    '，异常 ' + fail + (info ? '，信息 ' + info : ''));
  lines.push('----------------------------------------');
  var last = '';
  _scResults.forEach(function (r) {
    if (r.group !== last) {
      lines.push('');
      lines.push('【' + r.group + '】');
      last = r.group;
    }
    lines.push('[' + _scStatusLabel(r.status) + '] ' + r.name + '：' + (r.detail || ''));
  });
  return lines.join('\n');
}

function _scCopyReport() {
  var text = _scBuildReport();
  if (!text) { toast('检测还没完成'); return; }
  var finished = false;
  function finish(ok) {
    if (finished) return;
    finished = true;
    toast(ok ? '自检报告已复制' : '自动复制失败，请手动复制');
  }
  function fallback() {
    if (finished) return;
    finished = true;
    toast('自动复制失败，请手动复制');
    _scShowReportModal(text);
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      navigator.clipboard.writeText(text).then(function () { finish(true); }, fallback);
      // 部分 WebView 的剪贴板 Promise 会一直挂着，超时后退回手动复制弹窗
      setTimeout(function () { if (!finished) fallback(); }, 800);
      return;
    } catch (e) {}
  }
  fallback();
}

function _scShowReportModal(text) {
  var mask = document.createElement('div');
  mask.className = 'modal-mask';
  mask.innerHTML =
    '<div class="modal-box sc-report-box">' +
      '<div class="m-title">自检报告</div>' +
      '<div class="m-desc">自动复制失败，可长按下面的文本手动复制。</div>' +
      '<textarea class="sc-report-text" rows="14" readonly></textarea>' +
      '<div class="m-actions"><button class="m-btn-ok">关闭</button></div>' +
    '</div>';
  mask.querySelector('.sc-report-text').value = text;
  mask.querySelector('.m-btn-ok').onclick = function () { mask.remove(); };
  mask.addEventListener('click', function (e) {
    if (e.target === mask) mask.remove();
  });
  document.body.appendChild(mask);
  var ta = mask.querySelector('textarea');
  try { ta.focus(); ta.select(); } catch (e) {}
}

// ---------- 检查项 ----------
function _scBuildChecks() {
  return [
    { group: '运行环境', name: '核心脚本', run: _scCheckScripts },
    { group: '运行环境', name: '页面结构', run: _scCheckDom },
    { group: '运行环境', name: '未捕获异常', run: _scCheckErrors },
    { group: '运行环境', name: '运行状态', run: _scCheckRuntime },

    { group: '存储', name: 'localStorage 读写', run: _scCheckLocalStorage },
    { group: '存储', name: 'IndexedDB 数据库', run: _scCheckIdb },
    { group: '存储', name: 'IndexedDB 写入', run: _scCheckIdbWrite },
    { group: '存储', name: '存储空间', run: _scCheckQuota },
    { group: '存储', name: '持久化存储', run: _scCheckPersist },
    { group: '存储', name: '自动备份', run: _scCheckAutoBackup },
    { group: '存储', name: '存档格式', run: _scCheckRawKeys },

    { group: '数据完整性', name: '会话数据', run: _scCheckContacts },
    { group: '数据完整性', name: '消息数据', run: _scCheckMessages },
    { group: '数据完整性', name: '聊天归档', run: _scCheckArchive },
    { group: '数据完整性', name: '图片引用', run: _scCheckImages },
    { group: '数据完整性', name: '语音资源', run: _scCheckVoice },
    { group: '数据完整性', name: '媒体大小', run: _scCheckMediaSize },
    { group: '数据完整性', name: '设置完整性', run: _scCheckSettings },
    { group: '数据完整性', name: '字卡与专属数据', run: _scCheckPools },
    { group: '数据完整性', name: '陪伴数据', run: _scCheckCompanion },

    { group: '功能能力', name: '录音能力', run: _scCheckMic },
    { group: '功能能力', name: '音频播放', run: _scCheckAudio },
    { group: '功能能力', name: '系统通知', run: _scCheckNotify },
    { group: '功能能力', name: '后台保活', run: _scCheckBackground },
    { group: '功能能力', name: '网络状态', run: _scCheckNetwork },
    { group: '功能能力', name: '保存状态', run: _scCheckSaveState }
  ];
}

function _scCheckScripts() {
  var need = [
    ['主页', 'renderHome', 'function'],
    ['会话列表', 'renderContactList', 'function'],
    ['聊天渲染', 'renderAllMessages', 'function'],
    ['发送消息', 'sendMessage', 'function'],
    ['输入栏', 'initInputBar', 'function'],
    ['设置页', 'renderSettings', 'function'],
    ['数据保存', 'saveData', 'function'],
    ['数据恢复', 'hydrateMessages', 'function'],
    ['语音权限', 'requestMicPermission', 'function'],
    ['备份导出', 'exportData', 'function'],
    ['自动备份', 'AutoBackup', 'object'],
    ['陪伴入口', 'CompanionEntry', 'object'],
    ['陪伴导航', 'CompanionNav', 'object']
  ];
  var missing = need.filter(function (x) { return typeof window[x[1]] !== x[2]; });
  if (missing.length) {
    return {
      status: 'fail',
      detail: '缺少 ' + _scPreview(missing.map(function (x) { return x[0] + '(' + x[1] + ')'; }), 6) +
        '，可能是脚本加载失败或版本不匹配'
    };
  }
  return { status: 'pass', detail: need.length + ' 个核心模块均已加载' };
}

function _scCheckDom() {
  var ids = [
    'view-home', 'view-chat', 'view-settings', 'settings-body', 'chat-stream',
    'message-input', 'contact-list', 'sheet-mask'
  ];
  var missing = ids.filter(function (id) { return !document.getElementById(id); });
  var nullDoms = [];
  try {
    Object.keys(DOMElements || {}).forEach(function (k) {
      if (!DOMElements[k]) nullDoms.push(k);
    });
  } catch (e) {}
  if (missing.length || nullDoms.length) {
    var parts = [];
    if (missing.length) parts.push('缺少元素：' + _scPreview(missing, 6));
    if (nullDoms.length) parts.push('未缓存节点：' + _scPreview(nullDoms, 6));
    return { status: 'fail', detail: parts.join('；') + '（界面可能无法正常操作）' };
  }
  return { status: 'pass', detail: ids.length + ' 个关键页面节点齐全，DOMElements 缓存正常' };
}

function _scCheckErrors() {
  var errs = Array.isArray(window.__KISMET_ERRORS__) ? window.__KISMET_ERRORS__ : [];
  if (!errs.length) {
    return { status: 'pass', detail: '本次启动以来没有捕获到脚本异常' };
  }
  var hard = errs.filter(function (e) { return e && e.kind !== 'resource'; });
  var recent = errs.slice(-3).map(function (e) {
    var kind = e && e.kind === 'promise' ? 'Promise' : (e && e.kind === 'resource' ? '资源' : '脚本');
    return kind + '：' + String((e && e.msg) || '').slice(0, 160);
  });
  var status = hard.length >= 3 ? 'fail' : 'warn';
  return {
    status: status,
    detail: '捕获 ' + errs.length + ' 条异常 · ' + recent.join('；')
  };
}

function _scCheckRuntime() {
  var uptime = Math.round((performance.now ? performance.now() : 0) / 1000);
  var detail = '已运行 ' + (uptime >= 60 ? Math.round(uptime / 60) + ' 分钟' : uptime + ' 秒');
  try {
    var nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    if (nav && nav.domContentLoadedEventEnd) {
      detail += ' · 启动到可交互约 ' + Math.round(nav.domContentLoadedEventEnd) + ' ms';
    }
  } catch (e) {}
  var mem = performance.memory;
  var nodes = document.getElementsByTagName('*').length;
  detail += ' · DOM 节点 ' + nodes;
  var status = 'pass';
  if (mem && mem.usedJSHeapSize) {
    var mb = mem.usedJSHeapSize / 1024 / 1024;
    detail += ' · JS 堆 ' + mb.toFixed(0) + ' MB';
    if (mb > 500) status = 'warn';
  }
  if (nodes > 12000) status = 'warn';
  if (status === 'warn') detail += '（占用偏高，可导出备份后重开 App）';
  return { status: status, detail: detail };
}

function _scCheckLocalStorage() {
  var probe = APP_PREFIX + '__selfcheck_probe';
  try {
    localStorage.setItem(probe, '1');
    if (localStorage.getItem(probe) !== '1') throw new Error('读回内容不一致');
    localStorage.removeItem(probe);
  } catch (e) {
    return { status: 'fail', detail: '无法写入 localStorage：' + ((e && e.message) || e) + '，聊天记录和设置会保存失败' };
  }

  var count = 0, bytes = 0;
  try {
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (!k || k.indexOf(APP_PREFIX) !== 0) continue;
      count++;
      bytes += (k.length + (localStorage.getItem(k) || '').length) * 2;
    }
  } catch (e) {
    return { status: 'fail', detail: '读取 localStorage 失败：' + ((e && e.message) || e) };
  }

  var failed = (typeof Storage !== 'undefined' && typeof Storage.failedKeys === 'function')
    ? Storage.failedKeys() : [];
  if (failed.length) {
    return {
      status: 'fail',
      detail: failed.length + ' 个存档键最近写入失败：' + _scPreview(failed, 5) +
        '（最新改动可能没保存，请先导出备份并清理空间）'
    };
  }

  var status = bytes > 4.5 * 1024 * 1024 ? 'warn' : 'pass';
  var detail = count + ' 个存档键，约 ' + _scFmtBytes(bytes);
  if (status === 'warn') detail += '（接近浏览器上限，新改动可能无法继续保存，建议导出备份并清理空间）';
  return { status: status, detail: detail };
}

function _scCheckIdb() {
  var opened = [];
  var failed = [];
  function probe(label, fn) {
    return Promise.resolve().then(fn).then(function () {
      opened.push(label);
    }, function (e) {
      failed.push(label + '：' + ((e && e.message) || e));
    });
  }
  return Promise.all([
    probe('图片库', function () { return ImageStore.open(); }),
    probe('音频库', function () { return AudioStore.open(); }),
    probe('聊天归档', function () { return MessageArchive.open(); }),
    probe('陪伴数据', function () {
      return window.CompanionStore ? CompanionStore.getItem('__selfcheck_probe__') : null;
    })
  ]).then(function () {
    if (failed.length) {
      return { status: 'fail', detail: failed.join('；') + '（图片 / 语音 / 聊天记录可能无法读取）' };
    }
    return { status: 'pass', detail: opened.join('、') + ' 均可正常打开' };
  });
}

function _scCheckIdbWrite() {
  var id = '__selfcheck_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
  var imageProbe = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
  var audioProbe = null;
  try { audioProbe = new Blob(['x'], { type: 'audio/webm' }); } catch (e) {}
  var imageOk = false, audioOk = !audioProbe;

  function cleanup() {
    var jobs = [];
    try { jobs.push(ImageStore.del(id)); } catch (e) {}
    try { jobs.push(AudioStore.del(id)); } catch (e) {}
    return Promise.all(jobs.map(function (p) { return Promise.resolve(p).catch(function () {}); }));
  }

  return ImageStore.put(id, imageProbe).then(function () {
    return ImageStore.get(id);
  }).then(function (v) {
    imageOk = v === imageProbe;
    if (!audioProbe) return null;
    return AudioStore.put(id, audioProbe);
  }).then(function () {
    if (!audioProbe) return null;
    return AudioStore.get(id);
  }).then(function (blob) {
    if (audioProbe) audioOk = !!(blob && blob.size === 1);
    return cleanup();
  }).then(function () {
    if (imageOk && audioOk) {
      return { status: 'pass', detail: '图片库和音频库的写入、读回、删除均正常' };
    }
    return { status: 'fail', detail: 'IndexedDB 写入后读回不一致，图片 / 语音可能保存失败' };
  }).catch(function (e) {
    return cleanup().then(function () {
      return { status: 'fail', detail: 'IndexedDB 写入失败：' + ((e && e.message) || e) + '（可能是空间不足或数据库损坏）' };
    });
  });
}

function _scCheckQuota() {
  if (!navigator.storage || !navigator.storage.estimate) {
    return { status: 'info', detail: '当前环境不支持读取存储配额' };
  }
  return navigator.storage.estimate().then(function (est) {
    var usage = Number(est && est.usage) || 0;
    var quota = Number(est && est.quota) || 0;
    if (!quota) return { status: 'info', detail: '已用 ' + _scFmtBytes(usage) };
    var pct = usage / quota * 100;
    var status = pct >= 90 ? 'fail' : (pct >= 75 ? 'warn' : 'pass');
    var detail = '已用 ' + _scFmtBytes(usage) + ' / ' + _scFmtBytes(quota) +
      '（' + pct.toFixed(1) + '%）';
    if (status !== 'pass') detail += '，空间紧张时系统可能清理本地数据，建议先导出备份';
    return { status: status, detail: detail };
  }).catch(function (e) {
    return { status: 'warn', detail: '读取存储配额失败：' + ((e && e.message) || e) };
  });
}

function _scCheckAutoBackup() {
  var native = !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());
  if (!native) {
    return { status: 'info', detail: '浏览器环境没有应用私有目录，自动备份不生效（请手动导出备份）' };
  }
  if (typeof AutoBackup === 'undefined' || !AutoBackup.supported()) {
    return { status: 'fail', detail: '当前版本的原生插件不支持自动备份，请更新 App' };
  }
  return AutoBackup.list().then(function (files) {
    if (!files.length) {
      return { status: 'warn', detail: '还没有自动备份，可在 设置 → 数据与存储 里点「立即备份」' };
    }
    var latest = files[0];
    var days = (Date.now() - (Number(latest.mtime) || 0)) / 86400000;
    var detail = '最近一份 ' + AutoBackup.fmtTime(latest.mtime) + ' · ' +
      _scFmtBytes(latest.size) + ' · 共 ' + files.length + ' 份';
    if (days > 3) return { status: 'warn', detail: detail + '，已超过 3 天没有更新' };
    return { status: 'pass', detail: detail };
  }).catch(function (e) {
    return { status: 'warn', detail: '读取自动备份失败：' + ((e && e.message) || e) };
  });
}

function _scCheckPersist() {
  var native = !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());
  var guarded = !!(window.AutoBackup && typeof AutoBackup.supported === 'function' && AutoBackup.supported());
  if (native) {
    // Android WebView 基本不授予 navigator.storage.persist()，这和系统“存储权限”是两件事。
    // 应用数据在应用私有目录 + 每日自动备份，因此原生端按实际保护能力判定。
    if (!navigator.storage || !navigator.storage.persisted) {
      return guarded
        ? { status: 'pass', detail: 'Android 应用私有目录 + 每日自动备份（WebView 无持久化接口，不影响）' }
        : { status: 'info', detail: 'Android 应用私有目录可用；请到 设置 → 数据与存储 开启自动备份' };
    }
    return navigator.storage.persisted().then(function (ok) {
      if (ok) return { status: 'pass', detail: '已获得持久化存储，系统不会随意清理本地数据' };
      return guarded
        ? { status: 'pass', detail: 'Android 应用私有目录 + 每日自动备份，无需系统存储权限或 WebView 持久化标记' }
        : { status: 'info', detail: 'Android 应用私有目录可用；请到 设置 → 数据与存储 开启自动备份' };
    }).catch(function () {
      return guarded
        ? { status: 'pass', detail: 'Android 应用私有目录 + 每日自动备份，无需系统存储权限或 WebView 持久化标记' }
        : { status: 'info', detail: '无法查询持久化状态；请确认 设置 → 数据与存储 的自动备份可用' };
    });
  }
  if (!navigator.storage || !navigator.storage.persisted) {
    return { status: 'info', detail: '当前环境不支持查询持久化存储状态' };
  }
  return navigator.storage.persisted().then(function (ok) {
    if (ok) return { status: 'pass', detail: '已获得持久化存储，系统不会随意清理本地数据' };
    return {
      status: 'warn',
      detail: '尚未获得持久化存储，空间不足时系统可能清理数据，建议定期导出备份'
    };
  }).catch(function () {
    return { status: 'info', detail: '无法查询持久化存储状态' };
  });
}

function _scCheckRawKeys() {
  var bad = [], count = 0;
  try {
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (!k || k.indexOf(APP_PREFIX) !== 0) continue;
      count++;
      try {
        JSON.parse(localStorage.getItem(k));
      } catch (e) {
        bad.push(k.slice(APP_PREFIX.length));
      }
    }
  } catch (e) {
    return { status: 'fail', detail: '读取存档失败：' + ((e && e.message) || e) };
  }
  if (bad.length) {
    return {
      status: 'fail',
      detail: bad.length + ' 个存档键无法解析：' + _scPreview(bad, 5) +
        '（读取时会被当成空数据，相关设置或记录可能丢失）'
    };
  }
  return { status: 'pass', detail: count + ' 个存档键 JSON 格式正常' };
}

function _scCheckContacts() {
  if (!Array.isArray(contacts)) {
    return { status: 'fail', detail: '会话列表不是数组，主页和聊天页可能无法打开' };
  }
  var seen = {};
  var dup = 0, bad = 0, missingMembers = 0, emptyGroups = 0, noThreads = 0;
  var groups = 0;
  var idSet = {};

  contacts.forEach(function (c) {
    if (c && c.id) idSet[c.id] = 1;
  });
  contacts.forEach(function (c) {
    if (!c || !c.id) { bad++; return; }
    if (seen[c.id]) dup++; else seen[c.id] = 1;
    if (isGroupContact(c)) {
      groups++;
      var members = Array.isArray(c.members) ? c.members : [];
      if (!members.length) emptyGroups++;
      members.forEach(function (mid) {
        if (!idSet[mid]) missingMembers++;
      });
    }
    if (!Array.isArray(messagesByContact[c.id])) noThreads++;
  });

  var issues = [];
  if (dup) issues.push(dup + ' 个重复 id');
  if (bad) issues.push(bad + ' 个会话缺少 id');
  if (missingMembers) issues.push(missingMembers + ' 个群成员已不存在');
  if (emptyGroups) issues.push(emptyGroups + ' 个空群聊');
  if (noThreads) issues.push(noThreads + ' 个会话没有消息数组');

  var activeBad = activeContactId && !idSet[activeContactId];
  if (activeBad) issues.push('当前聊天对象已不存在');

  var status = (dup || bad || missingMembers || activeBad) ? 'fail' : (issues.length ? 'warn' : 'pass');
  var detail = contacts.length + ' 位梦角（群聊 ' + groups + '）';
  detail += issues.length ? ' · ' + issues.join(' · ') : ' · 结构正常';
  return { status: status, detail: detail };
}

function _scCheckMessages() {
  var total = 0;
  var badId = 0, perThreadDup = 0, crossDup = 0, wrongCid = 0, badTime = 0;
  var orphanThreads = [];
  var allIds = {};
  var idSet = {};
  var now = Date.now();
  (contacts || []).forEach(function (c) { if (c && c.id) idSet[c.id] = 1; });

  function timeOk(ts) {
    if (ts === undefined || ts === null || ts === '') return false;
    var ms = (typeof _timestampMs === 'function') ? _timestampMs(ts) : Number(ts);
    return typeof ms === 'number' && isFinite(ms) && ms >= 946684800000 && ms <= now + 7 * 86400000;
  }

  Object.keys(messagesByContact || {}).forEach(function (cid) {
    var arr = messagesByContact[cid];
    if (!Array.isArray(arr)) return;
    if (!idSet[cid]) orphanThreads.push(cid);
    var local = {};
    arr.forEach(function (m) {
      total++;
      if (!m || m.id === undefined || m.id === null || m.id === '') {
        badId++;
      } else {
        var key = String(m.id);
        if (local[key]) perThreadDup++; else local[key] = 1;
        if (allIds[key] && allIds[key] !== cid) crossDup++;
        else if (!allIds[key]) allIds[key] = cid;
      }
      if (m && m.contactId && m.contactId !== cid) wrongCid++;
      if (!m || !timeOk(m.timestamp)) badTime++;
    });
  });

  var issues = [];
  if (badId) issues.push(badId + ' 条消息缺少 id');
  if (perThreadDup) issues.push(perThreadDup + ' 条消息 id 重复');
  if (crossDup) issues.push(crossDup + ' 条消息与其他会话撞 id');
  if (wrongCid) issues.push(wrongCid + ' 条消息的 contactId 不匹配');
  if (badTime) issues.push(badTime + ' 条消息时间戳异常');
  if (orphanThreads.length) issues.push(orphanThreads.length + ' 个已删除会话仍有消息');

  var status = (badId || perThreadDup) ? 'fail' : (issues.length ? 'warn' : 'pass');
  var detail = '共 ' + total + ' 条消息 · ' + Object.keys(messagesByContact || {}).length + ' 个会话';
  detail += issues.length ? ' · ' + issues.join(' · ') : ' · 结构正常';
  return { status: status, detail: detail };
}

function _scCheckArchive() {
  return MessageArchive.loadAll().then(function (arch) {
    _scArchiveCache = arch;
    var archTotal = 0, memTotal = 0, missing = 0, extra = 0, behindThreads = 0;
    Object.keys(arch).forEach(function (cid) {
      var n = Array.isArray(arch[cid]) ? arch[cid].length : 0;
      archTotal += n;
      if (!messagesByContact[cid]) extra += n;
    });
    Object.keys(messagesByContact || {}).forEach(function (cid) {
      var arr = messagesByContact[cid];
      var n = Array.isArray(arr) ? arr.length : 0;
      memTotal += n;
      var a = Array.isArray(arch[cid]) ? arch[cid].length : 0;
      if (n > a) { behindThreads++; missing += n - a; }
    });

    var issues = [];
    if (missing) issues.push(missing + ' 条新消息还没写入归档（' + behindThreads + ' 个会话，下次保存会补齐）');
    if (extra) issues.push(extra + ' 条已删除会话的归档残留（不影响使用）');

    var status = missing > 50 ? 'warn' : ((missing || extra) ? 'info' : 'pass');
    var detail = '内存 ' + memTotal + ' 条 / 归档 ' + archTotal + ' 条';
    detail += issues.length ? ' · ' + issues.join(' · ') : ' · 完整记录已同步';
    return { status: status, detail: detail };
  }).catch(function (e) {
    _scArchiveCache = null;
    return { status: 'fail', detail: '读取聊天归档失败：' + ((e && e.message) || e) + '（重开 App 后旧消息可能被截断）' };
  });
}

function _scCheckImages() {
  var refs = {};
  var inlineCount = 0, inlineBytes = 0, badKeys = 0, lostCount = 0;

  function scan(value) {
    _scWalk(value, function (s) {
      if (s.indexOf(IMG_REF_PREFIX) === 0) {
        refs[s.slice(IMG_REF_PREFIX.length)] = 1;
        return;
      }
      var lostId = (typeof _lostImageId === 'function') ? _lostImageId(s) : null;
      if (lostId) {
        refs[lostId] = 1;
        lostCount++;
        return;
      }
      if (s.indexOf(IMG_LOST_DATA_URL) === 0) { lostCount++; return; }
      if (s.length > 256 && /^data:(image|video|audio)\//i.test(s)) {
        inlineCount++;
        inlineBytes += s.length;
      }
    });
  }

  try {
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (!k || k.indexOf(APP_PREFIX) !== 0) continue;
      try { scan(JSON.parse(localStorage.getItem(k))); } catch (e) { badKeys++; }
    }
  } catch (e) {}

  if (_scArchiveCache) {
    Object.keys(_scArchiveCache).forEach(function (cid) { scan(_scArchiveCache[cid]); });
  }

  return ImageStore.keys().then(function (keys) {
    var have = {};
    (keys || []).forEach(function (id) { have[id] = 1; });
    var missing = Object.keys(refs).filter(function (id) { return !have[id]; });

    var issues = [];
    if (missing.length) {
      issues.push(missing.length + ' 张图片有引用但图片库缺失（会显示“图片已丢失”），可在数据与存储里点“检查并修复图片”从自动备份找回');
    }
    if (lostCount) {
      issues.push(lostCount + ' 处已是“图片已丢失”占位（旧版本读库失败时写坏的）');
    }
    if (inlineCount) {
      issues.push(inlineCount + ' 个媒体仍是内联数据（约 ' + _scFmtBytes(inlineBytes) + '），保存后会自动迁移');
    }
    if (badKeys) issues.push(badKeys + ' 个存档键无法解析，已跳过');

    var status = (missing.length || lostCount) ? 'warn' : (inlineBytes > 512 * 1024 ? 'warn' : (inlineCount ? 'info' : 'pass'));
    var detail = '图片引用 ' + Object.keys(refs).length + ' 张 · 图片库 ' + (keys || []).length + ' 张';
    detail += issues.length ? ' · ' + issues.join(' · ') : ' · 引用全部可解析';
    return { status: status, detail: detail };
  }, function (e) {
    return { status: 'fail', detail: '打开图片库失败：' + ((e && e.message) || e) };
  });
}

function _scCheckVoice() {
  var ids = {};
  Object.keys(voiceLibrary || {}).forEach(function (cid) {
    (voiceLibrary[cid] || []).forEach(function (v) {
      if (v && v.audioId) ids[v.audioId] = 1;
    });
  });

  var legacy = 0;
  Object.keys(messagesByContact || {}).forEach(function (cid) {
    (messagesByContact[cid] || []).forEach(function (m) {
      if (!m) return;
      if (m.voice && typeof m.voice === 'object' && m.voice.audioId) ids[m.voice.audioId] = 1;
      if (typeof m.voice === 'string') legacy++;
    });
  });

  (musicTracks || []).forEach(function (t) {
    if (t && t.hasAudio && t.id) ids[t.id] = 1;
  });

  return AudioStore.open().then(function (db) {
    return new Promise(function (resolve, reject) {
      var req = db.transaction('tracks').objectStore('tracks').getAllKeys();
      req.onsuccess = function () { resolve(req.result || []); };
      req.onerror = function () { reject(req.error); };
    });
  }).then(function (keys) {
    var have = {};
    (keys || []).forEach(function (k) { have[k] = 1; });
    var missing = Object.keys(ids).filter(function (id) { return !have[id]; });
    var orphan = (keys || []).filter(function (k) { return !ids[k]; });

    var issues = [];
    if (missing.length) {
      issues.push(missing.length + ' 条语音引用在音频库里找不到（点击会提示读取失败）');
    }
    if (legacy) issues.push(legacy + ' 条旧版语音消息没有音频文件，无法播放');
    if (orphan.length) issues.push(orphan.length + ' 个音频文件已无引用');

    var status = missing.length ? 'fail' : (legacy || orphan.length ? 'warn' : 'pass');
    var detail = '语音引用 ' + Object.keys(ids).length + ' 条 · 音频库 ' + (keys || []).length + ' 个文件';
    detail += issues.length ? ' · ' + issues.join(' · ') : ' · 引用全部可解析';
    return { status: status, detail: detail };
  }, function (e) {
    return { status: 'fail', detail: '打开音频库失败：' + ((e && e.message) || e) };
  });
}

function _scCheckMediaSize() {
  if (typeof Storage === 'undefined' || !Storage.stats) {
    return { status: 'info', detail: '当前环境无法统计媒体文件大小' };
  }
  return Storage.stats().then(function (s) {
    var img = s.images || {};
    var aud = s.audio || {};
    var parts = [];
    parts.push('图片 ' + (img.count || 0) + ' 张 / ' + _scFmtBytes(img.bytes || 0) +
      (img.max ? '（最大 ' + _scFmtBytes(img.max) + '）' : ''));
    parts.push('音频 ' + (aud.count || 0) + ' 个 / ' + _scFmtBytes(aud.bytes || 0) +
      (aud.max ? '（最大 ' + _scFmtBytes(aud.max) + '）' : ''));

    var issues = [];
    // 上传原图上限已放宽到 30MB，但入库前都会压缩到 2MB 以内；
    // 图片库里单张仍超过 5MB，通常是早期版本未压缩就存进来的，会拖慢启动、撑大备份。
    // 单段音频超过 100MB 同理，低内存机型还可能在加载时闪退。
    if ((img.max || 0) > 5 * 1024 * 1024) issues.push('有单张图片超过 5MB（未压缩的历史图片）');
    if ((aud.max || 0) > 100 * 1024 * 1024) issues.push('有单个音频超过 100MB');
    if ((img.bytes || 0) + (aud.bytes || 0) > 1024 * 1024 * 1024) {
      issues.push('图片 + 音频合计超过 1GB，备份和启动会明显变慢');
    }
    return {
      status: issues.length ? 'warn' : 'pass',
      detail: parts.join(' · ') + (issues.length ? ' · ' + issues.join(' · ') + '，建议清理或重新上传压缩后的版本' : '')
    };
  }).catch(function (e) {
    return { status: 'warn', detail: '统计媒体大小失败：' + ((e && e.message) || e) };
  });
}

function _scCheckSettings() {
  if (!settings || typeof settings !== 'object') {
    return { status: 'fail', detail: '设置对象为空，主题 / 通知 / 回复等功能可能异常' };
  }
  var missing = Object.keys(DEFAULT_SETTINGS).filter(function (k) {
    return !(k in settings);
  });
  if (missing.length) {
    return {
      status: 'warn',
      detail: '缺少 ' + missing.length + ' 个默认设置项：' + _scPreview(missing, 6) + '（会自动回落到默认值）'
    };
  }
  return { status: 'pass', detail: Object.keys(DEFAULT_SETTINGS).length + ' 个默认设置项齐全' };
}

function _scDupCount(arr) {
  var seen = {}, n = 0;
  (arr || []).forEach(function (x) {
    var k = typeof x === 'string' ? x : JSON.stringify(x);
    if (seen[k]) n++; else seen[k] = 1;
  });
  return n;
}

function _scGroupMissing(groups, pool) {
  var have = {};
  (pool || []).forEach(function (x) { have[x] = 1; });
  var n = 0;
  (groups || []).forEach(function (g) {
    (g.items || []).forEach(function (item) { if (!have[item]) n++; });
  });
  return n;
}

function _scCheckPools() {
  var dupBase = _scDupCount(replyPool);
  var groupMissing = _scGroupMissing(replyGroups, replyPool);
  var dupPool = 0, poolGroupMissing = 0;
  var poolTotal = 0;

  Object.keys(contactReplyPools || {}).forEach(function (cid) {
    var pool = contactReplyPools[cid] || [];
    poolTotal += pool.length;
    dupPool += _scDupCount(pool);
    poolGroupMissing += _scGroupMissing(poolGroups[cid] || [], pool);
  });

  var idSet = {};
  (contacts || []).forEach(function (c) { if (c && c.id) idSet[c.id] = 1; });
  var maps = [
    ['专属字卡', contactReplyPools],
    ['专属分组', poolGroups],
    ['专属屏蔽', disabledPoolReplies],
    ['专属表情包', contactStickers],
    ['专属语音', voiceLibrary],
    ['专属拍一拍', contactPokes],
    ['专属状态', contactStatusPools],
    ['头像库', contactAvatars],
    ['朋友圈背景库', contactCovers],
    ['气泡样式', contactBubbles],
    ['通话记录', callLogs]
  ];
  var orphan = 0;
  maps.forEach(function (m) {
    var obj = m[1];
    if (!obj || typeof obj !== 'object') return;
    Object.keys(obj).forEach(function (cid) {
      if (!idSet[cid]) orphan++;
    });
  });

  var issues = [];
  if (dupBase) issues.push(dupBase + ' 条基础字卡重复');
  if (dupPool) issues.push(dupPool + ' 条专属字卡重复');
  if (groupMissing) issues.push(groupMissing + ' 个基础分组条目已不在字卡库');
  if (poolGroupMissing) issues.push(poolGroupMissing + ' 个专属分组条目已不在字卡库');
  if (orphan) issues.push(orphan + ' 项已删除梦角的残留数据');

  var status = (dupBase || dupPool || groupMissing || poolGroupMissing) ? 'warn' : (orphan ? 'info' : 'pass');
  var detail = '基础字卡 ' + (replyPool || []).length + ' 条 · 专属字卡 ' + poolTotal + ' 条 · 表情包 ' + (stickerLibrary || []).length + ' 个';
  detail += issues.length ? ' · ' + issues.join(' · ') : ' · 结构正常';
  return { status: status, detail: detail };
}

function _scCheckCompanion() {
  if (!window.CompanionStore || typeof CompanionStore.keys !== 'function') {
    return { status: 'info', detail: '陪伴数据接口未加载' };
  }
  return CompanionStore.keys().then(function (keys) {
    var idSet = {};
    (contacts || []).forEach(function (c) { if (c && c.id) idSet[c.id] = 1; });
    var orphan = 0;
    (keys || []).forEach(function (k) {
      var s = String(k);
      var i = s.lastIndexOf('__');
      if (i <= 0) return;
      var cid = s.slice(i + 2);
      if (cid && cid !== 'default' && !idSet[cid]) orphan++;
    });
    if (orphan) {
      return {
        status: 'info',
        detail: (keys || []).length + ' 项陪伴数据 · ' + orphan + ' 项属于已删除梦角（不影响使用）'
      };
    }
    return { status: 'pass', detail: (keys || []).length + ' 项陪伴数据，归属正常' };
  }).catch(function (e) {
    return { status: 'warn', detail: '读取陪伴数据失败：' + ((e && e.message) || e) };
  });
}

function _scCheckMic() {
  var hasGum = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  var hasRecorder = typeof window.MediaRecorder !== 'undefined';
  if (!hasGum || !hasRecorder) {
    return {
      status: 'fail',
      detail: '缺少 ' + (!hasGum ? 'getUserMedia' : 'MediaRecorder') + '，无法录制语音消息'
    };
  }
  var mime = typeof _voiceMime === 'function' ? _voiceMime() : '';
  var base = '录音接口可用' + (mime ? '（' + mime + '）' : '（使用系统默认格式）');

  var q = Promise.resolve(null);
  if (navigator.permissions && navigator.permissions.query) {
    try {
      q = navigator.permissions.query({ name: 'microphone' }).catch(function () { return null; });
    } catch (e) {
      q = Promise.resolve(null);
    }
  }
  return q.then(function (st) {
    var state = st && st.state;
    if (state === 'granted') return { status: 'pass', detail: base + ' · 系统已允许麦克风' };
    if (state === 'denied') {
      return {
        status: 'warn',
        detail: base + ' · 系统已拒绝麦克风，可在 设置 → 聊天设置 → 麦克风权限 重新授权'
      };
    }
    return { status: 'info', detail: base + ' · 尚未授权，首次按住说话会弹出系统授权' };
  });
}

function _scCheckAudio() {
  var a = document.createElement('audio');
  var webm = !!(a.canPlayType && (a.canPlayType('audio/webm;codecs=opus') || a.canPlayType('audio/webm')));
  var mp4 = !!(a.canPlayType && a.canPlayType('audio/mp4'));
  var hasAudioContext = !!(window.AudioContext || window.webkitAudioContext);
  if (!webm && !mp4) {
    return { status: 'fail', detail: '系统不支持 webm / mp4 音频播放，语音条可能无法播放' };
  }
  var formats = [];
  if (webm) formats.push('webm');
  if (mp4) formats.push('mp4');
  var detail = '可播放 ' + formats.join(' / ') + ' · ' +
    (hasAudioContext ? 'WebAudio 可用' : 'WebAudio 不可用，音效可能静音');
  return { status: hasAudioContext ? 'pass' : 'warn', detail: detail };
}

function _scCheckNotify() {
  var native = !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());
  var plugins = (window.Capacitor && Capacitor.Plugins) || {};
  // 本项目用的是自定义 NotificationPlugin，LocalNotifications 作为后备；
  // PushNotifications 是另一套插件，不能拿它判断本项目通知是否可用。
  var plugin = plugins.NotificationPlugin || plugins.LocalNotifications || plugins.PushNotifications || null;
  var supported = typeof Notification !== 'undefined';
  var perm = supported ? Notification.permission : 'unsupported';

  if (!native) {
    var status = 'pass';
    var detail = '浏览器通知 ' + perm;
    if (settings && settings.notifyEnabled && perm === 'denied') {
      status = 'warn';
      detail += ' · 设置里开启了通知，但浏览器权限被拒绝';
    } else if (!supported) {
      status = 'warn';
      detail += ' · 当前浏览器不支持系统通知';
    }
    return { status: status, detail: detail };
  }

  if (!plugin) {
    return { status: 'fail', detail: '原生通知插件未注册，后台消息不会弹出通知' };
  }

  var label = plugins.NotificationPlugin ? '原生通知插件已注册' : '使用 LocalNotifications 插件';
  // 后台准点提醒依赖自定义插件的闹钟接口；老版本原生端没有这两个方法，
  // 表现为"后台消息要等切回前台才一起弹出来"，这里提前提示。
  var notifPlugin = plugins.NotificationPlugin;
  var hasAlarmApi = !!(notifPlugin
    && typeof notifPlugin.syncScheduled === 'function'
    && typeof notifPlugin.drainScheduled === 'function');
  if (notifPlugin && !hasAlarmApi) {
    label += ' · 后台闹钟接口缺失（请更新 APK）';
  }
  if (typeof plugin.checkPermission === 'function') {
    return plugin.checkPermission().then(function (r) {
      var granted = !!(r && r.granted);
      var parts = [label, granted ? '通知权限已授予' : '通知权限未授予'];
      if (settings && settings.notifyEnabled && !granted) {
        return { status: 'warn', detail: parts.join(' · ') + ' · 设置里开启了通知，建议到设置页重新授权' };
      }
      return { status: (granted && hasAlarmApi) || !notifPlugin ? 'pass' : 'warn', detail: parts.join(' · ') };
    }).catch(function () {
      return { status: 'pass', detail: label + ' · 无法查询通知权限' };
    });
  }
  return { status: hasAlarmApi || !notifPlugin ? 'pass' : 'warn', detail: label };
}

function _scCheckBackground() {
  var fb = window.ForegroundBridge;
  if (!fb) {
    return { status: 'info', detail: '前台服务桥接未加载（浏览器预览下正常）' };
  }
  var native = !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());
  if (!native) return { status: 'info', detail: '浏览器环境，不涉及后台保活' };

  var need = ['isSupported', 'requestBatteryOptimization', 'requestExactAlarm', 'openAppSettings'];
  var missing = need.filter(function (k) { return typeof fb[k] !== 'function'; });
  if (missing.length) {
    return { status: 'fail', detail: '保活接口缺失：' + _scPreview(missing, 4) + '（后台消息可能收不到）' };
  }
  if (typeof fb.isSupported === 'function' && !fb.isSupported()) {
    return { status: 'warn', detail: '原生前台服务不可用，切到后台后消息可能延迟' };
  }
  return { status: 'pass', detail: '原生前台服务与电池优化 / 精确闹钟接口可用' };
}

function _scCheckNetwork() {
  if (navigator.onLine === false) {
    return { status: 'warn', detail: '当前处于离线状态，天气和在线功能不可用' };
  }
  return { status: 'pass', detail: '网络已连接' };
}

function _scCheckSaveState() {
  var suspended = (typeof _savingSuspended !== 'undefined') && _savingSuspended;
  if (suspended) {
    return {
      status: 'fail',
      detail: '保存被暂停了（通常是导入备份失败后没有恢复），当前改动可能不会写入，建议重开 App'
    };
  }
  var pending = (typeof _saveTimer !== 'undefined') && !!_saveTimer;
  return {
    status: 'pass',
    detail: pending ? '有改动正在等待写入（防抖中，最多 1.2 秒）' : '没有挂起的保存任务'
  };
}
