/* ============ 𝓚𝓲𝓼𝓶𝓮𝓽 · 运行自检 ============
 * 设置 → 通用设置 → 运行自检
 * 只读检查：不弹系统权限、不改用户数据（只写一条临时探针，读完立即删除）。
 * 覆盖：脚本加载、DOM、localStorage / IndexedDB、存档格式、消息与会话、
 *       图片 / 语音引用、设置完整性、麦克风 / 通知 / 音频能力、未捕获异常；
 *       以及真实使用流程（消息收发与渲染、引用、时间戳、消息菜单、小黑屋、
 *       主动发送、反向问卷、后台排期）——流程检查都在内存沙盒里跑，结束时原样还原。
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

    { group: '功能流程', name: '消息渲染与转义', run: _scCheckMsgRender },
    { group: '功能流程', name: '发送与引用回复', run: _scCheckSendQuote },
    { group: '功能流程', name: '已读与正在输入', run: _scCheckReadTyping },
    { group: '功能流程', name: '时间戳与日期显示', run: _scCheckTimestamp },
    { group: '功能流程', name: '消息操作菜单', run: _scCheckActionSheet },
    { group: '功能流程', name: '小黑屋反省', run: _scCheckDarkroomFlow },
    { group: '功能流程', name: '反向小黑屋', run: _scCheckReverseDarkroomFlow },
    { group: '功能流程', name: '情绪玩法', run: _scCheckEmotion },
    { group: '功能流程', name: '学语', run: _scCheckInspire },
    { group: '功能流程', name: '情绪字卡', run: _scCheckMood },
    { group: '功能流程', name: '字卡导出', run: _scCheckCardExport },
    { group: '功能流程', name: '内置字卡库', run: _scCheckBuiltinLibrary },
    { group: '功能流程', name: 'Word 文档导入', run: _scCheckDocxImport },
    { group: '功能流程', name: '主动发送', run: _scCheckAutoSend },
    { group: '功能流程', name: '反向问卷', run: _scCheckReverseQuestionnaire },
    { group: '功能流程', name: '查岗', run: _scCheckCheckin },
    { group: '功能流程', name: '后台通知排期', run: _scCheckNativeSchedule },
    { group: '功能流程', name: '通知账本', run: _scCheckNotifyLedger },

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
    ['字卡导出', '_saveExportBlob', 'function'],
    ['字卡导出', '_rlExport', 'function'],
    ['字卡导出', '_rlExportGroups', 'function'],
    ['字卡导出', '_tlExport', 'function'],
    ['内置字卡库', 'builtinLibraryLoaded', 'function'],
    ['内置字卡库', 'effectiveBaseReplies', 'function'],
    ['Word 导入', '_readDocxImportLines', 'function'],
    ['自动备份', 'AutoBackup', 'object'],
    ['陪伴入口', 'CompanionEntry', 'object'],
    ['陪伴导航', 'CompanionNav', 'object'],
    ['反向小黑屋', 'reverseDarkroomConfine', 'function'],
    ['情绪玩法', 'emotionOnUserTextSend', 'function'],
    ['学语', 'openInspirePanel', 'function'],
    ['学语', 'inspireCapture', 'function'],
    ['查岗', 'triggerPartnerCheckin', 'function']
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

// ---------- 功能流程检查（内存沙盒；结束时原样还原，不写存档、不动真实界面） ----------
function _scNoop() {}

function _scSandbox(fn, opts) {
  opts = opts || {};
  var hadSuspended = (typeof _savingSuspended !== 'undefined') && !!_savingSuspended;
  var hadPendingSave = !hadSuspended && (typeof _saveTimer !== 'undefined') && !!_saveTimer;
  var restores = [];

  function stash(obj, key, val) {
    if (!obj) return;
    var had = Object.prototype.hasOwnProperty.call(obj, key);
    var old = obj[key];
    obj[key] = val;
    restores.push(function () {
      if (had) obj[key] = old;
      else { try { delete obj[key]; } catch (e) { obj[key] = undefined; } }
    });
  }

  // 快照全局数据 / DOM 引用 / 用户草稿，测试期间统一换成隔离副本
  var snap = {
    contacts: contacts,
    messagesByContact: messagesByContact,
    activeContactId: activeContactId,
    partnerActivities: partnerActivities,
    contactReplyPools: contactReplyPools,
    settings: settings,
    currentReplyTo: currentReplyTo,
    chatStream: DOMElements.chatStream,
    messageInput: DOMElements.messageInput,
    sheetMask: DOMElements.sheetMask,
    actionSheet: DOMElements.actionSheet,
    checkinRecords: (typeof checkinRecords !== 'undefined') ? checkinRecords : [],
    checkinPhrases: (typeof checkinPhrases !== 'undefined') ? checkinPhrases : [],
    inspireData: (typeof inspireData !== 'undefined') ? inspireData : { roles: {} },
    pendingInspireAsks: (typeof pendingInspireAsks !== 'undefined') ? pendingInspireAsks : [],
    moodData: (typeof moodData !== 'undefined') ? moodData : null,
    chkQueue: (typeof _chkQueue !== 'undefined') ? _chkQueue : [],
    chkCtx: (typeof _chkCtx !== 'undefined') ? _chkCtx : null,
    chkSuspendUI: (typeof _chkSuspendUI !== 'undefined') ? _chkSuspendUI : false,
    chkConfirmDelId: (typeof _chkConfirmDelId !== 'undefined') ? _chkConfirmDelId : null,
    chkConfirmClear: (typeof _chkConfirmClear !== 'undefined') ? _chkConfirmClear : false,
    chkRecordsScroll: (typeof _chkRecordsScroll !== 'undefined') ? _chkRecordsScroll : 0,
    replyTypingTokens: (typeof _replyTypingTokens !== 'undefined') ? _replyTypingTokens : {},
    replyTypingOwned: (typeof _replyTypingOwned !== 'undefined') ? _replyTypingOwned : null,
    typingSavedStatus: (typeof _typingSavedStatus !== 'undefined') ? _typingSavedStatus : null,
    typingSavedName: (typeof _typingSavedName !== 'undefined') ? _typingSavedName : null
  };
  var rpv = document.getElementById('reply-preview');
  // 存原始子节点而不是 innerHTML：showReplyPreview 会重写内容，innerHTML 还原会丢掉
  // 原按钮上挂着的 onclick 等状态；子节点原样装回才能保证引用预览条完全恢复。
  var rpvKids = rpv ? Array.prototype.slice.call(rpv.childNodes) : null;
  var rpvDisplay = rpv ? rpv.style.display : null;

  var winNames = [
    'playSound', 'toast', 'startAutoSend', 'envelopeTick', 'notifySyncNativeAlarms',
    '_onUserMessage', '_onPartnerMessage', '__kisSilentNotify',
    // 这些会改真实界面（会话列表 / 底栏红点 / 聊天页小黑屋横幅），沙盒里一律静音，结束后再刷回
    'renderContactList', 'updateNavBadge', 'darkroomSyncUi'
  ];
  var winSnap = winNames.map(function (k) {
    return { k: k, had: Object.prototype.hasOwnProperty.call(window, k), v: window[k] };
  });
  var savedRandom = Math.random;
  // 长按流程检查里会触发震动反馈；无用户手势的合成事件会在控制台刷警告，测试期间先静音
  var vibrateDesc = null, vibratePatched = false;
  try {
    vibrateDesc = Object.getOwnPropertyDescriptor(navigator, 'vibrate');
    Object.defineProperty(navigator, 'vibrate', {
      value: function () { return false; },
      configurable: true,
      writable: true
    });
    vibratePatched = true;
  } catch (e) {}

  if (!hadSuspended) suspendSaving();
  contacts = [];
  messagesByContact = {};
  activeContactId = null;
  partnerActivities = {};
  contactReplyPools = {};
  settings = Object.assign({}, snap.settings || {});
  currentReplyTo = null;
  if (typeof checkinRecords !== 'undefined') checkinRecords = [];
  if (typeof checkinPhrases !== 'undefined') {
    checkinPhrases = (typeof CHECKIN_DEFAULT_PHRASES !== 'undefined') ? CHECKIN_DEFAULT_PHRASES.slice() : [];
  }
  if (typeof inspireData !== 'undefined') inspireData = { roles: {} };
  if (typeof pendingInspireAsks !== 'undefined') pendingInspireAsks = [];
  if (typeof moodData !== 'undefined') {
    moodData = (typeof normalizeMoodData === 'function') ? normalizeMoodData(null)
      : { roles: {}, base: { custom: { mood: [], heart: [], intent: [] }, off: { mood: {}, heart: {}, intent: {} }, customOff: { mood: {}, heart: {}, intent: {} } }, recalls: [], chatCount: 0, specialLast: 0, heartHistory: [] };
  }
  if (typeof _chkQueue !== 'undefined') _chkQueue = [];
  if (typeof _chkCtx !== 'undefined') _chkCtx = null;
  if (typeof _chkSuspendUI !== 'undefined') _chkSuspendUI = false;
  if (typeof _chkConfirmDelId !== 'undefined') _chkConfirmDelId = null;
  if (typeof _chkConfirmClear !== 'undefined') _chkConfirmClear = false;
  if (typeof _chkRecordsScroll !== 'undefined') _chkRecordsScroll = 0;
  if (typeof _chkPressArmed !== 'undefined') _chkPressArmed = false;
  if (typeof _chkScanTimer !== 'undefined') { clearTimeout(_chkScanTimer); _chkScanTimer = null; }
  DOMElements.chatStream = document.createElement('div');
  DOMElements.messageInput = document.createElement('textarea');
  DOMElements.sheetMask = document.createElement('div');
  DOMElements.actionSheet = document.createElement('div');

  window.playSound = _scNoop;
  window.toast = _scNoop;
  window.startAutoSend = _scNoop;
  window.envelopeTick = _scNoop;
  window.notifySyncNativeAlarms = _scNoop;
  window._onUserMessage = _scNoop;
  window._onPartnerMessage = _scNoop;
  window.renderContactList = _scNoop;
  window.updateNavBadge = _scNoop;
  window.darkroomSyncUi = _scNoop;
  window.__kisSilentNotify = true;
  Math.random = (typeof opts.random === 'function') ? opts.random : function () { return 0.5; };

  if (typeof opts.patch === 'function') {
    try { opts.patch({ stash: stash, noop: _scNoop }); } catch (e) {}
  }

  function restore() {
    if (typeof _chkScanTimer !== 'undefined') { clearTimeout(_chkScanTimer); _chkScanTimer = null; }
    try {
      var cim = document.getElementById('checkin-modal');
      if (cim) hideModal(cim);
    } catch (e) {}
    for (var i = restores.length - 1; i >= 0; i--) {
      try { restores[i](); } catch (e) {}
    }
    winSnap.forEach(function (x) {
      if (x.had) window[x.k] = x.v;
      else { try { delete window[x.k]; } catch (e) { window[x.k] = undefined; } }
    });
    contacts = snap.contacts;
    messagesByContact = snap.messagesByContact;
    activeContactId = snap.activeContactId;
    partnerActivities = snap.partnerActivities;
    contactReplyPools = snap.contactReplyPools;
    settings = snap.settings;
    currentReplyTo = snap.currentReplyTo;
    if (typeof checkinRecords !== 'undefined') checkinRecords = snap.checkinRecords;
    if (typeof checkinPhrases !== 'undefined') checkinPhrases = snap.checkinPhrases;
    if (typeof inspireData !== 'undefined') inspireData = snap.inspireData;
    if (typeof pendingInspireAsks !== 'undefined') pendingInspireAsks = snap.pendingInspireAsks;
    if (typeof moodData !== 'undefined' && snap.moodData) moodData = snap.moodData;
    if (typeof _chkQueue !== 'undefined') _chkQueue = snap.chkQueue;
    if (typeof _chkCtx !== 'undefined') _chkCtx = snap.chkCtx;
    if (typeof _chkSuspendUI !== 'undefined') _chkSuspendUI = snap.chkSuspendUI;
    if (typeof _chkConfirmDelId !== 'undefined') _chkConfirmDelId = snap.chkConfirmDelId;
    if (typeof _chkConfirmClear !== 'undefined') _chkConfirmClear = snap.chkConfirmClear;
    if (typeof _chkRecordsScroll !== 'undefined') _chkRecordsScroll = snap.chkRecordsScroll;
    if (typeof _replyTypingTokens !== 'undefined') _replyTypingTokens = snap.replyTypingTokens;
    if (typeof _replyTypingOwned !== 'undefined') _replyTypingOwned = snap.replyTypingOwned;
    if (typeof _typingSavedStatus !== 'undefined') _typingSavedStatus = snap.typingSavedStatus;
    if (typeof _typingSavedName !== 'undefined') _typingSavedName = snap.typingSavedName;
    DOMElements.chatStream = snap.chatStream;
    DOMElements.messageInput = snap.messageInput;
    DOMElements.sheetMask = snap.sheetMask;
    DOMElements.actionSheet = snap.actionSheet;
    if (rpv) {
      rpv.innerHTML = '';
      rpvKids.forEach(function (n) { rpv.appendChild(n); });
      rpv.style.display = rpvDisplay;
    }
    Math.random = savedRandom;
    if (vibratePatched) {
      try {
        if (vibrateDesc) Object.defineProperty(navigator, 'vibrate', vibrateDesc);
        else delete navigator.vibrate;
      } catch (e) {}
    }
    // 小黑屋流程检查可能弹出过小黑屋弹层 / 梦角弹窗 / 门缝纸条，结束时一律清掉
    try { if (typeof _closeDarkroomSheet === 'function') _closeDarkroomSheet(); } catch (e) {}
    try { if (typeof darkroomClosePopup === 'function') darkroomClosePopup(); } catch (e) {}
    // 反向小黑屋流程检查可能创建过全屏遮罩，结束时一律收掉
    try { if (typeof reverseDarkroomCloseOverlay === 'function') reverseDarkroomCloseOverlay(); } catch (e) {}
    try {
      var rdOverlay = document.getElementById('reverse-darkroom-overlay');
      if (rdOverlay && rdOverlay.parentNode) rdOverlay.parentNode.removeChild(rdOverlay);
    } catch (e) {}
    try {
      var drNote = document.getElementById('darkroom-door-note');
      if (drNote && drNote.parentNode) drNote.parentNode.removeChild(drNote);
    } catch (e) {}
    // 情绪玩法流程检查可能弹出过独占 / 条件 / 拦截 / 顶号弹窗，结束时一律收掉
    try { if (typeof emotionCloseAllModals === 'function') emotionCloseAllModals(); } catch (e) {}
    // 学语流程检查可能打开过学语面板 / 确认弹窗，结束时一律收掉
    try { if (typeof inspireClosePanel === 'function') inspireClosePanel(); } catch (e) {}
    try {
      var inspOv = document.getElementById('inspire-overlay');
      if (inspOv && inspOv.parentNode) inspOv.parentNode.removeChild(inspOv);
      var inspMasks = document.querySelectorAll('.modal-mask.inspire-modal-mask');
      Array.prototype.forEach.call(inspMasks, function (el) { if (el && el.parentNode) el.parentNode.removeChild(el); });
      var exMasks = document.querySelectorAll('.rl-ex-mask');
      Array.prototype.forEach.call(exMasks, function (el) { if (el && el.parentNode) el.parentNode.removeChild(el); });
      if (typeof _inspireExpanded === 'object' && _inspireExpanded) {
        Object.keys(_inspireExpanded).forEach(function (k) { delete _inspireExpanded[k]; });
      }
      if (typeof _moodUi === 'object' && _moodUi) {
        Object.keys(_moodUi).forEach(function (k) { delete _moodUi[k]; });
      }
    } catch (e) {}
    try { if (typeof darkroomSyncUi === 'function') darkroomSyncUi(); } catch (e) {}
    try { if (typeof emotionSyncUi === 'function') emotionSyncUi(); } catch (e) {}
    try { if (typeof updateSendBtnState === 'function') updateSendBtnState(); } catch (e) {}
    if (!hadSuspended) {
      resumeSaving();
      // 自检前如果有还没落盘的改动（防抖中），恢复后重新排一次保存
      if (hadPendingSave) { try { saveData(); } catch (e) {} }
    }
  }

  var p;
  try { p = Promise.resolve(fn({ stash: stash, noop: _scNoop })); }
  catch (e) { restore(); return Promise.reject(e); }
  return p.then(function (r) { restore(); return r; }, function (e) { restore(); throw e; });
}

function _scFlowFail(e) {
  return { status: 'fail', detail: '流程校验未通过：' + ((e && e.message) || e) };
}

function _scCheckMsgRender() {
  if (typeof renderAllMessages !== 'function' || typeof buildMsgRow !== 'function') {
    return { status: 'fail', detail: '消息渲染函数未加载，聊天记录可能无法显示' };
  }
  return _scSandbox(function () {
    var now = Date.now();
    var c = { id: '__sc_c_render', name: '自检梦角', type: 'dream', unread: 0, lastTime: now };
    contacts = [c];
    activeContactId = c.id;
    var imgData = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
    var msgs = [
      { id: 990001, contactId: c.id, sender: 'partner', text: '你好 <img src=x onerror=1>', image: null, voice: null, timestamp: now - 3000, status: 'read', type: 'normal' },
      { id: 990002, contactId: c.id, sender: 'user', text: '看这张图', image: imgData, voice: null, timestamp: now - 2000, status: 'read', type: 'normal', replyTo: { text: '你好 <img src=x onerror=1>', sender: 'partner', senderName: c.name } },
      { id: 990003, contactId: c.id, sender: 'partner', text: '', image: imgData, isSticker: true, voice: null, timestamp: now - 1000, status: 'read', type: 'normal' },
      { id: 990004, contactId: c.id, sender: 'user', text: '', image: null, voice: { audioId: 'sc_voice', duration: 3, text: '语音内容' }, timestamp: now, status: 'read', type: 'normal' },
      { id: 990005, contactId: c.id, sender: 'user', text: '撤回了', image: null, voice: null, timestamp: now, status: 'read', recalled: true, type: 'normal' }
    ];
    messagesByContact[c.id] = msgs;

    renderAllMessages();
    var stream = DOMElements.chatStream;
    var rows = stream.querySelectorAll('.msg-row');
    if (rows.length !== msgs.length) throw new Error('消息行数 ' + rows.length + '，应为 ' + msgs.length);
    if (stream.querySelectorAll('.day-divider').length !== 1) throw new Error('同一天消息的日期分隔数量不正确');
    if (stream.querySelectorAll('.chat-img').length !== 2) throw new Error('图片 / 表情渲染数量不正确');
    if (stream.querySelectorAll('.sticker-bubble').length !== 1) throw new Error('表情包没有按表情样式渲染');
    if (stream.querySelectorAll('.voice-bar').length !== 1) throw new Error('语音条没有渲染');

    var textBubble = null;
    rows.forEach(function (row) {
      var b = row.querySelector('.bubble');
      if (b && b.textContent.indexOf('你好') === 0) textBubble = b;
    });
    if (!textBubble) throw new Error('找不到文字消息气泡');
    if (textBubble.querySelector('img') || textBubble.querySelector('script')) {
      throw new Error('消息文本被当成 HTML 执行了');
    }
    if (textBubble.textContent.indexOf('<img') === -1) throw new Error('消息文本没有按原文显示');

    var quoteBoxes = stream.querySelectorAll('.quote-box');
    if (quoteBoxes.length !== 1) throw new Error('引用消息缺少引用框');
    if (quoteBoxes[0].textContent.indexOf(c.name) === -1 ||
        quoteBoxes[0].textContent.indexOf('你好') === -1) {
      throw new Error('引用框内容不完整');
    }
    return { status: 'pass', detail: '文字 / 图片 / 表情 / 语音 / 引用 / 撤回共 ' + msgs.length + ' 条消息渲染正常，HTML 已转义' };
  }).then(null, _scFlowFail);
}

function _scCheckSendQuote() {
  if (typeof sendMessage !== 'function' || typeof showReplyPreview !== 'function' ||
      typeof buildUserQuote !== 'function') {
    return { status: 'fail', detail: '发送或引用相关函数未加载' };
  }
  return _scSandbox(function () {
    var now = Date.now();
    var c = { id: '__sc_c_send', name: '自检引用', type: 'dream', unread: 0, lastTime: now };
    contacts = [c];
    activeContactId = c.id;
    settings.replyEnabled = false;          // 不让自动回复排队，避免异步定时器影响自检
    settings.quoteReplyEnabled = true;
    var target = {
      id: 990101, contactId: c.id, sender: 'partner', text: '被引用的原文',
      image: null, voice: null, timestamp: now, status: 'read', type: 'normal'
    };
    messagesByContact[c.id] = [target];
    DOMElements.messageInput.value = '不应被保留';

    var q = buildUserQuote(target);
    if (!q || q.text !== '被引用的原文' || q.sender !== 'partner' || q.senderName !== c.name) {
      throw new Error('引用对象字段不正确');
    }
    if (buildUserQuote({ image: 'x' }).text !== '[图片]' ||
        buildUserQuote({ image: 'x', isSticker: true }).text !== '[表情]' ||
        buildUserQuote({ voice: { audioId: 'a' } }).text !== '[语音]' ||
        buildUserQuote({ recalled: true, text: 'x' }).text !== '（已撤回）') {
      throw new Error('图片 / 表情 / 语音 / 撤回消息的引用文字不正确');
    }

    showReplyPreview(target);
    if (currentReplyTo !== target) throw new Error('引用消息后没有记录引用对象');
    var rp = document.getElementById('reply-preview');
    if (!rp || rp.style.display !== 'flex' || rp.textContent.indexOf('引用') === -1) {
      throw new Error('引用预览条没有显示');
    }

    sendMessage('自检引用发送', 'normal', c.id);
    if (currentReplyTo !== null) throw new Error('发送后引用状态没有清空');
    if (DOMElements.messageInput.value !== '') throw new Error('发送后输入框没有清空');
    var list = messagesByContact[c.id] || [];
    var sent = list[list.length - 1];
    if (!sent || sent.sender !== 'user' || sent.text !== '自检引用发送' || sent.contactId !== c.id) {
      throw new Error('发送的消息没有追加到当前会话');
    }
    if (!sent.replyTo || sent.replyTo.text !== '被引用的原文' || sent.replyTo.senderName !== c.name) {
      throw new Error('发送的消息没有带上引用');
    }
    if (DOMElements.chatStream.textContent.indexOf('自检引用发送') === -1) {
      throw new Error('发送后聊天区没有刷新');
    }
    renderAllMessages();
    var userRows = DOMElements.chatStream.querySelectorAll('.msg-row.user');
    var lastUser = userRows[userRows.length - 1];
    if (!lastUser || !lastUser.querySelector('.quote-box') ||
        lastUser.textContent.indexOf('被引用的原文') === -1) {
      throw new Error('引用回复气泡没有显示引用内容');
    }
    return { status: 'pass', detail: '引用对象、预览条、发送清空输入框、气泡引用显示均正常' };
  }).then(null, _scFlowFail);
}

function _scCheckReadTyping() {
  if (typeof triggerDelayedReply !== 'function' || typeof showTyping !== 'function' ||
      typeof hideTyping !== 'function') {
    return { status: 'fail', detail: '已读回执或正在输入相关函数未加载' };
  }
  return _scSandbox(function (api) {
    var now = Date.now();
    var c = { id: '__sc_c_rt', name: '自检已读', type: 'dream', unread: 0, lastTime: now };
    contacts = [c];
    activeContactId = c.id;
    messagesByContact[c.id] = [];
    api.stash(window, 'replyPool', ['自检回复']);
    api.stash(window, 'disabledReplies', []);
    api.stash(window, 'disabledPoolReplies', {});
    api.stash(window, 'poolGroups', {});
    api.stash(window, 'stickerLibrary', []);
    api.stash(window, 'voiceLibrary', {});
    api.stash(window, 'contactReplyPools', {});
    api.stash(window, 'contactStatusPools', {});
    api.stash(window, 'contactStatus', {});
    api.stash(window, 'inspireData', { roles: {} });
    api.stash(window, 'replyQueue', []);
    api.stash(window, '_simulateReplyLockUntil', 0);
    api.stash(window, '_typingSavedStatus', null);
    api.stash(window, '_typingSavedName', null);
    api.stash(window, '_replyTypingTokens', {});
    api.stash(window, '_replyTypingOwned', null);
    settings.replyEnabled = true;
    settings.partnerRecallEnabled = false;
    settings.pokeEnabled = false;
    settings.emojiMixEnabled = false;
    settings.typingIndicatorEnabled = true;
    settings.readReceiptEnabled = true;
    settings.readNoReplyChance = 0.2;
    settings.replyDelayMin = 3000;
    settings.replyDelayMax = 7000;
    Math.random = function () { return 0.5; };

    var typingOn = false, showCount = 0, hideCount = 0;
    api.stash(window, 'showTyping', function () {
      if (!settings.typingIndicatorEnabled || typingOn) return;
      showCount++;
      typingOn = true;
      _typingSavedStatus = 'typing';
    });
    api.stash(window, 'hideTyping', function () {
      if (_typingSavedStatus === null) return;
      hideCount++;
      typingOn = false;
      _typingSavedStatus = null;
    });

    var fakeNow = 0, timerSeq = 0, fakeTimers = [];
    api.stash(window, 'setTimeout', function (fn, ms) {
      fakeTimers.push({ id: ++timerSeq, at: fakeNow + (Number(ms) || 0), fn: fn });
      return timerSeq;
    });
    api.stash(window, 'clearTimeout', function (id) {
      for (var i = 0; i < fakeTimers.length; i++) {
        if (fakeTimers[i].id === id) { fakeTimers.splice(i, 1); break; }
      }
    });
    function runNext() {
      if (!fakeTimers.length) return false;
      var bi = 0;
      for (var i = 1; i < fakeTimers.length; i++) {
        if (fakeTimers[i].at < fakeTimers[bi].at ||
            (fakeTimers[i].at === fakeTimers[bi].at && fakeTimers[i].id < fakeTimers[bi].id)) bi = i;
      }
      var t = fakeTimers.splice(bi, 1)[0];
      fakeNow = t.at;
      t.fn();
      return true;
    }

    // 1) 正常会回复的消息：已读显示的同一刻开始「正在输入」，消息发出后才收起
    var msg = { id: 991001, contactId: c.id, sender: 'user', text: '在吗', timestamp: now, status: 'sent', type: 'normal' };
    messagesByContact[c.id] = [msg];
    if (triggerDelayedReply(true, c.id, { userMsg: msg }) !== true) throw new Error('正常消息没有进入回复队列');
    if (typingOn) throw new Error('还没显示已读就提前出现了正在输入');
    if (!runNext()) throw new Error('已读回执定时器没有挂上');
    if (msg.status !== 'read') throw new Error('已读回执没有把消息标成已读');
    if (!typingOn || showCount !== 1) throw new Error('显示已读时没有立刻开始正在输入');
    // 回复延迟到点：输入状态保持，消息尚未发出
    if (!runNext()) throw new Error('回复延迟定时器没有挂上');
    if (!typingOn || hideCount !== 0) throw new Error('回复发出前就收起了正在输入');
    if ((messagesByContact[c.id] || []).length !== 1) throw new Error('回复还没到点就提前发出');
    // 回复真正发出：出现对方消息，同时收起正在输入
    if (!runNext()) throw new Error('回复发送定时器没有挂上');
    var got = messagesByContact[c.id] || [];
    if (got.length !== 2 || got[1].sender !== 'partner' || !got[1].text) throw new Error('回复没有正常发出');
    if (typingOn || hideCount !== 1) throw new Error('消息发出后没有收起正在输入');

    // 2) 已读不回：照常显示已读，但不出现正在输入
    fakeTimers.length = 0;
    Math.random = function () { return 0.05; };
    var msg2 = { id: 991002, contactId: c.id, sender: 'user', text: '在干嘛', timestamp: now, status: 'sent', type: 'normal' };
    messagesByContact[c.id] = [msg2];
    showCount = 0; hideCount = 0; typingOn = false;
    if (triggerDelayedReply(true, c.id, { userMsg: msg2 }) !== false) throw new Error('已读不回概率没有生效');
    if (!runNext()) throw new Error('已读不回时没有挂上已读回执');
    if (msg2.status !== 'read') throw new Error('已读不回时消息没有显示已读');
    if (typingOn || showCount !== 0) throw new Error('已读不回的消息不应出现正在输入');
    if ((messagesByContact[c.id] || []).length !== 1) throw new Error('已读不回的消息不应收到回复');

    return { status: 'pass', detail: '已读回执一出现就开始「正在输入」，发出回复后才收起；已读不回不显示' };
  }).then(null, _scFlowFail);
}

function _scCheckTimestamp() {
  if (typeof formatMsgTimestamp !== 'function' || typeof formatDayLabel !== 'function' ||
      typeof formatTimeHM !== 'function') {
    return { status: 'fail', detail: '时间格式化函数未加载' };
  }
  var orig = settings;
  try {
    var now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 5, 7).getTime();
    var yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 21, 30, 0).getTime();
    var prevYear = new Date(now.getFullYear() - 1, 2, 5, 8, 7, 0).getTime();
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    var todayPrefix = pad(now.getMonth() + 1) + '/' + pad(now.getDate());
    settings = Object.assign({}, orig || {});

    settings.timestampFormat = 'HH:mm'; settings.timestampShowDate = true;
    if (formatMsgTimestamp(today) !== todayPrefix + ' 09:05') {
      throw new Error('日期 + 24 小时制时间格式不正确：' + formatMsgTimestamp(today));
    }
    settings.timestampShowDate = false;
    if (formatMsgTimestamp(today) !== '09:05') {
      throw new Error('关闭日期后仍显示日期：' + formatMsgTimestamp(today));
    }
    settings.timestampShowDate = true; settings.timestampFormat = 'HH:mm:ss';
    if (formatMsgTimestamp(today) !== todayPrefix + ' 09:05:07') throw new Error('秒数格式不正确');
    settings.timestampFormat = 'h:mm A';
    if (formatMsgTimestamp(today) !== todayPrefix + ' 9:05 AM') throw new Error('12 小时制格式不正确');
    settings.timestampFormat = 'off';
    if (formatMsgTimestamp(today) !== '') throw new Error('关闭时间后仍显示时间');
    settings.timestampFormat = 'HH:mm';
    var prevLabel = formatMsgTimestamp(prevYear);
    if (prevLabel.indexOf(String(now.getFullYear() - 1) + '/03/05 08:07') === -1) {
      throw new Error('跨年日期格式不正确：' + prevLabel);
    }
    if (formatDayLabel(today).indexOf('今天 09:05') !== 0) {
      throw new Error('今天分隔标签不正确：' + formatDayLabel(today));
    }
    if (formatDayLabel(yest).indexOf('昨天 21:30') !== 0) {
      throw new Error('昨天分隔标签不正确：' + formatDayLabel(yest));
    }
    return { status: 'pass', detail: '日期开关、24/12 小时制、秒数、关闭显示与跨年日期均正常' };
  } catch (e) {
    return _scFlowFail(e);
  } finally {
    settings = orig;
  }
}

function _scCheckActionSheet() {
  if (typeof openActionSheet !== 'function' || typeof closeSheet !== 'function' ||
      typeof renderAllMessages !== 'function') {
    return { status: 'fail', detail: '消息操作菜单函数未加载' };
  }
  var sheetOpenCalls = 0, openViewerCalls = 0, playVoiceCalls = 0;
  return _scSandbox(function () {
    var now = Date.now();
    var c = { id: '__sc_c_sheet', name: '自检操作', type: 'dream', unread: 0, lastTime: now };
    contacts = [c];
    activeContactId = c.id;
    var imgData = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
    var textMsg = { id: 990201, contactId: c.id, sender: 'user', text: '操作菜单测试', image: null, voice: null, timestamp: now, status: 'read', type: 'normal' };
    var sticker = { id: 990202, contactId: c.id, sender: 'partner', text: '', image: imgData, isSticker: true, voice: null, timestamp: now, status: 'read', type: 'normal' };
    var voiceMsg = { id: 990203, contactId: c.id, sender: 'user', text: '', image: null, voice: { audioId: 'sc_voice', duration: 3, text: '语音内容' }, timestamp: now + 1, status: 'read', type: 'normal' };
    messagesByContact[c.id] = [textMsg, sticker, voiceMsg];
    renderAllMessages();
    var stream = DOMElements.chatStream;
    var sheet = DOMElements.actionSheet;
    var mask = DOMElements.sheetMask;

    function menuLabels() {
      return Array.prototype.map.call(sheet.querySelectorAll('.sheet-item'), function (b) {
        return b.textContent || '';
      }).join('|');
    }
    function needWords(labels, words, what) {
      words.forEach(function (w) {
        if (labels.indexOf(w) === -1) throw new Error(what + '菜单缺少「' + w + '」');
      });
    }

    // 1) 文字消息：单击气泡仍打开菜单
    var textRow = stream.querySelector('.msg-row[data-id="990201"]');
    if (!textRow) throw new Error('文字消息行不存在');
    textRow.querySelector('.bubble').click();
    if (sheet.style.display !== 'block' || mask.style.display !== 'block') {
      throw new Error('点击文字气泡没有打开操作菜单');
    }
    needWords(menuLabels(), ['引用', '收藏', '复制', '撤回', '删除'], '文字消息');
    closeSheet();

    // 2) 表情包 / 图片：长按打开菜单；松手后的补发 click 既不能打开看图，也不能把菜单重开一遍
    var stickerRow = stream.querySelector('.msg-row[data-id="990202"]');
    var imgEl = stickerRow ? stickerRow.querySelector('.chat-img') : null;
    if (!imgEl) throw new Error('表情包图片不存在');
    var PE = window.PointerEvent || window.MouseEvent;
    var evInit = { bubbles: true, cancelable: true, clientX: 24, clientY: 24, pointerId: 7, pointerType: 'touch', button: 0 };
    imgEl.dispatchEvent(new PE('pointerdown', evInit));
    return new Promise(function (resolve) {
      setTimeout(function () {
        try {
          if (sheet.style.display !== 'block') throw new Error('长按图片 / 表情没有弹出操作菜单');
          if (sheetOpenCalls !== 2) throw new Error('长按图片 / 表情时菜单打开次数异常（' + sheetOpenCalls + ' 次）');
          needWords(menuLabels(), ['引用', '收藏', '保存/分享图片', '撤回', '删除'], '图片 / 表情');
          imgEl.dispatchEvent(new PE('pointerup', evInit));
          imgEl.click();
          if (openViewerCalls !== 0) throw new Error('长按松手后的点击误打开了看图');
          if (sheetOpenCalls !== 2) throw new Error('长按松手后的点击把操作菜单又重开了一遍');
          if (sheet.style.display !== 'block') throw new Error('长按松手后操作菜单被意外关闭');
          var quoteBtn = sheet.querySelector('.sheet-item[data-act="quote"]');
          if (!quoteBtn) throw new Error('图片 / 表情菜单缺少引用按钮');
          quoteBtn.click();
          if (currentReplyTo !== sticker) throw new Error('图片 / 表情的引用操作没有生效');
          if (sheet.style.display !== 'none') throw new Error('点击菜单项后菜单没有关闭');

          // 3) 语音条：长按打开菜单，松手后的点击不能误播放；随后正常单击仍能播放
          var voiceRow = stream.querySelector('.msg-row[data-id="990203"]');
          var vbar = voiceRow ? voiceRow.querySelector('.voice-bar') : null;
          if (!vbar) throw new Error('语音条不存在');
          var evV = { bubbles: true, cancelable: true, clientX: 30, clientY: 30, pointerId: 8, pointerType: 'touch', button: 0 };
          vbar.dispatchEvent(new PE('pointerdown', evV));
          setTimeout(function () {
            try {
              if (sheet.style.display !== 'block') throw new Error('长按语音条没有弹出操作菜单');
              if (sheetOpenCalls !== 3) throw new Error('长按语音条时菜单打开次数异常（' + sheetOpenCalls + ' 次）');
              needWords(menuLabels(), ['引用', '收藏', '撤回', '删除'], '语音');
              vbar.dispatchEvent(new PE('pointerup', evV));
              vbar.click();
              if (playVoiceCalls !== 0) throw new Error('长按语音条松手后的点击误触发了播放');
              if (sheetOpenCalls !== 3) throw new Error('长按语音条松手后的点击把操作菜单又重开了一遍');
              var vQuote = sheet.querySelector('.sheet-item[data-act="quote"]');
              if (!vQuote) throw new Error('语音菜单缺少引用按钮');
              vQuote.click();
              if (currentReplyTo !== voiceMsg) throw new Error('语音的引用操作没有生效');
              vbar.click();
              if (playVoiceCalls !== 1) throw new Error('单击语音条无法播放');
              if (sheetOpenCalls !== 3) throw new Error('单击语音条误打开了操作菜单');

              // 4) 系统长按兜底：部分 WebView 会先发 pointercancel 再发 contextmenu，
              //    也要能弹出操作菜单，并把系统自带的选字 / 保存图片菜单拦住。
              var evC = { bubbles: true, cancelable: true, clientX: 24, clientY: 24, pointerId: 9, pointerType: 'touch', button: 0 };
              imgEl.dispatchEvent(new PE('pointerdown', evC));
              imgEl.dispatchEvent(new PE('pointercancel', evC));
              var ce = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 24, clientY: 24 });
              imgEl.dispatchEvent(ce);
              if (!ce.defaultPrevented) throw new Error('触屏长按没有拦住系统菜单');
              if (sheetOpenCalls !== 4 || sheet.style.display !== 'block') {
                throw new Error('系统长按触发 contextmenu 时没有打开操作菜单');
              }
              closeSheet();
              resolve({ status: 'pass', detail: '文字单击、图片 / 表情与语音长按都能正确打开菜单，松手不会误触看图 / 播放，系统长按兜底正常' });
            } catch (e2) {
              resolve(_scFlowFail(e2));
            }
          }, 650);
        } catch (e) {
          resolve(_scFlowFail(e));
        }
      }, 650);
    });
  }, {
    patch: function (api) {
      var realOpen = window.openActionSheet;
      api.stash(window, 'openActionSheet', function (msg) {
        sheetOpenCalls++;
        return realOpen(msg);
      });
      api.stash(window, 'openImageViewer', function () { openViewerCalls++; });
      api.stash(window, 'playVoiceMsg', function () { playVoiceCalls++; });
    }
  }).then(null, _scFlowFail);
}

function _scCheckDarkroomFlow() {
  var need = ['darkroomBlocks', 'darkroomConfine', 'darkroomRelease', 'darkroomSubtitleFor',
    'darkroomRemaining', 'darkroomOpenSheet', 'darkroomClosePopup'];
  if (need.some(function (k) { return typeof window[k] !== 'function'; })) {
    return { status: 'fail', detail: '小黑屋模块未加载' };
  }
  if (!document.querySelector('#more-panel .more-item[data-more="darkroom"]')) {
    return { status: 'fail', detail: '加号面板里没有小黑屋入口' };
  }
  if (document.querySelector('#chat-darkroom-banner [data-darkroom-act="knock"]')) {
    return { status: 'fail', detail: '聊天页横幅仍保留用户可点的敲敲门按钮' };
  }
  var emojiRe = /[\uD800-\uDFFF\u2600-\u27BF\uFE0F]/;
  return _scSandbox(function () {
    var now = Date.now();
    var cA = { id: '__sc_c_dark_a', name: '自检小黑屋A', type: 'dream', unread: 0, lastTime: now };
    var cB = { id: '__sc_c_dark_b', name: '自检小黑屋B', type: 'dream', unread: 0, lastTime: now };
    contacts = [cA, cB];
    messagesByContact[cA.id] = [];
    messagesByContact[cB.id] = [];
    activeContactId = cA.id;
    contactReplyPools[cA.id] = ['测试'];
    contactReplyPools[cB.id] = ['测试'];
    partnerActivities[cA.id] = { 'reverse-questionnaire': now - 5000, 'redpacket': now - 5000 };
    partnerActivities[cB.id] = { 'reverse-questionnaire': now + 3600000 };
    Math.random = function () { return 0; };

    // 0) 加号入口弹层：自定义时长 1~180 分钟；超出范围提示且不关入
    darkroomOpenSheet(cB.id);
    var sheet = document.getElementById('darkroom-sheet-mask');
    var customInput = document.getElementById('darkroom-custom-min');
    if (!sheet || !customInput || customInput.getAttribute('max') !== String(DARKROOM_MAX_MINUTES)) {
      throw new Error('小黑屋弹层缺少 1~180 分钟自定义时长输入');
    }
    customInput.value = '181';
    sheet.querySelector('[data-darkroom-act="confine"]').click();
    if (cB.darkroom) throw new Error('自定义时长超过 180 分钟仍能关入');
    if (!document.getElementById('darkroom-sheet-mask') || !document.getElementById('darkroom-custom-err').textContent) {
      throw new Error('自定义时长越界时没有留在弹层提示错误');
    }
    if (darkroomConfine(cB.id, 181) !== false || darkroomConfine(cB.id, 0) !== false || darkroomConfine(cB.id, 2.5) !== false) {
      throw new Error('非法时长没有被拒绝');
    }
    sheet.querySelector('[data-darkroom-act="cancel"]').click();
    if (document.getElementById('darkroom-sheet-mask')) throw new Error('取消后关小黑屋弹层没有关闭');

    // 1) 关入：5 分钟预设；系统消息不带表情；下一次敲门在 1~5 分钟后
    if (!darkroomConfine(cA.id, 5)) throw new Error('关小黑屋失败');
    var st = cA.darkroom;
    if (!st || st.until - st.startedAt !== 5 * 60000 || !darkroomBlocks(cA.id)) {
      throw new Error('关小黑屋时长或状态不正确');
    }
    if (!(st.nextKnockAt >= st.startedAt + 60000 && st.nextKnockAt <= st.startedAt + 5 * 60000)) {
      throw new Error('首次敲门时间不在 1~5 分钟范围内');
    }
    var sysMsgs = messagesByContact[cA.id].filter(function (m) { return m.sender === 'system'; });
    if (!sysMsgs.length || sysMsgs[sysMsgs.length - 1].text !== 'TA 被关进了小黑屋，反省 5 分钟') {
      throw new Error('关小黑屋系统消息文案不正确');
    }
    if (emojiRe.test(sysMsgs[sysMsgs.length - 1].text)) {
      throw new Error('关小黑屋系统消息带了表情');
    }
    if (darkroomConfine(cA.id, 15) !== false) throw new Error('小黑屋期间被重复关入');
    if (cA.darkroom.until - cA.darkroom.startedAt !== 5 * 60000) {
      throw new Error('重复关入改写了剩余时长');
    }
    if (!darkroomBlocks(cA.id) || darkroomBlocks(cB.id)) throw new Error('小黑屋状态判定不正确');
    if (darkroomRemaining(cA) <= 0 || darkroomRemaining(cA) > 5 * 60000) {
      throw new Error('小黑屋剩余时间异常');
    }
    if (!darkroomSubtitleFor(cA) || darkroomSubtitleFor(cA).indexOf('反省') === -1) {
      throw new Error('小黑屋副标题未生效');
    }
    deliverPartnerMsg('应被拦截', null, { contactId: cA.id });
    if ((messagesByContact[cA.id] || []).some(function (m) { return m.sender === 'partner'; })) {
      throw new Error('小黑屋期间仍能收到梦角消息');
    }
    deliverPartnerMsg('应正常送达', null, { contactId: cB.id });
    if ((messagesByContact[cB.id] || []).length !== 1) {
      throw new Error('未关小黑屋的梦角消息被误拦截');
    }
    // 关入时已结算过到期活动；这里再置一次过期时间，验证反省期间 tick 不会推进排期
    partnerActivities[cA.id] = { 'reverse-questionnaire': now - 5000, 'redpacket': now - 5000 };
    var fired = partnerActivityTick();
    if ((fired || []).some(function (x) { return String(x).indexOf(cA.name) === 0; })) {
      throw new Error('小黑屋期间仍触发了主动活动');
    }
    if ((partnerActivities[cA.id]['reverse-questionnaire'] || 0) > now) {
      throw new Error('小黑屋期间活动排期被错误推进');
    }
    if ((messagesByContact[cA.id] || []).some(function (m) { return m.type === 'reverse-questionnaire'; })) {
      throw new Error('小黑屋期间仍生成了反向问卷');
    }

    // 2) 梦角随机敲门：门缝纸条 + 求和好弹窗，文案来自配置列表
    cA.darkroom.nextKnockAt = Date.now() - 1;
    darkroomTick();
    var popup = document.getElementById('darkroom-popup-mask');
    if (!popup) throw new Error('到点敲门时没有弹出求和好弹窗');
    var pleaText = popup.querySelector('.darkroom-popup-text').textContent;
    if (DARKROOM_PLEA_LINES.indexOf(pleaText) === -1) throw new Error('求和好弹窗文案不在文案列表中');
    if (!document.getElementById('darkroom-door-note')) throw new Error('敲门时没有出现门缝纸条');
    var popupBtns = popup.querySelectorAll('.darkroom-btn');
    if (popupBtns.length !== 2 || popupBtns[0].textContent.indexOf('放出来') === -1) {
      throw new Error('求和好弹窗按钮不正确');
    }
    if (!(cA.darkroom.nextKnockAt > Date.now() + 59000 && cA.darkroom.nextKnockAt <= Date.now() + 5 * 60000)) {
      throw new Error('下一次敲门没有重新排到 1~5 分钟后');
    }
    popupBtns[1].click();
    if (document.getElementById('darkroom-popup-mask') || !darkroomBlocks(cA.id)) {
      throw new Error('选择再反省一会儿后状态不正确');
    }

    // 3) 再次敲门后心软放出：用弹窗回应，不向聊天投递普通消息
    cA.darkroom.nextKnockAt = Date.now() - 1;
    darkroomTick();
    popup = document.getElementById('darkroom-popup-mask');
    if (!popup) throw new Error('第二次敲门没有弹出求和好弹窗');
    popup.querySelector('.darkroom-btn').click();
    if (cA.darkroom || darkroomBlocks(cA.id)) throw new Error('求和好弹窗选择原谅后没有放出');
    var releasePopup = document.getElementById('darkroom-popup-mask');
    if (!releasePopup) throw new Error('放出后没有弹出回应弹窗');
    var relText = releasePopup.querySelector('.darkroom-popup-text').textContent;
    if (DARKROOM_RELEASE_LINES.indexOf(relText) === -1) throw new Error('手动放出弹窗文案不正确');
    if (messagesByContact[cA.id].some(function (m) { return m.sender === 'partner'; })) {
      throw new Error('放出后仍向聊天里投递了普通消息');
    }
    if (!(partnerActivities[cA.id]['reverse-questionnaire'] > Date.now())) {
      throw new Error('放出后过期活动没有重新排期');
    }
    sysMsgs = messagesByContact[cA.id].filter(function (m) { return m.sender === 'system'; });
    if (sysMsgs[sysMsgs.length - 1].text !== '小黑屋的门打开了，TA 探出了头') {
      throw new Error('放出小黑屋系统消息文案不正确');
    }
    if (emojiRe.test(sysMsgs[sysMsgs.length - 1].text)) {
      throw new Error('放出小黑屋系统消息带了表情');
    }
    releasePopup.querySelector('.darkroom-btn').click();
    if (document.getElementById('darkroom-popup-mask')) throw new Error('放出回应弹窗无法关闭');

    // 4) 自定义 180 分钟 + 到点自动放出：弹窗回应，同样不发普通消息
    if (!darkroomConfine(cA.id, 180)) throw new Error('自定义 180 分钟关入失败');
    if (cA.darkroom.until - cA.darkroom.startedAt !== 180 * 60000) {
      throw new Error('自定义 180 分钟时长不正确');
    }
    cA.darkroom.until = Date.now() - 1;
    darkroomTick();
    if (cA.darkroom || darkroomBlocks(cA.id)) throw new Error('到点没有自动放出');
    var autoPopup = document.getElementById('darkroom-popup-mask');
    if (!autoPopup) throw new Error('自动放出后没有弹出回应弹窗');
    var autoText = autoPopup.querySelector('.darkroom-popup-text').textContent;
    if (DARKROOM_RELEASE_LINES.indexOf(autoText) === -1) throw new Error('自动放出弹窗文案不正确');
    if (messagesByContact[cA.id].some(function (m) { return m.sender === 'partner'; })) {
      throw new Error('自动放出后仍向聊天里投递了普通消息');
    }
    autoPopup.querySelector('.darkroom-btn').click();
    if (document.getElementById('darkroom-popup-mask')) throw new Error('自动放出弹窗无法关闭');
    return { status: 'pass', detail: '加号入口、1~180 分钟自定义、无表情系统提示、随机敲门求和好弹窗、放出弹窗不发消息均正常' };
  }).then(null, _scFlowFail);
}

function _scCheckReverseDarkroomFlow() {
  var need = ['reverseDarkroomBlocks', 'reverseDarkroomConfine', 'reverseDarkroomRelease',
    'reverseDarkroomIsActive', 'reverseDarkroomKnock', 'reverseDarkroomCoax',
    'reverseDarkroomTick', 'reverseDarkroomSyncUi', 'reverseDarkroomCloseOverlay',
    'receivePartnerReverseDarkroom', 'initReverseDarkroom'];
  if (need.some(function (k) { return typeof window[k] !== 'function'; })) {
    return { status: 'fail', detail: '反向小黑屋模块未加载' };
  }
  var actDef = null;
  try {
    (_partnerActivities || []).forEach(function (a) {
      if (a && a.key === 'reverse-darkroom') actDef = a;
    });
  } catch (e) {}
  if (!actDef || typeof actDef.run !== 'function' || typeof actDef.enabled !== 'function'
      || typeof actDef.nextAt !== 'function' || typeof actDef.firstAt !== 'function') {
    return { status: 'fail', detail: '反向小黑屋伙伴活动未注册' };
  }
  var spec = (typeof _naActivitySpec === 'function') ? _naActivitySpec('reverse-darkroom') : null;
  if (!spec || spec.kind !== 'reverse-darkroom' || !spec.text) {
    return { status: 'fail', detail: '反向小黑屋缺少后台通知规格' };
  }
  if (DEFAULT_SETTINGS.reverseDarkroomEnabled !== true) {
    return { status: 'fail', detail: '默认设置里缺少 reverseDarkroomEnabled' };
  }
  var emojiRe = /[\uD800-\uDFFF\u2600-\u27BF\uFE0F]/;
  return _scSandbox(function () {
    var now = Date.now();
    var cA = { id: '__sc_c_rd_a', name: '自检反向A', type: 'dream', unread: 0, lastTime: now };
    var cB = { id: '__sc_c_rd_b', name: '自检反向B', type: 'dream', unread: 0, lastTime: now };
    var g = { id: '__sc_c_rd_g', name: '自检反向群', type: 'group', members: [cA.id], unread: 0, lastTime: now };
    contacts = [cA, cB, g];
    messagesByContact[cA.id] = [];
    messagesByContact[cB.id] = [];
    messagesByContact[g.id] = [];
    contactReplyPools[cA.id] = ['测试'];
    contactReplyPools[cB.id] = ['测试'];
    activeContactId = cA.id;
    partnerActivities[cA.id] = { 'reverse-questionnaire': now - 5000 };
    partnerActivities[cB.id] = { 'reverse-questionnaire': now + 3600000 };
    Math.random = function () { return 0.5; };

    var chatView = document.getElementById('view-chat');
    var hadChatActive = !!(chatView && chatView.classList.contains('active'));
    if (chatView) chatView.classList.add('active');
    try {
      // 1) 活动开关 / 群聊排除
      if (actDef.enabled(cA) !== true) throw new Error('反向小黑屋活动默认未启用');
      settings.reverseDarkroomEnabled = false;
      if (actDef.enabled(cA) !== false) throw new Error('关闭开关后反向小黑屋活动仍启用');
      actDef.run(cA);
      if (cA.reverseDarkroom) throw new Error('关闭开关后仍能把用户关进反向小黑屋');
      settings.reverseDarkroomEnabled = true;
      actDef.run(g);
      if (g.reverseDarkroom) throw new Error('群聊被关进了反向小黑屋');
      if (receivePartnerReverseDarkroom(g.id, Date.now()) !== null) {
        throw new Error('后台补投递把群聊关进了反向小黑屋');
      }

      // 2) 与普通小黑屋互斥：普通 -> 反向被拒；反向 -> 普通被拒
      if (!darkroomConfine(cA.id, 5)) throw new Error('普通小黑屋关入失败');
      if (reverseDarkroomConfine(cA.id, 10) !== false || cA.reverseDarkroom) {
        throw new Error('普通小黑屋期间仍能把同一位梦角反向关入');
      }
      if (!darkroomRelease(cA.id, { auto: false })) throw new Error('普通小黑屋放出失败');
      if (typeof darkroomClosePopup === 'function') darkroomClosePopup();

      // 3) 梦角随机关入：默认 5~15 分钟（随机值 0.5 → 10 分钟），系统提示不带表情
      if (!reverseDarkroomConfine(cA.id)) throw new Error('反向小黑屋关入失败');
      var st = cA.reverseDarkroom;
      if (!st || st.minutes !== 10 || st.until - st.startedAt !== 10 * 60000 || st.softness !== 0) {
        throw new Error('反向小黑屋关入时长或初始心软值不正确');
      }
      if (!reverseDarkroomIsActive(cA) || !reverseDarkroomBlocks(cA.id) || !darkroomBlocks(cA.id)) {
        throw new Error('反向小黑屋状态判定不正确');
      }
      if (darkroomBlocks(cB.id) || reverseDarkroomBlocks(cB.id)) {
        throw new Error('反向小黑屋影响了另一位梦角');
      }
      if (darkroomConfine(cA.id, 5) !== false || cA.darkroom) {
        throw new Error('反向小黑屋期间仍能把同一位梦角关进普通小黑屋');
      }
      if (typeof darkroomOpenSheet === 'function') {
        darkroomOpenSheet(cA.id);
        if (document.getElementById('darkroom-sheet-mask')) {
          throw new Error('反向小黑屋期间仍能打开普通小黑屋弹层');
        }
      }
      var sysMsgs = messagesByContact[cA.id].filter(function (m) { return m.sender === 'system'; });
      var lastSys = sysMsgs[sysMsgs.length - 1];
      if (!lastSys || lastSys.text !== 'TA 把你关进了小黑屋，最多关 10 分钟') {
        throw new Error('反向小黑屋关入系统提示不正确');
      }
      if (emojiRe.test(lastSys.text)) throw new Error('反向小黑屋关入系统提示带了表情');
      if (messagesByContact[cA.id].some(function (m) { return m.sender === 'partner' || m.sender === 'user'; })) {
        throw new Error('关入反向小黑屋时向聊天投递了普通消息');
      }

      // 4) 全屏遮罩：只在被关梦角的聊天页出现，切到其他梦角时收起
      var overlay = document.getElementById('reverse-darkroom-overlay');
      if (!overlay) throw new Error('关入后聊天页没有出现反向小黑屋全屏遮罩');
      if (overlay.getAttribute('data-rd-cid') !== cA.id) throw new Error('反向小黑屋遮罩绑定的梦角不正确');
      var logTexts = Array.prototype.map.call(overlay.querySelectorAll('#rd-log .rd-bubble'), function (n) {
        return n.textContent;
      });
      if (logTexts.length !== 1 || REVERSE_DARKROOM_CONFINE_LINES.indexOf(logTexts[0]) === -1) {
        throw new Error('反向小黑屋遮罩里的关入文案不正确');
      }
      if (!/^\d\d:\d\d$/.test(overlay.querySelector('#rd-clock').textContent)) {
        throw new Error('反向小黑屋遮罩倒计时格式异常');
      }
      if (overlay.querySelector('#rd-soft-num').textContent !== '0 / ' + REVERSE_DARKROOM_SOFTNESS_MAX) {
        throw new Error('反向小黑屋遮罩初始心软值显示不正确');
      }
      activeContactId = cB.id;
      reverseDarkroomSyncUi();
      if (document.getElementById('reverse-darkroom-overlay')) {
        throw new Error('切到其他梦角时反向小黑屋遮罩没有收起');
      }
      activeContactId = cA.id;
      reverseDarkroomSyncUi();
      overlay = document.getElementById('reverse-darkroom-overlay');
      if (!overlay) throw new Error('回到被关梦角聊天时反向小黑屋遮罩没有重新出现');

      // 5) 其他梦角不受影响；被关梦角的普通消息发出 / 收到都被拦截
      deliverPartnerMsg('应被反向小黑屋拦截', null, { contactId: cA.id });
      deliverPartnerMsg('其他梦角正常送达', null, { contactId: cB.id });
      if (messagesByContact[cA.id].some(function (m) { return m.sender === 'partner'; })) {
        throw new Error('反向小黑屋期间仍收到梦角的普通聊天消息');
      }
      if (!messagesByContact[cB.id].some(function (m) { return m.sender === 'partner' && m.text === '其他梦角正常送达'; })) {
        throw new Error('反向小黑屋误拦了其他梦角的消息');
      }
      DOMElements.messageInput.value = '偷偷发出去';
      sendMessage('偷偷发出去', 'normal');
      if (messagesByContact[cA.id].some(function (m) { return m.sender === 'user'; })) {
        throw new Error('反向小黑屋期间仍能发送普通聊天消息');
      }
      DOMElements.messageInput.value = '';

      // 6) 敲门累积心软值（8~14，随机值 0.5 → +11），不产生普通聊天消息
      overlay.querySelector('#rd-knock-btn').click();
      st = cA.reverseDarkroom;
      if (!st || st.knocks !== 1 || st.softness !== 11) {
        throw new Error('敲门累积心软值不正确（应为 11）');
      }
      var logEntries = st.log || [];
      var lastLog = logEntries[logEntries.length - 1];
      if (!lastLog || lastLog.who !== 'partner' || REVERSE_DARKROOM_KNOCK_REPLIES.cold.indexOf(lastLog.text) === -1) {
        throw new Error('敲门回应文案或阶段不正确');
      }
      if (overlay.querySelector('#rd-soft-num').textContent !== '11 / 100') {
        throw new Error('敲门后遮罩心软值没有刷新');
      }
      if (overlay.querySelector('#rd-soft-fill').style.width !== '11%') {
        throw new Error('敲门后心软值进度条没有刷新');
      }
      if (overlay.querySelectorAll('#rd-log .rd-bubble').length !== 3) {
        throw new Error('敲门记录没有显示在遮罩对话里');
      }
      if (messagesByContact[cA.id].some(function (m) { return m.sender === 'partner' || m.sender === 'user'; })) {
        throw new Error('敲门时向聊天投递了普通消息');
      }

      // 7) 专属面板哄 TA：空白内容被拒绝并提示；有效内容写入对话并回复
      var input = overlay.querySelector('#rd-coax-input');
      var sendBtn = overlay.querySelector('#rd-coax-send');
      var errEl = overlay.querySelector('#rd-coax-err');
      input.value = '   ';
      sendBtn.click();
      if (!errEl.textContent) throw new Error('空白的哄人内容没有提示错误');
      if (cA.reverseDarkroom.softness !== 11) throw new Error('空白的哄人内容也加了心软值');
      input.value = '别生气啦，我错了';
      sendBtn.click();
      st = cA.reverseDarkroom;
      if (!st || st.coaxCount !== 1 || st.softness !== 29) {
        throw new Error('哄人累积心软值不正确（应为 29）');
      }
      if (errEl.textContent) throw new Error('哄人成功后错误提示没有清空');
      if (input.value !== '') throw new Error('哄人成功后输入框没有清空');
      logEntries = st.log || [];
      var lastTwo = logEntries.slice(-2);
      if (lastTwo.length !== 2 || lastTwo[0].who !== 'user' || lastTwo[0].text !== '别生气啦，我错了') {
        throw new Error('哄人的话没有写入遮罩对话');
      }
      if (lastTwo[1].who !== 'partner' || REVERSE_DARKROOM_COAX_REPLIES.cold.indexOf(lastTwo[1].text) === -1) {
        throw new Error('哄人回复文案或阶段不正确');
      }
      if (overlay.querySelector('#rd-soft-num').textContent !== '29 / 100') {
        throw new Error('哄人后遮罩心软值没有刷新');
      }
      if (overlay.querySelectorAll('#rd-log .rd-bubble').length !== 5) {
        throw new Error('哄人对话没有显示在遮罩里');
      }
      if (messagesByContact[cA.id].some(function (m) { return m.sender === 'partner' || m.sender === 'user'; })) {
        throw new Error('哄人时向聊天投递了普通消息');
      }

      // 8) 心软值满 100 提前放出：弹窗回应，系统提示无表情，不发普通消息，过期活动重排
      for (var ki = 0; ki < 6; ki++) overlay.querySelector('#rd-knock-btn').click();
      if (!cA.reverseDarkroom || cA.reverseDarkroom.softness !== 95) {
        throw new Error('连续敲门累积心软值不正确（应为 95）');
      }
      overlay.querySelector('#rd-knock-btn').click();
      if (cA.reverseDarkroom || reverseDarkroomBlocks(cA.id) || darkroomBlocks(cA.id)) {
        throw new Error('心软值满 100 没有提前放出');
      }
      if (document.getElementById('reverse-darkroom-overlay')) {
        throw new Error('提前放出后反向小黑屋遮罩没有消失');
      }
      var popup = document.getElementById('darkroom-popup-mask');
      if (!popup) throw new Error('提前放出后没有弹出回应弹窗');
      if (popup.querySelector('.darkroom-sheet-title').textContent !== '你哄好了 TA') {
        throw new Error('提前放出弹窗标题不正确');
      }
      var relText = popup.querySelector('.darkroom-popup-text').textContent;
      if (REVERSE_DARKROOM_EARLY_RELEASE_LINES.indexOf(relText) === -1) {
        throw new Error('提前放出弹窗文案不正确');
      }
      if (emojiRe.test(relText)) throw new Error('提前放出弹窗文案带了表情');
      sysMsgs = messagesByContact[cA.id].filter(function (m) { return m.sender === 'system'; });
      lastSys = sysMsgs[sysMsgs.length - 1];
      if (!lastSys || lastSys.text !== '你哄好了 TA，小黑屋的门打开了') {
        throw new Error('提前放出系统提示不正确');
      }
      if (emojiRe.test(lastSys.text)) throw new Error('提前放出系统提示带了表情');
      if (messagesByContact[cA.id].some(function (m) { return m.sender === 'partner' || m.sender === 'user'; })) {
        throw new Error('提前放出时向聊天投递了普通消息');
      }
      if (!(partnerActivities[cA.id]['reverse-questionnaire'] > Date.now())) {
        throw new Error('反向小黑屋放出后过期活动没有重新排期');
      }
      popup.querySelector('.darkroom-btn').click();
      if (document.getElementById('darkroom-popup-mask')) throw new Error('提前放出弹窗无法关闭');

      // 9) 到点自动放出：走普通小黑屋同一个 tick，弹窗回应，同样不发普通消息
      if (!reverseDarkroomConfine(cA.id, { minutes: 5, skipNotify: true, skipSound: true })) {
        throw new Error('反向小黑屋二次关入失败');
      }
      overlay = document.getElementById('reverse-darkroom-overlay');
      if (!overlay) throw new Error('二次关入后没有出现反向小黑屋遮罩');
      cA.reverseDarkroom.until = Date.now() - 1;
      darkroomTick();
      if (cA.reverseDarkroom || reverseDarkroomBlocks(cA.id)) {
        throw new Error('反向小黑屋到点没有自动放出');
      }
      if (document.getElementById('reverse-darkroom-overlay')) {
        throw new Error('到点自动放出后反向小黑屋遮罩没有消失');
      }
      popup = document.getElementById('darkroom-popup-mask');
      if (!popup) throw new Error('到点自动放出后没有弹出回应弹窗');
      if (popup.querySelector('.darkroom-sheet-title').textContent !== '时间到，TA 把你放出来了') {
        throw new Error('自动放出弹窗标题不正确');
      }
      var autoText = popup.querySelector('.darkroom-popup-text').textContent;
      if (REVERSE_DARKROOM_AUTO_RELEASE_LINES.indexOf(autoText) === -1) {
        throw new Error('自动放出弹窗文案不正确');
      }
      if (emojiRe.test(autoText)) throw new Error('自动放出弹窗文案带了表情');
      sysMsgs = messagesByContact[cA.id].filter(function (m) { return m.sender === 'system'; });
      lastSys = sysMsgs[sysMsgs.length - 1];
      if (!lastSys || lastSys.text !== '小黑屋到点了，TA 把你放了出来') {
        throw new Error('自动放出系统提示不正确');
      }
      if (emojiRe.test(lastSys.text)) throw new Error('自动放出系统提示带了表情');
      if (messagesByContact[cA.id].some(function (m) { return m.sender === 'partner' || m.sender === 'user'; })) {
        throw new Error('自动放出时向聊天投递了普通消息');
      }
      popup.querySelector('.darkroom-btn').click();
      if (document.getElementById('darkroom-popup-mask')) throw new Error('自动放出弹窗无法关闭');

      // 10) 后台原生通知补投递：按通知时间建立状态；已过期的不补；其他梦角不弹当前遮罩
      var nres = receivePartnerReverseDarkroom(cB.id, Date.now() - 1000);
      if (!nres || !cB.reverseDarkroom || !reverseDarkroomBlocks(cB.id)) {
        throw new Error('后台补投递没有建立反向小黑屋状态');
      }
      if (cB.reverseDarkroom.minutes !== 10) throw new Error('后台补投递关入时长不正确');
      if (document.getElementById('reverse-darkroom-overlay')) {
        throw new Error('后台补投递其他梦角时误弹了当前聊天遮罩');
      }
      sysMsgs = messagesByContact[cB.id].filter(function (m) { return m.sender === 'system'; });
      lastSys = sysMsgs[sysMsgs.length - 1];
      if (!lastSys || lastSys.text !== 'TA 把你关进了小黑屋，最多关 10 分钟') {
        throw new Error('后台补投递关入系统提示不正确');
      }
      if (receivePartnerReverseDarkroom(cA.id, Date.now() - 60 * 60000) !== null) {
        throw new Error('已过期的后台补投递仍关入了反向小黑屋');
      }
      reverseDarkroomRelease(cB.id, { auto: true });
      if (typeof darkroomClosePopup === 'function') darkroomClosePopup();
      if (cB.reverseDarkroom || reverseDarkroomBlocks(cB.id)) throw new Error('清理反向小黑屋状态失败');

      // 11) 伙伴活动 run：到期后能把用户关进去
      actDef.run(cA);
      if (!cA.reverseDarkroom || !reverseDarkroomBlocks(cA.id)) {
        throw new Error('梦角主动活动没有把用户关进反向小黑屋');
      }
      reverseDarkroomRelease(cA.id, { auto: true });
      if (typeof darkroomClosePopup === 'function') darkroomClosePopup();

      return {
        status: 'pass',
        detail: '随机关入与 5~15 分钟时长、全屏遮罩、敲门/哄人加心软值、满 100 提前放出、到点自动放出、与普通小黑屋互斥、其他梦角不受影响均正常'
      };
    } finally {
      if (chatView && !hadChatActive) chatView.classList.remove('active');
      try { reverseDarkroomCloseOverlay(); } catch (e) {}
      try { if (typeof darkroomClosePopup === 'function') darkroomClosePopup(); } catch (e) {}
      try { if (typeof _closeDarkroomSheet === 'function') _closeDarkroomSheet(); } catch (e) {}
    }
  }).then(null, _scFlowFail);
}

function _scCheckCardExport() {
  if (typeof _rlExport !== 'function' || typeof _tlExport !== 'function' ||
      typeof _saveExportBlob !== 'function' || typeof _exportPlugin !== 'function' ||
      typeof _rlExportGroups !== 'function' || typeof _rlBuildGroupExport !== 'function' ||
      typeof _rlShowGroupExportPicker !== 'function' || typeof _rlOpenExportChoice !== 'function') {
    return { status: 'fail', detail: '字卡导出函数未加载' };
  }
  return _scSandbox(function (api) {
    var toasts = [];
    api.stash(window, 'toast', function (t) { toasts.push(String(t)); });
    var files = [], byToken = {}, seq = 0;
    function mkPlugin() {
      return {
        openSave: function (o) {
          var f = { name: o.fileName, mime: o.mimeType, b64: '' };
          files.push(f);
          var token = 'tok' + (++seq);
          byToken[token] = f;
          return Promise.resolve({ token: token });
        },
        writeChunk: function (o) {
          var f = byToken[o.token];
          if (!f) return Promise.reject(new Error('bad token'));
          f.b64 += o.data || '';
          return Promise.resolve({ ok: true });
        },
        finishSave: function (o) {
          if (!byToken[o.token]) return Promise.reject(new Error('bad token'));
          return Promise.resolve({ ok: true });
        },
        abortSave: function () {},
        saveBase64: function () { return Promise.reject(new Error('unexpected fallback')); }
      };
    }
    var plugin = mkPlugin();
    api.stash(window, '_exportPlugin', function () { return plugin; });
    var browserFallback = 0;
    api.stash(window, '_downloadBlob', function () { browserFallback++; });
    function decodeUtf8(b64) {
      var bin = atob(b64 || '');
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder('utf-8').decode(bytes);
    }
    function wait(ms) {
      return new Promise(function (resolve) { setTimeout(resolve, ms); });
    }
    function resetOut() { files.length = 0; toasts.length = 0; }
    var ctx = { kind: 'base', contactId: null, pool: ['自检字卡一'], groups: [], disabled: [] };
    var ctxG = {
      kind: 'base', contactId: null,
      pool: ['自检字卡一', '自检字卡二', '自检字卡三'],
      disabled: [],
      groups: [
        { id: '__sc_g_a', name: '自检分组A', color: '#3b82f6', items: ['自检字卡一', '自检字卡二'] },
        { id: '__sc_g_b', name: '自检分组B', color: '#22c55e', items: ['自检字卡三', '已删除的卡'] }
      ]
    };
    _rlExport(ctx);
    _tlExport('status', '', '');
    return wait(160).then(function () {
      if (browserFallback) throw new Error('字卡导出仍在走浏览器下载，Android 上不会真正落盘');
      if (files.length !== 2) throw new Error('字卡导出没有交给原生保存（' + files.length + '/2）');
      var f1 = null, f2 = null;
      files.forEach(function (f) {
        if (/^字卡库-\d{8}\.json$/.test(f.name)) f1 = f;
        if (/^状态字卡库-基础-\d{8}\.json$/.test(f.name)) f2 = f;
      });
      if (!f1 || !f2) throw new Error('字卡导出文件名不正确');
      var j1 = JSON.parse(decodeUtf8(f1.b64));
      if (j1.type !== 'reply-library' || !Array.isArray(j1.replies) || j1.replies[0] !== '自检字卡一') {
        throw new Error('字卡库导出内容不完整');
      }
      var j2 = JSON.parse(decodeUtf8(f2.b64));
      if (j2.type !== 'status-library' || !Array.isArray(j2.items)) {
        throw new Error('状态字卡库导出内容不完整');
      }
      if (toasts.filter(function (t) { return t.indexOf('已保存到') === 0; }).length !== 2) {
        throw new Error('原生保存完成后没有正确提示');
      }

      // 按分组导出：只带选中分组里的字卡，过滤已删除引用，文件名带分组名
      var builtAll = _rlBuildGroupExport(ctxG, ctxG.groups);
      if (builtAll.count !== 3 || builtAll.groupCount !== 2 ||
          builtAll.data.replies.length !== 3 ||
          builtAll.data.groups[1].items.length !== 1 ||
          builtAll.data.groups[1].items[0] !== '自检字卡三') {
        throw new Error('按分组导出内容不正确');
      }
      resetOut();
      var builtOne = _rlExportGroups(ctxG, [ctxG.groups[1]]);
      if (!builtOne || builtOne.count !== 1 || builtOne.groupCount !== 1) {
        throw new Error('按分组导出没有生成选中分组内容');
      }
      return wait(160);
    }).then(function () {
      if (browserFallback) throw new Error('按分组导出仍在走浏览器下载，Android 上不会真正落盘');
      var fg = files.filter(function (f) { return /^字卡库-自检分组B-\d{8}\.json$/.test(f.name); })[0];
      if (!fg) throw new Error('按分组导出文件名不正确');
      var jg = JSON.parse(decodeUtf8(fg.b64));
      if (jg.type !== 'reply-library' ||
          !Array.isArray(jg.replies) || jg.replies.length !== 1 || jg.replies[0] !== '自检字卡三' ||
          !Array.isArray(jg.groups) || jg.groups.length !== 1 || jg.groups[0].id !== '__sc_g_b' ||
          jg.groups[0].items.length !== 1 || jg.groups[0].items[0] !== '自检字卡三') {
        throw new Error('按分组导出只应包含选中分组的字卡');
      }
      if (!toasts.some(function (t) { return t.indexOf('已导出 1 个分组') === 0; })) {
        throw new Error('按分组导出完成后没有正确提示');
      }

      // 导出入口：有分组时提供全量 / 按分组两种选择
      _rlOpenExportChoice(ctxG);
      if (DOMElements.actionSheet.innerHTML.indexOf('按分组导出') === -1 ||
          DOMElements.actionSheet.innerHTML.indexOf('全量导出') === -1) {
        throw new Error('导出入口没有提供全量 / 按分组选项');
      }
      closeSheet();

      // 选择分组弹窗：勾选变化实时更新计数，确认后只导出勾选的分组
      var ctxPick = {
        kind: 'base', contactId: null,
        pool: ['自检字卡一', '自检字卡二'],
        disabled: [],
        groups: [
          { id: '__sc_g_p1', name: '自检分组A', color: '#3b82f6', items: ['自检字卡一'] },
          { id: '__sc_g_p2', name: '自检分组B', color: '#22c55e', items: ['自检字卡二'] }
        ]
      };
      var picker = _rlShowGroupExportPicker(ctxPick);
      if (!picker || picker.querySelectorAll('input[data-ex-group]').length !== 2) {
        throw new Error('按分组导出弹窗没有列出分组');
      }
      var boxes = picker.querySelectorAll('input[data-ex-group]');
      boxes[0].checked = false;
      boxes[0].dispatchEvent(new Event('change', { bubbles: true }));
      if (picker.querySelector('#rl-ex-sum').textContent.indexOf('1 / 2') === -1) {
        throw new Error('按分组导出弹窗计数没有随勾选更新');
      }
      resetOut();
      picker.querySelector('#rl-ex-confirm').click();
      if (document.querySelector('.rl-ex-mask')) throw new Error('按分组导出确认后弹窗没有关闭');
      return wait(160);
    }).then(function () {
      if (browserFallback) throw new Error('按分组导出弹窗确认后仍走浏览器下载');
      if (files.length !== 1 || !/^字卡库-自检分组B-\d{8}\.json$/.test(files[0].name)) {
        throw new Error('按分组导出弹窗只应保存勾选的分组');
      }
      var jp = JSON.parse(decodeUtf8(files[0].b64));
      if (jp.replies.length !== 1 || jp.replies[0] !== '自检字卡二' ||
          !jp.groups || jp.groups.length !== 1 || jp.groups[0].id !== '__sc_g_p2') {
        throw new Error('按分组导出弹窗带出了未勾选分组的字卡');
      }

      // 保存失败仍要明确提示，全量与按分组都不能假报成功
      resetOut();
      plugin.openSave = function () { return Promise.reject(new Error('disk full')); };
      plugin.saveBase64 = function () { return Promise.reject(new Error('no space')); };
      _rlExport(ctx);
      _rlExportGroups(ctxG, [ctxG.groups[0]]);
      return wait(160);
    }).then(function () {
      if (toasts.some(function (t) { return /已保存|已导出/.test(t); })) {
        throw new Error('保存失败时仍假报导出成功');
      }
      if (!toasts.some(function (t) { return t.indexOf('保存失败') === 0; })) {
        throw new Error('保存失败时没有提示失败');
      }
      return { status: 'pass', detail: '字卡库/状态字卡/按分组导出走原生落盘，保存失败不再假报成功' };
    });
  }).then(null, _scFlowFail);
}

function _scCheckBuiltinLibrary() {
  var need = ['builtinLibraryRaw', 'builtinLibraryLoaded', 'builtinLibraryReplies', 'builtinLibraryGroups',
    'builtinLibraryEnabled', 'builtinLibraryHas', 'builtinLibraryState', 'builtinLibrarySummary',
    'effectiveBaseReplies', 'poolFor', '_blCopyToBase', '_rlToggleDisable', '_rlCtx',
    '_blBaseSectionHtml', '_rlToolbarHtml', '_rlListInnerHtml', '_rlCardHtml', 'buildBackupData'];
  var missing = need.filter(function (n) { return typeof window[n] !== 'function'; });
  if (missing.length) return { status: 'fail', detail: '内置字卡库函数未加载：' + missing.join('、') };
  return _scSandbox(function (api) {
    return Promise.resolve().then(function () {
      var raw = builtinLibraryRaw();
      if (!raw) throw new Error('内置字卡库数据未加载');
      if (raw.name !== '内置字卡库' || String(raw.name).indexOf('秦彻') !== -1) {
        throw new Error('内置字卡库名称不正确');
      }
      var all = builtinLibraryReplies();
      var groups = builtinLibraryGroups();
      if (all.length < 3000) throw new Error('内置字卡数量不对（' + all.length + '）');
      if (groups.length !== 9) throw new Error('内置分组数量不对（' + groups.length + '）');
      var seen = Object.create(null), dup = 0, badGroupRef = 0;
      all.forEach(function (t) { if (seen[t]) dup++; seen[t] = 1; });
      if (dup) throw new Error('内置字卡有重复条目');
      groups.forEach(function (g) {
        if (!g.name || !Array.isArray(g.items) || !g.items.length) throw new Error('内置分组数据不完整');
        g.items.forEach(function (t) { if (!seen[t]) badGroupRef++; });
      });
      if (badGroupRef) throw new Error('内置分组引用了不存在的字卡');

      api.stash(window, 'builtinReplyEnabled', false);
      api.stash(window, 'replyPool', ['我的基础卡']);
      api.stash(window, 'replyGroups', []);
      api.stash(window, 'disabledReplies', []);
      api.stash(window, 'contactReplyPools', { '__sc_bl_c': ['专属卡'] });
      api.stash(window, 'disabledPoolReplies', { '__sc_bl_c': [] });
      api.stash(window, '_settingsSub', 'card-builtin');
      api.stash(window, '_rlLastKind', null);
      api.stash(window, '_rlSearch', '');
      api.stash(window, '_rlGroupFilter', null);
      api.stash(window, '_rlBatchMode', false);
      api.stash(window, '_rlBatchSelected', []);
      api.stash(window, '_rlListLimit', 120);

      // 默认关闭：不影响原有抽卡池
      if (builtinLibraryEnabled()) throw new Error('内置字卡库默认应关闭');
      var effOff = effectiveBaseReplies();
      if (effOff.length !== 1 || effOff[0] !== '我的基础卡') throw new Error('默认关闭时不应混入内置字卡');
      if (poolFor('__sc_bl_c').indexOf(all[0]) !== -1) throw new Error('默认关闭时抽卡池不应包含内置字卡');

      // 开启：全员可用（基础池 + 专属池），用户同名副本优先只留一份
      window.builtinReplyEnabled = true;
      var eff = effectiveBaseReplies();
      if (eff.length !== all.length + 1 || eff[0] !== '我的基础卡') throw new Error('开启后基础池合并数量不对');
      var p = poolFor('__sc_bl_c');
      if (p.length !== all.length + 2 || p.indexOf('专属卡') === -1 || p.indexOf(all[0]) === -1) {
        throw new Error('开启后抽卡池合并数量不对');
      }
      var sOn = builtinLibrarySummary();
      if (!sOn.enabled || sOn.total !== all.length || sOn.groups !== 9 || sOn.blocked !== 0 || sOn.available !== all.length) {
        throw new Error('启用汇总数据不对');
      }
      replyPool.push(all[0]);
      var eff2 = effectiveBaseReplies();
      var cnt0 = eff2.filter(function (t) { return t === all[0]; }).length;
      if (cnt0 !== 1 || eff2.length !== all.length + 1) throw new Error('用户副本与内置字卡没有正确去重');
      replyPool.pop();

      // 屏蔽沿用 disabledReplies
      disabledReplies.push(all[1]);
      if (poolFor('__sc_bl_c').indexOf(all[1]) !== -1) throw new Error('屏蔽后的内置字卡仍会被抽取');
      var sBlk = builtinLibrarySummary();
      if (sBlk.blocked !== 1 || sBlk.available !== all.length - 1) throw new Error('屏蔽计数不对');

      // 只读上下文：无编辑/删除/导入导出，但可屏蔽、可复制、可翻页
      var ctx = _rlCtx();
      if (!ctx || ctx.kind !== 'builtin' || !ctx.readonly || ctx.pool !== all ||
          ctx.groups !== groups || ctx.disabled !== disabledReplies) {
        throw new Error('内置字卡库上下文不正确');
      }
      var tb = _rlToolbarHtml(ctx);
      if (tb.indexOf('导入') !== -1 || tb.indexOf('导出') !== -1 || tb.indexOf('分组管理') !== -1 ||
          tb.indexOf('一键去重') !== -1) {
        throw new Error('内置字卡不应提供导入导出或分组管理');
      }
      var listHtml = _rlListInnerHtml(ctx);
      if (listHtml.indexOf('id="rl-load-more"') === -1) throw new Error('内置字卡列表没有分页加载');
      if (listHtml.indexOf('data-action="edit"') !== -1 || listHtml.indexOf('data-action="delete"') !== -1 ||
          listHtml.indexOf('data-action="tag"') !== -1) {
        throw new Error('内置字卡不应提供编辑、删除或分组按钮');
      }
      if (listHtml.indexOf('data-action="copy"') === -1 || listHtml.indexOf('data-action="disable"') === -1) {
        throw new Error('内置字卡缺少屏蔽或复制按钮');
      }
      var sec = _blBaseSectionHtml();
      if (sec.indexOf('内置字卡库') === -1 || sec.indexOf('bl-enabled-toggle') === -1 ||
          sec.indexOf('bl-manage-btn') === -1 || sec.indexOf('秦彻') !== -1) {
        throw new Error('基础字卡库页缺少内置字卡库入口');
      }
      var st = builtinLibraryState();
      if (st.enabled !== true || Object.keys(st).length !== 1) throw new Error('内置字卡状态只应保存开关');

      // 单张屏蔽 / 启用
      var ctx2 = _rlCtx();
      _rlToggleDisable(all[2], ctx2, _scNoop);
      if (ctx2.disabled.indexOf(all[2]) === -1) throw new Error('内置字卡单张屏蔽失败');
      if (poolFor('__sc_bl_c').indexOf(all[2]) !== -1) throw new Error('单张屏蔽后仍会被抽取');
      _rlToggleDisable(all[2], ctx2, _scNoop);
      if (ctx2.disabled.indexOf(all[2]) !== -1) throw new Error('内置字卡取消屏蔽失败');

      // 复制到我的字卡库：进入 replyPool，不改动内置原包
      var ownBefore = replyPool.length;
      var cp = _blCopyToBase([all[3], all[3], all[4]]);
      if (cp.added !== 2 || cp.skipped !== 1) throw new Error('复制到我的字卡库数量不对');
      if (replyPool.length !== ownBefore + 2 || replyPool.indexOf(all[3]) === -1 || replyPool.indexOf(all[4]) === -1) {
        throw new Error('复制后的字卡没有进入我的基础字卡库');
      }
      if (builtinLibraryReplies().length !== all.length || all.indexOf(all[3]) === -1) throw new Error('复制改动了内置原包');
      var cp2 = _blCopyToBase([all[3]]);
      if (cp2.added !== 0 || cp2.skipped !== 1) throw new Error('重复复制没有跳过已有字卡');

      // 完整备份：用户字卡与复制副本照常导出，内置原包不进入 customReplies，storage 只存开关
      api.stash(window, 'flushSave', function () { return Promise.resolve(); });
      api.stash(window, 'hydrateAllImages', function () { return Promise.resolve(); });
      api.stash(window, '_exportCompanionStore', function () { return Promise.resolve(null); });
      api.stash(window, '_exportBlobStore', function () { return Promise.resolve(null); });
      api.stash(window, '_exportStudyStore', function () { return Promise.resolve(null); });
      var rawKey = APP_PREFIX + 'builtinReplyLibrary';
      var oldRaw = null, hadCache = false, oldCache = null;
      try { oldRaw = localStorage.getItem(rawKey); } catch (e) {}
      try {
        hadCache = Object.prototype.hasOwnProperty.call(Storage._cache, 'builtinReplyLibrary');
        oldCache = Storage._cache.builtinReplyLibrary;
      } catch (e) {}
      function restoreKey() {
        try {
          if (oldRaw == null) localStorage.removeItem(rawKey); else localStorage.setItem(rawKey, oldRaw);
        } catch (e) {}
        try {
          if (hadCache) Storage._cache.builtinReplyLibrary = oldCache;
          else delete Storage._cache.builtinReplyLibrary;
        } catch (e) {}
      }
      return Promise.resolve(Storage.set('builtinReplyLibrary', builtinLibraryState())).then(function () {
        return buildBackupData();
      }).then(function (data) {
        restoreKey();
        if (!Array.isArray(data.customReplies)) throw new Error('备份缺少自定义字卡');
        if (data.customReplies.indexOf('我的基础卡') === -1 || data.customReplies.indexOf(all[3]) === -1) {
          throw new Error('备份漏掉了我的字卡或复制出来的字卡');
        }
        if (data.customReplies.indexOf(all[5]) !== -1) throw new Error('备份带出了未启用的内置原包字卡');
        if (data.customReplies.length !== replyPool.length) throw new Error('备份自定义字卡数量不对');
        var sb = data.storage && data.storage.builtinReplyLibrary;
        if (!sb || sb.enabled !== true || Object.keys(sb).length !== 1) {
          throw new Error('备份没有只保存内置字卡库开关');
        }
        if (!Array.isArray(data.disabledReplies) || data.disabledReplies.indexOf(all[1]) === -1) {
          throw new Error('备份漏掉了内置字卡屏蔽状态');
        }
        return {
          status: 'pass',
          detail: '内置字卡 ' + all.length + ' 条 / ' + groups.length + ' 组，默认关闭、开关生效、可屏蔽/复制，导出与备份不含内置原包'
        };
      }, function (e) {
        restoreKey();
        throw e;
      });
    });
  }).then(null, _scFlowFail);
}

function _scCheckDocxImport() {
  if (typeof _readDocxImportLines !== 'function' || typeof _docxXmlToLines !== 'function' ||
      typeof _isDocxImportFile !== 'function' || typeof _rlImportFile !== 'function' ||
      typeof _tlImportFile !== 'function' || typeof JSZip === 'undefined') {
    return { status: 'fail', detail: 'Word 文档导入组件未加载' };
  }
  return _scSandbox(function (api) {
    var toasts = [];
    api.stash(window, 'toast', function (t) { toasts.push(String(t)); });
    api.stash(window, 'refreshActiveStatus', _scNoop);
    api.stash(window, 'replyPool', ['已有字卡']);
    api.stash(window, 'replyGroups', []);
    api.stash(window, 'disabledReplies', []);
    api.stash(window, 'statusLibrary', []);
    api.stash(window, '_settingsSub', null);

    var xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:r><w:t>第一张</w:t></w:r><w:r><w:t xml:space="preserve"> 字卡</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>第二张</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>你好</w:t><w:tab/><w:t>世界</w:t><w:br/><w:t>换行</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>A &amp; B &lt;3</w:t></w:r></w:p>' +
      '<w:p><w:del><w:r><w:delText>删除的</w:delText></w:r></w:del><w:r><w:t>保留</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>   </w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>实体&#x4E2D;&#25991;</w:t></w:r></w:p>' +
      '</w:body></w:document>';
    var expected = ['第一张 字卡', '第二张', '你好\t世界', '换行', 'A & B <3', '保留', '实体中文'];
    var got = _docxXmlToLines(xml);
    if (JSON.stringify(got) !== JSON.stringify(expected)) {
      throw new Error('Word 段落解析结果不对：' + JSON.stringify(got));
    }
    // 没有 DOMParser 时走正则回退，结果应一致
    api.stash(window, 'DOMParser', undefined);
    var got2 = _docxXmlToLines(xml);
    if (JSON.stringify(got2) !== JSON.stringify(expected)) {
      throw new Error('Word 正则回退解析结果不对：' + JSON.stringify(got2));
    }
    if (!_isDocxImportFile({ name: '字卡.DOCX' }) || _isDocxImportFile({ name: '字卡.doc' })) {
      throw new Error('docx 文件识别不正确');
    }

    function captureInput(run) {
      var orig = document.createElement;
      var captured = null;
      document.createElement = function (tag) {
        var el = orig.apply(document, arguments);
        if (String(tag || '').toLowerCase() === 'input') {
          captured = el;
          el.click = _scNoop;
        }
        return el;
      };
      try { run(); } catch (e) { document.createElement = orig; throw e; }
      document.createElement = orig;
      return captured;
    }
    function feed(input, file) {
      try {
        Object.defineProperty(input, 'files', { value: [file], configurable: true });
      } catch (e) {
        input.files = [file];
      }
      input.onchange();
    }
    function waitFor(cond, ms) {
      var start = Date.now();
      return new Promise(function (resolve, reject) {
        (function tick() {
          if (cond()) { resolve(true); return; }
          if (Date.now() - start > ms) { reject(new Error('等待导入结果超时')); return; }
          setTimeout(tick, 30);
        })();
      });
    }

    var zip = new JSZip();
    zip.file('word/document.xml', xml);
    return zip.generateAsync({ type: 'blob' }).then(function (blob) {
      var file = new File([blob], '自检字卡.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      });
      return _readDocxImportLines(file).then(function (lines) {
        if (JSON.stringify(lines) !== JSON.stringify(expected)) throw new Error('docx 读取结果不对');
        // 1) 基础字卡库导入入口：接受 .docx，自动去重
        var renders = 0;
        var ctx = { kind: 'base', contactId: null, pool: replyPool, groups: replyGroups, disabled: disabledReplies };
        var rlInput = captureInput(function () { _rlImportFile(ctx, function () { renders++; }); });
        if (!rlInput || rlInput.accept.indexOf('.docx') === -1) throw new Error('字卡库导入入口没有接受 .docx');
        toasts.length = 0;
        feed(rlInput, file);
        return waitFor(function () { return renders > 0; }, 2500).then(function () {
          if (replyPool.length !== 8 || replyPool[0] !== '已有字卡' || replyPool[1] !== '第一张 字卡' ||
              replyPool.indexOf('保留') === -1) {
            throw new Error('字卡库 docx 导入结果不对');
          }
          if (!toasts.some(function (t) { return t.indexOf('已导入 7 条字卡') === 0; })) {
            throw new Error('字卡库导入后提示不对');
          }
          // 重复导入自动跳过
          var dupInput = captureInput(function () { _rlImportFile(ctx, function () { renders++; }); });
          toasts.length = 0;
          var before = renders;
          feed(dupInput, file);
          return waitFor(function () { return renders > before; }, 2500).then(function () {
            if (replyPool.length !== 8) throw new Error('重复导入产生了重复字卡');
            if (!toasts.some(function (t) { return t.indexOf('没有新字卡，已跳过 7 条重复') === 0; })) {
              throw new Error('重复导入提示不对');
            }
            // 旧版 .doc 明确拒绝
            var docInput = captureInput(function () { _rlImportFile(ctx, function () {}); });
            toasts.length = 0;
            feed(docInput, new File(['x'], '旧版.doc', { type: 'application/msword' }));
            if (!toasts.some(function (t) { return t.indexOf('仅支持 .docx') === 0; })) {
              throw new Error('旧版 .doc 没有提示拒绝');
            }
            // 损坏的 docx 明确提示解析失败
            var badInput = captureInput(function () { _rlImportFile(ctx, function () {}); });
            toasts.length = 0;
            feed(badInput, new File(['not a zip'], '坏文件.docx', {
              type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            }));
            return waitFor(function () {
              return toasts.some(function (t) { return t.indexOf('文件解析失败') === 0; });
            }, 2500).then(function () {
              // 2) 状态字卡库导入入口同样接受 .docx
              var tlRenders = 0;
              var tlInput = captureInput(function () { _tlImportFile('status', '', '', function () { tlRenders++; }); });
              if (!tlInput || tlInput.accept.indexOf('.docx') === -1) {
                throw new Error('状态/拍一拍字卡导入入口没有接受 .docx');
              }
              toasts.length = 0;
              feed(tlInput, file);
              return waitFor(function () { return tlRenders > 0; }, 2500).then(function () {
                if (statusLibrary.length !== 7 || statusLibrary[0] !== '第一张 字卡' || statusLibrary[6] !== '实体中文') {
                  throw new Error('状态字卡 docx 导入结果不对');
                }
                if (!toasts.some(function (t) { return t.indexOf('已导入 7 条') === 0; })) {
                  throw new Error('状态字卡导入后提示不对');
                }
                return {
                  status: 'pass',
                  detail: 'docx 按段落拆行导入字卡库/状态字卡，自动去重，旧版 .doc 与损坏文件有明确提示'
                };
              });
            });
          });
        });
      });
    });
  }).then(null, _scFlowFail);
}

function _scCheckAutoSend() {
  if (typeof runAutoSend !== 'function') {
    return { status: 'fail', detail: '主动发送函数未加载' };
  }
  return _scSandbox(function () {
    var now = Date.now();
    var cDark = { id: '__sc_c_as_dark', name: '自检主动D', type: 'dream', unread: 0, lastTime: now,
      darkroom: { startedAt: now, until: now + 5 * 60000, minutes: 5 } };
    var cOk = { id: '__sc_c_as_ok', name: '自检主动N', type: 'dream', unread: 0, lastTime: now };
    messagesByContact[cDark.id] = [];
    messagesByContact[cOk.id] = [];
    contactReplyPools[cDark.id] = ['小黑屋里不会发'];
    contactReplyPools[cOk.id] = ['主动发送测试'];
    settings.replyEnabled = true;
    settings.autoSendEnabled = true;
    settings.emojiMixEnabled = false;
    activeContactId = cOk.id;

    contacts = [cDark];
    if (runAutoSend() !== false) throw new Error('只有小黑屋梦角时仍触发了主动发送');
    if ((messagesByContact[cDark.id] || []).length !== 0) throw new Error('小黑屋梦角收到了主动消息');

    contacts = [cDark, cOk];
    if (runAutoSend() !== true) throw new Error('有正常梦角时主动发送没有触发');
    var got = messagesByContact[cOk.id] || [];
    if (got.length !== 1 || got[0].sender !== 'partner' || got[0].text !== '主动发送测试') {
      throw new Error('主动发送的消息内容或发送者不正确');
    }
    if ((messagesByContact[cDark.id] || []).length !== 0) {
      throw new Error('主动发送误发给了小黑屋梦角');
    }
    return { status: 'pass', detail: '主动发送只会发给未关小黑屋且有字卡的梦角' };
  }).then(null, _scFlowFail);
}

function _scCheckEmotion() {
  var need = ['emotionOnUserTextSend', 'emotionStartBlock', 'emotionBlockRelease', 'emotionEngageExclusive',
    'emotionExclusiveRelease', 'emotionGuardOpenChat', 'emotionShowTakeover', 'emotionReleaseAll',
    'emotionCloseAllModals', 'emotionTick'];
  if (need.some(function (k) { return typeof window[k] !== 'function'; })) {
    return { status: 'fail', detail: '情绪玩法模块未加载' };
  }
  if (DEFAULT_SETTINGS.emotionBlockEnabled !== false || DEFAULT_SETTINGS.emotionExclusiveEnabled !== false
      || DEFAULT_SETTINGS.emotionTakeoverEnabled !== false) {
    return { status: 'fail', detail: '情绪玩法默认没有全部关闭' };
  }
  return _scSandbox(function () {
    var now = Date.now();
    function mkContact(id, name) {
      return { id: id, name: name, type: 'dream', unread: 0, lastTime: now };
    }
    var cA = mkContact('__sc_c_emo_a', '自检情绪A');
    var cB = mkContact('__sc_c_emo_b', '自检情绪B');
    var g = { id: '__sc_c_emo_g', name: '自检情绪群', type: 'group', members: [cA.id], unread: 0, lastTime: now };
    contacts = [cA, cB, g];
    activeContactId = cA.id;
    messagesByContact[cA.id] = [];
    messagesByContact[cB.id] = [];
    messagesByContact[g.id] = [];
    settings.emotionBlockEnabled = false;
    settings.emotionExclusiveEnabled = false;
    settings.emotionTakeoverEnabled = false;
    settings.emotionExclusiveAllowGroup = true;
    Math.random = function () { return 0; };

    // 1) 默认关闭：即使联系人上残留旧状态也不生效
    cA.emotionBlock = { startedAt: now, until: now + 3600000, hours: 1 };
    if (emotionBlockActive(cA) !== false) throw new Error('关闭拉黑开关后旧拉黑状态仍生效');
    if (emotionOnUserTextSend(cA, '默认关闭') !== null) throw new Error('全部关闭时仍触发情绪判定');
    if (emotionBlocksProactive(cA.id) !== false) throw new Error('全部关闭时仍拦截主动消息');
    delete cA.emotionBlock;

    // 2) 拉黑拒收：状态 / 拒收消息渲染 / 不回复 / 解除
    settings.emotionBlockEnabled = true;
    var plan = emotionOnUserTextSend(cA, '触发拉黑');
    if (!plan || !plan.rejected || !emotionBlockActive(cA)) throw new Error('开启拉黑后发文字没有触发拒收');
    var um = addMessage({
      id: newId(), contactId: cA.id, sender: 'user', text: '被拒收的消息', image: null, voice: null,
      timestamp: Date.now(), status: 'sent', favorited: false, recalled: false, replyTo: null, type: 'normal'
    });
    if (!um || um.rejected !== true) throw new Error('拉黑期间用户消息没有标记拒收');
    var row = buildMsgRow(um);
    if (!row.querySelector('.msg-reject') || !row.querySelector('.reject-tip')) {
      throw new Error('被拒收消息没有渲染红色 ! 与拒收说明');
    }
    if (emotionBlocksProactive(cA.id) !== true) throw new Error('拉黑期间仍允许梦角主动发送');
    if (triggerDelayedReply(true, cA.id) !== false) throw new Error('拉黑期间仍触发了梦角回复');
    if (emotionBlockRelease(cA.id, { silent: true }) !== true || cA.emotionBlock) {
      throw new Error('拉黑状态无法解除');
    }

    // 3) 独占守护：拦截其他私聊 / 群聊开关 / 一键解除
    settings.emotionBlockEnabled = false;
    settings.emotionExclusiveEnabled = true;
    if (!emotionEngageExclusive(cA.id, { hours: 2, condition: '今天只能陪我一个人。' })
        || emotionExclusiveOwner() !== cA) throw new Error('无法开启独占守护');
    if (emotionGuardOpenChat(g.id) !== true) throw new Error('独占守护默认不应拦截群聊');
    settings.emotionExclusiveAllowGroup = false;
    if (emotionGuardOpenChat(g.id) !== false || !document.getElementById('emotion-blocked-mask')) {
      throw new Error('关闭允许群聊后独占没有拦下群聊');
    }
    emotionCloseAllModals();
    settings.emotionExclusiveAllowGroup = true;
    if (emotionGuardOpenChat(cB.id) !== false || !document.getElementById('emotion-blocked-mask')) {
      throw new Error('独占期间没有拦下其他梦角私聊');
    }
    emotionCloseAllModals();
    cA.emotionExclusive.until = Date.now() - 1;
    emotionTick();
    if (cA.emotionExclusive) throw new Error('独占到期后没有自动解除');
    if (!emotionEngageExclusive(cA.id, { hours: 2 })) throw new Error('二次开启独占失败');
    cB.emotionBlock = { startedAt: now, until: now + 3600000, hours: 1 };
    settings.emotionBlockEnabled = true;
    if (emotionReleaseAll({ silent: true }) !== true || cA.emotionExclusive || cB.emotionBlock) {
      throw new Error('一键解除没有清空全部情绪状态');
    }

    // 4) 顶号弹窗：触发 / 冷却 / 可关闭
    settings.emotionBlockEnabled = false;
    settings.emotionExclusiveEnabled = false;
    settings.emotionTakeoverEnabled = true;
    delete cA.emotionTakeoverLast;
    var tplan = emotionOnUserTextSend(cA, '顶号测试');
    if (!tplan || !tplan.takeover) throw new Error('开启顶号后没有触发弹窗判定');
    if (emotionOnUserTextSend(cA, '冷却中') !== null) throw new Error('顶号弹窗冷却没有生效');
    if (!emotionShowTakeover(cA.id) || !document.getElementById('emotion-takeover-mask')) {
      throw new Error('顶号弹窗没有渲染');
    }
    emotionCloseAllModals();
    if (document.getElementById('emotion-takeover-mask')) throw new Error('顶号弹窗无法关闭');

    return { status: 'pass', detail: '拉黑 / 独占 / 顶号默认关闭，可触发、可拦截、可一键解除' };
  }).then(null, _scFlowFail);
}

function _scCheckInspire() {
  var need = ['inspireCapture', 'inspirePickUse', 'inspireCommitUse', 'inspireHasUsable',
    'inspireTagText', 'inspireScheduleAsk', 'inspireFireAsk', 'inspireCatchup', 'inspireResolveAsk',
    'inspireCandidatesForRole', 'inspireDeleteCard', 'inspireEditCard', 'inspireRestoreCard',
    'inspireTrashDelete', 'inspireSetEnabled', 'inspirePurgeContact', 'inspireAskCardHtml',
    'inspireBindAskRow', 'openInspirePanel', 'inspireClosePanel'];
  if (need.some(function (k) { return typeof window[k] !== 'function'; })) {
    return { status: 'fail', detail: '学语模块未加载' };
  }
  if (typeof window.__inspire !== 'object' || !window.__inspire) {
    return { status: 'fail', detail: '学语桥接对象未导出' };
  }
  if (typeof BACKUP_TOP_KEYS === 'undefined' || BACKUP_TOP_KEYS.indexOf('inspireData') === -1 ||
      BACKUP_TOP_KEYS.indexOf('pendingInspireAsks') === -1) {
    return { status: 'fail', detail: '学语存档未纳入完整备份' };
  }
  return _scSandbox(function (api) {
    var now = Date.now();
    function mkContact(id, name) {
      return { id: id, name: name, type: 'dream', unread: 0, lastTime: now };
    }
    var cA = mkContact('__sc_c_ins_a', '自检学语A');
    var cB = mkContact('__sc_c_ins_b', '自检学语B');
    var g = { id: '__sc_c_ins_g', name: '自检学语群', type: 'group', members: [cA.id, cB.id], unread: 0, lastTime: now };
    api.stash(window, 'replyPool', ['基础一', '基础二']);
    api.stash(window, 'disabledReplies', []);
    api.stash(window, 'disabledPoolReplies', {});
    api.stash(window, 'poolGroups', {});
    api.stash(window, 'stickerLibrary', []);
    api.stash(window, 'voiceLibrary', {});
    contacts = [cA, cB, g];
    messagesByContact[cA.id] = [];
    messagesByContact[cB.id] = [];
    messagesByContact[g.id] = [];
    activeContactId = cA.id;
    settings.replyEnabled = true;
    settings.emojiMixEnabled = false;
    settings.typingIndicatorEnabled = false;
    settings.quoteReplyEnabled = false;
    settings.partnerRecallEnabled = false;
    settings.pokeEnabled = false;
    settings.readReceiptEnabled = false;
    Math.random = function () { return 0.5; };

    // 1) 默认关闭 + 逐梦角开关 + 排期默认 72h（±30%，随机 0.5 时为整 72h）
    if (!inspireData || !inspireData.roles) throw new Error('学语初始数据结构不正确');
    if (Object.keys(inspireData.roles).length !== 0) throw new Error('学语默认应全部关闭');
    if (inspireCapture('关闭时不该学到', 'chat', cA.id) !== false) throw new Error('关闭时仍采集了学语');
    if (inspireSetEnabled(cA.id, true) !== true) throw new Error('无法开启学语');
    if (pendingInspireAsks.length !== 1 || pendingInspireAsks[0].roleId !== cA.id) {
      throw new Error('开启学语后没有安排主动理卡');
    }
    var h72 = 72 * 3600000;
    var ft0 = pendingInspireAsks[0].fireTime - now;
    if (!(ft0 >= h72 * 0.69 && ft0 <= h72 * 1.31)) throw new Error('默认理卡排期不是约 72 小时');
    if (inspireScheduleAsk(cA.id) !== false || pendingInspireAsks.length !== 1) {
      throw new Error('同一位梦角不应重复排主动理卡');
    }

    // 2) 采集：单聊 / 群聊、概率、去重、长度、忽略图片与链接
    if (inspireCapture('今天天气不错', 'chat', cA.id) !== true) throw new Error('单聊没有采集到学语');
    if (inspireCapture('今天天气不错', 'chat', cA.id) !== false) throw new Error('重复原句没有去重');
    if (inspireCapture('今天 天气不错！', 'chat', cA.id) !== false) throw new Error('标点空白不同的重复句没有去重');
    if (inspireCapture('https://example.com/a', 'chat', cA.id) !== false) throw new Error('链接被误采集');
    if (inspireCapture('data:image/png;base64,AAAA', 'chat', cA.id) !== false) throw new Error('图片数据被误采集');
    if (inspireCapture('群里说的话', 'group', null) !== true) {
      throw new Error('群聊采集没有写给已开启的梦角');
    }
    if (inspireData.roles[cB.id] && (inspireData.roles[cB.id].items || []).length) {
      throw new Error('群聊采集写给未开启学语的梦角');
    }
    var longText = '啊'.repeat(130);
    if (inspireCapture(longText, 'chat', cA.id) !== true) throw new Error('超长句子没有采集成功');
    var rA = inspireData.roles[cA.id];
    if (rA.items.length !== 3) throw new Error('学语采集条数不正确：' + rA.items.length);
    var longItem = rA.items.filter(function (it) { return it.t.length > 100; })[0];
    if (!longItem || longItem.t.length !== 120) throw new Error('学语采集没有截断到 120 字');
    var groupItem = rA.items.filter(function (it) { return it.src === 'group'; })[0];
    if (!groupItem || groupItem.t !== '群里说的话') throw new Error('群聊学语没有按 group 来源记录');
    if (rA.items.some(function (it) { return it.src !== 'chat' && it.src !== 'group'; })) {
      throw new Error('学语来源类型不正确');
    }
    rA.pickP = 1;
    if (inspireCapture('概率低不该学到', 'chat', cA.id) !== false) throw new Error('学语概率没有生效');
    rA.pickP = 100;

    // 3) 化用：抽取 / 来源文案 / 次数累计只由 commitUse 完成
    rA.useP = 100;
    var picked = inspirePickUse(cA.id);
    if (!picked || !picked.id || !picked.content) throw new Error('化用没有抽到学语句');
    var expectIt = rA.items[Math.floor(0.5 * rA.items.length)];
    if (picked.id !== expectIt.id || picked.content !== expectIt.t) throw new Error('化用抽取结果不正确');
    var beforeU = expectIt.u;
    if (inspireCommitUse(cA.id, picked.id) !== true || expectIt.u !== beforeU + 1) {
      throw new Error('化用次数没有正确累计');
    }
    var expectTag = '💡 化用了你 ' + (new Date(now).getMonth() + 1) + '月' + new Date(now).getDate() + '日 群聊 说过的话';
    if (inspireTagText({ src: 'group', ts: now }) !== expectTag) throw new Error('化用来源小字不正确');
    rA.useP = 1;
    if (inspirePickUse(cA.id) !== null) throw new Error('化用概率没有生效');
    rA.useP = 100;
    inspireData.roles[cB.id] = { on: false, pickP: 100, useP: 100, askH: 72, items: [{ id: 'in_off_1', t: '关闭句', src: 'chat', ts: now, u: 0 }], trash: [], lastAsk: 0 };
    if (inspirePickUse(cB.id) !== null) throw new Error('关闭学语的梦角不应能化用');
    delete inspireData.roles[cB.id];

    // 4) 主字卡候选 + 改 / 删只影响这一位梦角 + 回收站
    contactReplyPools[cA.id] = ['专属一'];
    contactReplyPools[cB.id] = ['B专属'];
    poolGroups[cA.id] = [{ id: 'g1', name: '组一', items: ['专属一'] }];
    var candA = inspireCandidatesForRole(cA);
    if (candA.length !== 3) throw new Error('主字卡候选数不正确：' + candA.length);
    if (candA.filter(function (x) { return x.kind === 'base'; }).length !== 2 ||
        candA.filter(function (x) { return x.kind === 'own'; }).length !== 1) {
      throw new Error('主字卡候选没有区分基础 / 专属');
    }
    if (inspireDeleteCard(cA.id, { kind: 'base', text: '基础一', label: '基础字卡' }) !== true) {
      throw new Error('删除基础字卡失败');
    }
    if ((disabledPoolReplies[cA.id] || []).indexOf('基础一') === -1) throw new Error('删除基础字卡没有只对当前梦角停用');
    if (replyPool.indexOf('基础一') === -1) throw new Error('删除基础字卡误删了公共字卡库');
    if (!inspireCandidatesForRole(cB).some(function (x) { return x.text === '基础一'; }) ||
        (disabledPoolReplies[cB.id] || []).indexOf('基础一') !== -1) {
      throw new Error('删除基础字卡影响了其他梦角');
    }
    if (inspireCandidatesForRole(cA).some(function (x) { return x.text === '基础一'; })) {
      throw new Error('已删除的基础字卡仍在当前梦角候选里');
    }
    var trA = inspireData.roles[cA.id].trash;
    if (trA.length !== 1 || trA[0].kind !== 'base' || trA[0].text !== '基础一') throw new Error('删除基础字卡没有进入回收站');
    if (inspireRestoreCard(cA.id, 0) !== true) throw new Error('回收站还原基础字卡失败');
    if ((disabledPoolReplies[cA.id] || []).indexOf('基础一') !== -1 || inspireData.roles[cA.id].trash.length !== 0) {
      throw new Error('还原基础字卡后状态不正确');
    }
    if (inspireEditCard(cA.id, { kind: 'own', text: '专属一', label: '专属字卡' }, '专属一改') !== true) {
      throw new Error('编辑专属字卡失败');
    }
    if (contactReplyPools[cA.id].join('|') !== '专属一改') throw new Error('编辑专属字卡没有替换原句');
    if (!poolGroups[cA.id][0] || poolGroups[cA.id][0].items.join('|') !== '专属一改') {
      throw new Error('编辑专属字卡没有同步分组引用');
    }
    if (inspireEditCard(cA.id, { kind: 'own', text: '专属一改', label: '专属字卡' }, '基础二') !== false) {
      throw new Error('编辑专属字卡时没有拦住重复句');
    }
    if (inspireEditCard(cA.id, { kind: 'base', text: '基础二', label: '基础字卡' }, '基础二改') !== true) {
      throw new Error('编辑基础字卡失败');
    }
    if ((disabledPoolReplies[cA.id] || []).indexOf('基础二') === -1 ||
        contactReplyPools[cA.id].indexOf('基础二改') === -1 ||
        replyPool.indexOf('基础二') === -1) {
      throw new Error('编辑基础字卡没有按「停用原句 + 新增专属句」处理');
    }
    if (!inspireCandidatesForRole(cB).some(function (x) { return x.text === '基础二'; })) {
      throw new Error('编辑基础字卡影响了其他梦角');
    }
    if (inspireDeleteCard(cA.id, { kind: 'own', text: '专属一改', label: '专属字卡' }) !== true) {
      throw new Error('删除专属字卡失败');
    }
    if (contactReplyPools[cA.id].indexOf('专属一改') !== -1 || poolGroups[cA.id][0].items.length !== 0) {
      throw new Error('删除专属字卡没有清理字卡与分组引用');
    }
    if (inspireData.roles[cA.id].trash[0].kind !== 'own' || inspireData.roles[cA.id].trash[0].text !== '专属一改') {
      throw new Error('删除专属字卡没有进入回收站');
    }
    if (inspireRestoreCard(cA.id, 0) !== true || contactReplyPools[cA.id].indexOf('专属一改') === -1) {
      throw new Error('还原专属字卡失败');
    }
    if (inspireTrashDelete(cA.id, 0) !== true || inspireData.roles[cA.id].trash.length !== 0) {
      throw new Error('彻底删除回收站条目失败');
    }

    // 5) 主动理卡：到期补发 / 气泡按钮 / 留着后不发默认消息 / 重新排期
    pendingInspireAsks.length = 0;
    pendingInspireAsks.push({ roleId: cA.id, fireTime: Date.now() - 1000 });
    messagesByContact[cA.id] = [];
    if (inspireCatchup() !== 1) throw new Error('到期的主动理卡没有被补发');
    var asks = messagesByContact[cA.id].filter(function (m) { return m.type === 'inspire-ask'; });
    if (asks.length !== 1 || asks[0].sender !== 'partner') throw new Error('主动理卡消息没有投递');
    var askMsg = asks[0];
    if (!askMsg.cardText || !askMsg.cardLabel || !askMsg.cardKind) throw new Error('主动理卡消息缺少字卡信息');
    if (!(inspireData.roles[cA.id].lastAsk > 0)) throw new Error('主动理卡没有记录 lastAsk');
    if (pendingInspireAsks.length !== 1 || pendingInspireAsks[0].fireTime <= Date.now()) {
      throw new Error('主动理卡发出后没有排下一次');
    }
    var askRow = buildMsgRow(askMsg);
    if (!askRow.classList.contains('ins-ask-row') || askRow.querySelectorAll('.ins-ask-btn').length !== 3) {
      throw new Error('主动理卡气泡渲染不正确');
    }
    if (askRow.querySelector('.ins-ask-quote').textContent.indexOf(askMsg.cardText) === -1 ||
        askRow.querySelector('.ins-ask-src').textContent.indexOf(askMsg.cardLabel) === -1) {
      throw new Error('主动理卡气泡没有显示来源字卡');
    }
    var msgCountBeforeKeep = messagesByContact[cA.id].length;
    askRow.querySelector('.ins-ask-keep').click();
    if (askMsg.insResolved !== 'keep') throw new Error('点击先留着后没有标记已处理');
    if (messagesByContact[cA.id].length !== msgCountBeforeKeep) {
      throw new Error('理卡后不应再追加 TA 的默认消息');
    }
    var askRow2 = buildMsgRow(askMsg);
    if (!askRow2.querySelector('.ins-ask-done') || askRow2.querySelectorAll('.ins-ask-btn').length || askRow2.textContent.indexOf('已留着') === -1) {
      throw new Error('已处理的理卡气泡没有显示完成状态');
    }
    if (inspireCatchup() !== 0) throw new Error('未到期的主动理卡被提前补发');

    // 6) 面板：仅单聊梦角 / 展开设置 / 默认关闭需确认后才开启 / 开关后刷新
    openInspirePanel();
    var ov = document.getElementById('inspire-overlay');
    if (!ov) throw new Error('学语面板没有打开');
    if (ov.querySelectorAll('.insp-card').length !== 2) throw new Error('学语面板应只列出单聊梦角');
    var swB = ov.querySelector('.insp-card[data-rid="' + cB.id + '"] .insp-switch');
    if (!swB) throw new Error('学语面板缺少梦角开关');
    swB.click();
    if (inspireData.roles[cB.id] && inspireData.roles[cB.id].on) throw new Error('确认前就开启了学语');
    var mask = document.querySelector('.modal-mask.inspire-modal-mask');
    if (!mask) throw new Error('开启学语前没有弹出确认');
    mask.querySelector('.m-btn-ok').click();
    if (!(inspireData.roles[cB.id] && inspireData.roles[cB.id].on)) throw new Error('确认后没有开启学语');
    if (!ov.querySelector('.insp-card[data-rid="' + cB.id + '"] .insp-switch.on')) {
      throw new Error('开启学语后面板没有刷新');
    }
    ov.querySelector('.insp-card[data-rid="' + cA.id + '"] .insp-expand').click();
    if (!ov.querySelector('.insp-card[data-rid="' + cA.id + '"] .insp-detail .insp-slider')) {
      throw new Error('学语面板展开设置失败');
    }
    if (!ov.querySelector('.insp-card[data-rid="' + cA.id + '"] .insp-freqs .insp-freq.on')) {
      throw new Error('学语面板没有选中当前理卡频率');
    }
    ov.querySelector('.insp-back').click();
    if (document.getElementById('inspire-overlay')) throw new Error('学语面板无法关闭');

    // 7) 回复链路：化用优先、跳过打字替换、送达才累计；语音与表情包仍优先
    var cC = mkContact('__sc_c_ins_sim', '自检学语回复');
    contacts.push(cC);
    messagesByContact[cC.id] = [];
    contactReplyPools[cC.id] = ['普通字卡'];
    var rC = { on: true, pickP: 100, useP: 100, askH: 0, items: [
      { id: 'in_sim_1', t: '学来的话', src: 'chat', ts: now, u: 0 }
    ], trash: [], lastAsk: 0 };
    inspireData.roles[cC.id] = rC;
    var pinyinCall = false, englishCall = false, pickCall = false;
    api.stash(window, 'pinyinTypingReplaceReply', function () { pinyinCall = true; return null; });
    api.stash(window, 'englishTypingReplaceReply', function () { englishCall = true; return null; });
    api.stash(window, 'pickReply', function () { pickCall = true; return '普通字卡'; });
    api.stash(window, 'randomBetween', function () { return 0; });
    api.stash(window, 'voiceLibrary', {});
    activeContactId = cC.id;
    Math.random = function () { return 0.5; };
    window._simulateReplyLockUntil = 0;
    simulateReply(cC.id, null, {});
    return new Promise(function (resolve, reject) {
      setTimeout(function () {
        try {
          var got = messagesByContact[cC.id] || [];
          var last = got[got.length - 1];
          if (!last || last.text !== '学来的话' || !last.inspire) throw new Error('化用没有优先作为回复发出');
          if (last.inspire.id !== 'in_sim_1' || last.inspire.src !== 'chat' || last.inspire.ts !== now) {
            throw new Error('化用来源信息没有随消息保存');
          }
          if (rC.items[0].u !== 1) throw new Error('化用次数没有在送达后累计');
          if (pinyinCall || englishCall || pickCall) throw new Error('化用命中后仍走了普通字卡或打字替换');
          var tagRow = buildMsgRow(last);
          var tagEl = tagRow.querySelector('.ins-tag');
          if (!tagEl || tagEl.textContent.indexOf('💡 化用了你') === -1 || tagEl.textContent.indexOf('聊天') === -1) {
            throw new Error('化用气泡没有显示来源小字');
          }

          // 语音优先：有语音分支时不用化用、也不累计次数
          voiceLibrary[cC.id] = [{ audioId: 'aud_sc', duration: 1, text: '语音' }];
          Math.random = function () { return 0.1; };
          window._simulateReplyLockUntil = 0;
          simulateReply(cC.id, null, {});
          setTimeout(function () {
            try {
              var got2 = messagesByContact[cC.id] || [];
              var last2 = got2[got2.length - 1];
              if (!last2 || !last2.voice || last2.voice.audioId !== 'aud_sc') {
                throw new Error('语音没有优先于化用');
              }
              if (rC.items[0].u !== 1) throw new Error('语音分支仍累计了化用次数');

              // 表情包优先：抽到表情包时不化用，正文走普通字卡，随后补发表情
              voiceLibrary[cC.id] = [];
              stickerLibrary = [{ url: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==' }];
              settings.emojiMixEnabled = true;
              pinyinCall = false; englishCall = false; pickCall = false;
              var got2Len = got2.length;
              Math.random = function () { return 0.1; };
              window._simulateReplyLockUntil = 0;
              simulateReply(cC.id, null, {});
              setTimeout(function () {
                try {
                  var got3 = messagesByContact[cC.id] || [];
                  var textMsg = null, stickerMsg = null;
                  for (var gi = got2Len; gi < got3.length; gi++) {
                    if (got3[gi].text) textMsg = got3[gi];
                    if (got3[gi].image && got3[gi].isSticker) stickerMsg = got3[gi];
                  }
                  if (!textMsg || textMsg.text !== '普通字卡' || textMsg.inspire) {
                    throw new Error('表情包分支没有走普通字卡或仍触发了化用');
                  }
                  if (!pickCall) throw new Error('表情包分支没有走普通字卡抽取');
                  if (!stickerMsg) throw new Error('表情包没有照常补发');
                  if (rC.items[0].u !== 1) throw new Error('表情包分支仍累计了化用次数');
                  resolve({ status: 'pass', detail: '默认关闭、逐梦角开关、采集去重、化用来源与优先、主字卡改删与回收站、主动理卡与确认开启均正常' });
                } catch (e3) { reject(e3); }
              }, 80);
            } catch (e2) { reject(e2); }
          }, 80);
        } catch (e) { reject(e); }
      }, 80);
    });
  }).then(null, _scFlowFail);
}

function _scCheckMood() {
  var need = ['moodAttach', 'moodTriggerEmotionChain', 'moodProcessRecalls', 'moodDropRecalls',
    'moodRoleData', 'moodBuildGroups', 'moodTabHtml', 'moodBindTab', 'moodPurgeContact',
    'moodAddCustom', 'moodEditCustom', 'moodDeleteCustom', 'moodToggleCardDisabled',
    'moodChipsHtml', 'moodBindRow', 'moodStartup', 'moodCatchup', 'normalizeMoodData'];
  if (need.some(function (k) { return typeof window[k] !== 'function'; })) {
    return { status: 'fail', detail: '情绪字卡模块未加载' };
  }
  if (typeof window.__mood !== 'object' || !window.__mood) {
    return { status: 'fail', detail: '情绪字卡桥接对象未导出' };
  }
  if (typeof MX_MOOD_DATA !== 'object' || !MX_MOOD_DATA) {
    return { status: 'fail', detail: '情绪字卡内置卡池数据未加载' };
  }
  if (typeof BACKUP_TOP_KEYS === 'undefined' || BACKUP_TOP_KEYS.indexOf('moodData') === -1) {
    return { status: 'fail', detail: '情绪字卡存档未纳入完整备份' };
  }
  return _scSandbox(function (api) {
    var now = Date.now();
    function mkContact(id, name) {
      return { id: id, name: name, type: 'dream', unread: 0, lastTime: now };
    }
    var cA = mkContact('__sc_c_mood_a', '自检情绪A');
    var cB = mkContact('__sc_c_mood_b', '自检情绪B');
    var cC = mkContact('__sc_c_mood_c', '自检情绪C');
    var g = { id: '__sc_c_mood_g', name: '自检情绪群', type: 'group', members: [cA.id, cB.id, cC.id], unread: 0, lastTime: now };
    contacts = [cA, cB, cC, g];
    activeContactId = cB.id;
    messagesByContact[cA.id] = [];
    messagesByContact[cB.id] = [];
    messagesByContact[cC.id] = [];
    messagesByContact[g.id] = [];
    api.stash(window, 'replyPool', ['基础字卡']);
    api.stash(window, 'voiceLibrary', {});
    settings.readReceiptEnabled = false;
    settings.partnerRecallEnabled = false;
    settings.pokeEnabled = false;
    settings.autoSendEnabled = false;
    Math.random = function () { return 0.5; };

    // 1) 默认值 / 归一化 / 内置数据完整
    if (!moodData || typeof moodData !== 'object') throw new Error('情绪字卡初始数据结构不正确');
    if (Object.keys(moodData.roles).length !== 0) throw new Error('情绪字卡默认应全部关闭');
    if (moodRoleData(cA.id, false) !== null) throw new Error('未开启的梦角不应自动生成设置');
    var defRole = moodRoleData(cA.id, true);
    if (defRole.on !== false || defRole.prob !== 70 || defRole.recallProb !== 25 ||
        !defRole.mood || !defRole.heart || !defRole.intent) {
      throw new Error('情绪字卡首次开启默认值不是渡念默认（关 / 70% / 25% / 三类全开）');
    }
    if (moodTriggerEmotionChain(defRole) !== null) throw new Error('默认关闭时不应触发情绪链');
    if (moodBuiltinCount('mood') !== 209 || moodBuiltinCount('heart') !== 71 ||
        moodBuiltinCount('intent') !== 43) {
      throw new Error('情绪字卡内置卡数量不正确：' + moodBuiltinCount('mood') + '/' + moodBuiltinCount('heart') + '/' + moodBuiltinCount('intent'));
    }
    var spCount = 0;
    (MX_MOOD_DATA.specialHeart || []).forEach(function (gr) { spCount += (gr.cards || []).length; });
    if (spCount !== 16) throw new Error('心意特殊卡数量不正确：' + spCount);
    if (moodBuildGroups(null, 'mood').length !== 11 || moodBuildGroups(null, 'heart').length !== 9 ||
        moodBuildGroups(null, 'intent').length !== 8) {
      throw new Error('内置分组数量不正确');
    }
    var sample = normalizeMoodData({
      roles: { r1: { on: true, mood: false, heart: true, intent: false, prob: 33, recallProb: 0, streak: 2, streakAt: 123,
        custom: { mood: ['a', 'a', '  '], heart: [], intent: [] }, customOff: { mood: { a: 1 }, heart: {}, intent: {} } } },
      base: { custom: { mood: ['b'], heart: [], intent: [] }, off: { mood: { x: 1 }, heart: {}, intent: {} }, customOff: { mood: {}, heart: {}, intent: {} } },
      recalls: [{ chatId: 'c1', msgId: 5, at: 999 }], chatCount: 7, specialLast: 5, heartHistory: [{ content: 'h', group: 'g' }]
    });
    if (sample.roles.r1.on !== true || sample.roles.r1.mood !== false || sample.roles.r1.prob !== 33 ||
        sample.roles.r1.recallProb !== 0 || sample.roles.r1.custom.mood.length !== 1 ||
        sample.recalls.length !== 1 || sample.chatCount !== 7 || sample.heartHistory.length !== 1 ||
        sample.base.off.mood.x !== 1) {
      throw new Error('情绪字卡存档归一化不正确');
    }
    var garbage = normalizeMoodData(null);
    if (garbage.roles && Object.keys(garbage.roles).length !== 0 || garbage.recalls.length !== 0 ||
        garbage.chatCount !== 0 || garbage.base.custom.mood.length !== 0) {
      throw new Error('情绪字卡空存档默认值不正确');
    }

    // 2) 基础库自定义 / 停用 / 编辑删除 / 与专属池隔离
    if (moodAddCustom(null, 'mood', '基础自制一') !== true) throw new Error('基础自定义添加失败');
    if (moodAddCustom(null, 'mood', '基础自制一') !== false) throw new Error('基础自定义没有去重');
    if (moodAddCustom(null, 'mood', '基础自制二') !== true) throw new Error('基础自定义第二条添加失败');
    if (moodEffectiveCount(null, 'mood') !== 211) throw new Error('基础自定义没有进入基础卡池');
    // 内置停用（按内容）只移除命中内容，可恢复
    var builtinText = MX_MOOD_DATA.mood[0].cards[0].content;
    moodToggleCardDisabled(null, 'mood', builtinText, true);
    if (moodBuildGroups(null, 'mood').some(function (gr) {
      return gr.cards.some(function (c) { return c.content === builtinText; });
    })) throw new Error('停用的内置情绪卡仍在卡池里');
    moodToggleCardDisabled(null, 'mood', builtinText, true);
    if (!moodBuildGroups(null, 'mood').some(function (gr) {
      return gr.cards.some(function (c) { return c.content === builtinText; });
    })) throw new Error('重新启用内置情绪卡失败');
    // 自定义停用：关掉后不进卡池
    moodToggleCardDisabled(null, 'mood', '基础自制一', false);
    if (moodEffectiveCount(null, 'mood') !== 210) throw new Error('停用自定义卡后卡池数不正确');
    // 编辑时保留停用状态并迁移 key，拒绝重复
    if (moodEditCustom(null, 'mood', '基础自制一', '基础自制改') !== true) throw new Error('编辑基础自定义失败');
    if (!moodData.base.customOff.mood['基础自制改'] || moodData.base.customOff.mood['基础自制一']) {
      throw new Error('编辑已停用的自定义卡没有迁移停用标记');
    }
    if (moodEditCustom(null, 'mood', '基础自制改', '基础自制二') !== false) throw new Error('编辑自定义卡没有拦住重复内容');
    if (moodDeleteCustom(null, 'mood', '基础自制二') !== true || moodDeleteCustom(null, 'mood', '基础自制改') !== true) {
      throw new Error('删除基础自定义失败');
    }
    if (moodData.base.custom.mood.length !== 0 || moodData.base.customOff.mood['基础自制改']) {
      throw new Error('删除基础自定义后残留数据');
    }
    // 专属卡只进这一位梦角的卡池
    if (defRole.on) throw new Error('添加专属卡不应自动开启');
    moodAddCustom(cA.id, 'mood', 'A专属情绪');
    if (moodEffectiveCount(cA.id, 'mood') !== 210) throw new Error('专属自定义卡没有进入该梦角卡池');
    if (moodEffectiveCount(cB.id, 'mood') !== 209) throw new Error('A 的专属卡泄漏到其他梦角卡池');
    moodToggleCardDisabled(cA.id, 'mood', 'A专属情绪', false);
    if (moodEffectiveCount(cA.id, 'mood') !== 209) throw new Error('停用专属自定义卡失败');
    moodToggleCardDisabled(cA.id, 'mood', 'A专属情绪', false);
    if (moodEffectiveCount(cA.id, 'mood') !== 210) throw new Error('重新启用专属自定义卡失败');

    // 3) 三级抽取链：确定性 / 门控 / 概率 0 / 连续触发衰减 / 特殊心意 / 梦角隔离
    Math.random = function () { return 0; };
    defRole.on = true;
    defRole.prob = 100;
    defRole.recallProb = 0;
    var chain = moodTriggerEmotionChain(defRole);
    if (!chain || chain.length !== 3) throw new Error('情绪链没有按 情绪→心意→意图 抽出三张：' + (chain && chain.length));
    if (chain[0].type !== 'mood' || chain[1].type !== 'heart' || chain[2].type !== 'intent') {
      throw new Error('情绪链顺序不正确');
    }
    for (var ci = 0; ci < chain.length; ci++) {
      if (!chain[ci].content || typeof chain[ci].content !== 'string') throw new Error('情绪链卡片内容为空');
    }
    if (defRole.streak !== 1 || !(defRole.streakAt > 0)) throw new Error('连续触发计数没有累计');
    if (moodData.heartHistory.length !== 1 || moodData.heartHistory[0].content !== chain[1].content) {
      throw new Error('心意历史没有记录');
    }
    // 情绪字卡总门控：mood 关闭 → 整条链不触发
    defRole.mood = false;
    if (moodTriggerEmotionChain(defRole) !== null) throw new Error('关闭情绪字卡类型后仍触发了情绪链');
    defRole.mood = true;
    // 概率拖到 0 就是 0%，不能回落成默认 70；情绪卡不触发，但后面的心意 / 意图卡仍按各自 40% 独立抽取
    defRole.prob = 0;
    defRole.streak = 0; defRole.streakAt = 0;
    var zeroChain = moodTriggerEmotionChain(defRole);
    if (zeroChain && zeroChain.some(function (c) { return c.type === 'mood'; })) {
      throw new Error('情绪卡概率 0% 时仍然抽到了情绪卡');
    }
    if (zeroChain && zeroChain.length !== 2) throw new Error('情绪卡 0% 时后续心意 / 意图链异常');
    Math.random = function () { return 0.5; }; // 50% >= 40%，心意 / 意图也不命中
    if (moodTriggerEmotionChain(defRole) !== null) throw new Error('概率 0% 时仍然触发了字卡链');
    Math.random = function () { return 0; };
    defRole.prob = 100;
    // 连续触发衰减：streak=4 且 10 分钟内，概率为 29%
    defRole.streak = 4; defRole.streakAt = Date.now();
    Math.random = function () { return 0.5; }; // 50% < 29% 为否
    if (moodTriggerEmotionChain(defRole) !== null) throw new Error('连续触发衰减没有生效');
    if (defRole.streak !== 4) throw new Error('未命中时连续触发计数不应增加');
    // 超过 10 分钟自动清零
    defRole.streakAt = Date.now() - 11 * 60000;
    Math.random = function () { return 0; };
    if (!moodTriggerEmotionChain(defRole)) throw new Error('衰减计数过期后没有恢复触发');
    if (defRole.streak !== 1) throw new Error('衰减计数过期后没有重置');
    // 三类开关各自生效：只开情绪 → 只出情绪卡
    var roleB = moodRoleData(cB.id, true);
    roleB.on = true; roleB.prob = 100; roleB.recallProb = 0;
    roleB.mood = true; roleB.heart = false; roleB.intent = false;
    Math.random = function () { return 0; };
    var aStreakBefore = defRole.streak;
    var chainB = moodTriggerEmotionChain(roleB);
    if (!chainB || chainB.length !== 1 || chainB[0].type !== 'mood') throw new Error('关闭心意 / 意图后仍抽出其他卡');
    if (defRole.streak !== aStreakBefore) throw new Error('触发 B 的情绪链影响了 A 的连续计数');
    // 特殊心意卡：聊天计数 >=20、超过一天未触发、命中 5%
    moodData.chatCount = 20;
    moodData.specialLast = 0;
    moodData.heartHistory = [];
    roleB.heart = true; roleB.intent = false;
    var specialSet = [];
    MX_MOOD_DATA.specialHeart.forEach(function (gr) { (gr.cards || []).forEach(function (c) { specialSet.push(c.content); }); });
    Math.random = function () { return 0; };
    var spChain = moodTriggerEmotionChain(roleB);
    if (!spChain || spChain.length !== 2 || spChain[1].type !== 'heart' || spChain[1].rarity !== 'special' ||
        spChain[1].isSpecial !== true || specialSet.indexOf(spChain[1].content) === -1) {
      throw new Error('特殊心意卡没有按条件触发');
    }
    if (!(moodData.specialLast > 0) || moodData.heartHistory.length !== 1) throw new Error('特殊心意卡没有记录冷却 / 历史');
    // 冷却期内不再触发特殊心意
    var spLast = moodData.specialLast;
    moodData.chatCount = 20;
    moodData.heartHistory = [];
    roleB.heart = true; roleB.intent = false; roleB.streak = 0; roleB.streakAt = 0;
    var spChain2 = moodTriggerEmotionChain(roleB);
    if (!spChain2 || spChain2.length < 2 || spChain2[1].isSpecial) throw new Error('特殊心意冷却期内再次触发');
    moodData.chatCount = 0;
    moodData.specialLast = 0;
    moodData.heartHistory = [];

    // 4) 挂载规则：仅梦角普通文字；跳过学语 / 拼音 / 英文 / 图片 / 语音 / 状态等
    function partnerMsg(id, extra) {
      var m = { id: id, contactId: cA.id, sender: 'partner', text: '普通文字', type: 'normal', timestamp: Date.now() };
      if (extra) Object.keys(extra).forEach(function (k) { m[k] = extra[k]; });
      return m;
    }
    defRole.on = true; defRole.mood = true; defRole.heart = true; defRole.intent = true;
    defRole.prob = 100; defRole.recallProb = 100; defRole.streak = 0; defRole.streakAt = 0;
    Math.random = function () { return 0.5; };
    var countBefore = moodData.chatCount;
    var skipCases = [
      ['用户消息', partnerMsg(76001, { sender: 'user' })],
      ['图片消息', partnerMsg(76002, { image: 'data:image/png;base64,AAAA' })],
      ['语音消息', partnerMsg(76003, { voice: { audioId: 'x', duration: 1 } })],
      ['系统消息', partnerMsg(76004, { type: 'system' })],
      ['学语化用', partnerMsg(76005, { inspire: { id: 'i1', src: 'chat', ts: now } })],
      ['拼音打字', partnerMsg(76006, { pinyinTyping: true })],
      ['英文打字', partnerMsg(76007, { englishTyping: true })],
      ['空文本', partnerMsg(76008, { text: '   ' })]
    ];
    skipCases.forEach(function (it) {
      if (moodAttach(it[1], cA.id) !== null || (it[1].mxCards && it[1].mxCards.length)) {
        throw new Error(it[0] + '不应挂载情绪字卡');
      }
    });
    if (moodData.chatCount !== countBefore) throw new Error('不应计入聊天计数的消息被计数了');
    // 群聊：只对存在的群成员消息生效，且按发送者读取各自开关
    var gx = { id: 76101, contactId: g.id, sender: 'partner', senderId: cC.id, text: '群里的消息', type: 'normal', timestamp: Date.now() };
    if (moodAttach(gx, g.id) !== null) throw new Error('未开启梦角的群消息不应挂载');
    if (moodData.chatCount !== countBefore + 1) throw new Error('群成员普通文字消息没有计入聊天计数');
    var gMissing = { id: 76102, contactId: g.id, sender: 'partner', text: '没发送者', type: 'normal', timestamp: Date.now() };
    var gNotMember = { id: 76103, contactId: g.id, sender: 'partner', senderId: '__sc_not_member', text: '不是成员', type: 'normal', timestamp: Date.now() };
    if (moodAttach(gMissing, g.id) !== null || moodAttach(gNotMember, g.id) !== null) {
      throw new Error('群聊缺少发送者 / 非群成员消息不应挂载');
    }
    if (moodData.chatCount !== countBefore + 1) throw new Error('群聊无效发送者消息不应计入聊天计数');
    Math.random = function () { return 0; };
    roleB.recallProb = 0;
    roleB.mood = true; roleB.heart = false; roleB.intent = false;
    roleB.streak = 0; roleB.streakAt = 0;
    var gx2 = { id: 76104, contactId: g.id, sender: 'partner', senderId: cB.id, text: 'B 在群里说话', type: 'normal', timestamp: Date.now() };
    var gCards = moodAttach(gx2, g.id);
    if (!gCards || gCards.length !== 1 || gCards[0].type !== 'mood') throw new Error('群聊开启梦角消息没有按本人设置挂载');
    if (!gx2.mxCards || gx2.mxCards[0].content !== gCards[0].content) throw new Error('群聊情绪字卡没有写入消息');
    // 单聊通过 addMessage 挂载（覆盖回复 / 主动 / 离线补投统一入口）
    Math.random = function () { return 0.5; };
    defRole.recallProb = 100;
    var msgIn = partnerMsg(77001, {});
    addMessage(msgIn);
    if (!msgIn.mxCards || !msgIn.mxCards.length) throw new Error('addMessage 没有给梦角文字消息挂载情绪字卡');
    if (msgIn.mxCards.some(function (c) { return !c.type || !MOOD_TYPE_NAME[c.type] || typeof c.content !== 'string' || !c.content || Object.keys(c).length !== 2; })) {
      throw new Error('消息里的情绪字卡结构不正确');
    }
    if (moodAttach(msgIn, cA.id) !== null) throw new Error('已挂载的消息不应重复挂载');
    if (moodData.recalls.length !== 1) throw new Error('达到撤回概率时没有安排撤回');
    var rc0 = moodData.recalls[0];
    if (String(rc0.chatId) !== cA.id || String(rc0.msgId) !== '77001' ||
        rc0.at < now + 60000 - 5 || rc0.at > now + 180000 + 50) {
      throw new Error('撤回排期时间不在 1~3 分钟内');
    }

    // 5) 撤回流程：未到期保留 / 到期撤回 / 气泡占位展开 / 过期或消息删除自动丢弃
    var n1 = moodProcessRecalls(false, now + 1000);
    if (n1 !== 0 || moodData.recalls.length !== 1) throw new Error('未到期的撤回被提前执行');
    var n2 = moodProcessRecalls(false, rc0.at + 1);
    if (n2 !== 1 || msgIn.retractedMood !== true || moodData.recalls.length !== 0) {
      throw new Error('到期撤回没有执行或排期未清理');
    }
    var retRow = buildMsgRow(msgIn);
    if (retRow.querySelectorAll('.mood-chip').length !== 0) throw new Error('撤回后仍直接显示小字卡');
    var tog = retRow.querySelector('.mood-retract-toggle');
    var det = retRow.querySelector('.mood-retract-detail');
    if (!tog || !det || tog.textContent.indexOf('TA撤回了 ' + msgIn.mxCards.length + ' 条情绪字卡') === -1) {
      throw new Error('撤回占位文案不正确');
    }
    if (!det.hasAttribute('hidden')) throw new Error('撤回详情默认应折叠');
    if (det.textContent.indexOf('（已撤回）') === -1 || det.textContent.indexOf(msgIn.mxCards[0].content) === -1) {
      throw new Error('撤回详情没有列出原文');
    }
    tog.click();
    if (det.hasAttribute('hidden') || tog.getAttribute('aria-expanded') !== 'true') throw new Error('点击占位无法展开撤回原文');
    tog.click();
    if (!det.hasAttribute('hidden')) throw new Error('再次点击占位无法收起');
    // 正常小字卡渲染
    var plain = partnerMsg(77002, {});
    plain.mxCards = [
      { type: 'mood', content: '开心' }, { type: 'heart', content: '抱抱' }, { type: 'intent', content: '想聊聊' }
    ];
    var plainRow = buildMsgRow(plain);
    var chipEls = plainRow.querySelectorAll('.mood-chip');
    if (chipEls.length !== 3 || chipEls[0].textContent.indexOf('情绪') === -1 ||
        chipEls[0].textContent.indexOf('开心') === -1 || chipEls[1].textContent.indexOf('心意') === -1 ||
        chipEls[2].textContent.indexOf('交流意图') === -1) {
      throw new Error('气泡内小字卡渲染不正确');
    }
    // 撤回概率 0：不排撤回
    defRole.recallProb = 0;
    Math.random = function () { return 0; };
    var msgNoRecall = partnerMsg(77003, {});
    addMessage(msgNoRecall);
    if (!msgNoRecall.mxCards || !msgNoRecall.mxCards.length) throw new Error('概率 0 撤回不应影响小字卡挂载');
    if (moodData.recalls.length !== 0) throw new Error('撤回概率 0% 时不应安排撤回');
    // 删除消息 / 清空聊天立刻丢弃排期
    defRole.recallProb = 100;
    var msgDrop = partnerMsg(77004, {});
    addMessage(msgDrop);
    if (moodData.recalls.length !== 1) throw new Error('删除前应有一条撤回排期');
    if (moodDropRecalls(cA.id, msgDrop.id) !== 1 || moodData.recalls.length !== 0) throw new Error('删除消息没有丢弃撤回排期');
    var msgDrop2 = partnerMsg(77005, {});
    addMessage(msgDrop2);
    if (moodDropRecalls(cA.id) !== 1 || moodData.recalls.length !== 0) throw new Error('清空聊天没有丢弃撤回排期');
    // 消息已不存在 / 会话已不存在 → 处理时丢弃且不报错
    var msgGone = partnerMsg(77006, {});
    addMessage(msgGone);
    messagesByContact[cA.id] = messagesByContact[cA.id].filter(function (m) { return m.id !== 77006; });
    if (moodProcessRecalls(false, Date.now() + 10 * 60000) !== 0 || moodData.recalls.length !== 0) {
      throw new Error('消息已删除后撤回排期没有自动丢弃');
    }
    moodData.recalls.push({ chatId: '__sc_gone_chat', msgId: 1, at: Date.now() - 1000 });
    moodProcessRecalls(false, Date.now() + 10 * 60000);
    if (moodData.recalls.length !== 0) throw new Error('会话已删除后撤回排期没有自动丢弃');
    // 启动补撤（force）会忽略时间立刻撤退并保留在消息上
    var msgForce = partnerMsg(77007, {});
    messagesByContact[cA.id].push(msgForce);
    moodData.recalls.push({ chatId: cA.id, msgId: msgForce.id, at: Date.now() + 120000 });
    // 直接挂上卡片，验证 force 补撤
    msgForce.mxCards = [{ type: 'mood', content: '强制撤回测试' }];
    if (moodProcessRecalls(true) !== 1 || msgForce.retractedMood !== true) throw new Error('启动补撤没有强制撤回遗留排期');

    // 6) 字卡库「情绪」分页与开关 / 试触发
    if (!cardTabList('base').some(function (t) { return t[0] === 'mood' && t[1] === '情绪'; }) ||
        !cardTabList('pool').some(function (t) { return t[0] === 'mood' && t[1] === '情绪'; })) {
      throw new Error('字卡库缺少「情绪」分页');
    }
    var baseHtml = moodTabHtml(null);
    if (baseHtml.indexOf('基础库') === -1 || baseHtml.indexOf('@言序') === -1 || baseHtml.indexOf('内容管理') === -1) {
      throw new Error('基础库情绪页内容不完整（缺少卡池管理或署名）');
    }
    var roleHtml = moodTabHtml(cB.id);
    if (roleHtml.indexOf('情绪字卡') === -1 || roleHtml.indexOf('mood-role-on') === -1 ||
        roleHtml.indexOf('mood-prob') === -1 || roleHtml.indexOf('mood-recall') === -1 ||
        roleHtml.indexOf('mood-test-btn') === -1 || roleHtml.indexOf('@言序') === -1 ||
        roleHtml.indexOf('checked') === -1) {
      throw new Error('专属库情绪页内容不完整');
    }
    if (moodTabHtml('__sc_no_such_contact').indexOf('先选择一位梦角') === -1) throw new Error('不存在的梦角情绪页没有兜底');
    var uiBox = document.createElement('div');
    document.body.appendChild(uiBox);
    try {
      var rerenderCount = 0;
      var rerender = function () { rerenderCount++; };
      uiBox.innerHTML = moodTabHtml(null);
      moodBindTab(uiBox, null, rerender);
      uiBox.querySelector('#mood-add-kind').value = 'heart';
      uiBox.querySelector('#mood-add-text').value = '界面新增心意';
      uiBox.querySelector('#mood-add-btn').click();
      if (moodData.base.custom.heart.indexOf('界面新增心意') === -1) throw new Error('基础库情绪页添加按钮无效');
      // 搜索只刷新列表并过滤
      var searchEl = uiBox.querySelector('#mood-search');
      searchEl.value = '界面新增心意';
      searchEl.dispatchEvent(new Event('input'));
      var mgrHtml = uiBox.querySelector('#mood-mgr').innerHTML;
      if (mgrHtml.indexOf('界面新增心意') === -1) throw new Error('情绪页搜索没有显示匹配的自定义卡');
      // 删除按钮（事件委托）
      var delBtn = null;
      Array.prototype.forEach.call(uiBox.querySelectorAll('[data-mood-act="del"]'), function (b) {
        if (b.getAttribute('data-mood-kind') === 'heart' && b.getAttribute('data-mood-text') === '界面新增心意') delBtn = b;
      });
      if (!delBtn) throw new Error('情绪页搜索后缺少自定义卡删除按钮');
      delBtn.click();
      if (moodData.base.custom.heart.indexOf('界面新增心意') !== -1) throw new Error('情绪页删除按钮无效');

      // 专属页：开关 / 试触发
      uiBox.innerHTML = moodTabHtml(cB.id);
      moodBindTab(uiBox, cB.id, rerender);
      var onCb = uiBox.querySelector('#mood-role-on');
      if (!onCb || !onCb.checked) throw new Error('专属页开关未反映当前开启状态');
      onCb.checked = false;
      onCb.dispatchEvent(new Event('change'));
      if (roleB.on !== false) throw new Error('专属页关闭开关无效');
      var onCb2 = uiBox.querySelector('#mood-role-on');
      onCb2.checked = true;
      onCb2.dispatchEvent(new Event('change'));
      if (roleB.on !== true) throw new Error('专属页开启开关无效');
      // 概率滑条
      var probEl = uiBox.querySelector('#mood-prob');
      probEl.value = '55';
      probEl.dispatchEvent(new Event('input'));
      if (roleB.prob !== 55) throw new Error('情绪卡概率滑条无效');
      probEl.dispatchEvent(new Event('change'));
      // 试触发：临时强制命中，不改动画线设置与连续计数
      roleB.prob = 0; // 即使线上概率为 0，试触发也应能抽到
      roleB.heart = true; roleB.intent = true; roleB.mood = true;
      roleB.streak = 3; roleB.streakAt = 0;
      uiBox.innerHTML = moodTabHtml(cB.id);
      moodBindTab(uiBox, cB.id, rerender);
      Math.random = function () { return 0; };
      uiBox.querySelector('#mood-test-btn').click();
      var outEl = uiBox.querySelector('#mood-test-out');
      if (!outEl || outEl.style.display === 'none' || outEl.querySelectorAll('.mood-chip').length < 1) {
        throw new Error('试触发没有显示情绪字卡');
      }
      if (roleB.on !== true || roleB.prob !== 0 || roleB.streak !== 3 || roleB.streakAt !== 0) {
        throw new Error('试触发改动了已保存的开关 / 概率 / 连续计数');
      }
      if (moodData.recalls.length !== 0) throw new Error('试触发不应安排撤回排期');
    } finally {
      if (uiBox.parentNode) uiBox.parentNode.removeChild(uiBox);
    }

    // 7) 删除梦角清理专属设置与排期；其他梦角不受影响
    moodAddCustom(cA.id, 'heart', 'A专属待删');
    messagesByContact[cA.id].push(partnerMsg(77999, { mxCards: [{ type: 'mood', content: 'x' }] }));
    moodData.recalls.push({ chatId: cA.id, msgId: 77999, at: Date.now() + 120000 });
    moodPurgeContact(cA.id);
    if (moodData.roles[cA.id]) throw new Error('删除梦角没有清理其情绪字卡专属设置');
    if (moodData.recalls.some(function (r) { return String(r.chatId) === cA.id; })) {
      throw new Error('删除梦角没有清理其撤回排期');
    }
    if (!moodData.roles[cB.id]) throw new Error('删除 A 误删了 B 的情绪字卡设置');

    // 8) 持久化 / 备份字段归一化后不丢
    var roundtrip = normalizeMoodData(JSON.parse(JSON.stringify(moodData)));
    if (!roundtrip.roles[cB.id] || roundtrip.roles[cB.id].prob !== roleB.prob ||
        roundtrip.roles[cB.id].heart !== roleB.heart ||
        roundtrip.base.custom.heart.length !== moodData.base.custom.heart.length) {
      throw new Error('情绪字卡数据序列化 / 归一化后丢失');
    }

    return {
      status: 'pass',
      detail: '内置 209/71/43+16 张、三级链与概率衰减、逐梦角开关独立、只挂普通文字、学语/拼音/英文/图片/语音跳过、撤回 1~3 分钟与占位展开、备份与删除清理均正常'
    };
  }).then(null, _scFlowFail);
}

function _scCheckReverseQuestionnaire() {
  if (typeof receivePartnerReverseQuestionnaire !== 'function' ||
      typeof _naActivitySpec !== 'function' || typeof _partnerActivities === 'undefined') {
    return { status: 'fail', detail: '反向问卷或伙伴活动模块未加载' };
  }
  var spec = null;
  _partnerActivities.forEach(function (a) {
    if (a && a.key === 'reverse-questionnaire') spec = a;
  });
  if (!spec || typeof spec.nextAt !== 'function' || typeof spec.chance !== 'function') {
    return { status: 'fail', detail: '反向问卷没有登记为梦角主动活动，真机永远不会主动发' };
  }
  var naSpec = null;
  try { naSpec = _naActivitySpec('reverse-questionnaire'); } catch (e) {}
  if (!naSpec || naSpec.kind !== 'reverse-questionnaire') {
    return { status: 'fail', detail: '后台原生通知缺少反向问卷配置，切到后台后收不到' };
  }
  return _scSandbox(function () {
    var now = Date.now();
    function mkContact(id, name) {
      return { id: id, name: name, type: 'dream', unread: 0, lastTime: now };
    }
    var c1 = mkContact('__sc_c_rq1', '自检问卷1');
    var c2 = mkContact('__sc_c_rq2', '自检问卷2');
    contacts = [c1, c2];
    activeContactId = c1.id;
    messagesByContact[c1.id] = [
      { id: 'rq_m1', contactId: c1.id, sender: 'user', text: '今天好累呀', image: null, voice: null, timestamp: now - 120000, status: 'read', type: 'normal' },
      { id: 'rq_m2', contactId: c1.id, sender: 'partner', text: '那早点休息，我陪着你', image: null, voice: null, timestamp: now - 60000, status: 'read', type: 'normal' }
    ];
    messagesByContact[c2.id] = [
      { id: 'rq2_m1', contactId: c2.id, sender: 'user', text: '周末想去看电影', image: null, voice: null, timestamp: now - 120000, status: 'read', type: 'normal' },
      { id: 'rq2_m2', contactId: c2.id, sender: 'partner', text: '好呀，我陪你', image: null, voice: null, timestamp: now - 60000, status: 'read', type: 'normal' }
    ];
    contactReplyPools[c1.id] = ['我在'];
    contactReplyPools[c2.id] = ['我在'];
    settings.reverseQuestionnaireEnabled = true;

    // 首次排期：firstAt 应明显早于后续 nextAt，避免装好后几个小时都没动静
    Math.random = function () { return 0.5; };
    partnerActivityTick();
    var st1 = partnerActivities[c1.id] && partnerActivities[c1.id]['reverse-questionnaire'];
    if (!(st1 > now)) throw new Error('反向问卷没有首次排期');
    var firstDelta = st1 - now;

    Math.random = function () { return 0; };
    var firstMin = (typeof spec.firstAt === 'function') ? (spec.firstAt() - Date.now()) : 0;
    var nextMin = spec.nextAt() - Date.now();
    if (!(firstMin > 0 && firstMin <= 25 * 60000)) {
      throw new Error('首次检查时间过远：约 ' + Math.round(firstMin / 60000) + ' 分钟');
    }
    if (!(nextMin >= 25 * 60000)) {
      throw new Error('后续检查间隔异常：约 ' + Math.round(nextMin / 60000) + ' 分钟');
    }
    if (!(Number(spec.chance(c1)) > 0)) throw new Error('主动触发概率为 0');

    partnerActivities[c1.id]['reverse-questionnaire'] = Date.now() - 1;
    var fired = partnerActivityTick();
    if (!fired || fired.indexOf(c1.name + ':reverse-questionnaire') === -1) {
      throw new Error('到期后反向问卷没有触发');
    }
    if (!(partnerActivities[c1.id]['reverse-questionnaire'] > Date.now())) {
      throw new Error('触发后没有重新排期');
    }

    return new Promise(function (resolve) {
      setTimeout(function () {
        try {
          var cards = (messagesByContact[c1.id] || []).filter(function (m) {
            return m && m.type === 'reverse-questionnaire' && m.sender === 'partner';
          });
          if (cards.length !== 1) throw new Error('触发后没有生成问卷卡片');
          if (!Array.isArray(cards[0].rqQuestions) || !cards[0].rqQuestions.length) {
            throw new Error('问卷卡片没有题目');
          }
          var viaNative = receivePartnerReverseQuestionnaire(c2.id, Date.now());
          if (!viaNative || viaNative.type !== 'reverse-questionnaire') {
            throw new Error('后台通知补投没有生成问卷卡片');
          }
          var dup = receivePartnerReverseQuestionnaire(c2.id, Date.now());
          if (dup !== null) throw new Error('后台补投没有去重');
          resolve({
            status: 'pass',
            detail: '首次约 ' + Math.round((firstDelta / 60000) * 10) / 10 + ' 分钟后检查；到期触发、后台补投与去重均正常'
          });
        } catch (e) {
          resolve(_scFlowFail(e));
        }
      }, 1050);
    });
  }).then(null, _scFlowFail);
}

function _scCheckCheckin() {
  var need = ['triggerPartnerCheckin', 'receivePartnerCheckin', 'checkinPurgeContact',
    'openCheckinModal', 'checkinCloseModal', 'normalizeCheckinRecords', 'normalizeCheckinPhrases'];
  if (need.some(function (k) { return typeof window[k] !== 'function'; })) {
    return { status: 'fail', detail: '查岗模块未加载' };
  }
  var actDef = null;
  try {
    (_partnerActivities || []).forEach(function (a) {
      if (a && a.key === 'checkin') actDef = a;
    });
  } catch (e) {}
  if (!actDef || typeof actDef.run !== 'function' || typeof actDef.enabled !== 'function'
      || typeof actDef.nextAt !== 'function' || typeof actDef.firstAt !== 'function') {
    return { status: 'fail', detail: '查岗没有登记为梦角主动活动，真机不会主动来查岗' };
  }
  var spec = (typeof _naActivitySpec === 'function') ? _naActivitySpec('checkin') : null;
  if (!spec || spec.kind !== 'checkin' || !spec.text) {
    return { status: 'fail', detail: '查岗缺少后台通知规格' };
  }
  if (DEFAULT_SETTINGS.partnerCheckinEnabled !== true) {
    return { status: 'fail', detail: '默认设置里缺少 partnerCheckinEnabled' };
  }
  if (typeof BACKUP_TOP_KEYS !== 'undefined'
      && (BACKUP_TOP_KEYS.indexOf('checkinRecords') === -1 || BACKUP_TOP_KEYS.indexOf('checkinPhrases') === -1)) {
    return { status: 'fail', detail: '整机备份没有包含查岗记录或查岗语' };
  }
  var normRecs = normalizeCheckinRecords([
    { id: 'x1', cid: 'c1', dir: 'me', at: 1000, status: '在摸鱼' },
    { id: 'x2', cid: 'c1', dir: 'ta', at: 2000, prompt: '在干嘛', answer: '在家', reply: '好' },
    { id: 'x3', cid: 'c1', dir: 'me', at: 3000, status: '' },
    { id: 'x4', cid: '', dir: 'ta', at: 4000, answer: '漏了 cid' }
  ]);
  if (normRecs.length !== 2) return { status: 'fail', detail: '查岗记录规范化没有过滤掉无效条目' };
  var normPh = normalizeCheckinPhrases(['  你好  ', '你好', '  ', '再见']);
  if (normPh.length !== 2 || normPh[0] !== '你好' || normPh[1] !== '再见') {
    return { status: 'fail', detail: '查岗语规范化（去空 / 去重）异常' };
  }
  if (normalizeCheckinPhrases([]).length !== CHECKIN_DEFAULT_PHRASES.length) {
    return { status: 'fail', detail: '查岗语清空后没有回落到内置默认句子' };
  }

  return _scSandbox(function () {
    var now = Date.now();
    function mkContact(id, name) {
      return { id: id, name: name, type: 'dream', unread: 0, lastTime: now };
    }
    var cA = mkContact('__sc_c_ci_a', '自检查岗A');
    var cB = mkContact('__sc_c_ci_b', '自检查岗B');
    var g = { id: '__sc_c_ci_g', name: '自检查岗群', type: 'group', members: [cA.id], unread: 0, lastTime: now };
    contacts = [cA, cB, g];
    activeContactId = cA.id;
    messagesByContact[cA.id] = [];
    messagesByContact[cB.id] = [];
    messagesByContact[g.id] = [];
    contactReplyPools[cA.id] = ['我在'];
    contactReplyPools[cB.id] = ['在呢'];
    contactStatusPools[cA.id] = ['在摸鱼', '刚睡醒'];
    contactStatusPools[cB.id] = ['在看书', '在听歌'];
    contactStatus[cA.id] = { text: '' };
    contactStatus[cB.id] = { text: '' };
    settings.partnerCheckinEnabled = true;
    Math.random = function () { return 0; };

    // 1) 首次排期 / 后续间隔 / 概率：对齐反向问卷
    partnerActivityTick();
    var st1 = partnerActivities[cA.id] && partnerActivities[cA.id]['checkin'];
    if (!(st1 > now)) throw new Error('查岗没有首次排期');
    var firstDelta = st1 - now;
    var firstMin = actDef.firstAt() - Date.now();
    var nextMin = actDef.nextAt() - Date.now();
    if (!(firstMin > 0 && firstMin <= 20 * 60000)) {
      throw new Error('查岗首次检查时间过远：约 ' + Math.round(firstMin / 60000) + ' 分钟');
    }
    if (!(nextMin >= 30 * 60000 && nextMin <= 75 * 60000 + 1000)) {
      throw new Error('查岗后续检查间隔异常：约 ' + Math.round(nextMin / 60000) + ' 分钟');
    }
    if (Number(actDef.chance(cA)) !== 40) throw new Error('查岗主动触发概率不是 40%');

    // 2) 开关 / 群聊 / 小黑屋 / 群聊会话拦截
    if (actDef.enabled(cA) !== true) throw new Error('查岗活动默认未启用');
    settings.partnerCheckinEnabled = false;
    if (actDef.enabled(cA) !== false) throw new Error('关闭开关后查岗活动仍启用');
    if (triggerPartnerCheckin(cA.id, now) !== false) throw new Error('关闭开关后仍能查岗');
    settings.partnerCheckinEnabled = true;
    if (triggerPartnerCheckin(g.id, now) !== false) throw new Error('群聊也能发起查岗');
    if (receivePartnerCheckin(g.id, now) !== false) throw new Error('后台补投把查岗发到了群聊');
    var blocked = mkContact('__sc_c_ci_d', '自检查岗黑屋');
    blocked.darkroom = { startedAt: now, until: now + 10 * 60000, minutes: 10 };
    contacts.push(blocked);
    activeContactId = blocked.id;
    if (triggerPartnerCheckin(blocked.id, now) !== false) throw new Error('小黑屋反省中的梦角还来查岗');
    openCheckinModal();
    if (checkinModalEl() && checkinModalEl().classList.contains('open')) {
      throw new Error('小黑屋反省中的梦角仍能被查岗');
    }
    activeContactId = g.id;
    openCheckinModal();
    if (checkinModalEl() && checkinModalEl().classList.contains('open')) {
      throw new Error('群聊仍能打开查岗弹窗');
    }

    // 3) 我查 TA：弹窗扫描 → 从状态字卡随机抽一条 → 只记记录，不改状态、不发消息
    activeContactId = cB.id;
    openCheckinModal();
    if (!checkinModalEl() || !checkinModalEl().classList.contains('open')) {
      throw new Error('查岗弹窗没有打开');
    }
    return new Promise(function (resolve) {
      setTimeout(function () {
        try {
          var recs = checkinRecordsFor(cB.id);
          if (recs.length !== 1 || recs[0].dir !== 'me') {
            throw new Error('查岗结束后没有写入「我查 TA」记录');
          }
          if (recs[0].status !== '在看书' && recs[0].status !== '在听歌') {
            throw new Error('查岗结果不是来自该梦角的状态字卡');
          }
          if (checkinBodyEl().textContent.indexOf(recs[0].status) === -1) {
            throw new Error('查岗弹窗没有展示查岗结果');
          }
          if (contactStatus[cB.id] && contactStatus[cB.id].text) {
            throw new Error('查岗改动了梦角当前状态');
          }
          if (messagesByContact[cB.id].length) {
            throw new Error('查岗向聊天发送了消息');
          }
          checkinCloseModal();
          if (checkinModalEl().classList.contains('open')) throw new Error('查岗弹窗关不掉');

          // 4) 梦角查我：快捷选项 + 记录 + 梦角回应
          if (triggerPartnerCheckin(cB.id, Date.now()) !== true) throw new Error('梦角主动查岗没有触发');
          if (!checkinModalEl().classList.contains('open')) throw new Error('梦角查岗弹窗没有打开');
          var ctx = _chkCtx;
          if (!ctx || ctx.view !== 'ask' || !ctx.prompt) throw new Error('查岗问句为空或视图不对');
          if (CHECKIN_DEFAULT_PHRASES.indexOf(ctx.prompt) === -1) throw new Error('查岗问句不是来自查岗语');
          if (checkinHasPending(cB.id) !== true) throw new Error('未回应的查岗没有被标记');
          if (triggerPartnerCheckin(cB.id, Date.now()) !== false) throw new Error('同一梦角查岗叠加了第二条');
          ctx.answerOption = CHECKIN_QUICK_OPTIONS[0];
          _chkSubmitAsk();
          if (!ctx || ctx.view !== 'asked') throw new Error('提交查岗回答后没有进入回应界面');
          if (!ctx.reply) throw new Error('提交查岗回答后没有梦角回应');
          var recs2 = checkinRecordsFor(cB.id);
          if (recs2.length !== 2) throw new Error('提交查岗回答后记录数量不对');
          var taRec = recs2.filter(function (r) { return r.dir === 'ta'; })[0];
          if (!taRec || taRec.prompt !== ctx.prompt || taRec.answer !== CHECKIN_QUICK_OPTIONS[0]) {
            throw new Error('「TA 查我」记录内容不完整');
          }
          checkinCloseModal();
          if (checkinHasPending(cB.id)) throw new Error('关闭查岗弹窗后待回应状态没清掉');

          // 5) 后台补投：15 分钟内补弹，超过不补；前台已触发并推进排期的不重复弹
          //    （模拟前台 tick 触发后把活动推进到下一轮）
          partnerActivities[cB.id].checkin = Date.now() + 30 * 60000;
          if (receivePartnerCheckin(cB.id, Date.now()) !== false) {
            throw new Error('前台已查岗并推进排期后后台补投又弹了一次');
          }
          if (receivePartnerCheckin(cB.id, Date.now() - 20 * 60000) !== false) {
            throw new Error('过期的后台查岗仍被补弹');
          }
          partnerActivities[cB.id].checkin = Date.now() - 60000;
          if (receivePartnerCheckin(cB.id, partnerActivities[cB.id].checkin) !== true) {
            throw new Error('15 分钟内的后台查岗没有补弹');
          }
          if (!checkinModalEl().classList.contains('open')) throw new Error('后台补投查岗弹窗没有打开');
          checkinCloseModal();

          // 6) 记录删除 / 清空 / 删除梦角清理
          var all = checkinRecordsFor(cB.id);
          if (!checkinDeleteRecord(all[0].id)) throw new Error('删除单条查岗记录失败');
          if (checkinRecordsFor(cB.id).length !== all.length - 1) {
            throw new Error('删除单条查岗记录后数量不对');
          }
          checkinRecordMe(cB.id, '在摸鱼');
          checkinPurgeContact(cB.id);
          if (checkinRecordsFor(cB.id).length) throw new Error('删除梦角后仍残留查岗记录');
          checkinRecordMe(cB.id, '在摸鱼');
          checkinRecordMe(cB.id, '刚睡醒');
          if (!checkinClearRecords(cB.id) || checkinRecordsFor(cB.id).length) {
            throw new Error('清空查岗记录失败');
          }

          // 7) 查岗语编辑保存
          _chkShowAsk({ cid: cB.id, at: Date.now() });
          _chkOpenSub('phrases');
          if (!_chkCtx || _chkCtx.view !== 'phrases') throw new Error('查岗弹窗打不开查岗语编辑');
          _chkCtx.phrasesDraft = ['新查岗语'];
          _chkSavePhrases();
          if (checkinPhrases.length !== 1 || checkinPhrases[0] !== '新查岗语') {
            throw new Error('查岗语保存失败');
          }
          checkinCloseModal();

          // 8) 定时弹出的查岗窗不能被「弹出前就按下的那次点击」穿透关掉
          _chkShowAsk({ cid: cB.id, at: Date.now() });
          var ciModal = checkinModalEl();
          if (!ciModal || !ciModal.classList.contains('open')) throw new Error('查岗弹窗没有打开');
          ciModal.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
          if (!ciModal.classList.contains('open') || !_chkCtx) {
            throw new Error('弹出瞬间的穿透点击把查岗弹窗关掉了');
          }
          document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
          ciModal.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
          if (ciModal.classList.contains('open') || _chkCtx) {
            throw new Error('新的一次按压仍无法点遮罩关闭查岗弹窗');
          }

          resolve({
            status: 'pass',
            detail: '首次约 ' + Math.round((firstDelta / 60000) * 10) / 10 +
              ' 分钟后检查；查岗、回应、记录、查岗语、后台补投与防穿透点击均正常'
          });
        } catch (e) {
          resolve(_scFlowFail(e));
        }
      }, 1050);
    });
  }, {
    patch: function (api) {
      api.stash(window, 'contactStatusPools', {});
      api.stash(window, 'contactStatus', {});
    }
  }).then(null, _scFlowFail);
}

function _scCheckNativeSchedule() {
  if (typeof buildNativeAlarmItems !== 'function' || typeof _naActivitySpec !== 'function') {
    return { status: 'fail', detail: '后台通知排期函数未加载' };
  }
  return _scSandbox(function () {
    var now = Date.now();
    var ids = [];
    var dummyCount = 20;
    for (var i = 0; i < dummyCount; i++) {
      var c = { id: '__sc_c_na_' + i, name: '排期梦角' + i, type: 'dream', unread: 0, lastTime: now };
      contacts.push(c);
      ids.push(c.id);
      messagesByContact[c.id] = [];
      contactReplyPools[c.id] = ['我在'];
    }
    settings.notifyEnabled = true;
    settings.notifyChat = true;
    settings.notifyLetters = true;
    settings.notifyMoments = true;
    settings.autoSendEnabled = false;
    settings.replyEnabled = true;
    settings.redPacketEnabled = true;
    settings.reverseQuestionnaireEnabled = true;

    var keys = [];
    if (typeof _partnerActivities !== 'undefined') {
      _partnerActivities.forEach(function (a) {
        if (a && a.key && _naActivitySpec(a.key)) keys.push(a.key);
      });
    }
    // 让其他活动都排得更早、反向问卷最晚：旧实现按时间只取前 48 条时会被挤掉
    contacts.forEach(function (c, idx) {
      var st = {};
      keys.forEach(function (k, ki) {
        st[k] = (k === 'reverse-questionnaire')
          ? now + (50 + idx) * 60000
          : now + 5 * 60000 + idx * 60000 + ki * 1000;
      });
      partnerActivities[c.id] = st;
    });

    Math.random = function () { return 0; };
    var items = buildNativeAlarmItems();
    if (!Array.isArray(items) || !items.length) throw new Error('没有生成任何后台提醒排期');
    var rqByCid = {};
    items.forEach(function (it) {
      if (it && it.kind === 'reverse-questionnaire') rqByCid[it.cid] = (rqByCid[it.cid] || 0) + 1;
    });
    var missing = ids.filter(function (id) { return !rqByCid[id]; });
    if (missing.length) {
      throw new Error('有 ' + missing.length + ' 位梦角在后台排期里没有反向问卷（被其他提醒挤出上限）');
    }
    return {
      status: 'pass',
      detail: dummyCount + ' 位梦角同时存在时，后台排期仍为每人保留反向问卷（共 ' + items.length + ' 条提醒）'
    };
  }, {
    patch: function (api) {
      if (window.InviteCenter && typeof InviteCenter.listReminders === 'function') {
        api.stash(InviteCenter, 'listReminders', function () { return []; });
      }
      if (window.ScheduleApp && typeof ScheduleApp.listPendingReminders === 'function') {
        api.stash(ScheduleApp, 'listPendingReminders', function () { return []; });
      }
      if (window.PeriodApp && typeof PeriodApp.listPendingReminders === 'function') {
        api.stash(PeriodApp, 'listPendingReminders', function () { return []; });
      }
      if (typeof window.listPendingMoments === 'function') {
        api.stash(window, 'listPendingMoments', function () { return []; });
      }
      if (typeof window.listPendingReplies === 'function') {
        api.stash(window, 'listPendingReplies', function () { return []; });
      }
    }
  }).then(null, _scFlowFail);
}

// 通知账本只读探针：只检查「就绪 / 写保护 / 原生接口 / 已排期任务 / 待补录 / 归档 / 去重」
// 的状态，不调用 drain / sync、不写任何存储、不改动账本内容。
function _scCheckNotifyLedger() {
  if (typeof notifyLedgerSnapshot !== 'function') {
    return { status: 'fail', detail: '通知账本模块未加载（notifyLedgerSnapshot 缺失）' };
  }
  var snap;
  try { snap = notifyLedgerSnapshot(); } catch (e) {
    return { status: 'warn', detail: '读取通知账本失败：' + ((e && e.message) || e) };
  }
  var status = 'pass';
  var parts = [];
  if (!snap.dataReady) {
    status = 'warn';
    parts.push('存档未就绪');
  } else if (snap.mainConfirmed) {
    parts.push('主数据已确认');
  } else if (snap.mainState && snap.mainState.userCleared) {
    parts.push('用户已清空（允许空存档）');
  } else {
    parts.push('主数据待确认（写保护生效）');
  }
  if (snap.native) {
    if (!snap.plugin) {
      status = 'warn';
      parts.push('原生通知插件缺失');
    } else if (!snap.hasSyncApi || !snap.hasDrainApi) {
      status = 'warn';
      parts.push('原生闹钟接口缺失（请更新 APK）');
    } else {
      parts.push('原生闹钟接口可用');
    }
    if (snap.armed) parts.push('闹钟已接管（' + snap.tags + ' 个任务）');
    else if (snap.tags) parts.push('账本记录 ' + snap.tags + ' 个任务（当前未接管）');
    else parts.push('当前无原生排期');
  } else {
    parts.push('浏览器环境（无原生闹钟）');
  }
  parts.push('待补录 ' + snap.journal);
  if (snap.journal > 0 && status === 'pass') {
    status = 'warn';
    parts.push('有后台事件等待补录');
  }
  parts.push('已归档 ' + snap.archive + ' 条');
  parts.push('去重记录 ' + snap.seen + ' 条');
  if (snap.queuedAfterReady > 0) parts.push('就绪后待补跑 ' + snap.queuedAfterReady + ' 项');
  var perm = '';
  try { if (typeof notifyPermissionState === 'function') perm = notifyPermissionState(); } catch (e) {}
  if (snap.native && perm && perm !== 'unknown') {
    parts.push('通知权限 ' + perm);
    if (settings && settings.notifyEnabled && perm === 'denied') {
      if (status === 'pass') status = 'warn';
    }
  }
  return { status: status, detail: parts.join(' · ') };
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
  var gate = [];
  var gateWarn = false;
  try {
    var ms = (typeof Storage !== 'undefined' && typeof Storage.mainDataState === 'function')
      ? Storage.mainDataState() : null;
    if (ms) {
      if (!ms.ready) {
        gate.push('存档未就绪（主数据暂不写盘）');
        gateWarn = true;
      } else if (ms.real) {
        gate.push('主数据写保护已确认真实数据');
      } else if (ms.userCleared) {
        gate.push('主数据写保护：用户已清空，允许保存');
      } else {
        gate.push('主数据写保护：空存档暂不写盘');
      }
    }
    var gs = (typeof Storage !== 'undefined' && typeof Storage.gcState === 'function')
      ? Storage.gcState() : null;
    if (gs && gs.blocked) {
      gate.push('图片清理已跳过（' + (gs.reason || '健康检查未通过') + '）');
      gateWarn = true;
    } else if (gs && gs.lastAt) {
      gate.push('图片清理健康快照正常');
    }
  } catch (e) {}
  var gateText = gate.length ? ' · ' + gate.join(' · ') : '';

  var suspended = (typeof _savingSuspended !== 'undefined') && _savingSuspended;
  if (suspended) {
    return {
      status: 'fail',
      detail: '保存被暂停了（通常是导入备份失败后没有恢复），当前改动可能不会写入，建议重开 App' + gateText
    };
  }
  var pending = (typeof _saveTimer !== 'undefined') && !!_saveTimer;
  return {
    status: gateWarn ? 'warn' : 'pass',
    detail: (pending ? '有改动正在等待写入（防抖中，最多 1.2 秒）' : '没有挂起的保存任务') + gateText
  };
}
