/* ============ 字卡库 · 表情包 / 拍一拍 / 语音条 / 状态 四个分页 ============ */
/* 基础字卡库：主字卡 / 表情包 / 拍一拍 / 状态
   专属字卡库：主字卡 / 表情包 / 拍一拍 / 语音条 / 状态

   contactId 为 null 表示基础库（全员可用），否则为某位梦角的专属库。
   表情包、拍一拍、状态都是"基础 + 专属"两级合并，专属那份只对对应梦角生效。
   语音条只做专属。状态卡只用于聊天标题栏，不进入聊天字卡池。                  */

var _cardTab = '';   // 当前分页：main / sticker / poke / voice / status
var _pokeSide = 'partner';              // 拍一拍当前看的分组：partner（TA的）/ mine（我的）
var _tlStates = Object.create(null);    // 拍一拍 / 状态的搜索、批量选择状态

// 各库的分页清单（专属库多一个语音条）
function cardTabList(kind) {
  return kind === 'pool'
    ? [['main', '主字卡'], ['sticker', '表情包'], ['poke', '拍一拍'], ['voice', '语音条'], ['status', '状态'], ['mood', '情绪']]
    : [['main', '主字卡'], ['sticker', '表情包'], ['poke', '拍一拍'], ['status', '状态'], ['mood', '情绪']];
}

// 当前分页在切换库时要重新校验：专属库停在「语音条」再回基础库，
// 那里没有这个分页，必须落回主字卡，否则会显示一段空内容且分页条全不亮
function normalizeCardTab(kind, tab) {
  var ok = cardTabList(kind).some(function (t) { return t[0] === tab; });
  return ok ? tab : 'main';
}

// 各分页的标签条
function cardTabBar(kind, active) {
  return '<div class="card-tabs">' + cardTabList(kind).map(function (t) {
    return '<button class="card-tab' + (t[0] === active ? ' active' : '') + '" data-tab="' + t[0] + '">' +
      t[1] + '</button>';
  }).join('') + '</div>';
}

// 拿到某个分页该显示什么；返回 null 表示该分页的内容由调用方拼
function cardTabContent(kind, tab, contactId) {
  if (tab === 'sticker') return stickerTabHtml(contactId);
  if (tab === 'poke') return pokeTabHtml(contactId);
  if (tab === 'voice') return voiceTabHtml(contactId);
  if (tab === 'status') return statusTabHtml(contactId);
  if (tab === 'mood' && typeof moodTabHtml === 'function') return moodTabHtml(contactId);
  return null;   // main 交给 rules.js 原来的渲染
}

/* ---------- 表情包 ---------- */
function stickerPoolOf(contactId) {
  return contactId ? (contactStickers[contactId] || []) : stickerLibrary;
}
function setStickerPool(contactId, list) {
  if (contactId) contactStickers[contactId] = list;
  else stickerLibrary = list;
  if (typeof resetStickerSrcCache === 'function') resetStickerSrcCache();
}

function stickerTabHtml(contactId) {
  var list = stickerPoolOf(contactId);
  var head = contactId ? '专属表情包' : '基础表情包';
  var grid;
  if (!list.length) {
    grid = '<div class="empty-hint">还没有表情包，点下面的按钮上传图片</div>';
  } else {
    grid = '<div class="stk-grid">' + list.map(function (s, i) {
      return '<div class="stk-cell" data-stk="' + i + '">' +
        '<img src="' + escapeHtml(s.url) + '" alt="">' +
        '<button class="stk-del" data-stkdel="' + i + '"><i class="fas fa-times"></i></button>' +
      '</div>';
    }).join('') + '</div>';
  }
  return sGroup(head + '（' + list.length + ' 张）',
    '<div class="kar-list" id="stk-list">' + grid +
      '<div class="kar-add-row">' +
        '<button class="kar-add-wide" id="stk-upload"><i class="fas fa-plus"></i> 上传表情包</button>' +
      '</div>' +
      '<input type="file" id="stk-file" accept="image/*" multiple hidden>' +
    '</div>') +
    '<div class="stk-note">' +
      (contactId
        ? '这里的表情包只有这位梦角会发。梦角回消息时 20% 概率附带一张。'
        : '这里的表情包所有梦角都能用。梦角回消息时 20% 概率附带一张。') +
    '</div>';
}

function bindStickerTab(body, contactId, rerender) {
  var upload = body.querySelector('#stk-upload');
  var file = body.querySelector('#stk-file');
  if (upload && file) {
    upload.addEventListener('click', function () { file.click(); });
    file.addEventListener('change', function () {
      var files = Array.prototype.slice.call(file.files || []);
      if (!files.length) return;
      // 每张压缩完就并入当前池子，不缓存旧列表：
      // 这样上传过程中删掉的表情不会被这批次悄悄加回来；
      // 单张失败也不会把同批次成功的几张一起丢掉。
      var pending = files.length;
      var failed = 0;
      var lastErr = '';
      files.forEach(function (f) {
        compressSticker(f).then(function (url) {
          var list = stickerPoolOf(contactId).slice();
          list.push({ id: newId(), url: url });
          setStickerPool(contactId, list);
        }, function (e) {
          failed++;
          lastErr = (e && e.message) || lastErr;
        }).then(function () {
          pending--;
          if (pending > 0) return;
          saveData();
          rerender();
          var ok = files.length - failed;
          if (!ok) toast(files.length === 1 && lastErr ? lastErr : '有图片没能加上');
          else if (failed) toast('已添加 ' + ok + ' 张，' + failed + ' 张失败');
          else toast('已添加 ' + ok + ' 张表情包');
        });
      });
      file.value = '';
    });
  }
  body.querySelectorAll('[data-stkdel]').forEach(function (b) {
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      var i = Number(b.getAttribute('data-stkdel'));
      var list = stickerPoolOf(contactId).slice();
      list.splice(i, 1);
      setStickerPool(contactId, list);
      saveData();
      rerender();
    });
  });
  // 点头像看大图
  body.querySelectorAll('.stk-cell img').forEach(function (img) {
    img.addEventListener('click', function () { openImageViewer(img.getAttribute('src')); });
  });
}

/* ---------- 拍一拍 / 状态：字卡式管理（搜索 / 批量 / 导入导出 / 去重） ---------- */
function _tlScopeKey(kind, contactId, side) {
  return kind + '|' + (contactId || 'base') + '|' + (side || '');
}

function _tlState(kind, contactId, side) {
  var key = _tlScopeKey(kind, contactId, side);
  var st = _tlStates[key];
  if (!st) st = _tlStates[key] = { q: '', batch: false, sel: [] };
  if (!Array.isArray(st.sel)) st.sel = [];
  return st;
}

function _tlNorm(s) {
  return String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' ');
}

function _tlItemText(raw) {
  if (raw == null) return '';
  if (typeof raw === 'string' || typeof raw === 'number') return String(raw).trim();
  if (typeof raw === 'object') {
    if (typeof raw.text === 'string') return raw.text.trim();
    if (typeof raw.value === 'string') return raw.value.trim();
    if (typeof raw.name === 'string') return raw.name.trim();
  }
  return '';
}

function pokePoolOf(contactId, side) {
  return _tlList('poke', contactId, side);
}

function statusPoolOf(contactId) {
  return _tlList('status', contactId, '');
}

function _tlList(kind, contactId, side) {
  if (kind === 'status') {
    if (!contactId) return statusLibrary;
    if (!Array.isArray(contactStatusPools[contactId])) contactStatusPools[contactId] = [];
    return contactStatusPools[contactId];
  }
  if (!contactId) return side === 'mine' ? myPokes : partnerPokes;
  var rec = contactPokes[contactId] || (contactPokes[contactId] = { partner: [], mine: [] });
  if (!Array.isArray(rec[side])) rec[side] = [];
  return rec[side];
}

function _tlSetList(kind, contactId, side, list) {
  if (kind === 'status') {
    if (contactId) contactStatusPools[contactId] = list;
    else statusLibrary = list;
    return;
  }
  if (contactId) {
    var rec = contactPokes[contactId] || (contactPokes[contactId] = { partner: [], mine: [] });
    rec[side] = list;
  } else if (side === 'mine') {
    myPokes = list;
  } else {
    partnerPokes = list;
  }
}

function _tlSideLabel(side) {
  return side === 'mine' ? '我的拍一拍' : 'TA的拍一拍';
}

function _tlCommit(kind) {
  saveData();
  if (kind === 'status' && typeof refreshActiveStatus === 'function') refreshActiveStatus();
}

function _tlFiltered(kind, contactId, side, st) {
  var q = String(st.q || '').trim().toLowerCase();
  var list = _tlList(kind, contactId, side);
  var out = [];
  list.forEach(function (raw, i) {
    var v = _tlItemText(raw);
    if (!v) return;
    if (q && v.toLowerCase().indexOf(q) === -1) return;
    out.push({ v: v, i: i });
  });
  return out;
}

function _tlVisibleAllSelected(kind, contactId, side, st) {
  var items = _tlFiltered(kind, contactId, side, st);
  return items.length > 0 && items.every(function (row) {
    return st.sel.indexOf(row.v) !== -1;
  });
}

function _tlToolbarHtml(kind, contactId, side, st) {
  var batchBar = st.batch
    ? '<div class="rl-batch-bar">' +
        '<span class="rl-batch-count">已选 ' + st.sel.length + ' 条</span>' +
        '<button class="rl-tool-btn" data-tl-batch="select-all"><i class="fas fa-check-double"></i> ' +
          (_tlVisibleAllSelected(kind, contactId, side, st) ? '全不选' : '全选') + '</button>' +
        (kind === 'poke'
          ? '<button class="rl-tool-btn" data-tl-batch="move"><i class="fas fa-right-left"></i> 移到' +
            (side === 'mine' ? 'TA的' : '我的') + '</button>'
          : '') +
        '<button class="rl-tool-btn danger" data-tl-batch="delete"><i class="fas fa-trash-alt"></i> 批量删除</button>' +
        '<button class="rl-tool-btn" data-tl-batch="cancel">取消</button>' +
      '</div>'
    : '';
  return '<div class="rl-toolbar">' +
      '<div class="rl-search-row">' +
        '<i class="fas fa-search rl-search-ico"></i>' +
        '<input type="text" data-tl-search="1" placeholder="搜索' +
          (kind === 'poke' ? '拍一拍' : '状态') + '…" value="' + escapeHtml(st.q || '') + '">' +
      '</div>' +
      '<div class="rl-btn-row">' +
        '<button class="rl-tool-btn' + (st.batch ? ' active' : '') + '" data-tl-act="batch">' +
          '<i class="fas fa-check-square"></i> ' + (st.batch ? '退出批量' : '批量管理') + '</button>' +
        '<button class="rl-tool-btn" data-tl-act="multi-add"><i class="fas fa-layer-group"></i> 批量添加</button>' +
        '<button class="rl-tool-btn" data-tl-act="import"><i class="fas fa-upload"></i> 导入文件</button>' +
        '<button class="rl-tool-btn" data-tl-act="export"><i class="fas fa-download"></i> 导出</button>' +
        '<button class="rl-tool-btn" data-tl-act="dedupe"><i class="fas fa-broom"></i> 一键去重</button>' +
      '</div>' +
      batchBar +
    '</div>';
}

function _tlListInnerHtml(kind, contactId, side, st) {
  var rows = _tlFiltered(kind, contactId, side, st);
  if (!rows.length) {
    return '<div class="empty-hint">' +
      (String(st.q || '').trim()
        ? '没有匹配「' + escapeHtml(String(st.q).trim()) + '」的内容'
        : '这里还没有' + (kind === 'poke' ? '拍一拍动作' : '状态字卡')) +
      '</div>';
  }
  return rows.map(function (row) {
    var selected = st.sel.indexOf(row.v) !== -1;
    var check = st.batch
      ? '<span class="rl-batch-check' + (selected ? ' checked' : '') + '">' +
          (selected ? '<i class="fas fa-check"></i>' : '') + '</span>'
      : '';
    var actions = st.batch ? '' :
      '<div class="rl-card-actions">' +
        '<button class="rl-act-btn" data-tl-item-act="edit" title="编辑"><i class="fas fa-pen"></i></button>' +
        '<button class="rl-act-btn danger" data-tl-item-act="delete" title="删除"><i class="fas fa-trash-alt"></i></button>' +
      '</div>';
    return '<div class="rl-card' + (selected ? ' rl-selected' : '') + '"' +
        ' data-tl-idx="' + row.i + '" data-tl-item="' + escapeHtml(row.v) + '">' +
        check +
        '<div class="rl-text">' + escapeHtml(row.v) + '</div>' +
        actions +
      '</div>';
  }).join('');
}

function _tlSectionHtml(kind, contactId, side, title, placeholder, note) {
  var st = _tlState(kind, contactId, side);
  var count = _tlList(kind, contactId, side).length;
  return sGroup(title + '（' + count + ' 条）',
      '<div class="kar-list" data-tl-section="1">' +
        _tlToolbarHtml(kind, contactId, side, st) +
        '<div class="rl-list" data-tl-list="1">' + _tlListInnerHtml(kind, contactId, side, st) + '</div>' +
        '<div class="kar-add-row">' +
          '<input type="text" data-tl-input="1" placeholder="' + escapeHtml(placeholder) + '">' +
          '<button data-tl-add="1">添加</button>' +
        '</div>' +
      '</div>') +
    '<div class="stk-note">' + note + '</div>';
}

function pokeTabHtml(contactId) {
  var side = _pokeSide === 'mine' ? 'mine' : 'partner';
  var pn = _tlList('poke', contactId, 'partner').length;
  var mn = _tlList('poke', contactId, 'mine').length;
  var seg = '<div class="seg" style="padding:10px 14px 0;">' +
    '<button class="seg-btn' + (side === 'partner' ? ' active' : '') + '" data-tl-side="partner">TA的（' + pn + '）</button>' +
    '<button class="seg-btn' + (side === 'mine' ? ' active' : '') + '" data-tl-side="mine">我的（' + mn + '）</button>' +
  '</div>';
  var title = (contactId ? '专属拍一拍' : '基础拍一拍') + ' · ' + _tlSideLabel(side);
  var placeholder = side === 'mine' ? '添加一个你拍梦角的动作…' : '添加一个梦角拍你的动作…';
  var note = (contactId ? '这里只对这位梦角生效。' : '这里对所有梦角生效。') +
    '双击梦角消息旁的头像发起你的拍一拍。';
  return seg + _tlSectionHtml('poke', contactId, side, title, placeholder, note);
}

function statusTabHtml(contactId) {
  var title = contactId ? '专属状态字卡' : '基础状态字卡';
  var note = (contactId ? '这里的状态文字只对这位梦角生效。' : '这里的状态文字所有梦角都能用。') +
    '聊天标题栏每 30~60 分钟从「基础 + 专属」状态卡里随机换一条，不会进入聊天。';
  return _tlSectionHtml('status', contactId, '', title, '添加一条状态文字…', note);
}

function bindPokeTab(body, contactId, rerender) {
  body.querySelectorAll('[data-tl-side]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      _pokeSide = btn.getAttribute('data-tl-side') === 'mine' ? 'mine' : 'partner';
      rerender();
    });
  });
  _tlBindSection(body, 'poke', contactId, _pokeSide === 'mine' ? 'mine' : 'partner', rerender);
}

function bindStatusTab(body, contactId, rerender) {
  _tlBindSection(body, 'status', contactId, '', rerender);
}

function _tlAddMany(kind, contactId, side, list) {
  var pool = _tlList(kind, contactId, side);
  var seen = Object.create(null);
  pool.forEach(function (t) { seen[_tlNorm(t)] = true; });
  var added = 0, skipped = 0;
  (list || []).forEach(function (raw) {
    var t = _tlItemText(raw);
    if (!t) return;
    var key = _tlNorm(t);
    if (seen[key]) { skipped++; return; }
    seen[key] = true;
    pool.push(t);
    added++;
  });
  return { added: added, skipped: skipped };
}

function _tlEditItem(kind, contactId, side, idx, rerender) {
  var pool = _tlList(kind, contactId, side);
  var old = _tlItemText(pool[idx]);
  if (!old) return;
  promptModal('编辑' + (kind === 'poke' ? '拍一拍' : '状态'), '', old, function (val) {
    var v = _tlItemText(val);
    if (!v || v === old) return;
    var dup = pool.some(function (t, i) { return i !== idx && _tlNorm(t) === _tlNorm(v); });
    if (dup) { toast('已经有了'); return; }
    var st = _tlState(kind, contactId, side);
    var si = st.sel.indexOf(old);
    if (si !== -1) st.sel.splice(si, 1);
    pool[idx] = v;
    _tlCommit(kind);
    rerender();
    toast('已修改');
  });
}

function _tlDeleteItem(kind, contactId, side, idx, rerender) {
  var pool = _tlList(kind, contactId, side);
  if (!(idx >= 0 && idx < pool.length)) return;
  var st = _tlState(kind, contactId, side);
  var gone = _tlItemText(pool[idx]);
  if (gone) {
    var si = st.sel.indexOf(gone);
    if (si !== -1) st.sel.splice(si, 1);
  }
  pool.splice(idx, 1);
  _tlCommit(kind);
  rerender();
}

function _tlDedupe(kind, contactId, side, rerender) {
  var pool = _tlList(kind, contactId, side);
  var seen = Object.create(null);
  var next = [];
  var removed = 0;
  pool.forEach(function (raw) {
    var v = _tlItemText(raw);
    if (!v) { removed++; return; }
    var key = _tlNorm(v);
    if (seen[key]) { removed++; return; }
    seen[key] = true;
    next.push(v);
  });
  var changed = next.length !== pool.length || next.some(function (v, i) { return v !== pool[i]; });
  if (!changed) { toast('没有重复内容'); return; }
  _tlSetList(kind, contactId, side, next);
  var st = _tlState(kind, contactId, side);
  st.sel = [];
  st.batch = false;
  _tlCommit(kind);
  rerender();
  toast(removed ? ('已清理 ' + removed + ' 条重复内容') : '已整理空白字符');
}

function _tlExtractItems(data, kind) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return [];
  var keys = kind === 'status'
    ? ['items', 'statuses', 'status', 'replies', 'list']
    : ['items', 'pokes', 'replies', 'list'];
  for (var i = 0; i < keys.length; i++) {
    if (Array.isArray(data[keys[i]])) return data[keys[i]];
  }
  return [];
}

function _tlImportJson(kind, contactId, side, data) {
  var jobs = [];
  if (kind === 'poke' && data && !Array.isArray(data) &&
      (Array.isArray(data.partner) || Array.isArray(data.mine))) {
    jobs.push({ side: 'partner', list: data.partner || [] });
    jobs.push({ side: 'mine', list: data.mine || [] });
  } else {
    jobs.push({ side: side, list: _tlExtractItems(data, kind) });
  }
  var added = 0, skipped = 0;
  jobs.forEach(function (job) {
    var r = _tlAddMany(kind, contactId, job.side, job.list);
    added += r.added;
    skipped += r.skipped;
  });
  return { added: added, skipped: skipped };
}

function _tlImportFile(kind, contactId, side, rerender) {
  var input = document.createElement('input');
  input.type = 'file';
  input.accept = '.txt,.json,.docx,text/plain,application/json,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  var finish = function (result) {
    _tlCommit(kind);
    rerender();
    if (!result.added) {
      toast(result.skipped ? ('没有新内容，已跳过 ' + result.skipped + ' 条重复') : '文件里没有可导入的内容');
      return;
    }
    toast('已导入 ' + result.added + ' 条' +
      (result.skipped ? '（跳过 ' + result.skipped + ' 条重复）' : ''));
  };
  input.onchange = function () {
    var file = input.files && input.files[0];
    if (!file) return;
    if (/\.doc$/i.test(String(file.name || ''))) {
      toast('仅支持 .docx 格式的 Word 文档（不支持旧版 .doc），请另存为 .docx 后再导入');
      return;
    }
    // .docx 由 rules.js 里的公用解析器按段落拆行（规则页与字卡库页共用）
    if (typeof _isDocxImportFile === 'function' && _isDocxImportFile(file)) {
      _readDocxImportLines(file).then(function (lines) {
        finish(_tlAddMany(kind, contactId, side, lines));
      }, function (e) {
        toast('文件解析失败' + (e && e.message ? '：' + e.message : ''));
      });
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var text = String(reader.result || '').replace(/^\uFEFF/, '');
        var head = text.trim().charAt(0);
        var isJson = /\.json$/i.test(file.name) || head === '{' || head === '[';
        var result;
        if (isJson) {
          result = _tlImportJson(kind, contactId, side, JSON.parse(text));
        } else {
          result = _tlAddMany(kind, contactId, side, text.split(/\r?\n/));
        }
        finish(result);
      } catch (e) {
        toast('文件解析失败');
      }
    };
    reader.readAsText(file);
  };
  input.click();
}

function _tlExport(kind, contactId, side) {
  var scopeName = '基础';
  if (contactId) {
    var c = memberById(contactId);
    scopeName = c ? c.name : '梦角';
  }
  scopeName = String(scopeName || '梦角').replace(/[\\/:*?"<>|]/g, '_');
  var d = new Date();
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  var stamp = '' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate());
  var data = {
    app: 'zikka-chuanxun',
    version: VERSION,
    type: kind === 'poke' ? 'poke-library' : 'status-library',
    scope: contactId ? 'pool' : 'base',
    contact: contactId ? scopeName : '',
    exportedAt: new Date().toISOString()
  };
  var count = 0;
  var fname;
  if (kind === 'poke') {
    data.partner = _tlList('poke', contactId, 'partner').slice();
    data.mine = _tlList('poke', contactId, 'mine').slice();
    count = data.partner.length + data.mine.length;
    fname = '拍一拍库-' + scopeName + '-' + stamp + '.json';
  } else {
    data.items = _tlList('status', contactId, '').slice();
    count = data.items.length;
    fname = '状态字卡库-' + scopeName + '-' + stamp + '.json';
  }
  var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  // 统一走真实落盘入口：Android 用原生 ExportPlugin 写「下载/Kismet」，失败会明确提示
  _saveExportBlob(blob, fname);
}

function _tlBatchAdd(kind, contactId, side, rerender) {
  var title = kind === 'poke' ? ('批量添加 · ' + _tlSideLabel(side)) : '批量添加状态字卡';
  var onOk = function (lines) {
    var r = _tlAddMany(kind, contactId, side, lines);
    if (!r.added) {
      toast(r.skipped ? ('没有新内容，已跳过 ' + r.skipped + ' 条重复') : '没有可添加的内容');
      return;
    }
    _tlCommit(kind);
    rerender();
    toast('已添加 ' + r.added + ' 条' + (r.skipped ? '，跳过 ' + r.skipped + ' 条重复' : ''));
  };
  if (typeof batchImportModal === 'function') {
    batchImportModal(title, '', onOk);
    return;
  }
  confirmModal(title, '每行一条', function (v) {
    var lines = String(v || '').split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (!lines.length) { toast('没有可添加的内容'); return; }
    onOk(lines);
  }, { textarea: '' });
}

function _tlBindSection(body, kind, contactId, side, rerender) {
  var section = body.querySelector('[data-tl-section]');
  if (!section) return;
  var st = _tlState(kind, contactId, side);

  var search = section.querySelector('[data-tl-search]');
  if (search) {
    search.addEventListener('input', function () {
      st.q = search.value;
      var listEl = section.querySelector('[data-tl-list]');
      if (listEl) listEl.innerHTML = _tlListInnerHtml(kind, contactId, side, st);
    });
  }

  var input = section.querySelector('[data-tl-input]');
  var addBtn = section.querySelector('[data-tl-add]');
  var doAdd = function () {
    var v = input ? String(input.value || '').trim() : '';
    if (!v) { if (input) input.focus(); return; }
    var r = _tlAddMany(kind, contactId, side, [v]);
    if (!r.added) { toast('已经有了'); return; }
    if (input) input.value = '';
    _tlCommit(kind);
    rerender();
  };
  if (addBtn) addBtn.addEventListener('click', doAdd);
  if (input) {
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') doAdd();
    });
  }

  section.querySelectorAll('[data-tl-act]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var act = btn.getAttribute('data-tl-act');
      if (act === 'batch') {
        st.batch = !st.batch;
        if (!st.batch) st.sel = [];
        rerender();
      } else if (act === 'multi-add') {
        _tlBatchAdd(kind, contactId, side, rerender);
      } else if (act === 'import') {
        _tlImportFile(kind, contactId, side, rerender);
      } else if (act === 'export') {
        _tlExport(kind, contactId, side);
      } else if (act === 'dedupe') {
        _tlDedupe(kind, contactId, side, rerender);
      }
    });
  });

  section.querySelectorAll('[data-tl-batch]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var act = btn.getAttribute('data-tl-batch');
      if (act === 'cancel') {
        st.batch = false;
        st.sel = [];
        rerender();
        return;
      }
      if (act === 'select-all') {
        if (_tlVisibleAllSelected(kind, contactId, side, st)) {
          st.sel = [];
          toast('已取消全选');
        } else {
          var picked = Object.create(null);
          st.sel.forEach(function (v) { picked[v] = true; });
          _tlFiltered(kind, contactId, side, st).forEach(function (row) {
            if (!picked[row.v]) { picked[row.v] = true; st.sel.push(row.v); }
          });
          toast('已选中 ' + st.sel.length + ' 条');
        }
        rerender();
        return;
      }
      if (!st.sel.length) { toast('请先选择内容'); return; }
      if (act === 'delete') {
        var n = st.sel.length;
        confirmModal('批量删除', '确定删除选中的 ' + n + ' 条' +
          (kind === 'poke' ? '拍一拍' : '状态字卡') + '？', function () {
          var kill = Object.create(null);
          st.sel.forEach(function (v) { kill[_tlNorm(v)] = true; });
          var next = _tlList(kind, contactId, side).filter(function (v) {
            return !kill[_tlNorm(_tlItemText(v))];
          });
          _tlSetList(kind, contactId, side, next);
          st.sel = [];
          st.batch = false;
          _tlCommit(kind);
          rerender();
          toast('已删除 ' + n + ' 条');
        }, { danger: true });
      } else if (act === 'move' && kind === 'poke') {
        var otherSide = side === 'mine' ? 'partner' : 'mine';
        var selected = Object.create(null);
        st.sel.forEach(function (v) { selected[_tlNorm(v)] = true; });
        var src = _tlList(kind, contactId, side);
        var dst = _tlList(kind, contactId, otherSide);
        var keep = [];
        var moving = [];
        src.forEach(function (v) {
          if (selected[_tlNorm(_tlItemText(v))]) moving.push(v);
          else keep.push(v);
        });
        var seen = Object.create(null);
        dst.forEach(function (v) { seen[_tlNorm(_tlItemText(v))] = true; });
        moving.forEach(function (v) {
          if (!seen[_tlNorm(_tlItemText(v))]) { seen[_tlNorm(_tlItemText(v))] = true; dst.push(v); }
        });
        _tlSetList(kind, contactId, side, keep);
        var moved = moving.length;
        st.sel = [];
        st.batch = false;
        _tlCommit(kind);
        rerender();
        toast('已移动 ' + moved + ' 条到' + _tlSideLabel(otherSide));
      }
    });
  });

  var listEl = section.querySelector('[data-tl-list]');
  if (listEl) {
    listEl.addEventListener('click', function (e) {
      var card = e.target.closest('.rl-card');
      if (!card) return;
      var idx = Number(card.getAttribute('data-tl-idx'));
      if (st.batch) {
        var pool = _tlList(kind, contactId, side);
        var raw = (idx >= 0 && idx < pool.length) ? pool[idx] : card.getAttribute('data-tl-item');
        var v = _tlItemText(raw);
        var vi = st.sel.indexOf(v);
        if (vi === -1) st.sel.push(v); else st.sel.splice(vi, 1);
        rerender();
        return;
      }
      var actBtn = e.target.closest('[data-tl-item-act]');
      if (!actBtn) return;
      var act = actBtn.getAttribute('data-tl-item-act');
      if (act === 'edit') _tlEditItem(kind, contactId, side, idx, rerender);
      else if (act === 'delete') _tlDeleteItem(kind, contactId, side, idx, rerender);
    });
  }
}

/* ---------- 语音条（只做专属） ---------- */
function voiceTabHtml(contactId) {
  if (!contactId) return '<div class="empty-hint">语音条只放在专属字卡库里</div>';
  var list = voiceLibrary[contactId] || [];
  var items;
  if (!list.length) {
    items = '<div class="empty-hint">还没有语音条，点下面上传音频文件</div>';
  } else {
    items = list.map(function (v, i) {
      return '<div class="kar-item voice-item">' +
          '<button class="voice-item-play" data-vplay="' + i + '"><i class="fas fa-play"></i></button>' +
          '<span class="kar-text">' + escapeHtml(v.text || '（无文字）') +
            '<em class="voice-item-dur">' + (v.duration ? v.duration + '"' : '') + '</em></span>' +
          '<button class="kar-del" data-vdel="' + i + '"><i class="fas fa-times"></i></button>' +
        '</div>';
    }).join('');
  }
  return sGroup('语音条（' + list.length + ' 条）',
    '<div class="kar-list" id="voice-list">' +
      '<div class="voice-items">' + items + '</div>' +
      '<div class="kar-add-row">' +
        '<button class="kar-add-wide" id="voice-upload"><i class="fas fa-plus"></i> 上传语音条</button>' +
      '</div>' +
      '<input type="file" id="voice-file" accept="audio/*" hidden>' +
    '</div>') +
    '<div class="stk-note">梦角回消息时 35% 概率改发语音条（没配字卡时必发）。' +
      '语音条下方会显示你上传时填的文字。</div>';
}

function bindVoiceTab(body, contactId, rerender) {
  if (!contactId) return;
  var upload = body.querySelector('#voice-upload');
  var file = body.querySelector('#voice-file');
  if (upload && file) {
    upload.addEventListener('click', function () { file.click(); });
    file.addEventListener('change', function () {
      var f = (file.files || [])[0];
      file.value = '';
      if (!f) return;
      if (f.size > 2 * 1024 * 1024) { toast('音频请小于 2MB'); return; }
      // 先读时长，再问文字，最后落库
      var url = URL.createObjectURL(f);
      var probe = new Audio(url);
      var done = function (duration) {
        URL.revokeObjectURL(url);
        promptModal('语音条', '上传时显示在语音条下方的文字（可留空）', '', function (v) {
          var audioId = 'v' + newId();
          AudioStore.put(audioId, f).then(function () {
            var list = (voiceLibrary[contactId] || []).slice();
            list.push({ id: newId(), text: (v || '').trim(), duration: duration, audioId: audioId });
            voiceLibrary[contactId] = list;
            saveData();
            rerender();
            toast('已添加语音条');
          }).catch(function (e) { toast('保存失败：' + ((e && e.message) || '存储空间可能不足')); });
        });
      };
      probe.addEventListener('loadedmetadata', function () { done(Math.round(probe.duration || 0)); });
      probe.addEventListener('error', function () { done(0); });
    });
  }
  body.querySelectorAll('[data-vdel]').forEach(function (b) {
    b.addEventListener('click', function () {
      var i = Number(b.getAttribute('data-vdel'));
      var list = (voiceLibrary[contactId] || []).slice();
      var gone = list[i];
      list.splice(i, 1);
      voiceLibrary[contactId] = list;
      if (gone && gone.audioId && typeof AudioStore !== 'undefined' && AudioStore.del) {
        try { AudioStore.del(gone.audioId); } catch (e) {}
      }
      saveData();
      rerender();
    });
  });
  body.querySelectorAll('[data-vplay]').forEach(function (b) {
    b.addEventListener('click', function () {
      var i = Number(b.getAttribute('data-vplay'));
      var v = (voiceLibrary[contactId] || [])[i];
      if (!v || !v.audioId) return;
      AudioStore.get(v.audioId).then(function (blob) {
        if (!blob) { toast('语音文件已丢失'); return; }
        var u = URL.createObjectURL(blob);
        var a = new Audio(u);
        a.play();
        a.addEventListener('ended', function () { URL.revokeObjectURL(u); });
      }).catch(function () { toast('读取失败'); });
    });
  });
}

// 分页点击统一切换
function bindCardTabs(body, kind, contactId, rerender) {
  body.querySelectorAll('.card-tab').forEach(function (b) {
    b.addEventListener('click', function () {
      _cardTab = b.getAttribute('data-tab');
      rerender();
    });
  });
  var tab = _cardTab;
  if (tab === 'sticker') bindStickerTab(body, contactId, rerender);
  else if (tab === 'poke') bindPokeTab(body, contactId, rerender);
  else if (tab === 'voice') bindVoiceTab(body, contactId, rerender);
  else if (tab === 'status') bindStatusTab(body, contactId, rerender);
  else if (tab === 'mood' && typeof moodBindTab === 'function') moodBindTab(body, contactId, rerender);
}
