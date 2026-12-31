/* ============ 字卡传讯 · 学语 ============ */
/* 开启后拾取用户在单聊 / 群聊里说过的话，回复时偶尔化用；TA 还会定期翻主字卡库来找你改 / 删。 */

var INSPIRE_FREQ_OPTS = [
  { v: 2, label: '每2小时' },
  { v: 6, label: '每6小时' },
  { v: 12, label: '每12小时' },
  { v: 24, label: '每天' },
  { v: 72, label: '每3天' },
  { v: 168, label: '每周' },
  { v: 0, label: '关闭' }
];
var INSPIRE_SRC_NAME = { chat: '聊天', letter: '信件', moment: '朋友圈', group: '群聊', manual: '手动' };
var INSPIRE_HOUR = 3600000;
var _inspireExpanded = {};
var _inspireIdSeq = 0;
var _inspirePunctRe = null;
try { _inspirePunctRe = new RegExp('[\\p{P}\\p{S}]', 'gu'); } catch (e) { _inspirePunctRe = null; }

function _inspireClamp(v, min, max, def) {
  var n = Number(v);
  if (!isFinite(n)) return def;
  return Math.max(min, Math.min(max, n));
}
function _inspireInt(v, min, max, def) {
  return Math.round(_inspireClamp(v, min, max, def));
}

// 归一化去重键：去掉空白与标点 / 符号并转小写
function _inspireNormKey(text) {
  var s = String(text == null ? '' : text);
  try {
    if (_inspirePunctRe) {
      return s.replace(/[\s\uFEFF\u200B\u00A0]+/g, '').replace(_inspirePunctRe, '').toLowerCase();
    }
  } catch (e) {}
  return s.replace(/[\s\uFEFF\u200B\u00A0]+/g, '')
    .replace(/[!-\/:-@\[-`{-~\u2000-\u206F\u3000-\u303F\uFF00-\uFFEF]/g, '')
    .toLowerCase();
}
function _inspireKey(text) {
  var k = _inspireNormKey(text);
  return k || String(text == null ? '' : text).trim().toLowerCase();
}
function _inspireHasDuplicate(items, text) {
  var exact = String(text == null ? '' : text);
  var key = _inspireKey(exact);
  var list = Array.isArray(items) ? items : [];
  for (var i = 0; i < list.length; i++) {
    var it = list[i];
    var t = it && typeof it === 'object' ? String(it.t == null ? '' : it.t) : String(it == null ? '' : it);
    if (t === exact) return true;
    if (key && _inspireKey(t) === key) return true;
  }
  return false;
}

function _inspireDefaultRole() {
  return { on: false, pickP: 100, useP: 18, askH: 72, items: [], trash: [], lastAsk: 0 };
}
function normalizeInspireRole(raw) {
  var src = (raw && typeof raw === 'object') ? raw : {};
  var out = _inspireDefaultRole();
  out.on = !!src.on;
  out.pickP = _inspireInt(src.pickP, 1, 100, 100);
  out.useP = _inspireInt(src.useP, 1, 100, 18);
  if (src.askH === 0 || src.askH === '0') out.askH = 0;
  else if (typeof src.askH !== 'undefined' && src.askH !== null && isFinite(Number(src.askH)) && Number(src.askH) >= 0) {
    out.askH = Math.round(Number(src.askH));
  } else out.askH = 72;
  out.lastAsk = Number(src.lastAsk) > 0 ? Number(src.lastAsk) : 0;

  var usedIds = {};
  var rawItems = Array.isArray(src.items) ? src.items : [];
  rawItems.forEach(function (it, idx) {
    if (!it) return;
    var t = (typeof it === 'string') ? it : String(it.t != null ? it.t : (it.text != null ? it.text : ''));
    t = t.trim();
    if (!t || t.indexOf('data:image') === 0 || /^https?:\/\//i.test(t)) return;
    if (t.length > 120) t = t.slice(0, 120);
    var ts = Number(it && it.ts) > 0 ? Number(it.ts) : 0;
    var id = String((it && it.id) || '');
    if (!id || usedIds[id]) id = 'in_' + (ts || Date.now()) + '_' + idx + '_' + (++_inspireIdSeq);
    usedIds[id] = 1;
    var srcName = String((it && it.src) || 'chat');
    if (!Object.prototype.hasOwnProperty.call(INSPIRE_SRC_NAME, srcName)) srcName = 'chat';
    out.items.push({
      id: id,
      t: t,
      src: srcName,
      ts: ts,
      u: Math.max(0, Math.floor(Number(it && it.u) || 0))
    });
  });

  var rawTrash = Array.isArray(src.trash) ? src.trash : [];
  rawTrash.forEach(function (tr) {
    if (!tr || typeof tr !== 'object') return;
    var kind = tr.kind === 'own' ? 'own' : (tr.kind === 'base' ? 'base' : '');
    var text = String(tr.text == null ? '' : tr.text).trim();
    if (!kind || !text) return;
    if (out.trash.length >= 300) return;
    var label = String(tr.label || (kind === 'own' ? '专属字卡' : '基础字卡'));
    out.trash.push({ kind: kind, text: text, label: label, t: Number(tr.t) || 0 });
  });
  return out;
}
function normalizeInspireData(raw) {
  var out = { roles: {} };
  if (!raw || typeof raw !== 'object' || !raw.roles || typeof raw.roles !== 'object') return out;
  Object.keys(raw.roles).forEach(function (rid) {
    if (!rid) return;
    out.roles[rid] = normalizeInspireRole(raw.roles[rid]);
  });
  return out;
}
function normalizePendingInspireAsks(raw) {
  if (!Array.isArray(raw)) return [];
  var out = [], seen = {};
  raw.forEach(function (p) {
    if (!p || typeof p !== 'object') return;
    var rid = String(p.roleId == null ? '' : p.roleId);
    var fire = Number(p.fireTime);
    if (!rid || !isFinite(fire) || seen[rid]) return;
    seen[rid] = 1;
    out.push({ roleId: rid, fireTime: fire });
  });
  return out;
}

function _inspireIsGroup(c) {
  if (!c) return true;
  if (c.type === 'group') return true;
  try { return typeof isGroupContact === 'function' && isGroupContact(c); } catch (e) { return false; }
}
function _inspireContact(roleId) {
  var rid = String(roleId == null ? '' : roleId);
  if (!rid || !Array.isArray(contacts)) return null;
  for (var i = 0; i < contacts.length; i++) {
    var c = contacts[i];
    if (c && c.id === rid) return _inspireIsGroup(c) ? null : c;
  }
  return null;
}
function _inspireSingleContacts() {
  if (!Array.isArray(contacts)) return [];
  return contacts.filter(function (c) { return c && !_inspireIsGroup(c); });
}
function _inspireRoleData(roleId, create) {
  var rid = String(roleId == null ? '' : roleId);
  if (!rid) return null;
  if (!inspireData || typeof inspireData !== 'object') inspireData = { roles: {} };
  if (!inspireData.roles || typeof inspireData.roles !== 'object') inspireData.roles = {};
  var r = inspireData.roles[rid];
  if (!r) {
    if (create === false) return null;
    r = _inspireDefaultRole();
    inspireData.roles[rid] = r;
  }
  if (typeof r.on !== 'boolean') r.on = !!r.on;
  if (typeof r.pickP !== 'number' || !isFinite(r.pickP)) r.pickP = 100;
  if (typeof r.useP !== 'number' || !isFinite(r.useP)) r.useP = 18;
  if (typeof r.askH !== 'number' || !isFinite(r.askH) || r.askH < 0) r.askH = 72;
  if (!Array.isArray(r.items)) r.items = [];
  if (!Array.isArray(r.trash)) r.trash = [];
  if (typeof r.lastAsk !== 'number' || !isFinite(r.lastAsk)) r.lastAsk = 0;
  return r;
}
function _inspireEnsureRole(roleId) { return _inspireRoleData(roleId, true); }
function _inspireSave() {
  try { if (typeof saveData === 'function') saveData(); } catch (e) {}
}
function _inspireMakeId(r, now) {
  var id;
  do {
    id = 'in_' + now + '_' + Math.floor(Math.random() * 100000) + '_' + (++_inspireIdSeq);
  } while (r && Array.isArray(r.items) && r.items.some(function (it) { return it && it.id === id; }));
  return id;
}
function _inspireDropPending(roleId) {
  if (!Array.isArray(pendingInspireAsks)) { pendingInspireAsks = []; return; }
  var rid = String(roleId == null ? '' : roleId);
  for (var i = pendingInspireAsks.length - 1; i >= 0; i--) {
    if (!pendingInspireAsks[i] || String(pendingInspireAsks[i].roleId) === rid) pendingInspireAsks.splice(i, 1);
  }
}

// ---------- 采集（仅单聊 / 群聊 + 手动） ----------
function inspireCapture(text, src, targetRoleId) {
  try {
    var raw = String(text == null ? '' : text).trim();
    if (!raw) return false;
    if (raw.indexOf('data:image') === 0) return false;
    if (/^https?:\/\//i.test(raw)) return false;
    var t = raw.length > 120 ? raw.slice(0, 120) : raw;
    var source = (src === 'group' || src === 'manual') ? src : 'chat';
    var targets = [];
    if (targetRoleId) {
      var c = _inspireContact(targetRoleId);
      if (!c) return false;
      targets.push(c.id);
    } else if (source === 'group') {
      _inspireSingleContacts().forEach(function (c) { targets.push(c.id); });
    } else {
      return false;
    }
    var now = Date.now(), changed = false;
    targets.forEach(function (rid) {
      var r = _inspireRoleData(rid, false);
      if (!r || !r.on) return;
      var pp = _inspireClamp(r.pickP, 1, 100, 100);
      if (Math.random() * 100 >= pp) return;
      if (_inspireHasDuplicate(r.items, t)) return;
      r.items.unshift({ id: _inspireMakeId(r, now), t: t, src: source, ts: now, u: 0 });
      changed = true;
    });
    if (changed) _inspireSave();
    return changed;
  } catch (e) { return false; }
}

// ---------- 化用 ----------
function _inspireValidItems(r) {
  if (!r || !Array.isArray(r.items)) return [];
  return r.items.filter(function (it) {
    if (!it || typeof it.t !== 'string' || !it.t) return false;
    if (it.t.indexOf('data:image') === 0) return false;
    if (/^https?:\/\//i.test(it.t)) return false;
    return true;
  });
}
function inspirePickUse(roleId) {
  try {
    var r = _inspireRoleData(roleId, false);
    if (!r || !r.on) return null;
    var p = _inspireClamp(r.useP, 0, 100, 18);
    if (Math.random() * 100 >= p) return null;
    var pool = _inspireValidItems(r);
    if (!pool.length) return null;
    var it = pool[Math.floor(Math.random() * pool.length)];
    if (!it) return null;
    return { id: it.id, content: it.t, src: it.src || 'chat', ts: it.ts || 0 };
  } catch (e) { return null; }
}
function inspireCommitUse(roleId, id) {
  try {
    if (!id) return false;
    var r = _inspireRoleData(roleId, false);
    if (!r || !Array.isArray(r.items)) return false;
    for (var i = 0; i < r.items.length; i++) {
      if (r.items[i] && r.items[i].id === id) {
        r.items[i].u = (Number(r.items[i].u) || 0) + 1;
        _inspireSave();
        return true;
      }
    }
  } catch (e) {}
  return false;
}
function inspireHasUsable(roleId) {
  try {
    var r = _inspireRoleData(roleId, false);
    if (!r || !r.on) return false;
    if (_inspireClamp(r.useP, 0, 100, 18) <= 0) return false;
    return _inspireValidItems(r).length > 0;
  } catch (e) { return false; }
}
function _inspireSrcDate(ts) {
  if (!ts) return '';
  try {
    var dt = new Date(ts);
    if (isNaN(dt.getTime())) return '';
    return (dt.getMonth() + 1) + '月' + dt.getDate() + '日';
  } catch (e) { return ''; }
}
function inspireTagText(meta) {
  if (!meta) return '';
  var src = INSPIRE_SRC_NAME[meta.src] || '聊天';
  var date = _inspireSrcDate(meta.ts);
  return '💡 化用了你 ' + (date ? date + ' ' : '') + src + ' 说过的话';
}

// ---------- 候选卡（只取主字卡：基础 replyPool + 该梦角专属 contactReplyPools） ----------
function _inspireBasePool() { return Array.isArray(replyPool) ? replyPool : []; }
function _inspireOwnPool(roleId) {
  if (!contactReplyPools || typeof contactReplyPools !== 'object') return [];
  return Array.isArray(contactReplyPools[roleId]) ? contactReplyPools[roleId] : [];
}
function _inspireRoleDisabled(roleId, create) {
  if (!disabledPoolReplies || typeof disabledPoolReplies !== 'object') disabledPoolReplies = {};
  var list = disabledPoolReplies[roleId];
  if (!Array.isArray(list)) {
    if (create === false) return null;
    list = [];
    disabledPoolReplies[roleId] = list;
  }
  return list;
}
function _inspireRemoveAll(arr, text) {
  if (!Array.isArray(arr)) return;
  for (var i = arr.length - 1; i >= 0; i--) {
    if (arr[i] === text) arr.splice(i, 1);
  }
}
function _inspireAddUnique(arr, text) {
  if (!Array.isArray(arr)) return;
  if (arr.indexOf(text) === -1) arr.push(text);
}
function _inspireCleanPoolGroups(roleId, oldText, newText) {
  if (!poolGroups || typeof poolGroups !== 'object') return;
  var groups = poolGroups[roleId];
  if (!Array.isArray(groups)) return;
  groups.forEach(function (g) {
    if (!g || !Array.isArray(g.items)) return;
    if (newText) {
      var mapped = [];
      g.items.forEach(function (t) {
        var v = (t === oldText) ? newText : t;
        if (mapped.indexOf(v) === -1) mapped.push(v);
      });
      g.items = mapped;
    } else {
      g.items = g.items.filter(function (t) { return t !== oldText; });
    }
  });
}
function inspireCandidatesForRole(roleOrId) {
  var role = (typeof roleOrId === 'string') ? _inspireContact(roleOrId) : roleOrId;
  if (!role || !role.id || _inspireIsGroup(role)) return [];
  var rid = role.id;
  var r = _inspireRoleData(rid, false);
  var trashBase = {}, trashOwn = {};
  if (r && Array.isArray(r.trash)) {
    r.trash.forEach(function (tr) {
      if (!tr || !tr.text) return;
      if (tr.kind === 'base') trashBase[tr.text] = 1;
      else if (tr.kind === 'own') trashOwn[tr.text] = 1;
    });
  }
  var blocked = (Array.isArray(disabledReplies) ? disabledReplies : [])
    .concat(_inspireRoleDisabled(rid, false) || []);
  var cands = [];
  _inspireBasePool().forEach(function (raw) {
    if (typeof raw !== 'string') return;
    var t = raw.trim();
    if (!t || t.indexOf('data:image') === 0) return;
    if (blocked.indexOf(raw) !== -1 || blocked.indexOf(t) !== -1) return;
    if (trashBase[t] || trashBase[raw]) return;
    cands.push({ kind: 'base', type: 'reply', text: t, label: '基础字卡' });
  });
  _inspireOwnPool(rid).forEach(function (raw) {
    if (typeof raw !== 'string') return;
    var t = raw.trim();
    if (!t || t.indexOf('data:image') === 0) return;
    if (blocked.indexOf(raw) !== -1 || blocked.indexOf(t) !== -1) return;
    if (trashOwn[t] || trashOwn[raw]) return;
    cands.push({ kind: 'own', type: 'reply', text: t, label: '专属字卡' });
  });
  return cands;
}
function _inspireTextTaken(roleId, newText, oldKind, oldText) {
  var key = _inspireKey(newText);
  function same(t) {
    if (typeof t !== 'string') return false;
    if (t === newText) return true;
    return key && _inspireKey(t) === key;
  }
  var base = _inspireBasePool();
  for (var i = 0; i < base.length; i++) {
    var bt = base[i];
    if (oldKind === 'base' && bt === oldText) continue;
    if (same(bt)) return true;
  }
  var own = _inspireOwnPool(roleId);
  for (var j = 0; j < own.length; j++) {
    var ot = own[j];
    if (oldKind === 'own' && ot === oldText) continue;
    if (same(ot)) return true;
  }
  return false;
}
function _inspireTrashAdd(r, card) {
  if (!r || !card) return;
  if (!Array.isArray(r.trash)) r.trash = [];
  var kind = card.kind === 'own' ? 'own' : 'base';
  r.trash.unshift({
    kind: kind,
    text: String(card.text == null ? '' : card.text),
    label: String(card.label || (kind === 'own' ? '专属字卡' : '基础字卡')),
    t: Date.now()
  });
  if (r.trash.length > 300) r.trash.length = 300;
}

function inspireDeleteCard(roleId, card) {
  try {
    var rid = String(roleId == null ? '' : roleId);
    if (!rid || !card || card.text == null) return false;
    var text = String(card.text);
    if (!text) return false;
    var r = _inspireEnsureRole(rid);
    var kind = card.kind === 'own' ? 'own' : 'base';
    if (kind === 'base') {
      // 只对这位梦角停用这张基础卡，不动基础字卡库与其他梦角
      var dl = _inspireRoleDisabled(rid, true);
      _inspireAddUnique(dl, text);
      _inspireTrashAdd(r, { kind: 'base', text: text, label: card.label || '基础字卡' });
    } else {
      var own = _inspireOwnPool(rid);
      _inspireRemoveAll(own, text);
      _inspireCleanPoolGroups(rid, text, null);
      // 专属卡没了，清理它可能留下的停用记录；如果同名基础卡还在，保留停用状态避免误启用基础卡
      if (_inspireBasePool().indexOf(text) === -1) {
        _inspireRemoveAll(_inspireRoleDisabled(rid, false), text);
      }
      _inspireTrashAdd(r, { kind: 'own', text: text, label: card.label || '专属字卡' });
    }
    _inspireSave();
    return true;
  } catch (e) { return false; }
}

function inspireEditCard(roleId, card, newText) {
  try {
    var rid = String(roleId == null ? '' : roleId);
    if (!rid || !card || card.text == null) return false;
    if (!_inspireContact(rid)) return false;
    var nt = String(newText == null ? '' : newText).trim();
    if (!nt) return false;
    if (nt.length > 120) nt = nt.slice(0, 120);
    var old = String(card.text);
    if (!old) return false;
    var kind = card.kind === 'own' ? 'own' : 'base';
    if (nt === old) return true;
    if (_inspireTextTaken(rid, nt, kind, old)) return false;
    var r = _inspireEnsureRole(rid);

    if (kind === 'own') {
      var own = _inspireOwnPool(rid);
      var hit = false;
      for (var i = 0; i < own.length; i++) {
        if (own[i] === old) { own[i] = nt; hit = true; }
      }
      if (!hit) return false;
      _inspireCleanPoolGroups(rid, old, nt);
      // 专属卡改名不影响基础卡的停用状态；如果 old 只是专属卡自己的残留屏蔽记录，顺手清掉
      var dl = _inspireRoleDisabled(rid, false);
      if (dl && _inspireBasePool().indexOf(old) === -1) _inspireRemoveAll(dl, old);
    } else {
      if (_inspireBasePool().indexOf(old) === -1) return false;
      if (!contactReplyPools || typeof contactReplyPools !== 'object') contactReplyPools = {};
      if (!Array.isArray(contactReplyPools[rid])) contactReplyPools[rid] = [];
      _inspireAddUnique(contactReplyPools[rid], nt);
      _inspireAddUnique(_inspireRoleDisabled(rid, true), old);
      _inspireTrashAdd(r, { kind: 'base', text: old, label: card.label || '基础字卡' });
    }
    _inspireSave();
    return true;
  } catch (e) { return false; }
}

function inspireRestoreCard(roleId, idx) {
  try {
    var rid = String(roleId == null ? '' : roleId);
    if (!rid || !_inspireContact(rid)) return false;
    var r = _inspireRoleData(rid, false);
    if (!r || !Array.isArray(r.trash)) return false;
    idx = parseInt(idx, 10);
    if (!(idx >= 0 && idx < r.trash.length)) return false;
    var card = r.trash[idx];
    if (!card || !card.text) return false;
    if (card.kind === 'base') {
      _inspireRemoveAll(_inspireRoleDisabled(rid, false), card.text);
    } else {
      if (!contactReplyPools || typeof contactReplyPools !== 'object') contactReplyPools = {};
      if (!Array.isArray(contactReplyPools[rid])) contactReplyPools[rid] = [];
      _inspireAddUnique(contactReplyPools[rid], card.text);
    }
    r.trash.splice(idx, 1);
    _inspireSave();
    return true;
  } catch (e) { return false; }
}

function inspireTrashDelete(roleId, idx) {
  try {
    var r = _inspireRoleData(roleId, false);
    if (!r || !Array.isArray(r.trash)) return false;
    idx = parseInt(idx, 10);
    if (!(idx >= 0 && idx < r.trash.length)) return false;
    r.trash.splice(idx, 1);
    _inspireSave();
    return true;
  } catch (e) { return false; }
}

function _inspireAppendReply(roleId, text) {
  try {
    var rid = String(roleId == null ? '' : roleId);
    if (!rid || !text || !contactAlive(rid)) return null;
    if (!messagesByContact[rid]) messagesByContact[rid] = [];
    var now = Date.now();
    var msg = {
      id: (typeof newId === 'function') ? newId() : ('msg_' + now + '_' + Math.floor(Math.random() * 1000)),
      contactId: rid,
      sender: 'partner',
      senderId: rid,
      text: text,
      image: null,
      voice: null,
      timestamp: now,
      status: 'read',
      favorited: false,
      recalled: false,
      replyTo: null,
      type: 'normal'
    };
    messagesByContact[rid].push(msg);
    var c = _inspireContact(rid);
    if (c && !(Number(c.lastTime) >= now)) c.lastTime = now;
    _inspireSave();
    return msg;
  } catch (e) { return null; }
}

function inspireResolveAsk(roleId, card, action, newText) {
  var rid = String(roleId == null ? '' : roleId);
  var act = action === 'delete' ? 'del' : (action === 'edit' ? 'edit' : (action === 'del' ? 'del' : 'keep'));
  try {
    if (!rid || !contactAlive(rid)) return { ok: false, action: act, reply: '' };
    var ok = false, reply = '';
    if (act === 'del') {
      ok = inspireDeleteCard(rid, card);
      reply = '好，那我把它从卡库里拿掉啦。';
    } else if (act === 'edit') {
      ok = inspireEditCard(rid, card, newText);
      reply = ok ? '嗯！这样说就像我了，我记住了。' : '这句好像已经有啦，换一个？';
    } else {
      ok = true;
      reply = '好，那就先留着，我再慢慢体会。';
    }
    _inspireAppendReply(rid, reply);
    if (ok) {
      _inspireDropPending(rid);
      inspireScheduleAsk(rid);
    }
    _inspireSave();
    if (activeContactId === rid && typeof renderAllMessages === 'function') renderAllMessages();
    return { ok: ok, action: act, reply: reply };
  } catch (e) {
    return { ok: false, action: act, reply: '' };
  }
}

// ---------- 主动理卡 ----------
function inspireScheduleAsk(roleId) {
  try {
    var rid = String(roleId == null ? '' : roleId);
    var role = _inspireContact(rid);
    if (!role) return false;
    var r = _inspireRoleData(rid, false);
    if (!r || !r.on || !(Number(r.askH) > 0)) return false;
    if (!Array.isArray(pendingInspireAsks)) pendingInspireAsks = [];
    if (pendingInspireAsks.some(function (p) { return p && String(p.roleId) === rid; })) return false;
    if (!inspireCandidatesForRole(role).length) return false;
    var jitter = 0.7 + Math.random() * 0.6; // ±30%
    var fire = Date.now() + Number(r.askH) * INSPIRE_HOUR * jitter;
    pendingInspireAsks.push({ roleId: rid, fireTime: fire });
    _inspireSave();
    return true;
  } catch (e) { return false; }
}

function _inspireAskContent() {
  var pres = [
    '我翻自己卡库的时候看到这句，总觉得不像我会说的话……',
    '这句卡在我这儿放了好久了，怎么念都有点别扭，',
    '我又翻到这句啦，感觉不太像我的语气，'
  ];
  var tails = ['你帮我改改？还是干脆删掉？', '要不要帮我换个说法？', '你看是留着还是删掉呀？'];
  return pres[Math.floor(Math.random() * pres.length)] + tails[Math.floor(Math.random() * tails.length)];
}

function inspireFireAsk(roleId) {
  try {
    var rid = String(roleId == null ? '' : roleId);
    var role = _inspireContact(rid);
    if (!role) return false;
    var r = _inspireRoleData(rid, false);
    if (!r || !r.on) return false;
    // 小黑屋 / 反向小黑屋 / 情绪拉黑期间不主动打扰
    if (typeof darkroomBlocks === 'function' && darkroomBlocks(rid)) return false;
    if (typeof emotionBlocksReply === 'function' && emotionBlocksReply(rid)) return false;
    if (typeof settings !== 'undefined' && settings && settings.replyEnabled === false) return false;
    var cands = inspireCandidatesForRole(role);
    if (!cands.length) return false;
    var card = cands[Math.floor(Math.random() * cands.length)];
    if (!card) return false;
    var content = _inspireAskContent();
    var now = Date.now();
    var msg = {
      id: (typeof newId === 'function') ? newId() : ('msg_' + now + '_' + Math.floor(Math.random() * 1000)),
      contactId: rid,
      sender: 'partner',
      senderId: rid,
      text: content,
      content: content,
      image: null,
      voice: null,
      timestamp: now,
      status: 'read',
      favorited: false,
      recalled: false,
      replyTo: null,
      type: 'inspire-ask',
      cardKind: card.kind,
      cardType: card.type,
      cardLabel: card.label,
      cardText: card.text
    };
    if (typeof addMessage === 'function') addMessage(msg);
    else {
      if (!messagesByContact[rid]) messagesByContact[rid] = [];
      messagesByContact[rid].push(msg);
    }
    r.lastAsk = now;
    _inspireSave();
    return true;
  } catch (e) { return false; }
}

function inspireCatchup() {
  try {
    if (!Array.isArray(pendingInspireAsks)) pendingInspireAsks = [];
    var now = Date.now(), due = [], keep = [];
    pendingInspireAsks.forEach(function (p) {
      if (!p || !p.roleId) return;
      var ft = Number(p.fireTime);
      if (!isFinite(ft)) return;
      if (ft <= now) due.push(p);
      else keep.push(p);
    });
    if (due.length) {
      pendingInspireAsks.length = 0;
      keep.forEach(function (p) { pendingInspireAsks.push(p); });
      _inspireSave();
    }
    due.forEach(function (p) {
      try { inspireFireAsk(p.roleId); } catch (e) {}
      // 不管发没发成（私聊不存在 / 小黑屋 / 没有候选卡），都排下一次
      try { inspireScheduleAsk(p.roleId); } catch (e) {}
    });
    return due.length;
  } catch (e) { return 0; }
}

function inspireStartup() {
  try {
    inspireCatchup();
    if (!Array.isArray(pendingInspireAsks)) pendingInspireAsks = [];
    _inspireSingleContacts().forEach(function (c) {
      var r = _inspireRoleData(c.id, false);
      if (!r || !r.on || !(Number(r.askH) > 0)) return;
      if (pendingInspireAsks.some(function (p) { return p && String(p.roleId) === c.id; })) return;
      inspireScheduleAsk(c.id);
    });
  } catch (e) {}
}

function inspireSetEnabled(roleId, on, opts) {
  try {
    var rid = String(roleId == null ? '' : roleId);
    if (!_inspireContact(rid)) return false;
    var r = _inspireEnsureRole(rid);
    r.on = !!on;
    if (!r.on) _inspireDropPending(rid);
    else if (Number(r.askH) > 0) inspireScheduleAsk(rid);
    _inspireSave();
    if (opts && opts.toast && typeof toast === 'function') toast(r.on ? '已开启' : '已关闭');
    return true;
  } catch (e) { return false; }
}

function inspirePurgeContact(roleId) {
  var rid = String(roleId == null ? '' : roleId);
  if (!rid) return;
  try { if (inspireData && inspireData.roles) delete inspireData.roles[rid]; } catch (e) {}
  try { _inspireDropPending(rid); } catch (e) {}
  try { delete _inspireExpanded[rid]; } catch (e) {}
  _inspireSave();
}

// ---------- 聊天气泡：TA 主动来问 ----------
function inspireAskCardHtml(msg) {
  var content = escapeHtml((msg && (msg.content || msg.text)) || '');
  var label = escapeHtml((msg && msg.cardLabel) || '字卡');
  var cardText = escapeHtml((msg && msg.cardText) || '');
  var done = msg && msg.insResolved;
  var doneTxt = '';
  if (done === 'del') doneTxt = '已删掉';
  else if (done === 'edit') doneTxt = '已帮TA改好';
  else if (done === 'keep') doneTxt = '已留着';
  var foot = doneTxt
    ? '<div class="ins-ask-done">✅ ' + doneTxt + '</div>'
    : '<div class="ins-ask-actions">' +
        '<button class="ins-ask-btn ins-ask-edit" type="button" data-ins-act="edit">✏️ 帮TA改</button>' +
        '<button class="ins-ask-btn ins-ask-del" type="button" data-ins-act="del">🗑️ 删掉</button>' +
        '<button class="ins-ask-btn ins-ask-keep" type="button" data-ins-act="keep">💛 先留着</button>' +
      '</div>';
  return '<div class="ins-ask-text">' + content + '</div>' +
    '<div class="ins-ask-src">来自：' + label + '</div>' +
    '<div class="ins-ask-quote">「<span class="ins-ask-qtext">' + cardText + '</span>」</div>' +
    foot;
}

function _inspireAskCardOf(msg) {
  return {
    kind: (msg && msg.cardKind) || 'base',
    type: (msg && msg.cardType) || 'reply',
    text: (msg && msg.cardText) || '',
    label: (msg && msg.cardLabel) || ((msg && msg.cardKind === 'own') ? '专属字卡' : '基础字卡')
  };
}

function _inspireRerenderChat(roleId) {
  try {
    if (activeContactId === roleId && typeof renderAllMessages === 'function') renderAllMessages();
  } catch (e) {}
}

function inspireBindAskRow(row, msg) {
  if (!row || !msg || msg.type !== 'inspire-ask' || msg.insResolved) return;
  var buttons = row.querySelectorAll('.ins-ask-actions button');
  Array.prototype.forEach.call(buttons, function (btn) {
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      var act = btn.getAttribute('data-ins-act');
      var rid = String(msg.senderId || msg.contactId || '');
      if (!rid) return;
      var card = _inspireAskCardOf(msg);
      if (act === 'edit') {
        var editDesc = (card.kind === 'own')
          ? '修改后，这张专属字卡会直接替换成新的说法。'
          : '修改后，这张基础字卡会为这位梦角停用，新说法存成 TA 的专属字卡；其他梦角不受影响。';
        _inspirePrompt('把这句改成TA会说的样子', editDesc, msg.cardText || '', function (val) {
          var nt = String(val == null ? '' : val).trim();
          if (!nt) { if (typeof toast === 'function') toast('内容不能为空'); return; }
          var res = window.__inspire.resolveAsk(rid, card, 'edit', nt);
          if (res && res.ok) {
            msg.insResolved = 'edit';
            _inspireSave();
          }
          _inspireRerenderChat(msg.contactId || rid);
        });
        return;
      }
      var resolvedAct = (act === 'del') ? 'del' : 'keep';
      var res = null;
      if (window.__inspire && typeof window.__inspire.resolveAsk === 'function') {
        res = window.__inspire.resolveAsk(rid, card, resolvedAct);
      }
      if (res && res.ok) msg.insResolved = resolvedAct;
      _inspireSave();
      _inspireRerenderChat(msg.contactId || rid);
    });
  });
}

// ---------- 面板 ----------
function _inspireTagLastModal() {
  try {
    var masks = document.querySelectorAll('.modal-mask');
    if (masks && masks.length) {
      var last = masks[masks.length - 1];
      if (last && last.classList) last.classList.add('inspire-modal-mask');
    }
  } catch (e) {}
}
function _inspireConfirm(title, desc, onOk, opts) {
  try {
    if (typeof confirmModal === 'function') {
      confirmModal(title, desc, onOk, opts);
      _inspireTagLastModal();
      return;
    }
  } catch (e) {}
  try { if (typeof window.confirm === 'function' && window.confirm(title + '\n\n' + desc) && onOk) onOk(); } catch (e2) {}
}
function _inspirePrompt(title, desc, prefill, onOk, emptyMsg) {
  var empty = emptyMsg || '内容不能为空';
  try {
    if (typeof confirmModal === 'function') {
      confirmModal(title, desc || ' ', onOk, {
        input: prefill || '',
        validate: function (v) { return String(v == null ? '' : v).trim().length > 0; },
        invalidText: empty
      });
      _inspireTagLastModal();
      return;
    }
  } catch (e) {}
  try {
    var v = typeof window.prompt === 'function' ? window.prompt(title + '\n\n' + desc, prefill || '') : null;
    if (v === null || v === undefined) return;
    if (!String(v).trim()) { if (typeof toast === 'function') toast(empty); return; }
    if (onOk) onOk(v);
  } catch (e2) {}
}

function _inspirePanelHtml() {
  var roles = _inspireSingleContacts();
  var html =
    '<div class="insp-panel" role="dialog" aria-modal="true" aria-label="学语">' +
      '<div class="insp-head">' +
        '<button type="button" class="insp-back" data-ins-act="close" aria-label="返回">‹</button>' +
        '<div class="insp-title">💡 学语</div>' +
        '<div class="insp-head-sp"></div>' +
      '</div>' +
      '<div class="insp-body">' +
        '<div class="insp-note">开启后，TA 会拾取你在<b>聊天、群聊</b>里说过的话，回复时偶尔化用，气泡下会用小灰字标明日期和来源。TA 还会定期翻自己的主字卡库，把觉得不像自己语气的字卡拿来找你改或删；改 / 删基础字卡只影响这一位梦角，删掉的都进回收站，可还原。</div>';

  if (!roles.length) {
    html += '<div class="insp-empty">还没有梦角，先创建一个吧～</div>';
  }
  roles.forEach(function (role, idx) {
    var rid = String(role.id);
    var r = _inspireRoleData(rid, false) || _inspireDefaultRole();
    var isOpen = !!_inspireExpanded[rid];
    html += '<div class="insp-card' + (r.on ? ' insp-on' : '') + '" data-rid="' + escapeHtml(rid) + '">' +
      '<div class="insp-card-head">' +
        '<div class="insp-ava">' + avatarHtml(contactAvatar(role)) + '</div>' +
        '<div class="insp-card-mid">' +
          '<div class="insp-name">' + escapeHtml(role.name || '梦角') + '</div>' +
          '<div class="insp-stat">已学语 ' + r.items.length + ' 条 · 回收站 ' + r.trash.length + (r.on ? ' · 已开启' : ' · 未开启') + '</div>' +
        '</div>' +
        '<button type="button" class="insp-switch' + (r.on ? ' on' : '') + '" data-ins-act="toggle" data-rid="' + escapeHtml(rid) + '" aria-label="' + (r.on ? '关闭学语' : '开启学语') + '" aria-pressed="' + (r.on ? 'true' : 'false') + '"><span></span></button>' +
      '</div>';

    if (isOpen) {
      html += '<div class="insp-detail">' +
        '<div class="insp-slider-lab">学语概率 <b id="insp-ppv-' + idx + '">' + r.pickP + '%</b> <span>（TA 学到你说的话的概率，100%=必学）</span></div>' +
        '<input type="range" min="1" max="100" value="' + r.pickP + '" class="insp-slider" data-ins-act="pickp" data-rid="' + escapeHtml(rid) + '" data-idx="' + idx + '" aria-label="学语概率">' +
        '<div class="insp-slider-lab">化用概率 <b id="insp-pv-' + idx + '">' + r.useP + '%</b> <span>（回复时用出来的概率）</span></div>' +
        '<input type="range" min="1" max="100" value="' + r.useP + '" class="insp-slider" data-ins-act="usep" data-rid="' + escapeHtml(rid) + '" data-idx="' + idx + '" aria-label="化用概率">' +

        '<div class="insp-slider-lab insp-freq-lab">TA 找你理卡的频率</div>' +
        '<div class="insp-freqs">' + INSPIRE_FREQ_OPTS.map(function (o) {
          var on = (Number(r.askH) || 0) === o.v;
          return '<button type="button" class="insp-freq' + (on ? ' on' : '') + '" data-ins-act="freq" data-rid="' + escapeHtml(rid) + '" data-v="' + o.v + '">' + o.label + '</button>';
        }).join('') + '</div>' +

        '<div class="insp-mini-row">' +
          '<button type="button" class="insp-mini" data-ins-act="add" data-rid="' + escapeHtml(rid) + '">＋ 手动添加学语句</button>' +
          '<button type="button" class="insp-mini insp-danger" data-ins-act="clear" data-rid="' + escapeHtml(rid) + '">🗑 清空学语</button>' +
        '</div>';

      if (!r.items.length) {
        html += '<div class="insp-list-empty">还没有学语内容，去聊天里多说点话吧～</div>';
      } else {
        html += '<div class="insp-items-scroll">';
        r.items.forEach(function (it) {
          var meta = INSPIRE_SRC_NAME[it.src] || '聊天';
          if (it.ts) {
            var dt = _inspireSrcDate(it.ts);
            if (dt) meta = dt + ' · ' + meta;
          }
          html += '<div class="insp-item">' +
            '<div class="insp-item-mid">' +
              '<div class="insp-item-text">' + escapeHtml(it.t) +
                (it.u ? '<span class="insp-use-count">化用' + it.u + '次</span>' : '') +
              '</div>' +
              '<div class="insp-item-meta">' + escapeHtml(meta) + '</div>' +
            '</div>' +
            '<div class="insp-ops">' +
              '<button type="button" class="insp-op" data-ins-act="edititem" data-rid="' + escapeHtml(rid) + '" data-iid="' + escapeHtml(it.id) + '">改</button>' +
              '<button type="button" class="insp-op" data-ins-act="delitem" data-rid="' + escapeHtml(rid) + '" data-iid="' + escapeHtml(it.id) + '">删</button>' +
            '</div>' +
          '</div>';
        });
        html += '</div>';
      }

      html += '<div class="insp-trash-title">🗑 回收站（' + r.trash.length + '）</div>';
      if (!r.trash.length) {
        html += '<div class="insp-list-empty insp-trash-empty">TA 找你删掉的卡会在这里，可以随时还原。</div>';
      } else {
        r.trash.forEach(function (tr, ti) {
          html += '<div class="insp-item insp-trash-item">' +
            '<div class="insp-item-mid">' +
              '<div class="insp-trash-text">' + escapeHtml(tr.text || '') + '</div>' +
              '<div class="insp-item-meta">' + escapeHtml(tr.label || '') + '</div>' +
            '</div>' +
            '<div class="insp-ops">' +
              '<button type="button" class="insp-op" data-ins-act="restore" data-rid="' + escapeHtml(rid) + '" data-ti="' + ti + '">还原</button>' +
              '<button type="button" class="insp-op insp-op-danger" data-ins-act="deltrash" data-rid="' + escapeHtml(rid) + '" data-ti="' + ti + '">彻底删</button>' +
            '</div>' +
          '</div>';
        });
      }
      html += '</div>';
    }

    html += '<button type="button" class="insp-expand" data-ins-act="expand" data-rid="' + escapeHtml(rid) + '">' +
      (isOpen ? '▴ 收起' : '▾ 设置 / 查看 / 回收站') + '</button>' +
    '</div>';
  });

  html += '</div></div>';
  return html;
}

function _inspireEnsureOverlay() {
  var ov = document.getElementById('inspire-overlay');
  if (ov) return ov;
  ov = document.createElement('div');
  ov.id = 'inspire-overlay';
  document.body.appendChild(ov);
  ov.addEventListener('click', _inspireOnPanelClick);
  ov.addEventListener('input', _inspireOnPanelInput);
  return ov;
}
function _inspireRenderPanel() {
  var ov = _inspireEnsureOverlay();
  var body = ov.querySelector('.insp-body');
  var keepScroll = body ? body.scrollTop : 0;
  ov.innerHTML = _inspirePanelHtml();
  var newBody = ov.querySelector('.insp-body');
  if (newBody) newBody.scrollTop = keepScroll;
}
function openInspirePanel() {
  try {
    _inspireExpanded = {};
    _inspireRenderPanel();
  } catch (e) { console.warn('[inspire] open panel failed:', e); }
}
function inspireClosePanel() {
  try {
    var ov = document.getElementById('inspire-overlay');
    if (ov && ov.parentNode) ov.parentNode.removeChild(ov);
  } catch (e) {}
}

function _inspireOnPanelInput(e) {
  var el = e.target;
  if (!el || !el.getAttribute) return;
  var act = el.getAttribute('data-ins-act');
  if (act !== 'usep' && act !== 'pickp') return;
  var rid = el.getAttribute('data-rid');
  var r = _inspireEnsureRole(rid);
  if (!r) return;
  var val = Math.max(1, Math.min(100, parseInt(el.value, 10) || 1));
  if (act === 'usep') r.useP = val;
  else r.pickP = val;
  _inspireSave();
  var idx = el.getAttribute('data-idx');
  var lab = document.getElementById((act === 'usep' ? 'insp-pv-' : 'insp-ppv-') + idx);
  if (lab) lab.textContent = val + '%';
}

function _inspireOnPanelClick(e) {
  var ov = document.getElementById('inspire-overlay');
  if (!ov) return;
  if (e.target === ov) { inspireClosePanel(); return; }
  var el = e.target && e.target.closest ? e.target.closest('[data-ins-act]') : null;
  if (!el || !ov.contains(el)) return;
  var act = el.getAttribute('data-ins-act');
  var rid = el.getAttribute('data-rid') || '';
  if (act === 'close') { inspireClosePanel(); return; }
  if (act === 'expand') {
    if (rid) _inspireExpanded[rid] = !_inspireExpanded[rid];
    _inspireRenderPanel();
    return;
  }
  if (act === 'toggle') {
    var rc = _inspireContact(rid);
    if (!rc) return;
    var cur = _inspireRoleData(rid, false);
    if (!cur || !cur.on) {
      _inspireConfirm('开启学语？',
        '开启后，TA 会学着模仿你在聊天和群聊里说过的话，并在之后的互动中偶尔用出来。学到的内容会按人物保存，你可以随时查看和删除。',
        function () {
          inspireSetEnabled(rid, true, { toast: true });
          _inspireRenderPanel();
        });
    } else {
      inspireSetEnabled(rid, false, { toast: true });
      _inspireRenderPanel();
    }
    return;
  }
  if (act === 'freq') {
    var v = parseInt(el.getAttribute('data-v'), 10) || 0;
    var r = _inspireEnsureRole(rid);
    if (!r) return;
    r.askH = v;
    _inspireDropPending(rid);
    if (v) inspireScheduleAsk(rid);
    _inspireSave();
    if (typeof toast === 'function') toast(v ? ('理卡频率：' + (el.textContent || '')) : '已关闭主动理卡');
    _inspireRenderPanel();
    return;
  }
  if (act === 'add') {
    if (!_inspireContact(rid)) return;
    _inspirePrompt('手动添加学语句', '手动添加一句给 TA 拾取的话：', '', function (val) {
      var t = String(val == null ? '' : val).trim();
      if (!t) return;
      if (t.length > 120) t = t.slice(0, 120);
      var r = _inspireEnsureRole(rid);
      if (!r) return;
      if (_inspireHasDuplicate(r.items, t)) {
        if (typeof toast === 'function') toast('这句话已经在学语列表里啦');
        return;
      }
      var now = Date.now();
      r.items.unshift({ id: _inspireMakeId(r, now), t: t, src: 'manual', ts: now, u: 0 });
      _inspireSave();
      _inspireRenderPanel();
    });
    return;
  }
  if (act === 'clear') {
    _inspireConfirm('清空学语', '清空 TA 已学到的全部内容？回收站不受影响。', function () {
      var r = _inspireRoleData(rid, false);
      if (!r) return;
      r.items = [];
      _inspireSave();
      _inspireRenderPanel();
    }, { danger: true });
    return;
  }
  if (act === 'delitem') {
    var iid = el.getAttribute('data-iid');
    var r5 = _inspireRoleData(rid, false);
    if (!r5) return;
    r5.items = r5.items.filter(function (it) { return it && it.id !== iid; });
    _inspireSave();
    _inspireRenderPanel();
    return;
  }
  if (act === 'edititem') {
    var iid6 = el.getAttribute('data-iid');
    var r6 = _inspireRoleData(rid, false);
    if (!r6) return;
    var item = r6.items.filter(function (x) { return x && x.id === iid6; })[0];
    if (!item) return;
    _inspirePrompt('编辑学语句', '把这句话改成更像 TA 的说法：', item.t, function (val) {
      var nt = String(val == null ? '' : val).trim();
      if (!nt) return;
      if (nt.length > 120) nt = nt.slice(0, 120);
      if (nt === item.t) return;
      var others = r6.items.filter(function (x) { return x && x.id !== item.id; });
      if (_inspireHasDuplicate(others, nt)) {
        if (typeof toast === 'function') toast('这句好像已经有啦');
        return;
      }
      item.t = nt;
      _inspireSave();
      _inspireRenderPanel();
    });
    return;
  }
  if (act === 'restore') {
    var ti = parseInt(el.getAttribute('data-ti'), 10);
    if (inspireRestoreCard(rid, ti)) {
      if (typeof toast === 'function') toast('已还原到卡库');
      _inspireRenderPanel();
    } else if (typeof toast === 'function') toast('还原失败');
    return;
  }
  if (act === 'deltrash') {
    var ti7 = parseInt(el.getAttribute('data-ti'), 10);
    _inspireConfirm('彻底删除', '彻底删除？此操作不可恢复。', function () {
      if (inspireTrashDelete(rid, ti7)) _inspireRenderPanel();
    }, { danger: true });
    return;
  }
}

// ---------- 导出 ----------
window.inspireCapture = inspireCapture;
window.inspirePickUse = inspirePickUse;
window.inspireCommitUse = inspireCommitUse;
window.inspireHasUsable = inspireHasUsable;
window.inspireTagText = inspireTagText;
window.inspireScheduleAsk = inspireScheduleAsk;
window.inspireFireAsk = inspireFireAsk;
window.inspireCatchup = inspireCatchup;
window.inspireStartup = inspireStartup;
window.inspireCandidatesForRole = inspireCandidatesForRole;
window.inspireDeleteCard = inspireDeleteCard;
window.inspireEditCard = inspireEditCard;
window.inspireRestoreCard = inspireRestoreCard;
window.inspireTrashDelete = inspireTrashDelete;
window.inspireResolveAsk = inspireResolveAsk;
window.inspireSetEnabled = inspireSetEnabled;
window.inspirePurgeContact = inspirePurgeContact;
window.inspireAskCardHtml = inspireAskCardHtml;
window.inspireBindAskRow = inspireBindAskRow;
window.inspireClosePanel = inspireClosePanel;
window.openInspirePanel = openInspirePanel;

window.__inspire = {
  capture: inspireCapture,
  pickUse: inspirePickUse,
  commitUse: inspireCommitUse,
  hasUsable: inspireHasUsable,
  tagText: inspireTagText,
  scheduleAsk: inspireScheduleAsk,
  fireAsk: inspireFireAsk,
  catchup: inspireCatchup,
  startup: inspireStartup,
  resolveAsk: inspireResolveAsk,
  deleteCard: inspireDeleteCard,
  editCard: inspireEditCard,
  restoreCard: inspireRestoreCard,
  trashDelete: inspireTrashDelete,
  setEnabled: inspireSetEnabled,
  candidates: inspireCandidatesForRole,
  maybeUseLine: function (rid) { var u = inspirePickUse(rid); return u ? u.content : null; }
};
