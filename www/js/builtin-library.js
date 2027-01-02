/* ============ 内置字卡库（基础库 · 全员可用 · 只读） ============
   数据在 js/data/builtin-reply-library.js（随应用自带，不写入存档/导出/备份）。
   - 整包开关：builtinReplyEnabled（存 Storage 键 builtinReplyLibrary，默认关闭）
   - 单卡屏蔽：复用基础库的 disabledReplies，屏蔽后 poolFor 不再抽取
   - 只读：内置数据不改写；可单张/批量复制到用户自己的基础字卡库再编辑
   - 生效池 = 用户基础字卡 replyPool + 启用时的内置字卡（按文本去重，用户副本优先） */

var _blCache = null;
var _blSet = null;

function builtinLibraryRaw() {
  if (typeof BUILTIN_REPLY_LIBRARY === 'undefined' || !BUILTIN_REPLY_LIBRARY ||
      typeof BUILTIN_REPLY_LIBRARY !== 'object') return null;
  return BUILTIN_REPLY_LIBRARY;
}

function _blData() {
  if (_blCache) return _blCache;
  var raw = builtinLibraryRaw();
  if (!raw) return null;
  var replies = [];
  var have = Object.create(null);
  (Array.isArray(raw.replies) ? raw.replies : []).forEach(function (t) {
    if (typeof t !== 'string' || !t || have[t]) return;
    have[t] = 1;
    replies.push(t);
  });
  var groups = [];
  var usedIds = Object.create(null);
  (Array.isArray(raw.groups) ? raw.groups : []).forEach(function (g, i) {
    if (!g || typeof g !== 'object') return;
    var id = 'bl-' + (i + 1);
    while (usedIds[id]) id += 'x';
    usedIds[id] = 1;
    var items = [];
    var seen = Object.create(null);
    (Array.isArray(g.items) ? g.items : []).forEach(function (t) {
      if (typeof t !== 'string' || !have[t] || seen[t]) return;
      seen[t] = 1;
      items.push(t);
    });
    groups.push({
      id: id,
      name: g.name ? String(g.name) : ('分组' + (i + 1)),
      color: (typeof g.color === 'string' && g.color) ? g.color : '#9ca3af',
      items: items
    });
  });
  _blCache = {
    id: raw.id ? String(raw.id) : 'builtin',
    name: raw.name ? String(raw.name) : '内置字卡库',
    replies: replies,
    groups: groups
  };
  return _blCache;
}

function builtinLibraryLoaded() {
  return !!_blData() && _blData().replies.length > 0;
}

function builtinLibraryReplies() {
  var d = _blData();
  return d ? d.replies : [];
}

function builtinLibraryGroups() {
  var d = _blData();
  return d ? d.groups : [];
}

function builtinLibraryEnabled() {
  return (typeof builtinReplyEnabled !== 'undefined') && builtinReplyEnabled === true;
}

function builtinLibraryHas(text) {
  if (!_blSet) {
    _blSet = Object.create(null);
    builtinLibraryReplies().forEach(function (t) { _blSet[t] = 1; });
  }
  return !!_blSet[text];
}

// 写入存档/完整备份的只有开关本身（屏蔽沿用 disabledReplies）
function builtinLibraryState() {
  return { enabled: builtinLibraryEnabled() };
}

function builtinLibrarySummary() {
  var replies = builtinLibraryReplies();
  var groups = builtinLibraryGroups();
  var blocked = 0;
  var dis = (typeof disabledReplies !== 'undefined' && Array.isArray(disabledReplies)) ? disabledReplies : [];
  if (dis.length && replies.length) {
    var disSet = Object.create(null);
    dis.forEach(function (t) { disSet[t] = 1; });
    for (var i = 0; i < replies.length; i++) {
      if (disSet[replies[i]]) blocked++;
    }
  }
  return {
    total: replies.length,
    groups: groups.length,
    blocked: blocked,
    available: Math.max(0, replies.length - blocked),
    enabled: builtinLibraryEnabled()
  };
}

// 当前生效的基础字卡池（全员可用）：用户基础字卡 + 启用时的内置字卡，按文本去重（用户副本优先）
function effectiveBaseReplies() {
  var own = (typeof replyPool !== 'undefined' && Array.isArray(replyPool)) ? replyPool : [];
  if (!builtinLibraryEnabled()) return own;
  var replies = builtinLibraryReplies();
  if (!replies.length) return own;
  var have = Object.create(null);
  own.forEach(function (t) { have[t] = 1; });
  var out = own.slice();
  for (var i = 0; i < replies.length; i++) {
    var t = replies[i];
    if (!have[t]) { have[t] = 1; out.push(t); }
  }
  return out;
}
