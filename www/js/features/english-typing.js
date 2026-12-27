/* ============ 字卡传讯 · 英文打字 ============ */
/* 梦角发来的文字消息带英文短句和中文翻译：
   - 内置英文短句库（英文短句|中文翻译，数据见 english-sentences.js）与单词字典
     （英文单词|中文释义，数据见 english-dict.js，按常用程度排序）；
   - 每次先随机挑一条通顺短句，把它随机敲错几处、去掉空格变成一整串字母
     （模拟一口气乱敲一长串）；再把字母串按词切分、逐段修正（每段允许 ≤1 处敲错），
     在短句库里对齐匹配出总修正代价最低的逻辑短句输出（不是“挑一个单词再造句”）；
   - 消息正文 text 始终是英文短句 + 中文翻译（短句 · 翻译），气泡用 .en-typing-*
     排版，底部用 .typing-trace 小字显示「随机 → 修正」；关闭开关后就是普通文字气泡；
   - 开关：全局 settings.englishTypingEnabled + 单个梦角 c.englishTyping
     （undefined=跟随全局 / true=开启 / false=关闭）；
   - 触发：回复时按概率替换普通字卡回复 + 定时主动活动（仅单聊）。 */

var ENGLISH_TYPING_REPLY_CHANCE = 30;    // 普通文字回复被替换成英文打字的概率（%）
var ENGLISH_TYPING_ACTIVITY_CHANCE = 45; // 主动活动到点后真正触发的概率（%）
var ENGLISH_TYPING_TEXT_SEP = ' · ';     // 消息正文里英文与释义的分隔符
var ENGLISH_TYPING_MAX_DISTANCE = 2;     // 单词查找允许的最大字母编辑距离
var ENGLISH_TYPING_SEGMENT_DISTANCE = 1; // 分段修正时每段允许的最大字母编辑距离（单个词最多敲错一处）

// ---------- 字典解析（数据来自 english-dict.js） ----------
var _englishDict = null;
var _englishByLen = null;

function _englishBuildDict() {
  if (_englishByLen) return _englishDict;
  var dict = [];
  var byLen = {};
  var data = (typeof ENGLISH_TYPING_WORD_DATA === 'string') ? ENGLISH_TYPING_WORD_DATA : '';
  var parts = data ? data.split('|') : [];
  for (var i = 0; i + 1 < parts.length; i += 2) {
    var word = String(parts[i] || '').toLowerCase();
    var trans = String(parts[i + 1] || '');
    if (!/^[a-z]{3,12}$/.test(word) || !trans) continue;
    var entry = { word: word, translation: trans, rank: dict.length };
    dict.push(entry);
    if (!byLen[word.length]) byLen[word.length] = [];
    byLen[word.length].push(entry);
  }
  _englishDict = dict;
  _englishByLen = byLen;
  return dict;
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

// ---------- 英文短句库解析（数据来自 english-sentences.js） ----------
var _englishSentences = null;
var _englishVocabMap = null;
var _englishVocabByLen = null;
var _englishVocabDeleteIndex = null;
var _englishVocabMaxLen = 0;
var _englishLastSentence = '';
var _englishLastTypedRaw = '';

function _englishBuildSentences() {
  if (_englishSentences) return _englishSentences;
  var list = [], freq = {}, firstSeen = {}, seenOrder = [];
  var data = (typeof ENGLISH_TYPING_SENTENCE_DATA === 'string') ? ENGLISH_TYPING_SENTENCE_DATA : '';
  var parts = data ? data.split('|') : [];
  for (var i = 0; i + 1 < parts.length; i += 2) {
    var sentence = String(parts[i] || '').trim();
    var trans = String(parts[i + 1] || '').trim();
    if (!sentence || !trans) continue;
    if (!/^[A-Za-z][A-Za-z0-9',!?.\- ]*$/.test(sentence)) continue;
    var words = sentence.toLowerCase().match(/[a-z]+/g) || [];
    if (!words.length) continue;
    var entry = { sentence: sentence, translation: trans, rank: list.length, words: words, clean: words.join('') };
    list.push(entry);
    for (var k = 0; k < words.length; k++) {
      var w = words[k];
      if (!freq[w]) { freq[w] = 0; firstSeen[w] = seenOrder.length; seenOrder.push(w); }
      freq[w]++;
    }
  }
  // 词表 = 短句库里的词（按出现频率排，常用词优先）+ 英文单词字典里补充的词
  seenOrder.sort(function (a, b) { return (freq[b] - freq[a]) || (firstSeen[a] - firstSeen[b]); });
  var vocabMap = {}, vocabByLen = {}, delIndex = {}, maxLen = 0, rank = 0;
  function _addDelKey(key, entry) {
    var bucket = delIndex[key] || (delIndex[key] = []);
    bucket.push(entry);
  }
  function addWord(word) {
    if (!/^[a-z]{1,12}$/.test(word) || vocabMap[word]) return;
    var e = { word: word, rank: rank++ };
    vocabMap[word] = e;
    if (!vocabByLen[word.length]) vocabByLen[word.length] = [];
    vocabByLen[word.length].push(e);
    // 删除 0~1 个字母的索引：查询时只要和字母串的 0~1 删除形式有交集，就可能是距离 1 以内的词
    _addDelKey(word, e);
    for (var di = 0; di < word.length; di++) _addDelKey(word.slice(0, di) + word.slice(di + 1), e);
    if (word.length > maxLen) maxLen = word.length;
  }
  for (var s = 0; s < seenOrder.length; s++) addWord(seenOrder[s]);
  var dict = _englishBuildDict();
  for (var d = 0; d < dict.length; d++) addWord(dict[d].word);
  _englishSentences = list;
  _englishVocabMap = vocabMap;
  _englishVocabByLen = vocabByLen;
  _englishVocabDeleteIndex = delIndex;
  _englishVocabMaxLen = maxLen;
  return list;
}

// 给一段字母找词表里最接近的单词（距离相同优先常用词）
function _englishNearestVocabWord(chunk, maxDist) {
  _englishBuildSentences();
  var exact = _englishVocabMap[chunk];
  if (exact) return { word: exact.word, distance: 0, rank: exact.rank };
  var maxD = (typeof maxDist === 'number' && maxDist >= 0) ? maxDist : ENGLISH_TYPING_SEGMENT_DISTANCE;
  if (maxD < 1) return null;
  var best = null, bestD = maxD + 1;
  if (maxD === 1) {
    // 距离 <=1 的候选：先查 0~1 删除索引拿到少量候选，再用真正的编辑距离确认
    var seen = {};
    var keys = [chunk];
    for (var qi = 0; qi < chunk.length; qi++) {
      keys.push(chunk.slice(0, qi) + chunk.slice(qi + 1));
    }
    // 相邻交换也属于 1 次编辑：把交换后的串一并加入查询
    for (var si = 0; si + 1 < chunk.length; si++) {
      keys.push(chunk.slice(0, si) + chunk.charAt(si + 1) + chunk.charAt(si) + chunk.slice(si + 2));
    }
    for (var ki = 0; ki < keys.length; ki++) {
      var bucket = _englishVocabDeleteIndex[keys[ki]];
      if (!bucket) continue;
      for (var bi = 0; bi < bucket.length; bi++) {
        var ce = bucket[bi];
        if (seen[ce.word]) continue;
        seen[ce.word] = true;
        var limit = Math.min(maxD, bestD);
        var cd = _englishDl(chunk, ce.word, limit);
        if (cd <= limit && (cd < bestD || (cd === bestD && (!best || ce.rank < best.rank)))) {
          best = ce;
          bestD = cd;
        }
      }
    }
    return best ? { word: best.word, distance: bestD, rank: best.rank } : null;
  }
  var lo = Math.max(1, chunk.length - maxD);
  var hi = Math.min(_englishVocabMaxLen, chunk.length + maxD);
  for (var len = lo; len <= hi; len++) {
    var list = _englishVocabByLen[len];
    if (!list || !list.length) continue;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      var lim = Math.min(maxD, bestD);
      var d = _englishDl(chunk, e.word, lim);
      if (d <= lim && (d < bestD || (d === bestD && (!best || e.rank < best.rank)))) {
        best = e;
        bestD = d;
      }
    }
  }
  return best ? { word: best.word, distance: bestD, rank: best.rank } : null;
}

// 分段修正：把一整串没有空格的字母切成若干段，每段修正成词表里最接近的单词；
// 用动态规划取总修正代价最低的分段，返回 { words, cost }
function _englishSegmentRaw(raw, maxSegDist) {
  _englishBuildSentences();
  var n = raw.length;
  if (!n) return null;
  var maxDist = (typeof maxSegDist === 'number' && maxSegDist >= 0) ? maxSegDist : ENGLISH_TYPING_SEGMENT_DISTANCE;
  var best = new Array(n + 1);
  // 打分 = 修正代价 + 每个分段的基础代价；避免为了凑 0 代价把字母硬拆成很多单字母碎片
  var SEG_COST = 3;
  best[0] = { score: 0, cost: 0, count: 0, prev: -1, word: '' };
  for (var i = 0; i < n; i++) {
    if (!best[i]) continue;
    var maxChunk = Math.min(_englishVocabMaxLen + maxDist, n - i);
    for (var len = 1; len <= maxChunk; len++) {
      var chunk = raw.slice(i, i + len);
      var hit = _englishNearestVocabWord(chunk, maxDist);
      if (!hit) continue;
      var cost = best[i].cost + hit.distance;
      var next = i + len;
      var count = best[i].count + 1;
      var score = cost + count * SEG_COST;
      var cur = best[next];
      // 总打分最低优先；同分优先分段更少
      if (!cur || score < cur.score || (score === cur.score && count < cur.count)) {
        best[next] = { score: score, cost: cost, count: count, prev: i, word: hit.word };
      }
    }
  }
  if (!best[n]) return null;
  var words = [];
  for (var pos = n; pos > 0; pos = best[pos].prev) words.push(best[pos].word);
  words.reverse();
  return { words: words, cost: best[n].cost };
}

// 把整串字母按某个短句逐词切分并对齐：短句里的每个词对应 raw 中一段连续字母，
// 每段允许 ≤maxDist 处敲错（增 / 删 / 改 / 相邻交换）；返回 { words, cost }，对不上返回 null
function _englishAlignSentence(raw, entry, maxDist) {
  if (!raw || !entry) return null;
  var words = entry.words, m = words.length, n = raw.length;
  if (!m || !n) return null;
  var maxD = (typeof maxDist === 'number' && maxDist >= 0) ? maxDist : ENGLISH_TYPING_SEGMENT_DISTANCE;
  // 前缀可达区间：前 j 个词最少 / 最多能占多少个字母
  var prefMin = new Array(m + 1), prefMax = new Array(m + 1);
  prefMin[0] = 0; prefMax[0] = 0;
  for (var j = 0; j < m; j++) {
    var wl = words[j].length;
    prefMin[j + 1] = prefMin[j] + Math.max(1, wl - maxD);
    prefMax[j + 1] = prefMax[j] + wl + maxD;
  }
  if (n < prefMin[m] || n > prefMax[m]) return null;
  var INF = 1e9;
  var prev = new Array(n + 1), cur, i, len;
  for (i = 0; i <= n; i++) prev[i] = INF;
  prev[0] = 0;
  for (j = 0; j < m; j++) {
    var word = words[j];
    var lo = Math.max(1, word.length - maxD);
    var hi = word.length + maxD;
    var remMin = prefMin[m] - prefMin[j + 1];
    var remMax = prefMax[m] - prefMax[j + 1];
    cur = new Array(n + 1);
    for (i = 0; i <= n; i++) cur[i] = INF;
    var from = prefMin[j];
    var to = Math.min(n, prefMax[j]);
    for (i = from; i <= to; i++) {
      if (prev[i] >= INF) continue;
      for (len = lo; len <= hi; len++) {
        var end = i + len;
        if (end > n) break;
        // 剩下的字母数必须还能被后面的词吃下
        if (n - end < remMin || n - end > remMax) continue;
        var d = _englishDl(raw.slice(i, end), word, maxD);
        if (d > maxD) continue;
        var c = prev[i] + d;
        if (c < cur[end]) cur[end] = c;
      }
    }
    prev = cur;
  }
  return prev[n] < INF ? { words: words, cost: prev[n] } : null;
}

// 在短句库里找能通过逐词分段修正对齐上的、总修正代价最低的逻辑短句；同代价优先库里靠前的常用句
function _englishBestSentenceForRaw(raw, maxDist) {
  _englishBuildSentences();
  var best = null, bestCost = 1e9;
  for (var i = 0; i < _englishSentences.length; i++) {
    var e = _englishSentences[i];
    var hit = _englishAlignSentence(raw, e, maxDist);
    if (!hit) continue;
    if (hit.cost < bestCost) {
      best = { entry: e, words: hit.words, cost: hit.cost };
      bestCost = hit.cost;
      if (bestCost === 0) break;
    }
  }
  return best;
}

// 把目标短句随机敲成一长串字母：去掉空格，部分单词随机敲错 1~2 个字母
function _englishBuildTypedRaw(entry) {
  var words = entry.words;
  var parts = [], changed = false;
  for (var i = 0; i < words.length; i++) {
    var w = words[i];
    var out = w;
    if (w.length >= 3 && Math.random() < 0.55) {
      var once = _englishMangleWord(w);
      if (once && once !== w) { out = once; changed = true; }
    } else if (w.length === 2 && Math.random() < 0.15) {
      var m2 = _englishMangleWord(w);
      if (m2 && m2 !== w) { out = m2; changed = true; }
    }
    parts.push(out);
  }
  var raw = parts.join('');
  if (!changed) {
    // 保证至少敲错一处，底部「随机 → 修正」才有意义
    for (var t = 0; t < 12; t++) {
      var idx = Math.floor(Math.random() * words.length);
      var w2 = words[idx];
      var m = _englishMangleWord(w2);
      if (!m || m === w2) continue;
      var copy = parts.slice();
      copy[idx] = m;
      var rebuilt = copy.join('');
      if (rebuilt !== entry.clean) { raw = rebuilt; break; }
    }
  }
  return raw;
}

// “随机敲一长串字母 → 分段修正匹配 → 输出尽量有逻辑的英文短句”的完整内容生成；
// 连续两条不重复同一句。
function englishGenerateTypedContent() {
  var list = _englishBuildSentences();
  if (!list.length) return null;
  for (var tries = 0; tries < 10; tries++) {
    var target = list[Math.floor(Math.random() * list.length)];
    if (list.length > 1 && target.sentence === _englishLastSentence) continue;
    var raw = _englishBuildTypedRaw(target);
    if (!raw || raw.length < 6 || raw === target.clean || raw === _englishLastTypedRaw) continue;
    // 不直接输出挑中的目标：先把这串字母逐词分段修正、在短句库里对齐匹配，取代价最低的那句
    var picked = _englishBestSentenceForRaw(raw, ENGLISH_TYPING_SEGMENT_DISTANCE);
    if (!picked || picked.cost < 1) continue;
    var entry = picked.entry;
    if (list.length > 1 && entry.sentence === _englishLastSentence) continue;
    _englishLastSentence = entry.sentence;
    _englishLastTypedRaw = raw;
    return {
      raw: raw,
      sentence: entry.sentence,
      sentenceTranslation: entry.translation,
      segments: picked.words,
      segmentCost: picked.cost
    };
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
// 气泡底部小字：随机敲出的长字母串 → 修正后的英文短句（自动换行，窄气泡里整段「→ 修正 …」一起折行）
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
  // 修正结果就是输出的英文短句（旧版单词消息同样适用）
  var trace = _englishTraceHtml(msg.englishTyped, word);
  var isSentence = /\s/.test(word);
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
  if (typeof darkroomBlocks === 'function' && darkroomBlocks(contactId)) return null;  // 小黑屋反省中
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

  var at = Number(opts.timestamp) || Date.now();
  var msg = {
    id: newId(),
    contactId: contactId,
    sender: 'partner',
    senderId: senderId || null,
    text: content.sentence + ENGLISH_TYPING_TEXT_SEP + content.sentenceTranslation,
    englishTyping: true,
    englishWord: content.sentence,
    englishTranslation: content.sentenceTranslation,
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

// 调试 / 自检接口（也便于确认短句库、词表与分段修正结果）
window.EnglishTyping = (function () {
  var dict = _englishBuildDict();
  var sentences = _englishBuildSentences();
  return {
    dict: dict,
    wordCount: dict.length,
    sentences: sentences,
    sentenceCount: sentences.length,
    vocabCount: Object.keys(_englishVocabMap || {}).length,
    replyChance: ENGLISH_TYPING_REPLY_CHANCE,
    activityChance: ENGLISH_TYPING_ACTIVITY_CHANCE,
    maxDistance: ENGLISH_TYPING_MAX_DISTANCE,
    maxSegmentDistance: ENGLISH_TYPING_SEGMENT_DISTANCE,
    lookup: englishLookupSimilar,
    nearestWord: _englishNearestVocabWord,
    segment: _englishSegmentRaw,
    align: _englishAlignSentence,
    matchSentence: _englishBestSentenceForRaw,
    buildRaw: _englishBuildTypedRaw,
    generate: englishGenerateTypedContent,
    render: englishTypingHtml,
    modeFor: englishTypingModeForContact,
    enabledFor: englishTypingEnabledFor,
    postMessage: postPartnerEnglishMessage
  };
})();
