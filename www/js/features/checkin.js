/* ============ 字卡传讯 · 查岗 ============ */
/* 我在聊天页＋面板里查梦角：TA 从状态字卡里随机选一张回应，只弹窗 + 记录；
   梦角按排期主动查我：任意页面直接弹窗，从「查岗语」里随机挑一句问我，
   我用快捷选项 / 填空回应后，TA 从普通字卡库抽一句回应；
   两方记录都在弹窗内查看、可删除、可清空，随存档与整机备份保存。 */

var CHECKIN_DEFAULT_PHRASES = [
  '现在在干嘛呀？老实交代～',
  '查岗啦，先说说你现在在哪？',
  '让我看看，你现在在做什么？',
  '突然想查查岗，你在忙什么呀？',
  '报告一下现在的状态吧，我想知道。'
];
var CHECKIN_QUICK_OPTIONS = ['在忙', '在家', '在外面', '摸鱼中', '刚睡醒', '不方便说'];
var CHECKIN_FALLBACK_REPLY = '嗯，知道了。';
var CHECKIN_SCAN_MS = 900;
var CHECKIN_DRAIN_RECENT_MS = 15 * 60000;   // 后台通知超过这么久就不再补弹

var _chkInited = false;
var _chkQueue = [];          // 排队中的「梦角查岗」[{ cid, at }]
var _chkCtx = null;          // 当前弹窗上下文
var _chkScanTimer = null;
var _chkConfirmDelId = null;
var _chkConfirmClear = false;
var _chkRecordsScroll = 0;
var _chkSuspendUI = false;   // 自检沙盒：只走逻辑不真正弹窗
// 弹窗弹出后，第一次新的按下（pointerdown / touchstart）才算有效操作。
// 查岗是定时/后台触发的，弹出时用户可能正按着屏幕：手指抬起后浏览器会把同一次点击
// 补发到刚出现的弹窗遮罩（或按钮）上，导致弹窗瞬间被关掉。用「按下先于弹出」拦掉这种穿透点击。
var _chkPressArmed = false;

// ---------- 基础工具 ----------
function checkinModalEl() { return document.getElementById('checkin-modal'); }
function checkinBodyEl() { return document.getElementById('checkin-modal-body'); }
function checkinContact(cid) {
  return (contacts || []).find(function (c) { return c && c.id === cid; }) || null;
}
function checkinName(cid) {
  var c = checkinContact(cid);
  return (c && c.name) ? String(c.name) : 'TA';
}
function checkinAvatarHtml(c) {
  var v = '';
  try { v = contactAvatar(c); } catch (e) { v = ''; }
  return avatarHtml(v, '🌷');
}
function checkinFmtTime(ts) {
  var d = new Date(Number(ts) || Date.now());
  var now = new Date();
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  var date = (d.getFullYear() === now.getFullYear() ? '' : d.getFullYear() + '/') +
    pad(d.getMonth() + 1) + '/' + pad(d.getDate());
  return date + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
function checkinNewId() {
  var id, n = 0;
  do {
    id = 'ci' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36) +
      (n ? n.toString(36) : '');
    n++;
  } while ((checkinRecords || []).some(function (r) { return r && r.id === id; }));
  return id;
}

// ---------- 数据规范化（读取存档 / 恢复备份时调用） ----------
function checkinNormalizePhrases(list) {
  var defaults = (typeof CHECKIN_DEFAULT_PHRASES !== 'undefined' && Array.isArray(CHECKIN_DEFAULT_PHRASES))
    ? CHECKIN_DEFAULT_PHRASES : [];
  if (!Array.isArray(list)) return defaults.slice();
  var out = [];
  list.forEach(function (raw) {
    var s = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim().slice(0, 80);
    if (s && out.indexOf(s) === -1 && out.length < 30) out.push(s);
  });
  return out.length ? out : defaults.slice();
}
function checkinNormalizeRecords(list) {
  if (!Array.isArray(list)) return [];
  var out = [];
  list.forEach(function (r) {
    if (!r || typeof r !== 'object') return;
    var cid = String(r.cid || '').trim();
    var dir = r.dir === 'ta' ? 'ta' : (r.dir === 'me' ? 'me' : '');
    var at = Number(r.at) || 0;
    if (!cid || !dir || !at) return;
    var id = String(r.id || '').trim() || ('ci' + at.toString(36) + Math.floor(Math.random() * 46656).toString(36));
    if (dir === 'me') {
      var status = String(r.status || '').trim().slice(0, 120);
      if (!status) return;
      out.push({ id: id, cid: cid, dir: 'me', at: at, status: status });
    } else {
      var answer = String(r.answer || '').trim().slice(0, 300);
      if (!answer) return;
      out.push({
        id: id,
        cid: cid,
        dir: 'ta',
        at: at,
        prompt: String(r.prompt || '').trim().slice(0, 120),
        answer: answer,
        reply: String(r.reply || '').trim().slice(0, 300)
      });
    }
  });
  out.sort(function (a, b) { return a.at - b.at; });
  return out;
}
window.normalizeCheckinPhrases = checkinNormalizePhrases;
window.normalizeCheckinRecords = checkinNormalizeRecords;

// ---------- 抽取 / 记录 ----------
// 我查梦角：从该梦角的状态字卡池（基础 + 专属）里随机抽一张，有别的可选时避开当前状态
function checkinPickStatus(cid) {
  var pool = (typeof statusPoolFor === 'function') ? statusPoolFor(cid) : [];
  if (!pool || !pool.length) return '';
  var rec = (typeof contactStatus !== 'undefined' && contactStatus && contactStatus[cid]) || null;
  var prev = rec && rec.text ? String(rec.text) : '';
  var idx = Math.floor(Math.random() * pool.length);
  if (!(idx >= 0)) idx = 0;
  if (idx >= pool.length) idx = pool.length - 1;
  if (pool.length > 1 && pool[idx] === prev) idx = (idx + 1) % pool.length;
  return String(pool[idx]);
}

// 梦角查我：从可编辑的查岗语里挑一句
function checkinPickPhrase() {
  var list = checkinNormalizePhrases(typeof checkinPhrases !== 'undefined' ? checkinPhrases : null);
  if (!list.length) return '';
  var idx = Math.floor(Math.random() * list.length);
  if (idx >= list.length) idx = 0;
  return String(list[idx]);
}

// 我回应之后，梦角从普通字卡库（基础 + 专属）里抽一句回应
function checkinPickReply(cid) {
  var pool = [];
  try { pool = (typeof poolFor === 'function') ? (poolFor(cid) || []) : []; } catch (e) { pool = []; }
  if (!pool.length) return CHECKIN_FALLBACK_REPLY;
  var idx = Math.floor(Math.random() * pool.length);
  if (idx >= pool.length) idx = 0;
  return String(pool[idx] || CHECKIN_FALLBACK_REPLY);
}

function checkinAddRecord(rec) {
  var norm = checkinNormalizeRecords([rec]);
  if (!norm.length) return null;
  var item = norm[0];
  if (!Array.isArray(checkinRecords)) checkinRecords = [];
  var dup = checkinRecords.some(function (r) { return r && r.id === item.id; });
  if (dup) {
    item.id = '';
    do {
      item.id = 'ci' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36);
    } while (checkinRecords.some(function (r) { return r && r.id === item.id; }));
  }
  checkinRecords.push(item);
  if (typeof saveData === 'function') saveData();
  return item;
}

function checkinRecordMe(cid, status) {
  if (!cid || !status) return null;
  return checkinAddRecord({
    id: checkinNewId(),
    cid: cid,
    dir: 'me',
    at: Date.now(),
    status: status
  });
}

function checkinComposeAnswer(option, text) {
  var opt = String(option == null ? '' : option).trim().slice(0, 30);
  var txt = String(text == null ? '' : text).replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!opt && !txt) return '';
  if (opt && txt) return opt + ' · ' + txt;
  return opt || txt;
}

function checkinSubmitAnswer(cid, prompt, option, text) {
  var answer = checkinComposeAnswer(option, text);
  if (!cid || !answer) return null;
  var reply = checkinPickReply(cid);
  return checkinAddRecord({
    id: checkinNewId(),
    cid: cid,
    dir: 'ta',
    at: Date.now(),
    prompt: String(prompt || '').trim().slice(0, 120),
    answer: answer,
    reply: reply
  });
}

function checkinRecordsFor(cid) {
  return (checkinRecords || []).filter(function (r) { return r && r.cid === cid; })
    .sort(function (a, b) { return b.at - a.at; });
}

function checkinDeleteRecord(id) {
  if (!id) return false;
  var before = (checkinRecords || []).length;
  checkinRecords = (checkinRecords || []).filter(function (r) { return !r || r.id !== id; });
  if (checkinRecords.length === before) return false;
  if (typeof saveData === 'function') saveData();
  return true;
}

function checkinClearRecords(cid) {
  if (!cid) return false;
  var before = (checkinRecords || []).length;
  checkinRecords = (checkinRecords || []).filter(function (r) { return !r || r.cid !== cid; });
  if (checkinRecords.length === before) return false;
  if (typeof saveData === 'function') saveData();
  return true;
}

// 删除梦角 / 解散群聊时清掉属于 TA 的查岗记录与待回应队列
function checkinPurgeContact(cid) {
  if (!cid) return;
  checkinRecords = (checkinRecords || []).filter(function (r) { return !r || r.cid !== cid; });
  _chkQueue = (_chkQueue || []).filter(function (q) { return q && q.cid !== cid; });
  if (_chkCtx && _chkCtx.cid === cid) {
    try { checkinCloseModal(); } catch (e) {}
  }
}

// ---------- 梦角主动查岗：排队 / 触发 ----------
function checkinHasPending(cid) {
  if (!cid) return false;
  if (_chkCtx && _chkCtx.view === 'ask' && _chkCtx.cid === cid) return true;
  return (_chkQueue || []).some(function (q) { return q && q.cid === cid; });
}
window.checkinHasPending = checkinHasPending;

function triggerPartnerCheckin(cid, at) {
  if (!cid) return false;
  if (typeof contactAlive === 'function' && !contactAlive(cid)) return false;
  var c = checkinContact(cid);
  if (!c || isGroupContact(c)) return false;
  if (settings && settings.partnerCheckinEnabled === false) return false;
  if (typeof darkroomBlocks === 'function' && darkroomBlocks(cid)) return false;
  if (checkinHasPending(cid)) return false;   // 同一梦角有未回应的查岗时不叠加
  _chkQueue.push({ cid: cid, at: Number(at) || Date.now() });
  _chkPumpQueue();
  return true;
}
window.triggerPartnerCheckin = triggerPartnerCheckin;

// 后台通知补投递：原生通知已经弹过「来查岗了」，回到前台补弹查岗窗（近期才补）
function receivePartnerCheckin(cid, at) {
  var atMs = Number(at) || Date.now();
  if (Date.now() - atMs > CHECKIN_DRAIN_RECENT_MS) return false;
  // 去重：前台 tick 已经触发过这一轮并推进排期时，后台补投不再弹第二次
  try {
    if (typeof partnerActivities !== 'undefined' && partnerActivities && partnerActivities[cid]) {
      var nextAt = Number(partnerActivities[cid].checkin) || 0;
      if (nextAt > atMs) return false;
    }
  } catch (e) {}
  return triggerPartnerCheckin(cid, atMs);
}
window.receivePartnerCheckin = receivePartnerCheckin;

function _chkPumpQueue() {
  if (_chkSuspendUI) return;
  if (_chkCtx) return;   // 当前有弹窗，等它关上再弹下一条
  while (_chkQueue.length) {
    var item = _chkQueue.shift();
    var c = checkinContact(item.cid);
    if (!c || isGroupContact(c)) continue;
    if (typeof contactAlive === 'function' && !contactAlive(item.cid)) continue;
    if (settings && settings.partnerCheckinEnabled === false) continue;
    if (typeof darkroomBlocks === 'function' && darkroomBlocks(item.cid)) continue;
    _chkShowAsk(item);
    return;
  }
}

// ---------- 弹窗视图 ----------
function _chkEyeHtml(mood) {
  return '<div class="ci-eye-stage ci-eye-' + mood + '">' +
    '<span class="ci-eye-orbit"></span>' +
    '<svg class="ci-eye-svg" viewBox="0 0 200 100" aria-hidden="true">' +
      '<path class="ci-eye-cover" d="M18 50 C48 16 152 16 182 50 C152 84 48 84 18 50 Z"/>' +
      '<g class="ci-eye-gaze">' +
        '<circle class="ci-eye-iris" cx="100" cy="50" r="23"/>' +
        '<circle class="ci-eye-pupil" cx="100" cy="50" r="10"/>' +
        '<circle class="ci-eye-glint" cx="106.5" cy="43.5" r="4"/>' +
      '</g>' +
      '<path class="ci-eye-lash" d="M38 31 L30 20 M57 23 L53 11 M77 20 L76 7"/>' +
      '<path class="ci-eye-lash" d="M162 31 L170 20 M143 23 L147 11 M123 20 L124 7"/>' +
    '</svg>' +
    '<span class="ci-eye-spark ci-eye-spark-a"></span>' +
    '<span class="ci-eye-spark ci-eye-spark-b"></span>' +
  '</div>';
}

function _chkHeroHtml(mood, heading, sub) {
  return '<div class="ci-hero">' +
    '<button type="button" class="ci-x" data-ci-act="close" aria-label="关闭"><i class="fas fa-times"></i></button>' +
    _chkEyeHtml(mood) +
    '<div class="ci-kicker">查岗</div>' +
    '<div class="ci-heading">' + escapeHtml(heading) + '</div>' +
    '<div class="ci-sub">' + escapeHtml(sub) + '</div>' +
  '</div>';
}

function _chkSubheadHtml(icon, title) {
  return '<div class="ci-subhead">' +
    '<button type="button" class="ci-back" data-ci-act="back"><i class="fas fa-chevron-left"></i>返回</button>' +
    '<div class="ci-subtitle"><i class="fas ' + icon + '"></i>' + escapeHtml(title) + '</div>' +
    '<button type="button" class="ci-x ci-x-inline" data-ci-act="close" aria-label="关闭"><i class="fas fa-times"></i></button>' +
  '</div>';
}

function _chkCheckHtml(ctx) {
  var c = checkinContact(ctx.cid);
  var name = (c && c.name) ? String(c.name) : 'TA';
  var main = '';
  if (ctx.checking) {
    main = '<div class="ci-scan" id="ci-scan">' +
      '<div class="ci-scan-dots"><span></span><span></span><span></span></div>' +
      '<div class="ci-scan-text">正在看看 ' + escapeHtml(name) + ' 在干嘛…</div>' +
    '</div>';
  } else if (ctx.empty) {
    main = '<div class="ci-result-card ci-result-empty">' +
      '<div class="ci-result-ico"><i class="fas fa-eye-slash"></i></div>' +
      '<div class="ci-result-main">TA 还没有状态字卡<br><span>去字卡库 →「状态」里给 TA 添几张吧</span></div>' +
    '</div>';
  } else {
    main = '<div class="ci-result-label">查岗结果</div>' +
      '<div class="ci-result-card">' +
        '<div class="ci-result-avatar">' + checkinAvatarHtml(c) + '</div>' +
        '<div class="ci-result-main">' + escapeHtml(ctx.status) + '</div>' +
      '</div>' +
      '<div class="ci-result-meta">' + escapeHtml(name) + ' 此刻的状态 · ' + escapeHtml(checkinFmtTime(ctx.checkedAt)) + '</div>';
  }
  var count = checkinRecordsFor(ctx.cid).length;
  var tools = ctx.checking ? '' :
    '<div class="ci-tool-row">' +
      '<button type="button" class="ci-tool" id="ci-open-records"><i class="fas fa-clock-rotate-left"></i>查岗记录' + (count ? ' ' + count : '') + '</button>' +
      '<button type="button" class="ci-tool" id="ci-open-phrases"><i class="fas fa-pen"></i>查岗语</button>' +
    '</div>';
  return _chkHeroHtml(ctx.checking ? 'scan' : 'open', '看看 ' + name + ' 在干嘛', '从 TA 的状态字卡里悄悄看一眼') +
    '<div class="ci-main">' + main + tools + '</div>' +
    '<div class="ci-foot">' +
      '<button type="button" class="ci-btn ghost" data-ci-act="close">关闭</button>' +
      '<button type="button" class="ci-btn primary" id="ci-again-btn"' + (ctx.checking || ctx.empty ? ' disabled' : '') + '>再查一次</button>' +
    '</div>';
}

function _chkAskHtml(ctx) {
  var c = checkinContact(ctx.cid);
  var name = (c && c.name) ? String(c.name) : 'TA';
  var chips = CHECKIN_QUICK_OPTIONS.map(function (opt) {
    var on = ctx.answerOption === opt;
    return '<button type="button" class="ci-chip' + (on ? ' on' : '') + '" data-ci-opt="' + escapeHtml(opt) + '">' + escapeHtml(opt) + '</button>';
  }).join('');
  var disabled = !checkinComposeAnswer(ctx.answerOption, ctx.answerText);
  return _chkHeroHtml('ask', name + ' 来查岗了', 'TA 想知道你现在在干嘛，老实交代一下吧') +
    '<div class="ci-main">' +
      '<div class="ci-bubble-row">' +
        '<div class="ci-ava">' + checkinAvatarHtml(c) + '</div>' +
        '<div class="ci-bubble-wrap">' +
          '<div class="ci-bubble-name">' + escapeHtml(name) + '</div>' +
          '<div class="ci-bubble">' + escapeHtml(ctx.prompt) + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="ci-field-label">选一个最接近的</div>' +
      '<div class="ci-chips" id="ci-chips">' + chips + '</div>' +
      '<div class="ci-field-label">或者直接说</div>' +
      '<input type="text" class="ci-answer-input" id="ci-answer-input" maxlength="120" autocomplete="off" placeholder="补充一句，比如：在工位摸鱼…" value="' + escapeHtml(ctx.answerText || '') + '">' +
      '<div class="ci-hint">再点一次选项可取消；也可以只填空</div>' +
    '</div>' +
    '<div class="ci-foot">' +
      '<button type="button" class="ci-btn ghost" data-ci-act="close">先不说</button>' +
      '<button type="button" class="ci-btn primary" id="ci-submit-btn"' + (disabled ? ' disabled' : '') + '>老实交代</button>' +
    '</div>';
}

function _chkAskedHtml(ctx) {
  var c = checkinContact(ctx.cid);
  var name = (c && c.name) ? String(c.name) : 'TA';
  return _chkHeroHtml('soft', '已经老实交代', name + ' 看了看你的回答') +
    '<div class="ci-main">' +
      '<div class="ci-recap">' +
        '<div class="ci-recap-line"><span class="ci-recap-tag">TA</span><span class="ci-recap-v">' + escapeHtml(ctx.prompt) + '</span></div>' +
        '<div class="ci-recap-line me"><span class="ci-recap-tag">我</span><span class="ci-recap-v">' + escapeHtml(ctx.answer) + '</span></div>' +
      '</div>' +
      '<div class="ci-reply-card">' +
        '<div class="ci-ava">' + checkinAvatarHtml(c) + '</div>' +
        '<div class="ci-reply-wrap">' +
          '<div class="ci-bubble-name">' + escapeHtml(name) + '</div>' +
          '<div class="ci-reply-text">' + escapeHtml(ctx.reply) + '</div>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="ci-foot">' +
      '<button type="button" class="ci-btn ghost" data-ci-act="close">关闭</button>' +
      '<button type="button" class="ci-btn primary" id="ci-open-records">查看查岗记录</button>' +
    '</div>';
}

function _chkRecordHtml(r, confirming) {
  var head = '<div class="ci-rec-head">' +
    '<span class="ci-rec-tag ' + (r.dir === 'me' ? 'me' : 'ta') + '">' + (r.dir === 'me' ? '我查 TA' : 'TA 查我') + '</span>' +
    '<span class="ci-rec-time">' + escapeHtml(checkinFmtTime(r.at)) + '</span>' +
    '<button type="button" class="ci-rec-del' + (confirming ? ' confirming' : '') + '" data-ci-del="' + escapeHtml(r.id) + '" title="' + (confirming ? '再点一次删除' : '删除') + '"><i class="fas ' + (confirming ? 'fa-check' : 'fa-trash') + '"></i></button>' +
  '</div>';
  var body = '';
  if (r.dir === 'me') {
    body = '<div class="ci-rec-status">' + escapeHtml(r.status) + '</div>';
  } else {
    body = '<div class="ci-rec-line"><span class="ci-rec-k">TA</span><span class="ci-rec-v">' + escapeHtml(r.prompt) + '</span></div>' +
      '<div class="ci-rec-line"><span class="ci-rec-k">我</span><span class="ci-rec-v ci-rec-answer">' + escapeHtml(r.answer) + '</span></div>' +
      '<div class="ci-rec-line"><span class="ci-rec-k">TA</span><span class="ci-rec-v ci-rec-reply">' + escapeHtml(r.reply) + '</span></div>';
  }
  return '<div class="ci-rec" data-rec-id="' + escapeHtml(r.id) + '">' + head + body + '</div>';
}

function _chkRecordsHtml(ctx) {
  var name = checkinName(ctx.cid);
  var list = checkinRecordsFor(ctx.cid);
  var listHtml;
  if (!list.length) {
    listHtml = '<div class="ci-rec-empty">' +
      '<i class="fas fa-eye-slash"></i>' +
      '<b>还没有查岗记录</b>' +
      '<span>去查查 TA 在干嘛，或者等 TA 来查你吧</span>' +
    '</div>';
  } else {
    listHtml = list.map(function (r) {
      return _chkRecordHtml(r, _chkConfirmDelId === r.id);
    }).join('');
  }
  var clearLabel = _chkConfirmClear ? '再点一次确认清空' : '清空记录';
  return _chkSubheadHtml('fa-eye', '查岗记录') +
    '<div class="ci-main ci-main-records">' +
      '<div class="ci-rec-meta">' + escapeHtml(name) + ' 与我的查岗 · 共 ' + list.length + ' 条</div>' +
      '<div class="ci-records" id="ci-records">' + listHtml + '</div>' +
    '</div>' +
    '<div class="ci-rec-foot">' +
      '<button type="button" class="ci-clear-btn' + (_chkConfirmClear ? ' confirming' : '') + '" id="ci-clear-btn"' + (!list.length ? ' disabled' : '') + '>' + clearLabel + '</button>' +
      '<button type="button" class="ci-btn ghost" data-ci-act="close">关闭</button>' +
    '</div>';
}

function _chkPhrasesHtml(ctx) {
  var draft = Array.isArray(ctx.phrasesDraft) ? ctx.phrasesDraft : [];
  var rows = draft.map(function (p, i) {
    return '<div class="ci-phrase-row">' +
      '<span class="ci-phrase-no">' + (i + 1) + '</span>' +
      '<input type="text" class="ci-phrase-input" data-ci-phrase="' + i + '" maxlength="80" autocomplete="off" placeholder="写一句查岗的话…" value="' + escapeHtml(p == null ? '' : p) + '">' +
      '<button type="button" class="ci-phrase-del" data-ci-phrase-del="' + i + '" title="删除"' + (draft.length <= 1 ? ' disabled' : '') + '><i class="fas fa-times"></i></button>' +
    '</div>';
  }).join('');
  return _chkSubheadHtml('fa-pen', '查岗语') +
    '<div class="ci-main">' +
      '<div class="ci-phrase-hint">TA 来查岗时，会从下面这些句子里随机挑一句。</div>' +
      '<div class="ci-phrase-list" id="ci-phrase-list">' + rows + '</div>' +
      '<button type="button" class="ci-add-phrase" id="ci-add-phrase"><i class="fas fa-plus"></i>添加一句</button>' +
    '</div>' +
    '<div class="ci-foot">' +
      '<button type="button" class="ci-btn ghost" id="ci-phrases-cancel">取消</button>' +
      '<button type="button" class="ci-btn primary" id="ci-phrases-save">保存</button>' +
    '</div>';
}

function renderCheckinModal() {
  var body = checkinBodyEl();
  var ctx = _chkCtx;
  if (!body || !ctx) return;
  if (!checkinContact(ctx.cid)) { checkinCloseModal(); return; }
  if (ctx.view === 'records') body.innerHTML = _chkRecordsHtml(ctx);
  else if (ctx.view === 'phrases') body.innerHTML = _chkPhrasesHtml(ctx);
  else if (ctx.view === 'ask') body.innerHTML = _chkAskHtml(ctx);
  else if (ctx.view === 'asked') body.innerHTML = _chkAskedHtml(ctx);
  else body.innerHTML = _chkCheckHtml(ctx);
  if (ctx.view === 'records') {
    var sc = document.getElementById('ci-records');
    if (sc) sc.scrollTop = _chkRecordsScroll || 0;
  }
}

// ---------- 我查梦角 ----------
function _chkStartScan() {
  var ctx = _chkCtx;
  if (!ctx) return;
  ctx.view = 'check';
  ctx.checking = true;
  ctx.empty = false;
  ctx.status = '';
  ctx.checkedAt = 0;
  renderCheckinModal();
  clearTimeout(_chkScanTimer);
  _chkScanTimer = setTimeout(function () {
    _chkScanTimer = null;
    var cur = _chkCtx;
    if (!cur || cur !== ctx || cur.checking !== true) return;
    _chkFinishScan();
  }, CHECKIN_SCAN_MS);
}

function _chkFinishScan() {
  var ctx = _chkCtx;
  if (!ctx) return;
  var status = checkinPickStatus(ctx.cid);
  ctx.checking = false;
  if (!status) {
    ctx.empty = true;
    ctx.status = '';
    ctx.checkedAt = 0;
    renderCheckinModal();
    return;
  }
  ctx.empty = false;
  ctx.status = status;
  ctx.checkedAt = Date.now();
  checkinRecordMe(ctx.cid, status);
  renderCheckinModal();
}

function openCheckinModal() {
  var active = getActiveContact();
  if (!active) { toast('先选一位梦角吧'); return; }
  if (isGroupContact(active)) { toast('查岗仅支持单聊梦角'); return; }
  if (typeof darkroomBlocks === 'function' && darkroomBlocks(active.id)) {
    toast((active.name || 'TA') + ' 正在小黑屋反省中，暂时没法查岗');
    return;
  }
  if (window.dismissMorePanel) window.dismissMorePanel();
  _chkCtx = {
    cid: active.id, view: 'check', checking: true, empty: false, status: '', checkedAt: 0,
    returnView: 'check', prompt: '', answerOption: '', answerText: '', answer: '', reply: '',
    phrasesDraft: null
  };
  _chkConfirmDelId = null;
  _chkConfirmClear = false;
  _chkRecordsScroll = 0;
  _chkPressArmed = false;
  showModal(checkinModalEl());
  _chkStartScan();
}
window.openCheckinModal = openCheckinModal;

// ---------- 梦角查我 ----------
function _chkShowAsk(item) {
  _chkCtx = {
    cid: item.cid, view: 'ask', prompt: checkinPickPhrase(),
    answerOption: '', answerText: '', answer: '', reply: '',
    returnView: 'ask', phrasesDraft: null,
    checking: false, empty: false, status: '', checkedAt: 0
  };
  _chkConfirmDelId = null;
  _chkConfirmClear = false;
  _chkRecordsScroll = 0;
  _chkPressArmed = false;
  renderCheckinModal();
  showModal(checkinModalEl());
  try {
    if (!window.__kisSilentNotify && typeof playSound === 'function') playSound('partner_message');
  } catch (e) {}
}

function _chkUpdateSubmitBtn() {
  var btn = document.getElementById('ci-submit-btn');
  if (!btn || !_chkCtx) return;
  btn.disabled = !checkinComposeAnswer(_chkCtx.answerOption, _chkCtx.answerText);
}

function _chkSubmitAsk() {
  var ctx = _chkCtx;
  if (!ctx || ctx.view !== 'ask') return;
  var answer = checkinComposeAnswer(ctx.answerOption, ctx.answerText);
  if (!answer) { toast('选一个，或者写一句再提交吧'); return; }
  var rec = checkinSubmitAnswer(ctx.cid, ctx.prompt, ctx.answerOption, ctx.answerText);
  if (!rec) { toast('提交失败，请再试一次'); return; }
  ctx.answer = rec.answer;
  ctx.reply = rec.reply;
  ctx.view = 'asked';
  renderCheckinModal();
  try { if (typeof playSound === 'function') playSound('partner_message'); } catch (e) {}
}

// ---------- 子视图：记录 / 查岗语 ----------
function _chkOpenSub(sub) {
  var ctx = _chkCtx;
  if (!ctx || ctx.checking) return;
  if (ctx.view === 'records' || ctx.view === 'phrases') return;
  ctx.returnView = ctx.view || 'check';
  ctx.view = sub;
  ctx.phrasesDraft = (sub === 'phrases')
    ? checkinNormalizePhrases(typeof checkinPhrases !== 'undefined' ? checkinPhrases : null).slice()
    : null;
  _chkConfirmDelId = null;
  _chkConfirmClear = false;
  if (sub === 'records') _chkRecordsScroll = 0;
  renderCheckinModal();
}

function _chkBack() {
  var ctx = _chkCtx;
  if (!ctx) return;
  ctx.view = ctx.returnView || 'check';
  ctx.phrasesDraft = null;
  _chkConfirmDelId = null;
  _chkConfirmClear = false;
  if (ctx.view === 'records') _chkRecordsScroll = 0;
  renderCheckinModal();
}

function _chkCaptureScroll() {
  var el = document.getElementById('ci-records');
  if (el) _chkRecordsScroll = el.scrollTop || 0;
}

function _chkTapDelete(id) {
  var ctx = _chkCtx;
  if (!ctx || ctx.view !== 'records') return;
  _chkCaptureScroll();
  if (_chkConfirmDelId !== id) {
    _chkConfirmDelId = id;
    _chkConfirmClear = false;
    renderCheckinModal();
    toast('再点一次删除这条记录');
    return;
  }
  _chkConfirmDelId = null;
  checkinDeleteRecord(id);
  renderCheckinModal();
  toast('已删除');
}

function _chkClearRecords() {
  var ctx = _chkCtx;
  if (!ctx || ctx.view !== 'records') return;
  if (!checkinRecordsFor(ctx.cid).length) return;
  _chkCaptureScroll();
  if (!_chkConfirmClear) {
    _chkConfirmClear = true;
    _chkConfirmDelId = null;
    renderCheckinModal();
    toast('再点一次确认清空');
    return;
  }
  _chkConfirmClear = false;
  _chkRecordsScroll = 0;
  checkinClearRecords(ctx.cid);
  renderCheckinModal();
  toast('已清空该梦角的查岗记录');
}

function _chkAddPhrase() {
  var ctx = _chkCtx;
  if (!ctx || ctx.view !== 'phrases' || !Array.isArray(ctx.phrasesDraft)) return;
  if (ctx.phrasesDraft.length >= 30) { toast('最多 30 句查岗语'); return; }
  ctx.phrasesDraft.push('');
  renderCheckinModal();
  var inputs = checkinBodyEl() ? checkinBodyEl().querySelectorAll('.ci-phrase-input') : [];
  var last = inputs[inputs.length - 1];
  if (last) {
    try { last.scrollIntoView({ block: 'nearest' }); } catch (e) {}
    setTimeout(function () { try { last.focus(); } catch (e) {} }, 30);
  }
}

function _chkDeletePhrase(idx) {
  var ctx = _chkCtx;
  if (!ctx || ctx.view !== 'phrases' || !Array.isArray(ctx.phrasesDraft)) return;
  if (!Number.isInteger(idx) || idx < 0 || idx >= ctx.phrasesDraft.length) return;
  if (ctx.phrasesDraft.length <= 1) { toast('至少保留 1 句查岗语'); return; }
  ctx.phrasesDraft.splice(idx, 1);
  renderCheckinModal();
}

function _chkSavePhrases() {
  var ctx = _chkCtx;
  if (!ctx || ctx.view !== 'phrases' || !Array.isArray(ctx.phrasesDraft)) return;
  var cleaned = [];
  for (var i = 0; i < ctx.phrasesDraft.length; i++) {
    var s = String(ctx.phrasesDraft[i] == null ? '' : ctx.phrasesDraft[i]).replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!s) {
      toast('第 ' + (i + 1) + ' 句还是空的，补上或删掉它吧');
      var el = checkinBodyEl() ? checkinBodyEl().querySelector('.ci-phrase-input[data-ci-phrase="' + i + '"]') : null;
      if (el) {
        try { el.scrollIntoView({ block: 'nearest' }); el.focus(); } catch (e) {}
      }
      return;
    }
    cleaned.push(s);
  }
  if (!cleaned.length) { toast('至少保留 1 句查岗语'); return; }
  checkinPhrases = checkinNormalizePhrases(cleaned);
  if (typeof saveData === 'function') saveData();
  ctx.phrasesDraft = null;
  ctx.view = ctx.returnView || 'check';
  _chkConfirmDelId = null;
  _chkConfirmClear = false;
  renderCheckinModal();
  toast('查岗语已保存');
}

// ---------- 打开 / 关闭 / 事件 ----------
function checkinCloseModal() {
  clearTimeout(_chkScanTimer);
  _chkScanTimer = null;
  _chkCtx = null;
  _chkConfirmDelId = null;
  _chkConfirmClear = false;
  _chkRecordsScroll = 0;
  hideModal(checkinModalEl());
  _chkPumpQueue();
}
window.checkinCloseModal = checkinCloseModal;

function _chkClickAllowed(e) {
  // 键盘触发的 click（无按下过程）detail 为 0，始终放行
  if (e && e.detail === 0) return true;
  return !!_chkPressArmed;
}
function _chkArmPress() {
  if (!_chkCtx) return;
  var modal = checkinModalEl();
  if (modal && modal.classList.contains('open')) _chkPressArmed = true;
}

function _chkOnClick(e) {
  var t = e.target;
  if (!t || !t.closest) return;
  var body = checkinBodyEl();
  if (!body || !body.contains(t)) return;
  var ctx = _chkCtx;
  if (!ctx) return;
  if (!_chkClickAllowed(e)) return;

  var actEl = t.closest('[data-ci-act]');
  if (actEl) {
    var act = actEl.getAttribute('data-ci-act');
    if (act === 'close') { checkinCloseModal(); return; }
    if (act === 'back') { _chkBack(); return; }
    return;
  }
  if (t.closest('#ci-again-btn')) {
    if (ctx.view === 'check' && !ctx.checking) _chkStartScan();
    return;
  }
  if (t.closest('#ci-open-records')) { _chkOpenSub('records'); return; }
  if (t.closest('#ci-open-phrases')) { _chkOpenSub('phrases'); return; }
  if (t.closest('#ci-phrases-save')) { _chkSavePhrases(); return; }
  if (t.closest('#ci-phrases-cancel')) { _chkBack(); return; }
  if (t.closest('#ci-add-phrase')) { _chkAddPhrase(); return; }
  if (t.closest('#ci-submit-btn')) { _chkSubmitAsk(); return; }
  if (t.closest('#ci-clear-btn')) { _chkClearRecords(); return; }
  var delBtn = t.closest('[data-ci-del]');
  if (delBtn) { _chkTapDelete(delBtn.getAttribute('data-ci-del')); return; }
  var phDel = t.closest('[data-ci-phrase-del]');
  if (phDel) {
    if (phDel.disabled) return;
    _chkDeletePhrase(Number(phDel.getAttribute('data-ci-phrase-del')));
    return;
  }
  var chip = t.closest('[data-ci-opt]');
  if (chip && ctx.view === 'ask') {
    var opt = chip.getAttribute('data-ci-opt') || '';
    ctx.answerOption = (ctx.answerOption === opt) ? '' : opt;
    var chips = body.querySelectorAll('[data-ci-opt]');
    for (var i = 0; i < chips.length; i++) {
      chips[i].classList.toggle('on', (chips[i].getAttribute('data-ci-opt') || '') === ctx.answerOption);
    }
    _chkUpdateSubmitBtn();
  }
}

function _chkOnInput(e) {
  var t = e.target;
  var ctx = _chkCtx;
  if (!t || !ctx) return;
  if (t.id === 'ci-answer-input' && ctx.view === 'ask') {
    ctx.answerText = t.value;
    _chkUpdateSubmitBtn();
    return;
  }
  if (ctx.view === 'phrases' && Array.isArray(ctx.phrasesDraft) && t.getAttribute) {
    var idx = t.getAttribute('data-ci-phrase');
    if (idx !== null) {
      var i = Number(idx);
      if (Number.isInteger(i) && i >= 0 && i < ctx.phrasesDraft.length) ctx.phrasesDraft[i] = t.value;
    }
  }
}

function _chkOnKeydown(e) {
  if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
  var t = e.target;
  var ctx = _chkCtx;
  if (!t || !ctx) return;
  if (t.id === 'ci-answer-input' && ctx.view === 'ask') {
    e.preventDefault();
    _chkSubmitAsk();
  }
}

function initCheckin() {
  if (_chkInited) return;
  _chkInited = true;
  var modal = checkinModalEl();
  if (modal) {
    modal.addEventListener('click', function (e) {
      if (e.target === modal && _chkClickAllowed(e)) checkinCloseModal();
    });
  }
  // 抬起手指/鼠标后的补发 click 不能算数：以弹窗显示之后的新一次按下为准
  document.addEventListener('pointerdown', _chkArmPress, true);
  document.addEventListener('touchstart', _chkArmPress, { capture: true, passive: true });
  if (!window.PointerEvent) document.addEventListener('mousedown', _chkArmPress, true);
  var body = checkinBodyEl();
  if (body) {
    body.addEventListener('click', _chkOnClick);
    body.addEventListener('input', _chkOnInput);
    body.addEventListener('keydown', _chkOnKeydown);
  }
}
window.initCheckin = initCheckin;
window.checkinPurgeContact = checkinPurgeContact;

// ---------- 梦角主动查岗：登记为每位梦角各自独立的活动 ----------
// 对齐反向问卷：首次约 8~20 分钟检查一次，之后约 30~75 分钟检查一次、40% 概率触发。
// 只对单聊生效（partnerActivityTick 已跳过群聊和小黑屋中的梦角）。
registerPartnerActivity({
  key: 'checkin',
  firstAt: function () { return Date.now() + (8 + Math.random() * 12) * 60000; },
  nextAt: function () { return Date.now() + (30 + Math.random() * 45) * 60000; },
  chance: function () { return 40; },
  enabled: function () { return settings.partnerCheckinEnabled !== false; },
  run: function (c) {
    if (!c || isGroupContact(c)) return;
    if (settings && settings.partnerCheckinEnabled === false) return;
    if (typeof darkroomBlocks === 'function' && darkroomBlocks(c.id)) return;
    triggerPartnerCheckin(c.id, Date.now());
  }
});
