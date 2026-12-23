/* ============ 字卡传讯 · 英文打字 ============ */
/* 仿照「拼音打字」，梦角发来的文字消息带英文短句和中文翻译：
   - 内置英文单词字典（英文单词|中文释义，数据见 english-dict.js，按常用程度排序）；
   - 每次发送时先从短句库的常用锚点词里随机挑一个单词，随机敲错一处（改 / 多 / 漏 / 相邻交换），
     再按编辑距离（Damerau-Levenshtein，允许增删改和相邻交换）在字典里匹配最相近的单词；
     距离相同优先取字典里更靠前的常用词，匹配结果必须与敲出的字母串不同（距离 1~2）；
   - 再从英文短句库（english-sentences.js，英文短句|中文翻译）里挑一句包含命中单词的
     日常短句连成一句（避免单个单词太生硬），没有可用短句时才退回单词本身；
   - 消息正文 text 始终包含英文与中文释义（英文 · 翻译，复制/搜索/预览/通知都用它）；
     气泡里用 .en-typing-* 排版，底部用 .typing-trace 小字显示「随机 → 修正」；
     关闭开关后就是普通文字气泡；
   - 开关：全局 settings.englishTypingEnabled + 单个梦角 c.englishTyping
     （undefined=跟随全局 / true=开启 / false=关闭）；
   - 触发：回复时按概率替换普通字卡回复 + 定时主动活动（仅单聊）。 */

var ENGLISH_TYPING_REPLY_CHANCE = 30;    // 普通文字回复被替换成英文打字的概率（%）
var ENGLISH_TYPING_ACTIVITY_CHANCE = 45; // 主动活动到点后真正触发的概率（%）
var ENGLISH_TYPING_TEXT_SEP = ' · ';     // 消息正文里英文与释义的分隔符
var ENGLISH_TYPING_MAX_DISTANCE = 2;     // 字母串与匹配单词之间允许的最大编辑距离
var ENGLISH_TYPING_LOOKUP_ATTEMPTS = 80; // 随机敲字母串的最大尝试次数

// ---------- 字典解析（数据来自 english-dict.js） ----------
var _englishDict = null;
var _englishByLen = null;
var _englishDictByWord = null;
var _englishLastWord = '';

function _englishBuildDict() {
  if (_englishByLen) return _englishDict;
  var dict = [];
  var byLen = {};
  var byWord = {};
  var data = (typeof ENGLISH_TYPING_WORD_DATA === 'string') ? ENGLISH_TYPING_WORD_DATA : '';
  var parts = data ? data.split('|') : [];
  for (var i = 0; i + 1 < parts.length; i += 2) {
    var word = String(parts[i] || '').toLowerCase();
    var trans = String(parts[i + 1] || '');
    if (!/^[a-z]{3,12}$/.test(word) || !trans) continue;
    var entry = { word: word, translation: trans, rank: dict.length };
    dict.push(entry);
    byWord[word] = entry;
    if (!byLen[word.length]) byLen[word.length] = [];
    byLen[word.length].push(entry);
  }
  _englishDict = dict;
  _englishByLen = byLen;
  _englishDictByWord = byWord;
  return dict;
}

// ---------- 英文短句库解析（数据来自 english-sentences.js） ----------
var _englishSentenceDict = null;
var _englishSentenceByWord = null;
var _englishAnchorWords = [];
var _englishLastSentence = '';

function _englishWordsOf(sentence) {
  return String(sentence || '').toLowerCase().match(/[a-z]+/g) || [];
}

function _englishBuildSentences() {
  if (_englishSentenceDict) return _englishSentenceDict;
  var list = [];
  var byWord = {};
  var data = (typeof ENGLISH_TYPING_SENTENCE_DATA === 'string') ? ENGLISH_TYPING_SENTENCE_DATA : '';
  var parts = data ? data.split('|') : [];
  if (parts.length) _englishBuildDict();
  for (var i = 0; i + 1 < parts.length; i += 2) {
    var sentence = String(parts[i] || '').trim();
    var trans = String(parts[i + 1] || '').trim();
    if (!sentence || !trans) continue;
    if (!/^[A-Za-z][A-Za-z0-9',!?.\- ]*$/.test(sentence)) continue;
    var entry = { sentence: sentence, translation: trans, rank: list.length, words: [] };
    var words = _englishWordsOf(sentence);
    var seen = {};
    for (var k = 0; k < words.length; k++) {
      var w = words[k];
      if (seen[w]) continue;
      seen[w] = true;
      entry.words.push(w);
      // 只把字典里有的单词记为“可被随机字母命中的锚点词”
      if (_englishDictByWord && _englishDictByWord[w]) {
        if (!byWord[w]) byWord[w] = [];
        byWord[w].push(entry);
      }
    }
    list.push(entry);
  }
  _englishSentenceDict = list;
  _englishSentenceByWord = byWord;
  _englishAnchorWords = Object.keys(byWord);
  return list;
}

// 从短句库的锚点词里随机挑一个（尽量避开上一条命中的词）
function _englishRandomAnchorWord() {
  _englishBuildSentences();
  var pool = _englishAnchorWords;
  if (!pool.length) return '';
  for (var t = 0; t < 4; t++) {
    var w = pool[Math.floor(Math.random() * pool.length)];
    if (w !== _englishLastWord) return w;
  }
  return pool[Math.floor(Math.random() * pool.length)];
}

// 在包含某个单词的短句里随机挑一句（尽量不与上一条重复）
function _englishPickSentenceForWord(word) {
  _englishBuildSentences();
  var pool = _englishSentenceByWord[word];
  if (!pool || !pool.length) return null;
  for (var tries = 0; tries < 8; tries++) {
    var pick = pool[Math.floor(Math.random() * pool.length)];
    if (pick.sentence !== _englishLastSentence) return pick;
  }
  return pool.length > 1 ? null : (pool[0].sentence !== _englishLastSentence ? pool[0] : null);
}

function _englishPickRandomSentence() {
  var list = _englishBuildSentences();
  if (!list.length) return null;
  var pool = list.filter(function (s) { return s.sentence !== _englishLastSentence; });
  if (!pool.length) pool = list;
  return pool[Math.floor(Math.random() * pool.length)];
}

// 兜底用：从短句里挑一个字典收录的单词当锚点（优先生成与上一条不同的词）
function _englishAnchorInSentence(entry) {
  _englishBuildDict();
  var cand = [];
  (entry && entry.words || []).forEach(function (w) {
    var d = _englishDictByWord[w];
    if (d) cand.push(d);
  });
  if (!cand.length) return null;
  var pool = cand.filter(function (d) { return d.word !== _englishLastWord; });
  if (!pool.length) pool = cand;
  return pool[Math.floor(Math.random() * pool.length)];
}

// ---------- 编辑距离（Damerau-Levenshtein，支持增 / 删 / 改 / 相邻交换） ----------
function _englishDl(a, b, max) {
  var n = a.length, m = b.length;
  if (Math.abs(n - m) > max) return max + 1;
  var prev2 = null;
  var prev = new Array(m + 1);
  var cur, i, j;
  for (j = 0; j <= m; j++) prev[j] = j;
  for (i = 1; i <= n; i++) {
    cur = new Array(m + 1);
    cur[0] = i;
    var rowMin = i;
    for (j = 1; j <= m; j++) {
      var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
      var v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && prev2 &&
          a.charAt(i - 1) === b.charAt(j - 2) && a.charAt(i - 2) === b.charAt(j - 1)) {
        v = Math.min(v, prev2[j - 2] + 1);
      }
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[m];
}

// ---------- 在字典里匹配与字母串最相近的单词 ----------
// 返回 { raw, word, translation, distance }；两格以内没有相近单词时返回 null。
// 距离相同优先取字典里排在前面的常用词。
function englishLookupSimilar(input) {
  var raw = String(input == null ? '' : input).toLowerCase().replace(/[^a-z]/g, '');
  if (!raw) return null;
  if (!_englishByLen) _englishBuildDict();
  var byLen = _englishByLen;
  var maxD = ENGLISH_TYPING_MAX_DISTANCE;
  var best = null;
  var bestD = maxD + 1;
  for (var len = Math.max(1, raw.length - maxD); len <= raw.length + maxD; len++) {
    var list = byLen[len];
    if (!list || !list.length) continue;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      var limit = Math.min(maxD, bestD);
      var d = _englishDl(raw, e.word, limit);
      if (d <= limit && (d < bestD || (d === bestD && (!best || e.rank < best.rank)))) {
        best = e;
        bestD = d;
      }
    }
  }
  if (!best) return null;
  return { raw: raw, word: best.word, translation: best.translation, distance: bestD };
}

// ---------- 随机生成一段字母组合 ----------
// 三种敲法混合：元音辅音交替（像在拼读）、按英文常见字母频率乱敲、完全随机 a~z。
function englishRandomTypedLetters() {
  var len = 4 + Math.floor(Math.random() * 5);   // 4~8 个字母
  var mode = Math.random();
  var s = '';
  var i;
  if (mode < 0.55) {
    var vowels = 'aeiou';
    var consonants = 'bcdfghjklmnpqrstvwxyz';
    var startVowel = Math.random() < 0.35;
    for (i = 0; i < len; i++) {
      var useVowel = ((i % 2 === 0) === startVowel);
      s += useVowel
        ? vowels.charAt(Math.floor(Math.random() * vowels.length))
        : consonants.charAt(Math.floor(Math.random() * consonants.length));
    }
  } else if (mode < 0.8) {
    var pool = 'eeeeaaaaiiiooouunnrrttssllccddppmmhhggbbffyywwkkvjxzq';
    for (i = 0; i < len; i++) s += pool.charAt(Math.floor(Math.random() * pool.length));
  } else {
    for (i = 0; i < len; i++) s += 'abcdefghijklmnopqrstuvwxyz'.charAt(Math.floor(Math.random() * 26));
  }
  return s;
}

// 给一个单词随机改错一处（改字母 / 多敲 / 漏敲 / 相邻字母敲反），兜底用
function _englishMangleWord(word) {
  var alphabet = 'abcdefghijklmnopqrstuvwxyz';
  for (var tries = 0; tries < 12; tries++) {
    var letters = word.split('');
    var op = Math.floor(Math.random() * 4);
    var idx = Math.floor(Math.random() * letters.length);
    var ch = alphabet.charAt(Math.floor(Math.random() * 26));
    if (op === 0) letters[idx] = ch;
    else if (op === 1) letters.splice(idx, 0, ch);
    else if (op === 2 && letters.length > 3) letters.splice(idx, 1);
    else if (idx < letters.length - 1) {
      var tmp = letters[idx];
      letters[idx] = letters[idx + 1];
      letters[idx + 1] = tmp;
    }
    var out = letters.join('');
    if (out && out !== word && /^[a-z]+$/.test(out)) return out;
  }
  return word + 'x';
}

// “随机敲一段字母组合 → 匹配相近单词 → 连成英文短句”的完整内容生成；
// 连续两条不重复同一句；短句库为空或极端情况下退回单词模式。
function englishGenerateTypedContent() {
  var sentences = _englishBuildSentences();
  if (sentences.length && _englishAnchorWords.length) {
    // 先从短句库的常用词里随机挑一个词，随机敲错一处（改/多/漏/相邻颠倒）得到字母串，
    // 再统一交给 englishLookupSimilar 按编辑距离匹配回最相近的单词；命中后挑一句包含它的短句。
    // 这样每次只需 1~2 次查字典，比先纯随机敲字母再等命中高效得多。
    for (var tries = 0; tries < 16; tries++) {
      var seedWord = _englishRandomAnchorWord();
      if (!seedWord) break;
      var raw = _englishMangleWord(seedWord);
      var hit = englishLookupSimilar(raw);
      if (!hit || hit.distance < 1) continue;
      var sent = _englishPickSentenceForWord(hit.word);
      if (!sent) continue;
      _englishLastWord = hit.word;
      _englishLastSentence = sent.sentence;
      return {
        kind: 'sentence',
        raw: hit.raw,
        word: hit.word,
        translation: hit.translation,
        distance: hit.distance,
        sentence: sent.sentence,
        sentenceTranslation: sent.translation
      };
    }
    // 兜底：随机挑一条短句，取句中一个字典单词敲错一处，仍然保留“随机 → 修正”的小字
    for (var t = 0; t < 24; t++) {
      var fallback = _englishPickRandomSentence();
      if (!fallback) break;
      var anchor = _englishAnchorInSentence(fallback);
      if (!anchor) continue;
      var typed = _englishMangleWord(anchor.word);
      _englishLastWord = anchor.word;
      _englishLastSentence = fallback.sentence;
      var dist = _englishDl(typed, anchor.word, ENGLISH_TYPING_MAX_DISTANCE);
      if (dist < 1 || dist > ENGLISH_TYPING_MAX_DISTANCE) dist = 1;
      return {
        kind: 'sentence',
        raw: typed,
        word: anchor.word,
        translation: anchor.translation,
        distance: dist,
        sentence: fallback.sentence,
        sentenceTranslation: fallback.translation
      };
    }
  }
  // 没有短句数据时沿用原单词模式：纯随机字母 → 匹配相近单词
  for (var wTries = 0; wTries < ENGLISH_TYPING_LOOKUP_ATTEMPTS; wTries++) {
    var wRaw = englishRandomTypedLetters();
    var wHit = englishLookupSimilar(wRaw);
    if (!wHit || wHit.distance < 1) continue;
    if (wHit.word === _englishLastWord) continue;
    _englishLastWord = wHit.word;
    return {
      kind: 'word',
      raw: wHit.raw,
      word: wHit.word,
      translation: wHit.translation,
      distance: wHit.distance
    };
  }
  // 极端情况兜底：随机挑一个词敲错一处，再交给同一个匹配函数
  var dict = _englishBuildDict();
  for (var t = 0; t < 24 && dict.length; t++) {
    var entry = dict[Math.floor(Math.random() * dict.length)];
    if (!entry || entry.word === _englishLastWord) continue;
    var matched = englishLookupSimilar(_englishMangleWord(entry.word));
    if (matched && matched.word && matched.distance >= 1 && matched.word !== _englishLastWord) {
      _englishLastWord = matched.word;
      return {
        kind: 'word',
        raw: matched.raw,
        word: matched.word,
        translation: matched.translation,
        distance: matched.distance
      };
    }
  }
  return null;
}

// ---------- 开关：全局 + 单个梦角覆盖 ----------
// 单个梦角：c.englishTyping = undefined（跟随全局）/ true（开启）/ false（关闭）
function englishTypingModeForContact(contact) {
  if (!contact) return 'inherit';
  if (contact.englishTyping === true) return 'on';
  if (contact.englishTyping === false) return 'off';
  return 'inherit';
}

function englishTypingEnabledFor(contact) {
  if (!contact) return false;
  if (typeof isGroupContact === 'function' && isGroupContact(contact)) return false; // 群聊没有单独开关
  var mode = englishTypingModeForContact(contact);
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return settings.englishTypingEnabled !== false;
}

// ---------- 气泡内英文 + 释义渲染（仅在聊天气泡里调用） ----------
// 气泡底部小字：随机敲出的字母 → 修正后的单词（自动换行，窄气泡里整段「→ 修正 …」一起折行）
function _englishTraceHtml(raw, fixed) {
  raw = String(raw == null ? '' : raw).trim();
  fixed = String(fixed == null ? '' : fixed).trim();
  if (!raw && !fixed) return '';
  var rawPart = raw
    ? '<span class="typing-trace-part">' +
        '<span class="typing-trace-label">随机</span>' +
        '<span class="typing-trace-raw">' + escapeHtml(raw) + '</span>' +
      '</span>'
    : '';
  var fixedPart = fixed
    ? '<span class="typing-trace-part">' +
        '<span class="typing-trace-label">修正</span>' +
        '<span class="typing-trace-fixed">' + escapeHtml(fixed) + '</span>' +
      '</span>'
    : '';
  var tail = fixedPart;
  if (rawPart && fixedPart) {
    tail = '<span class="typing-trace-tail">' +
      '<span class="typing-trace-arrow" aria-hidden="true">→</span>' + fixedPart +
    '</span>';
  }
  return '<div class="typing-trace">' + rawPart + tail + '</div>';
}

function englishTypingHtml(msg, contact) {
  if (!msg || msg.sender === 'user') return '';
  if (!msg.englishTyping) return '';
  if (msg.type && msg.type !== 'normal') return '';
  if (!contact || !englishTypingEnabledFor(contact)) return '';
  var word = String(msg.englishWord || '');
  var trans = String(msg.englishTranslation || '');
  if (!word || !trans) return '';
  // 字段只是 text 的排版索引：正文对不上时退回纯文字，避免显示错位
  if (String(msg.text || '') !== word + ENGLISH_TYPING_TEXT_SEP + trans) return '';
  var isSentence = msg.englishKind === 'sentence' || /\s/.test(word);
  // 短句消息：修正结果是命中单词，气泡正文则是围绕它连成的整句
  var fixed = String(msg.englishMatchedWord || word);
  var trace = _englishTraceHtml(msg.englishTyped, fixed);
  return '<span class="en-typing-text">' +
    '<span class="en-typing-word' + (isSentence ? ' en-typing-sentence' : '') + '" lang="en">' + escapeHtml(word) + '</span>' +
    '<span class="en-typing-sep">' + escapeHtml(ENGLISH_TYPING_TEXT_SEP) + '</span>' +
    '<span class="en-typing-trans" lang="zh-CN">' + escapeHtml(trans) + '</span>' +
  '</span>' + trace;
}

// ---------- 发送：生成并投递一条带英文与释义的梦角消息 ----------
function postPartnerEnglishMessage(contactId, senderId, opts) {
  opts = opts || {};
  if (!contactId || !contactAlive(contactId)) return null;
  var chat = contacts.find(function (c) { return c.id === contactId; }) || null;
  if (!chat) return null;
  var group = isGroupContact(chat);
  var sender = null;
  if (group) {
    sender = senderId ? memberById(senderId) : null;
    if (!sender) return null;
    if (getGroupMemberIds(chat).indexOf(senderId) === -1) return null;
  } else {
    senderId = null;
    sender = chat;
  }
  if (!opts.skipEnabledCheck && !englishTypingEnabledFor(sender)) return null;
  if (typeof _groupSenderBlocked === 'function' && _groupSenderBlocked(contactId, senderId || null)) return null;
  var content = englishGenerateTypedContent();
  if (!content) return null;
  var sentenceMode = !!(content.kind === 'sentence' && content.sentence && content.sentenceTranslation);
  var displayWord = sentenceMode ? content.sentence : content.word;
  var displayTrans = sentenceMode ? content.sentenceTranslation : content.translation;

  var at = Number(opts.timestamp) || Date.now();
  var msg = {
    id: newId(),
    contactId: contactId,
    sender: 'partner',
    senderId: senderId || null,
    text: displayWord + ENGLISH_TYPING_TEXT_SEP + displayTrans,
    englishTyping: true,
    englishKind: sentenceMode ? 'sentence' : 'word',
    englishWord: displayWord,
    englishTranslation: displayTrans,
    englishMatchedWord: content.word || '',
    englishTyped: content.raw,
    englishSource: opts.source || 'reply',
    image: null,
    voice: null,
    timestamp: at,
    status: 'read',
    favorited: false,
    recalled: false,
    replyTo: opts.replyTo || null,
    type: 'normal'
  };
  var addOpts = {};
  if (opts.fromOffline) addOpts.fromOffline = true;
  else if (opts.silent) addOpts.silent = true;
  addMessage(msg, addOpts);
  if (!opts.fromOffline && !opts.silent) playSound('partner_message');
  return msg;
}
window.postPartnerEnglishMessage = postPartnerEnglishMessage;

// 后台原生通知补投递：通知栏已经弹过，回到前台补一条当时没落地的英文打字消息
function receivePartnerEnglishMessage(contactId, at) {
  if (!contactId || !contactAlive(contactId)) return null;
  var c = contacts.find(function (x) { return x.id === contactId; }) || null;
  if (!c || isGroupContact(c)) return null;
  var atMs = Number(at) || Date.now();
  // 去重：前台定时器和原生补投递可能先后落到同一次活动
  var list = messagesByContact[contactId] || [];
  for (var i = list.length - 1; i >= 0 && i >= list.length - 20; i--) {
    var old = list[i];
    if (!old || old.sender !== 'partner' || !old.englishTyping) continue;
    if (old.englishSource !== 'activity') continue;
    if (Math.abs((Number(old.timestamp) || 0) - atMs) < 5 * 60000) return null;
  }
  return postPartnerEnglishMessage(contactId, null, {
    source: 'activity',
    timestamp: atMs,
    fromOffline: true,
    // 通知已经弹过，聊天里要补上这条；即使中途关了开关也按普通文字消息落库
    skipEnabledCheck: true
  });
}
window.receivePartnerEnglishMessage = receivePartnerEnglishMessage;

// 回复替换：用户发言后，梦角的普通字卡回复有概率改成「英文打字」
function englishTypingReplaceReply(chatId, senderId, replyTo, userMsg) {
  if (!userMsg) return null;                       // 只替换「用户发言后」的普通回复
  if (!chatId || settings.replyEnabled === false) return null;
  var chat = contacts.find(function (c) { return c.id === chatId; }) || null;
  if (!chat) return null;
  var group = isGroupContact(chat);
  var sender = group ? (senderId ? memberById(senderId) : null) : chat;
  if (!sender || !englishTypingEnabledFor(sender)) return null;
  if (typeof _groupSenderBlocked === 'function' && _groupSenderBlocked(chatId, group ? senderId : null)) return null;
  if (!(Math.random() * 100 < ENGLISH_TYPING_REPLY_CHANCE)) return null;
  return postPartnerEnglishMessage(chatId, group ? senderId : null, {
    replyTo: replyTo || null,
    source: 'reply'
  });
}
window.englishTypingReplaceReply = englishTypingReplaceReply;

// ---------- 梦角主动发送：登记为每位梦角各自独立的活动 ----------
// 35~85 分钟后掷一次 45% 概率；只对单聊生效（partnerActivityTick 已跳过群聊）。
// 关闭全局且未单独开启、或单个梦角关闭时，enabled 直接返回 false，不参与掷骰。
registerPartnerActivity({
  key: 'english-typing',
  nextAt: function () { return Date.now() + (35 + Math.random() * 50) * 60000; },
  chance: function () { return ENGLISH_TYPING_ACTIVITY_CHANCE; },
  enabled: function (c) {
    return !!(c && !isGroupContact(c) && englishTypingEnabledFor(c) && settings.replyEnabled !== false);
  },
  run: function (c) {
    if (!c || isGroupContact(c) || !englishTypingEnabledFor(c) || settings.replyEnabled === false) return;
    var shown = false;
    if (activeContactId === c.id && typeof showTyping === 'function') {
      var typingBefore = (typeof _typingSavedStatus !== 'undefined') ? _typingSavedStatus : null;
      showTyping();
      shown = (typingBefore === null && typeof _typingSavedStatus !== 'undefined' && _typingSavedStatus !== null);
    }
    setTimeout(function () {
      if (shown && typeof hideTyping === 'function') hideTyping();
      if (!contactAlive(c.id)) return;
      if (!englishTypingEnabledFor(c) || settings.replyEnabled === false) return;
      postPartnerEnglishMessage(c.id, null, { source: 'activity' });
    }, shown ? Math.round(randomBetween(1100, 2200)) : 900);
  }
});

// 调试 / 自检接口（也便于确认字典规模与生成结果）
window.EnglishTyping = (function () {
  var dict = _englishBuildDict();
  var sentences = _englishBuildSentences();
  return {
    dict: dict,
    wordCount: dict.length,
    sentences: sentences,
    sentenceCount: sentences.length,
    replyChance: ENGLISH_TYPING_REPLY_CHANCE,
    activityChance: ENGLISH_TYPING_ACTIVITY_CHANCE,
    maxDistance: ENGLISH_TYPING_MAX_DISTANCE,
    lookup: englishLookupSimilar,
    generate: englishGenerateTypedContent,
    render: englishTypingHtml,
    modeFor: englishTypingModeForContact,
    enabledFor: englishTypingEnabledFor,
    postMessage: postPartnerEnglishMessage
  };
})();
