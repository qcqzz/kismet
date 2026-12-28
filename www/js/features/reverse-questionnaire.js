/* ============ 字卡传讯 · 反向问卷 ============ */
/* 梦角向用户发问卷：＋面板手动发起 / 梦角按排期主动发起；
   题目来源：用户自定义问卷（随机抽 1~3 题）+ 聊天记录随机生成（1~3 题）；
   题型：单选 / 多选 / 填空 / 打分(1~10)；在聊天气泡卡片里内联作答，
   提交后原卡片锁定为已提交，只发一张结果卡，不触发梦角逐题回复。 */

var _rqDrafts = {};          // 反向问卷卡片作答草稿 { msgId: [answer, ...] }
var _rqTargetCid = null;     // 弹窗打开时锁定的会话
var _rqTab = 'custom';       // custom 自定义问卷 / chat 聊天记录生成
var _rqSelectedTpl = null;   // 当前选中的自定义问卷 id
var _rqDraft = null;         // 当前预览/待发送的问卷 { title, questions, source, templateId }
var _rqModalView = 'main';   // main 主视图 / editor 问卷编辑
var _rqEditor = null;        // 编辑器状态 { id, title, questions }
var _rqConfirmDelId = null;  // 删除问卷的二次确认 id
var _rqInited = false;

var RQ_TYPE_LABELS = { single: '单选', multiple: '多选', text: '填空', rating: '打分' };
var RQ_MARKS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
var RQ_HISTORY_TITLES = [
  '从聊天记录里翻出的问题',
  '关于我们的小问卷',
  '想更了解你一点',
  '来自聊天记录的提问',
  '翻翻旧账小问卷'
];

// ---------- 基础工具 ----------
function rqUid() {
  var id;
  do {
    id = 'rq' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36);
  } while ((reverseQuestionnaires || []).some(function (t) { return t.id === id; }));
  return id;
}
function rqRandomInt(n) { return Math.floor(Math.random() * n); }
function rqPick(arr) { return arr[rqRandomInt(arr.length)]; }
function rqShuffle(arr) {
  var out = (arr || []).slice();
  for (var i = out.length - 1; i > 0; i--) {
    var j = rqRandomInt(i + 1);
    var tmp = out[i]; out[i] = out[j]; out[j] = tmp;
  }
  return out;
}
function rqCloneQuestion(q) {
  var out = { type: q.type, title: q.title };
  if (Array.isArray(q.options)) out.options = q.options.slice();
  return out;
}
function rqCloneEditorQuestion(q) {
  var out = { type: q.type, title: q.title || '', options: Array.isArray(q.options) ? q.options.slice() : [] };
  if ((out.type === 'single' || out.type === 'multiple') && out.options.length < 2) out.options = ['', ''];
  return out;
}

// ---------- 自定义问卷：校验 / 持久化数据结构 ----------
function rqNormalizeQuestion(raw) {
  if (!raw || typeof raw !== 'object') return null;
  var type = RQ_TYPE_LABELS[raw.type] ? raw.type : 'single';
  var title = String(raw.title || '').trim().slice(0, 120);
  if (!title) return null;
  var q = { type: type, title: title };
  if (type === 'single' || type === 'multiple') {
    var opts = (Array.isArray(raw.options) ? raw.options : []).map(function (o) {
      return String(o == null ? '' : o).trim().slice(0, 80);
    }).filter(Boolean).slice(0, 10);
    if (opts.length < 2) return null;
    q.options = opts;
  }
  return q;
}
function rqNormalizeTemplates(list) {
  if (!Array.isArray(list)) return [];
  var out = [];
  list.forEach(function (t) {
    if (!t || typeof t !== 'object') return;
    var qs = (Array.isArray(t.questions) ? t.questions : []).map(rqNormalizeQuestion).filter(Boolean);
    if (!qs.length) return;
    out.push({
      id: String(t.id || ('rq' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36))),
      title: String(t.title || '未命名问卷').trim().slice(0, 30) || '未命名问卷',
      questions: qs,
      updatedAt: Number(t.updatedAt) || Date.now()
    });
  });
  return out;
}
window.normalizeReverseQuestionnaires = rqNormalizeTemplates;

// ---------- 题目生成 ----------
// 用户自定义问卷：随机抽取 1~3 道题（保持原题序）
function rqPickQuestionsFromTemplate(tpl) {
  var qs = (tpl && Array.isArray(tpl.questions)) ? tpl.questions : [];
  if (!qs.length) return [];
  var count = Math.min(qs.length, 1 + rqRandomInt(3));
  var idx = qs.map(function (_, i) { return i; });
  idx = rqShuffle(idx).slice(0, count).sort(function (a, b) { return a - b; });
  return idx.map(function (i) { return rqCloneQuestion(qs[i]); });
}
function rqDraftFromTemplate(tpl) {
  if (!tpl) return null;
  var qs = rqPickQuestionsFromTemplate(tpl);
  if (!qs.length) return null;
  return { title: tpl.title || '反向问卷', questions: qs, source: 'custom', templateId: tpl.id };
}

// 从最近的聊天记录提取可出题的句子（只要普通文字 / 问问你，去掉撤回、指令、图片、语音）
function rqCleanLine(text) {
  var s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  if (s.length > 42) s = s.slice(0, 42) + '…';
  return s;
}
function rqUniqLines(arr) {
  var seen = {}, out = [];
  (arr || []).forEach(function (x) {
    if (!x || seen[x]) return;
    seen[x] = 1;
    out.push(x);
  });
  return out;
}
function rqHistoryLines(contactId) {
  var list = (messagesByContact && messagesByContact[contactId]) || [];
  var user = [], partner = [], all = [];
  var picked = 0;
  for (var i = list.length - 1; i >= 0 && picked < 120; i--) {
    var m = list[i];
    if (!m || m.recalled) continue;
    if (m.type !== 'normal' && m.type !== 'question') continue;
    if (m.image || m.voice) continue;
    var raw = m.type === 'question' ? (m.question || m.text) : m.text;
    var line = rqCleanLine(raw);
    if (!line || line.length < 2) continue;
    if (line.charAt(0) === '/') continue;   // 斜杠指令不算聊天内容
    if (m.sender === 'user') user.push(line);
    else if (m.sender === 'partner') partner.push(line);
    all.push(line);
    picked++;
  }
  return { user: rqUniqLines(user), partner: rqUniqLines(partner), all: rqUniqLines(all) };
}

// 构造候选题目生成器池：引用最近真实聊天片段，历史不足时回落到通用问题
function rqHistoryQuestionPool(contactId) {
  var h = rqHistoryLines(contactId);
  var excerpts = h.all.slice(0, 50);
  var partnerLines = h.partner.slice(0, 40);
  var userLines = h.user.slice(0, 40);
  var pool = [];

  // —— 单选 ——
  if (excerpts.length >= 2) {
    pool.push(function () {
      return {
        type: 'single',
        title: '翻到我们之前的聊天，哪一句让你最有印象？',
        options: rqShuffle(excerpts).slice(0, Math.min(4, excerpts.length))
      };
    });
  }
  if (partnerLines.length) {
    pool.push(function () {
      var line = rqPick(partnerLines);
      return {
        type: 'single',
        title: '我说过「' + line + '」——当时你心里在想什么？',
        options: rqShuffle(['其实很感动', '有点想笑', '想反驳又没说', '记不太清了，再说一遍'])
      };
    });
  }
  if (excerpts.length) {
    pool.push(function () {
      var line = rqPick(excerpts);
      return {
        type: 'single',
        title: '我们又聊到「' + line + '」，这次你会怎么接？',
        options: rqShuffle(['认真接着聊下去', '换个轻松点的话题', '先听听你怎么想', '发个表情包糊弄过去'])
      };
    });
  }
  pool.push(function () {
    return {
      type: 'single',
      title: '今天的心情，用哪种颜色形容最贴切？',
      options: rqShuffle(['晴朗的橘色', '安静的蓝色', '冒泡的粉色', '懒懒的灰色'])
    };
  });

  // —— 多选 ——
  if (excerpts.length >= 2) {
    pool.push(function () {
      return {
        type: 'multiple',
        title: '从我们的聊天里挑了几句，哪些让你觉得「这很像我们」？（可多选）',
        options: rqShuffle(excerpts).slice(0, Math.min(5, excerpts.length))
      };
    });
  }
  if (userLines.length >= 2) {
    pool.push(function () {
      return {
        type: 'multiple',
        title: '下面这些你以前说过的话，哪些现在依然作数？（可多选）',
        options: rqShuffle(userLines).slice(0, Math.min(4, userLines.length))
      };
    });
  }
  if (partnerLines.length >= 2) {
    pool.push(function () {
      return {
        type: 'multiple',
        title: '我说过的这些话里，哪些让你记到了现在？（可多选）',
        options: rqShuffle(partnerLines).slice(0, Math.min(4, partnerLines.length))
      };
    });
  }
  pool.push(function () {
    return {
      type: 'multiple',
      title: '下面这些事，你愿意再和我一起做哪些？（可多选）',
      options: rqShuffle(['把没说完的话聊完', '一起听首歌', '分享今天的天空', '安安静静待一会儿'])
    };
  });

  // —— 填空 ——
  if (partnerLines.length) {
    pool.push(function () {
      var line = rqPick(partnerLines);
      return { type: 'text', title: '看到我说过的「' + line + '」，你现在最想回我什么？' };
    });
  }
  if (excerpts.length) {
    pool.push(function () {
      var line = rqPick(excerpts);
      return { type: 'text', title: '如果把「' + line + '」当作故事的开头，你会怎么续写？' };
    });
  }
  pool.push(function () {
    return { type: 'text', title: '如果现在可以问我一个问题，你想问什么？' };
  });

  // —— 打分（1~10） ——
  if (excerpts.length) {
    pool.push(function () {
      var line = rqPick(excerpts);
      return { type: 'rating', title: '给当时聊到的「' + line + '」打几分？（1~10 分）' };
    });
    pool.push(function () {
      var line = rqPick(excerpts);
      return { type: 'rating', title: '「' + line + '」这句话，你愿意给它打几分？（1~10 分）' };
    });
  }
  pool.push(function () {
    return { type: 'rating', title: '回头看我们的聊天记录，给这段相处的感觉打几分？（1~10 分）' };
  });
  pool.push(function () {
    return { type: 'rating', title: '给此刻的心情打个分吧（1~10 分）' };
  });

  return pool;
}

// 聊天记录随机生成一份 1~3 题的问卷（尽量让题型不重复）
function rqGenerateFromHistory(contactId) {
  var pool = rqHistoryQuestionPool(contactId);
  var order = rqShuffle(pool.map(function (_, i) { return i; }));
  var count = Math.min(pool.length, 1 + rqRandomInt(3));
  var picked = [], usedTypes = {}, usedSig = {};
  function tryAdd(q, ignoreType) {
    if (!q || !q.title) return false;
    if (ignoreType) {
      if (usedSig[q.type + '|' + q.title]) return false;
    } else {
      if (usedTypes[q.type] || usedSig[q.type + '|' + q.title]) return false;
    }
    usedTypes[q.type] = true;
    usedSig[q.type + '|' + q.title] = true;
    q = rqNormalizeQuestion(q) || rqCloneQuestion(q);
    picked.push(q);
    return true;
  }
  var i;
  for (i = 0; i < order.length && picked.length < count; i++) {
    var q = null;
    try { q = pool[order[i]](); } catch (e) { q = null; }
    tryAdd(q, false);
  }
  for (i = 0; i < order.length && picked.length < count; i++) {
    var q2 = null;
    try { q2 = pool[order[i]](); } catch (e) { q2 = null; }
    tryAdd(q2, true);
  }
  return {
    title: rqPick(RQ_HISTORY_TITLES),
    questions: picked.slice(0, count),
    source: 'chat',
    templateId: null
  };
}

// 梦角主动发起时：自定义问卷与聊天记录随机二选一（没有自定义就聊天记录，反之亦然）
function rqBuildPartnerDraft(contactId) {
  var tpls = Array.isArray(reverseQuestionnaires) ? reverseQuestionnaires : [];
  var hasHistory = rqHistoryLines(contactId).all.length > 0;
  var useCustom = false;
  if (tpls.length && hasHistory) useCustom = Math.random() < 0.5;
  else if (tpls.length) useCustom = true;
  if (useCustom) {
    var tpl = rqPick(tpls);
    var draft = rqDraftFromTemplate(tpl);
    if (draft && draft.questions.length) return draft;
  }
  var gen = rqGenerateFromHistory(contactId);
  if ((!gen || !gen.questions.length) && tpls.length) {
    return rqDraftFromTemplate(rqPick(tpls));
  }
  return gen;
}

// ---------- 卡片渲染：问卷卡片（梦角气泡内，可作答） ----------
function rqPartnerName(contactId) {
  var c = contacts.find(function (x) { return x.id === contactId; });
  return (c && c.name) ? String(c.name) : '梦角';
}
function rqIsAnswered(q, ans) {
  if (!q) return false;
  var opts = Array.isArray(q.options) ? q.options : [];
  if (q.type === 'single') {
    var n = Number(ans);
    return ans !== null && ans !== '' && Number.isInteger(n) && n >= 0 && n < opts.length;
  }
  if (q.type === 'multiple') {
    if (!Array.isArray(ans) || !ans.length) return false;
    return ans.every(function (i) {
      var k = Number(i);
      return Number.isInteger(k) && k >= 0 && k < opts.length;
    });
  }
  if (q.type === 'rating') {
    var r = Number(ans);
    return ans !== null && ans !== '' && Number.isInteger(r) && r >= 1 && r <= 10;
  }
  return typeof ans === 'string' && ans.trim() !== '';
}
function rqAnswerText(q, ans) {
  if (!q) return '';
  var opts = Array.isArray(q.options) ? q.options : [];
  if (q.type === 'single') {
    var i = Number(ans);
    return (Number.isInteger(i) && opts[i] != null) ? String(opts[i]) : '';
  }
  if (q.type === 'multiple') {
    if (!Array.isArray(ans)) return '';
    return ans.map(function (k) {
      var i = Number(k);
      return (Number.isInteger(i) && opts[i] != null) ? String(opts[i]) : '';
    }).filter(function (x) { return x !== ''; }).join('、');
  }
  if (q.type === 'rating') {
    var r = Number(ans);
    return (Number.isInteger(r) && r >= 1 && r <= 10) ? (r + ' 分') : '';
  }
  return ans == null ? '' : String(ans);
}
function rqDraftForMsg(msg) {
  if (!msg) return null;
  var key = String(msg.id);
  if (!_rqDrafts[key]) {
    var qs = Array.isArray(msg.rqQuestions) ? msg.rqQuestions : [];
    _rqDrafts[key] = qs.map(function (q) {
      if (q.type === 'multiple') return [];
      if (q.type === 'text') return '';
      return null;
    });
  }
  return _rqDrafts[key];
}

function reverseQuestionnaireCardHTML(msg) {
  var qs = Array.isArray(msg.rqQuestions) ? msg.rqQuestions : [];
  var submitted = !!msg.rqSubmittedAt && Array.isArray(msg.rqAnswers) && msg.rqAnswers.length === qs.length;
  var draft = submitted ? null : rqDraftForMsg(msg);
  var title = escapeHtml(msg.rqTitle || msg.text || '反向问卷');
  var from = escapeHtml(rqPartnerName(msg.contactId));
  var answeredCount = 0;
  var qHtml = '';
  for (var qi = 0; qi < qs.length; qi++) {
    var q = qs[qi] || { type: 'single', title: '', options: [] };
    var type = RQ_TYPE_LABELS[q.type] ? q.type : 'single';
    var opts = Array.isArray(q.options) ? q.options : [];
    var ans = submitted ? msg.rqAnswers[qi] : (draft ? draft[qi] : null);
    if (rqIsAnswered(q, ans)) answeredCount++;
    var bodyHtml = '';
    if (type === 'single' || type === 'multiple') {
      var multi = type === 'multiple';
      var chosenList = multi && Array.isArray(ans) ? ans.map(Number) : [];
      bodyHtml = '<div class="rq-opts">';
      for (var oi = 0; oi < opts.length; oi++) {
        var chosen = multi ? (chosenList.indexOf(oi) !== -1) : (Number(ans) === oi && ans !== null && ans !== '');
        var mark = RQ_MARKS[oi] || String(oi + 1);
        if (submitted) {
          bodyHtml += '<div class="rq-opt rq-opt-static' + (chosen ? ' chosen' : '') + '">' +
            '<span class="rq-opt-mark">' + mark + '</span>' +
            '<span class="rq-opt-text">' + escapeHtml(opts[oi]) + '</span>' +
            '<span class="rq-opt-tick"><i class="fas fa-check"></i></span>' +
          '</div>';
        } else {
          bodyHtml += '<button type="button" class="rq-opt' + (chosen ? ' selected' : '') + '" data-rq-opt data-q="' + qi + '" data-opt="' + oi + '">' +
            '<span class="rq-opt-mark">' + mark + '</span>' +
            '<span class="rq-opt-text">' + escapeHtml(opts[oi]) + '</span>' +
            '<span class="rq-opt-tick"><i class="fas fa-check"></i></span>' +
          '</button>';
        }
      }
      bodyHtml += '</div>';
    } else if (type === 'rating') {
      var score = (ans === null || typeof ans === 'undefined' || ans === '') ? 0 : Number(ans);
      bodyHtml = '<div class="rq-rates">';
      for (var ri = 1; ri <= 10; ri++) {
        if (submitted) {
          bodyHtml += '<span class="rq-rate rq-rate-static' + (ri === score ? ' chosen' : '') + '">' + ri + '</span>';
        } else {
          bodyHtml += '<button type="button" class="rq-rate' + (ri === score ? ' selected' : '') + '" data-rq-rate data-q="' + qi + '" data-score="' + ri + '">' + ri + '</button>';
        }
      }
      bodyHtml += '</div>';
      if (!submitted) {
        bodyHtml += '<div class="rq-rate-hint" data-rq-rate-hint="' + qi + '">' +
          (score ? (score + ' 分') : '点数字打分（1~10 分）') + '</div>';
      }
    } else {
      if (submitted) {
        bodyHtml = '<div class="rq-text-answer">' + escapeHtml(ans == null ? '' : String(ans)) + '</div>';
      } else {
        bodyHtml = '<textarea class="rq-text-input" data-rq-text data-q="' + qi + '" rows="2" maxlength="500" placeholder="写下你的回答…">' +
          escapeHtml(ans == null ? '' : String(ans)) + '</textarea>';
      }
    }
    qHtml += '<div class="rq-q" data-q="' + qi + '">' +
      '<div class="rq-q-head">' +
        '<span class="rq-q-no">' + (qi + 1) + '</span>' +
        '<span class="rq-q-title">' + escapeHtml(q.title || '') + '</span>' +
        '<span class="rq-q-type">' + escapeHtml(RQ_TYPE_LABELS[type]) + '</span>' +
      '</div>' +
      '<div class="rq-q-body">' + bodyHtml + '</div>' +
    '</div>';
  }
  var footHtml = '';
  if (submitted) {
    footHtml = '<div class="rq-card-foot rq-foot-done">' +
      '<span class="rq-done-tag"><i class="fas fa-circle-check"></i> 已提交</span>' +
      '<span class="rq-done-time">' + escapeHtml(formatTimeHM(msg.rqSubmittedAt)) + '</span>' +
    '</div>';
  } else {
    var allDone = qs.length > 0 && answeredCount === qs.length;
    footHtml = '<div class="rq-card-foot">' +
      '<span class="rq-foot-hint" data-rq-progress>' + answeredCount + '/' + qs.length + ' 已作答</span>' +
      '<button type="button" class="rq-submit-btn" data-rq-submit' + (allDone ? '' : ' disabled') + '>提交问卷</button>' +
    '</div>';
  }
  return '<div class="rq-card' + (submitted ? ' rq-card-answered' : '') + '" data-id="' + msg.id + '">' +
    '<div class="rq-card-head">' +
      '<span class="rq-card-ico"><i class="fas fa-clipboard-question"></i></span>' +
      '<span class="rq-card-head-txt">' +
        '<span class="rq-card-title">' + title + '</span>' +
        '<span class="rq-card-sub">' + from + ' 的反向问卷 · 共 ' + qs.length + ' 题</span>' +
      '</span>' +
    '</div>' +
    '<div class="rq-card-sep"></div>' +
    '<div class="rq-questions">' + qHtml + '</div>' +
    footHtml +
  '</div>';
}
window.reverseQuestionnaireCardHTML = reverseQuestionnaireCardHTML;

// ---------- 卡片渲染：结果卡（用户提交后发出） ----------
function reverseResultCardHTML(msg) {
  var qs = Array.isArray(msg.rqQuestions) ? msg.rqQuestions : [];
  var answers = Array.isArray(msg.rqAnswers) ? msg.rqAnswers : [];
  var items = '';
  for (var i = 0; i < qs.length; i++) {
    var q = qs[i] || {};
    items += '<div class="rq-res-item">' +
      '<div class="rq-res-q"><span class="rq-res-no">' + (i + 1) + '</span>' +
        '<span class="rq-res-qtext">' + escapeHtml(q.title || '') + '</span></div>' +
      '<div class="rq-res-a">' + escapeHtml(rqAnswerText(q, answers[i])) + '</div>' +
    '</div>';
  }
  return '<div class="rq-result-card" data-id="' + msg.id + '">' +
    '<div class="rq-result-head">' +
      '<span class="rq-result-ico"><i class="fas fa-clipboard-check"></i></span>' +
      '<span class="rq-result-head-txt">' +
        '<span class="rq-result-title">问卷结果</span>' +
        '<span class="rq-result-sub">' + escapeHtml(msg.rqTitle || msg.text || '反向问卷') + '</span>' +
      '</span>' +
    '</div>' +
    '<div class="rq-result-sep"></div>' +
    '<div class="rq-result-list">' + items + '</div>' +
    '<div class="rq-result-foot"><i class="fas fa-check"></i> 已提交问卷</div>' +
  '</div>';
}
window.reverseResultCardHTML = reverseResultCardHTML;

// ---------- 发送：梦角发来问卷（手动 / 主动 / 后台补投共用） ----------
function rqPostPartnerQuestionnaire(contactId, draft, timestamp, addOpts) {
  if (!contactId || !contactAlive(contactId)) return null;
  if (!draft || !Array.isArray(draft.questions) || !draft.questions.length) return null;
  var c = contacts.find(function (x) { return x.id === contactId; });
  if (!c || isGroupContact(c)) return null;
  var msg = {
    id: newId(),
    contactId: contactId,
    sender: 'partner',
    senderId: null,
    text: draft.title || '反向问卷',
    rqTitle: draft.title || '反向问卷',
    rqQuestions: draft.questions.map(rqCloneQuestion),
    rqAnswers: null,
    rqSubmittedAt: 0,
    rqSource: draft.source || 'chat',
    image: null,
    voice: null,
    timestamp: Number(timestamp) || Date.now(),
    status: 'read',
    favorited: false,
    recalled: false,
    replyTo: null,
    type: 'reverse-questionnaire'
  };
  addMessage(msg, addOpts);
  return msg;
}

// 后台通知补投递：原生通知已经弹过「发来反向问卷」，回到前台补一条卡片消息
function receivePartnerReverseQuestionnaire(contactId, at) {
  if (!contactId || !contactAlive(contactId)) return null;
  if (typeof darkroomBlocks === 'function' && darkroomBlocks(contactId)) return null;  // 小黑屋反省中
  var c = contacts.find(function (x) { return x.id === contactId; });
  if (!c || isGroupContact(c)) return null;
  var atMs = Number(at) || Date.now();
  // 去重：前台 tick 与原生补投可能先后落到同一次活动
  var list = messagesByContact[contactId] || [];
  for (var i = list.length - 1; i >= 0 && i >= list.length - 20; i--) {
    var old = list[i];
    if (!old || old.type !== 'reverse-questionnaire' || old.sender !== 'partner') continue;
    if (Math.abs((Number(old.timestamp) || 0) - atMs) < 5 * 60000) return null;
  }
  var draft = rqBuildPartnerDraft(contactId);
  return rqPostPartnerQuestionnaire(contactId, draft, atMs, { fromOffline: true });
}
window.receivePartnerReverseQuestionnaire = receivePartnerReverseQuestionnaire;

// ---------- 卡片作答：选项 / 打分 / 填空 / 提交 ----------
function rqFindMsgByCard(cardEl) {
  if (!cardEl) return null;
  var id = cardEl.getAttribute('data-id');
  var list = activeMessages();
  for (var i = list.length - 1; i >= 0; i--) {
    if (String(list[i].id) === String(id)) return list[i];
  }
  return null;
}
function rqUpdateCardState(cardEl, msg) {
  var draft = rqDraftForMsg(msg);
  var qs = Array.isArray(msg.rqQuestions) ? msg.rqQuestions : [];
  var done = 0;
  for (var i = 0; i < qs.length; i++) {
    if (rqIsAnswered(qs[i], draft[i])) done++;
  }
  var prog = cardEl.querySelector('[data-rq-progress]');
  if (prog) prog.textContent = done + '/' + qs.length + ' 已作答';
  var btn = cardEl.querySelector('[data-rq-submit]');
  if (btn) btn.disabled = !(qs.length > 0 && done === qs.length);
}
function rqSubmitCard(msg, cardEl) {
  var qs = Array.isArray(msg.rqQuestions) ? msg.rqQuestions : [];
  var draft = rqDraftForMsg(msg) || [];
  var answers = [];
  for (var i = 0; i < qs.length; i++) {
    var q = qs[i];
    var ans = draft[i];
    if (!rqIsAnswered(q, ans)) {
      toast('第 ' + (i + 1) + ' 题还没有作答哦');
      return;
    }
    if (q.type === 'single') answers.push(Number(ans));
    else if (q.type === 'multiple') answers.push(ans.map(Number).sort(function (a, b) { return a - b; }));
    else if (q.type === 'rating') answers.push(Number(ans));
    else answers.push(String(ans).trim());
  }
  var now = Date.now();
  msg.rqAnswers = answers;
  msg.rqSubmittedAt = now;
  delete _rqDrafts[String(msg.id)];

  // 原卡片就地重绘为已提交（只读）
  var rowEl = cardEl ? cardEl.closest('.msg-row') : null;
  if (rowEl && rowEl.parentNode && typeof buildMsgRow === 'function') {
    rowEl.parentNode.replaceChild(buildMsgRow(msg), rowEl);
  }

  // 只发一张结果卡，不触发梦角回复
  var resultMsg = {
    id: newId(),
    contactId: msg.contactId || activeContactId,
    sender: 'user',
    senderId: null,
    text: msg.rqTitle || '反向问卷',
    rqTitle: msg.rqTitle || '反向问卷',
    rqQuestions: qs.map(rqCloneQuestion),
    rqAnswers: answers.slice(),
    rqSubmittedAt: now,
    rqSource: msg.rqSource || '',
    image: null,
    voice: null,
    timestamp: now,
    status: 'sent',
    favorited: false,
    recalled: false,
    replyTo: null,
    type: 'reverse-result'
  };
  addMessage(resultMsg);
  playSound('my_send');
  toast('已提交，结果卡已发出');
}

// ---------- 弹窗：手动发起反向问卷 ----------
function rqModalEl() { return document.getElementById('rq-modal'); }
function rqBodyEl() { return document.getElementById('rq-modal-body'); }

function rqBuildDraftForTab() {
  if (_rqTab === 'chat') {
    _rqDraft = rqGenerateFromHistory(_rqTargetCid);
    return;
  }
  var tpls = Array.isArray(reverseQuestionnaires) ? reverseQuestionnaires : [];
  var tpl = tpls.find(function (t) { return t.id === _rqSelectedTpl; }) || null;
  if (!tpl && tpls.length) {
    tpl = tpls[0];
    _rqSelectedTpl = tpl.id;
  }
  if (!tpl) _rqSelectedTpl = null;
  _rqDraft = tpl ? rqDraftFromTemplate(tpl) : null;
}

function rqRenderDraftPreview() {
  if (!_rqDraft || !Array.isArray(_rqDraft.questions) || !_rqDraft.questions.length) {
    return '<div class="rq-preview-empty">' +
      (_rqTab === 'custom' ? '选择或新建一份自定义问卷后，这里会预览随机抽出的 1~3 道题' : '还没有生成题目，点「换一批」试试') +
      '</div>';
  }
  var qs = _rqDraft.questions;
  var html = '<div class="rq-preview-title"><i class="fas fa-clipboard-question"></i>' +
    '<span>' + escapeHtml(_rqDraft.title || '反向问卷') + '</span>' +
    '<em>' + qs.length + ' 题</em></div>';
  html += qs.map(function (q, i) {
    var extra = '';
    if (q.type === 'single' || q.type === 'multiple') {
      extra = '<div class="rq-preview-opts">' + (q.options || []).map(function (o, j) {
        return '<span class="rq-preview-opt">' + (RQ_MARKS[j] || (j + 1)) + '. ' + escapeHtml(o) + '</span>';
      }).join('') + '</div>';
    } else if (q.type === 'rating') {
      extra = '<div class="rq-preview-hint">1 ~ 10 分打分</div>';
    } else {
      extra = '<div class="rq-preview-hint">填写文字回答</div>';
    }
    return '<div class="rq-preview-q">' +
      '<div class="rq-preview-q-head">' +
        '<span class="rq-preview-no">' + (i + 1) + '</span>' +
        '<span class="rq-preview-qt">' + escapeHtml(q.title) + '</span>' +
        '<span class="rq-preview-type">' + escapeHtml(RQ_TYPE_LABELS[q.type] || '单选') + '</span>' +
      '</div>' + extra +
    '</div>';
  }).join('');
  return html;
}

function renderRqModal() {
  var body = rqBodyEl();
  if (!body) return;
  if (_rqModalView === 'editor') { renderRqEditor(); return; }
  var tpls = Array.isArray(reverseQuestionnaires) ? reverseQuestionnaires : [];
  var tabsHtml =
    '<div class="rq-tabs">' +
      '<button type="button" class="rq-tab' + (_rqTab === 'custom' ? ' on' : '') + '" data-rq-tab="custom"><i class="fas fa-list-check"></i> 自定义问卷</button>' +
      '<button type="button" class="rq-tab' + (_rqTab === 'chat' ? ' on' : '') + '" data-rq-tab="chat"><i class="fas fa-comments"></i> 聊天记录生成</button>' +
    '</div>';
  var paneHtml = '';
  if (_rqTab === 'custom') {
    if (!tpls.length) {
      paneHtml = '<div class="rq-empty"><i class="fas fa-file-circle-plus"></i>' +
        '<div>还没有自定义问卷<br><span>新建一份，每次发送随机抽取 1~3 道题</span></div></div>';
    } else {
      paneHtml = '<div class="rq-tpl-list">' + tpls.map(function (t) {
        var usedTypes = {};
        (t.questions || []).forEach(function (q) { usedTypes[q.type] = 1; });
        var typeText = Object.keys(usedTypes).map(function (k) { return RQ_TYPE_LABELS[k] || k; }).join(' / ');
        var confirming = _rqConfirmDelId === t.id;
        return '<div class="rq-tpl-item' + (t.id === _rqSelectedTpl ? ' selected' : '') + '" data-rq-tpl="' + escapeHtml(t.id) + '">' +
          '<span class="rq-tpl-radio"><i class="fas fa-check"></i></span>' +
          '<span class="rq-tpl-info">' +
            '<span class="rq-tpl-title">' + escapeHtml(t.title) + '</span>' +
            '<span class="rq-tpl-sub">' + (t.questions || []).length + ' 道题' + (typeText ? ' · ' + escapeHtml(typeText) : '') + '</span>' +
          '</span>' +
          '<button type="button" class="rq-tpl-mini" data-rq-edit="' + escapeHtml(t.id) + '" title="编辑"><i class="fas fa-pen"></i></button>' +
          '<button type="button" class="rq-tpl-mini danger' + (confirming ? ' confirming' : '') + '" data-rq-del="' + escapeHtml(t.id) + '" title="' + (confirming ? '再点一次确认删除' : '删除') + '"><i class="fas ' + (confirming ? 'fa-check' : 'fa-trash') + '"></i></button>' +
        '</div>';
      }).join('') + '</div>';
    }
    paneHtml += '<button type="button" class="rq-new-btn" id="rq-new-tpl-btn"><i class="fas fa-plus"></i> 新建自定义问卷</button>';
  } else {
    paneHtml = '<div class="rq-chat-hint"><i class="fas fa-wand-magic-sparkles"></i>' +
      '<span>从你们最近的聊天记录里随机生成 1~3 道题（单选 / 多选 / 填空 / 打分）</span></div>';
  }
  var canSend = !!(_rqDraft && Array.isArray(_rqDraft.questions) && _rqDraft.questions.length);
  body.innerHTML =
    tabsHtml +
    '<div class="rq-pane">' + paneHtml + '</div>' +
    '<div class="rq-preview-wrap">' +
      '<div class="rq-preview-head"><span>本次将发送</span>' +
        '<button type="button" class="rq-refresh-btn" id="rq-refresh-btn"><i class="fas fa-rotate"></i> 换一批</button></div>' +
      '<div class="rq-preview" id="rq-preview">' + rqRenderDraftPreview() + '</div>' +
    '</div>' +
    '<div class="modal-buttons rq-modal-buttons">' +
      '<button type="button" class="modal-btn modal-btn-secondary" id="rq-cancel-btn">取消</button>' +
      '<button type="button" class="modal-btn modal-btn-primary" id="rq-send-btn"' + (canSend ? '' : ' disabled') + '>让 TA 发问卷</button>' +
    '</div>';
}

function renderRqEditor() {
  var body = rqBodyEl();
  if (!body || !_rqEditor) return;
  var ed = _rqEditor;
  var qsHtml = ed.questions.map(function (q, qi) {
    var typeBtns = ['single', 'multiple', 'text', 'rating'].map(function (t) {
      return '<button type="button" class="rq-ed-type' + (q.type === t ? ' on' : '') + '" data-rq-ed-type="' + t + '" data-q="' + qi + '">' + RQ_TYPE_LABELS[t] + '</button>';
    }).join('');
    var bodyHtml = '';
    if (q.type === 'single' || q.type === 'multiple') {
      var opts = Array.isArray(q.options) ? q.options : [];
      var optsHtml = opts.map(function (o, oi) {
        return '<div class="rq-ed-opt-row">' +
          '<span class="rq-opt-mark">' + (RQ_MARKS[oi] || (oi + 1)) + '</span>' +
          '<input type="text" class="rq-ed-opt-input" data-rq-ed-opt="' + qi + ':' + oi + '" maxlength="40" placeholder="选项 ' + (oi + 1) + '" value="' + escapeHtml(o == null ? '' : o) + '">' +
          '<button type="button" class="rq-ed-mini-del" data-rq-ed-delopt="' + qi + ':' + oi + '" title="删除选项"><i class="fas fa-times"></i></button>' +
        '</div>';
      }).join('');
      bodyHtml = '<div class="rq-ed-opts">' + optsHtml +
        '<button type="button" class="rq-ed-add-opt" data-rq-ed-addopt="' + qi + '"><i class="fas fa-plus"></i> 添加选项</button>' +
      '</div>';
    } else if (q.type === 'rating') {
      bodyHtml = '<div class="rq-ed-hint"><i class="fas fa-star"></i> 用户将选择 1~10 分进行打分</div>';
    } else {
      bodyHtml = '<div class="rq-ed-hint"><i class="fas fa-pen"></i> 用户将填写一段文字作答</div>';
    }
    return '<div class="rq-ed-q" data-ed-q="' + qi + '">' +
      '<div class="rq-ed-q-head">' +
        '<span class="rq-ed-q-no">第 ' + (qi + 1) + ' 题</span>' +
        '<div class="rq-ed-types">' + typeBtns + '</div>' +
        '<button type="button" class="rq-ed-q-del" data-rq-ed-delq="' + qi + '" title="删除题目"><i class="fas fa-trash"></i></button>' +
      '</div>' +
      '<input type="text" class="rq-q-title-input" data-rq-ed-qtitle="' + qi + '" maxlength="80" placeholder="输入题目内容…" value="' + escapeHtml(q.title || '') + '">' +
      bodyHtml +
    '</div>';
  }).join('');
  body.innerHTML =
    '<div class="rq-editor-head">' +
      '<button type="button" class="rq-ed-back" id="rq-editor-cancel"><i class="fas fa-chevron-left"></i> 返回</button>' +
      '<span class="rq-editor-title">' + (_rqEditor.id ? '编辑问卷' : '新建问卷') + '</span>' +
    '</div>' +
    '<div class="rq-ed-section">' +
      '<div class="rq-field-label">问卷标题</div>' +
      '<input type="text" class="rq-tpl-title-input" id="rq-tpl-title-input" maxlength="24" placeholder="例如：周末小问卷" value="' + escapeHtml(ed.title || '') + '">' +
    '</div>' +
    '<div class="rq-ed-questions" id="rq-ed-questions">' + qsHtml + '</div>' +
    '<button type="button" class="rq-new-btn" id="rq-editor-add-q"><i class="fas fa-plus"></i> 添加题目</button>' +
    '<div class="modal-buttons rq-modal-buttons">' +
      '<button type="button" class="modal-btn modal-btn-secondary" id="rq-editor-cancel2">返回</button>' +
      '<button type="button" class="modal-btn modal-btn-primary" id="rq-editor-save">保存问卷</button>' +
    '</div>';
}

function rqFocusLater(sel) {
  setTimeout(function () {
    var el = document.querySelector(sel);
    if (!el) return;
    try { el.scrollIntoView({ block: 'nearest' }); } catch (e) {}
    try { el.focus({ preventScroll: true }); } catch (e2) { try { el.focus(); } catch (e3) {} }
  }, 40);
}

function openReverseQuestionnaireModal() {
  var active = getActiveContact();
  if (!active) { toast('先选一位梦角吧'); return; }
  if (isGroupContact(active)) {
    if (typeof blockGroupUserAction === 'function' && blockGroupUserAction(active)) return;
    toast('群聊里不能发起反向问卷，去单聊试试吧');
    return;
  }
  if (window.dismissMorePanel) window.dismissMorePanel();
  _rqTargetCid = active.id;
  _rqModalView = 'main';
  _rqEditor = null;
  _rqConfirmDelId = null;
  _rqTab = 'custom';
  _rqSelectedTpl = null;
  _rqDraft = null;
  rqBuildDraftForTab();
  renderRqModal();
  var modal = rqModalEl();
  if (modal) showModal(modal);
}
window.openReverseQuestionnaireModal = openReverseQuestionnaireModal;

function rqCloseModal() {
  _rqTargetCid = null;
  _rqEditor = null;
  _rqModalView = 'main';
  _rqConfirmDelId = null;
  hideModal(rqModalEl());
}

function rqSendFromModal() {
  var cid = _rqTargetCid;
  if (!cid || !contactAlive(cid)) {
    toast('会话已不存在，无法发送问卷');
    rqCloseModal();
    return;
  }
  var c = contacts.find(function (x) { return x.id === cid; });
  if (!c || isGroupContact(c)) {
    toast('反向问卷仅支持单聊');
    rqCloseModal();
    return;
  }
  if (!_rqDraft || !Array.isArray(_rqDraft.questions) || !_rqDraft.questions.length) {
    toast(_rqTab === 'custom' ? '先选择或新建一份自定义问卷' : '还没有生成题目，点「换一批」试试');
    return;
  }
  var draft = {
    title: _rqDraft.title || '反向问卷',
    questions: _rqDraft.questions.map(rqCloneQuestion),
    source: _rqDraft.source || (_rqTab === 'chat' ? 'chat' : 'custom')
  };
  rqCloseModal();
  var msg = rqPostPartnerQuestionnaire(cid, draft);
  if (!msg) { toast('发送失败，请重试'); return; }
  playSound('partner_message');
  toast('已让 ' + (c.name || 'TA') + ' 发来一份反向问卷');
}

function rqEdSetType(qi, type) {
  var q = _rqEditor && _rqEditor.questions[qi];
  if (!q || !RQ_TYPE_LABELS[type]) return;
  q.type = type;
  if ((type === 'single' || type === 'multiple') && (!Array.isArray(q.options) || q.options.length < 2)) {
    q.options = ['', ''];
  }
  renderRqEditor();
}

function rqEdSave() {
  var ed = _rqEditor;
  if (!ed) return;
  var title = String(ed.title || '').trim();
  if (!title) {
    toast('先给问卷起个标题吧');
    var ti = document.getElementById('rq-tpl-title-input');
    if (ti) ti.focus();
    return;
  }
  if (!ed.questions.length) { toast('至少添加 1 道题'); return; }
  var outQs = [];
  for (var i = 0; i < ed.questions.length; i++) {
    var q = ed.questions[i];
    var qtitle = String(q.title || '').trim();
    if (!qtitle) {
      toast('第 ' + (i + 1) + ' 题还没有填题目');
      var qiEl = document.querySelector('.rq-q-title-input[data-rq-ed-qtitle="' + i + '"]');
      if (qiEl) qiEl.focus();
      return;
    }
    var type = RQ_TYPE_LABELS[q.type] ? q.type : 'single';
    var item = { type: type, title: qtitle.slice(0, 80) };
    if (type === 'single' || type === 'multiple') {
      var rawOpts = Array.isArray(q.options) ? q.options : [];
      var opts = rawOpts.map(function (o) { return String(o == null ? '' : o).trim(); }).filter(Boolean).slice(0, 10);
      if (opts.length < 2) {
        toast('第 ' + (i + 1) + ' 题至少需要 2 个选项');
        var inputs = document.querySelectorAll('.rq-ed-opt-input[data-rq-ed-opt^="' + i + ':"]');
        for (var k = 0; k < inputs.length; k++) {
          if (!String(inputs[k].value || '').trim()) { inputs[k].focus(); break; }
        }
        return;
      }
      item.options = opts;
    }
    outQs.push(item);
  }
  if (!Array.isArray(reverseQuestionnaires)) reverseQuestionnaires = [];
  var now = Date.now();
  var tpl = ed.id ? reverseQuestionnaires.find(function (t) { return t.id === ed.id; }) : null;
  if (tpl) {
    tpl.title = title.slice(0, 30);
    tpl.questions = outQs;
    tpl.updatedAt = now;
  } else {
    tpl = { id: rqUid(), title: title.slice(0, 30), questions: outQs, updatedAt: now };
    reverseQuestionnaires.push(tpl);
  }
  saveData();
  _rqSelectedTpl = tpl.id;
  _rqDraft = rqDraftFromTemplate(tpl);
  _rqEditor = null;
  _rqModalView = 'main';
  _rqTab = 'custom';
  renderRqModal();
  toast('问卷已保存');
}

// ---------- 事件委托（聊天卡片 + 弹窗 + 编辑器） ----------
function rqDocClick(e) {
  var target = e.target;
  if (!target || !target.closest) return;

  // ===== 聊天卡片内交互 =====
  var optBtn = target.closest('.rq-card [data-rq-opt]');
  if (optBtn) {
    e.preventDefault();
    var card = optBtn.closest('.rq-card');
    var msg = rqFindMsgByCard(card);
    if (!msg || msg.rqSubmittedAt) return;
    var draft = rqDraftForMsg(msg);
    var qi = Number(optBtn.getAttribute('data-q'));
    var oi = Number(optBtn.getAttribute('data-opt'));
    var q = (msg.rqQuestions || [])[qi];
    if (!q || !Number.isInteger(qi) || !Number.isInteger(oi)) return;
    if (q.type === 'multiple') {
      if (!Array.isArray(draft[qi])) draft[qi] = [];
      var pos = draft[qi].indexOf(oi);
      if (pos === -1) draft[qi].push(oi); else draft[qi].splice(pos, 1);
      optBtn.classList.toggle('selected', draft[qi].indexOf(oi) !== -1);
    } else {
      draft[qi] = oi;
      var siblings = card.querySelectorAll('[data-rq-opt][data-q="' + qi + '"]');
      for (var si = 0; si < siblings.length; si++) siblings[si].classList.remove('selected');
      optBtn.classList.add('selected');
    }
    rqUpdateCardState(card, msg);
    return;
  }
  var rateBtn = target.closest('.rq-card [data-rq-rate]');
  if (rateBtn) {
    e.preventDefault();
    var card2 = rateBtn.closest('.rq-card');
    var msg2 = rqFindMsgByCard(card2);
    if (!msg2 || msg2.rqSubmittedAt) return;
    var draft2 = rqDraftForMsg(msg2);
    var qi2 = Number(rateBtn.getAttribute('data-q'));
    var score = Number(rateBtn.getAttribute('data-score'));
    if (!Number.isInteger(qi2) || !Number.isInteger(score)) return;
    draft2[qi2] = score;
    var rates = card2.querySelectorAll('[data-rq-rate][data-q="' + qi2 + '"]');
    for (var ri = 0; ri < rates.length; ri++) {
      rates[ri].classList.toggle('selected', Number(rates[ri].getAttribute('data-score')) === score);
    }
    var hint = card2.querySelector('[data-rq-rate-hint="' + qi2 + '"]');
    if (hint) hint.textContent = score + ' 分';
    rqUpdateCardState(card2, msg2);
    return;
  }
  var submitBtn = target.closest('.rq-card [data-rq-submit]');
  if (submitBtn) {
    e.preventDefault();
    var card3 = submitBtn.closest('.rq-card');
    var msg3 = rqFindMsgByCard(card3);
    if (!msg3 || msg3.rqSubmittedAt || submitBtn.disabled) return;
    rqSubmitCard(msg3, card3);
    return;
  }

  // ===== 弹窗主视图 =====
  var tabBtn = target.closest('#rq-modal [data-rq-tab]');
  if (tabBtn) {
    _rqTab = tabBtn.getAttribute('data-rq-tab') === 'chat' ? 'chat' : 'custom';
    _rqConfirmDelId = null;
    rqBuildDraftForTab();
    renderRqModal();
    return;
  }
  var refreshBtn = target.closest('#rq-refresh-btn');
  if (refreshBtn) {
    _rqConfirmDelId = null;
    rqBuildDraftForTab();
    renderRqModal();
    return;
  }
  var delBtn = target.closest('#rq-modal [data-rq-del]');
  if (delBtn) {
    var did = delBtn.getAttribute('data-rq-del');
    if (_rqConfirmDelId !== did) {
      _rqConfirmDelId = did;
      renderRqModal();
      toast('再点一次确认删除这份问卷');
      return;
    }
    reverseQuestionnaires = (Array.isArray(reverseQuestionnaires) ? reverseQuestionnaires : []).filter(function (t) {
      return t.id !== did;
    });
    saveData();
    _rqConfirmDelId = null;
    if (_rqSelectedTpl === did) _rqSelectedTpl = null;
    var rest = reverseQuestionnaires;
    var nextTpl = rest.find(function (t) { return t.id === _rqSelectedTpl; }) || rest[0] || null;
    _rqSelectedTpl = nextTpl ? nextTpl.id : null;
    _rqDraft = nextTpl ? rqDraftFromTemplate(nextTpl) : null;
    renderRqModal();
    toast('已删除问卷');
    return;
  }
  var editBtn = target.closest('#rq-modal [data-rq-edit]');
  if (editBtn) {
    var eid = editBtn.getAttribute('data-rq-edit');
    var etpl = (Array.isArray(reverseQuestionnaires) ? reverseQuestionnaires : []).find(function (t) { return t.id === eid; });
    if (!etpl) return;
    _rqEditor = {
      id: etpl.id,
      title: etpl.title || '',
      questions: (etpl.questions || []).map(rqCloneEditorQuestion)
    };
    _rqModalView = 'editor';
    _rqConfirmDelId = null;
    renderRqModal();
    return;
  }
  var tplItem = target.closest('#rq-modal [data-rq-tpl]');
  if (tplItem && _rqModalView === 'main') {
    var tid = tplItem.getAttribute('data-rq-tpl');
    var tpl = (Array.isArray(reverseQuestionnaires) ? reverseQuestionnaires : []).find(function (t) { return t.id === tid; });
    if (!tpl) return;
    _rqSelectedTpl = tid;
    _rqConfirmDelId = null;
    _rqDraft = rqDraftFromTemplate(tpl);
    renderRqModal();
    return;
  }
  var newBtn = target.closest('#rq-new-tpl-btn');
  if (newBtn) {
    _rqEditor = {
      id: null,
      title: '',
      questions: [{ type: 'single', title: '', options: ['', ''] }]
    };
    _rqModalView = 'editor';
    _rqConfirmDelId = null;
    renderRqModal();
    rqFocusLater('#rq-tpl-title-input');
    return;
  }
  var cancelBtn = target.closest('#rq-cancel-btn');
  if (cancelBtn) { rqCloseModal(); return; }
  var sendBtn = target.closest('#rq-send-btn');
  if (sendBtn) {
    if (sendBtn.disabled) return;
    rqSendFromModal();
    return;
  }

  // ===== 问卷编辑器 =====
  var typeBtn = target.closest('#rq-modal [data-rq-ed-type]');
  if (typeBtn && _rqModalView === 'editor' && _rqEditor) {
    rqEdSetType(Number(typeBtn.getAttribute('data-q')), typeBtn.getAttribute('data-rq-ed-type'));
    return;
  }
  var addQBtn = target.closest('#rq-editor-add-q');
  if (addQBtn && _rqEditor) {
    if (_rqEditor.questions.length >= 10) { toast('一份问卷最多 10 道题'); return; }
    var newIdx = _rqEditor.questions.length;
    _rqEditor.questions.push({ type: 'single', title: '', options: ['', ''] });
    renderRqEditor();
    rqFocusLater('.rq-q-title-input[data-rq-ed-qtitle="' + newIdx + '"]');
    return;
  }
  var delQBtn = target.closest('#rq-modal [data-rq-ed-delq]');
  if (delQBtn && _rqModalView === 'editor' && _rqEditor) {
    if (_rqEditor.questions.length <= 1) { toast('至少保留 1 道题'); return; }
    var dqi = Number(delQBtn.getAttribute('data-rq-ed-delq'));
    if (!Number.isInteger(dqi) || !_rqEditor.questions[dqi]) return;
    _rqEditor.questions.splice(dqi, 1);
    renderRqEditor();
    return;
  }
  var addOptBtn = target.closest('#rq-modal [data-rq-ed-addopt]');
  if (addOptBtn && _rqModalView === 'editor' && _rqEditor) {
    var aqi = Number(addOptBtn.getAttribute('data-rq-ed-addopt'));
    var aq = _rqEditor.questions[aqi];
    if (!aq) return;
    if (!Array.isArray(aq.options)) aq.options = [];
    if (aq.options.length >= 10) { toast('每题最多 10 个选项'); return; }
    aq.options.push('');
    renderRqEditor();
    rqFocusLater('.rq-ed-opt-input[data-rq-ed-opt="' + aqi + ':' + (aq.options.length - 1) + '"]');
    return;
  }
  var delOptBtn = target.closest('#rq-modal [data-rq-ed-delopt]');
  if (delOptBtn && _rqModalView === 'editor' && _rqEditor) {
    var spec = String(delOptBtn.getAttribute('data-rq-ed-delopt') || '').split(':');
    var dq = _rqEditor.questions[Number(spec[0])];
    var doi = Number(spec[1]);
    if (!dq || !Array.isArray(dq.options) || !Number.isInteger(doi)) return;
    if (dq.options.length <= 2) { toast('至少保留 2 个选项'); return; }
    dq.options.splice(doi, 1);
    renderRqEditor();
    return;
  }
  var saveBtn = target.closest('#rq-editor-save');
  if (saveBtn) { rqEdSave(); return; }
  var backBtn = target.closest('#rq-editor-cancel, #rq-editor-cancel2');
  if (backBtn) {
    _rqEditor = null;
    _rqModalView = 'main';
    renderRqModal();
    return;
  }
}

function rqDocInput(e) {
  var target = e.target;
  if (!target || !target.getAttribute) return;
  // 聊天卡片里的填空输入
  var ta = target.closest ? target.closest('.rq-card [data-rq-text]') : null;
  if (ta) {
    var card = ta.closest('.rq-card');
    var msg = rqFindMsgByCard(card);
    if (!msg || msg.rqSubmittedAt) return;
    var draft = rqDraftForMsg(msg);
    var qi = Number(ta.getAttribute('data-q'));
    if (!Number.isInteger(qi)) return;
    draft[qi] = ta.value;
    rqUpdateCardState(card, msg);
    return;
  }
  // 编辑器输入：只同步内存，不重绘（保留光标）
  if (_rqModalView !== 'editor' || !_rqEditor) return;
  if (target.id === 'rq-tpl-title-input') {
    _rqEditor.title = target.value;
    return;
  }
  var qTitleIdx = target.getAttribute('data-rq-ed-qtitle');
  if (qTitleIdx !== null) {
    var q = _rqEditor.questions[Number(qTitleIdx)];
    if (q) q.title = target.value;
    return;
  }
  var optSpec = target.getAttribute('data-rq-ed-opt');
  if (optSpec !== null) {
    var parts = String(optSpec).split(':');
    var oq = _rqEditor.questions[Number(parts[0])];
    if (oq && Array.isArray(oq.options)) oq.options[Number(parts[1])] = target.value;
  }
}

function rqDocKeydown(e) {
  if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
  var target = e.target;
  if (!target || !target.closest || _rqModalView !== 'editor' || !_rqEditor) return;
  // 编辑问卷标题时回车跳到第一题；输入选项时回车提示保存，不误关弹窗
  if (target.id === 'rq-tpl-title-input') {
    e.preventDefault();
    var firstQ = document.querySelector('.rq-q-title-input[data-rq-ed-qtitle="0"]');
    if (firstQ) firstQ.focus();
  }
}

function initReverseQuestionnaire() {
  if (_rqInited) return;
  _rqInited = true;
  document.addEventListener('click', rqDocClick);
  document.addEventListener('input', rqDocInput);
  document.addEventListener('keydown', rqDocKeydown);
  var modal = rqModalEl();
  if (modal) {
    modal.addEventListener('click', function (e) {
      if (e.target === modal) rqCloseModal();
    });
  }
}
window.initReverseQuestionnaire = initReverseQuestionnaire;

// ---------- 梦角主动发起：登记为每位梦角各自独立的活动 ----------
// 约 30~75 分钟检查一次 → 40% 概率触发；首次约 8~20 分钟后先检查一次。
// 只对单聊生效（partnerActivityTick 已跳过群聊）。
// 之前 45~120 分钟 × 30% 的期望等待接近 5 小时，真机上很容易以为从来不会发。
registerPartnerActivity({
  key: 'reverse-questionnaire',
  firstAt: function () { return Date.now() + (8 + Math.random() * 12) * 60000; },
  nextAt: function () { return Date.now() + (30 + Math.random() * 45) * 60000; },
  chance: function () { return 40; },
  enabled: function () { return settings.reverseQuestionnaireEnabled !== false; },
  run: function (c) {
    if (!c || isGroupContact(c)) return;
    if (typeof darkroomBlocks === 'function' && darkroomBlocks(c.id)) return;  // 小黑屋反省中
    var draft = rqBuildPartnerDraft(c.id);
    if (!draft || !draft.questions.length) return;
    setTimeout(function () {
      if (!contactAlive(c.id)) return;
      if (typeof darkroomBlocks === 'function' && darkroomBlocks(c.id)) return;
      if (settings.reverseQuestionnaireEnabled === false) return;
      var msg = rqPostPartnerQuestionnaire(c.id, draft);
      if (msg) playSound('partner_message');
    }, 900);
  }
});
