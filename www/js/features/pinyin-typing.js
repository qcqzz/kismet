/* ============ 字卡传讯 · 拼音打字 ============ */
/* 梦角发来的文字消息可以带拼音注音：
   - 内置「拼音 → 汉字」字典：单字字典覆盖《通用规范汉字表》一级字表 3500 字
     （正常成年人常用识字量，数据见 pinyin-dict.js；按字频排序，多音字保留全部读音）；
     检索时优先逐音节单字匹配（同音字取更常用字），只有多音字、轻声词、常见词才查词组表；
   - 不内置句子语料：可发送内容只到词组 / 短短语一级（PINYIN_TYPING_BANK），
     每一条都是「先打出一段拼音，再检索字典匹配出汉字」；
   - 消息正文 text 始终是纯汉字（复制 / 搜索 / 会话预览 / 通知都用它），
     拼音注音只作为 pinyinRuby 随消息保存，并且只在聊天气泡里用 <ruby> 展示；
   - 开关：全局 settings.pinyinTypingEnabled + 单个梦角的 c.pinyinTyping
     （undefined=跟随全局 / true=开启 / false=关闭）；
   - 触发：回复时按概率替换普通字卡回复 + 定时主动活动（仅单聊）。 */

var PINYIN_TYPING_REPLY_CHANCE = 30;    // 普通文字回复被替换成拼音打字的概率（%）
var PINYIN_TYPING_ACTIVITY_CHANCE = 45; // 主动活动到点后真正触发的概率（%）
var PINYIN_TYPING_MAX_PHRASE = 6;       // 词组表最长音节数

// ---------- 内置词组表：只收词组 / 短短语（没有句子） ----------
// key = 空格分隔的无调拼音；用于多音字、轻声词和常见词确定汉字与读音。
// 词组表里没有的拼音，一律交给 pinyin-dict.js 的 3500 字单字字典逐音节匹配。
var PINYIN_PHRASE_DICT = {
  // 常见词 / 多音字 / 轻声词
  'jin tian': ['今天', ['jīn', 'tiān']],
  'guo de': ['过得', ['guò', 'de']],
  'tian qi': ['天气', ['tiān', 'qì']],
  'chi fan': ['吃饭', ['chī', 'fàn']],
  'yi bei': ['一杯', ['yī', 'bēi']],
  're cha': ['热茶', ['rè', 'chá']],
  'hao xiang': ['好像', ['hǎo', 'xiàng']],
  'xia yu': ['下雨', ['xià', 'yǔ']],
  'wan dian': ['晚点', ['wǎn', 'diǎn']],
  'zai liao': ['再聊', ['zài', 'liáo']],
  'you qu': ['有趣', ['yǒu', 'qù']],
  'shi jian': ['时间', ['shí', 'jiān']],
  'na bian': ['那边', ['nà', 'biān']],
  'ji de': ['记得', ['jì', 'de']],
  'zao dian': ['早点', ['zǎo', 'diǎn']],
  'xiu xi': ['休息', ['xiū', 'xi']],
  'zhou mo': ['周末', ['zhōu', 'mò']],
  'an pai': ['安排', ['ān', 'pái']],
  'ka fei': ['咖啡', ['kā', 'fēi']],
  'lu bian': ['路边', ['lù', 'biān']],
  'xiao hua': ['小花', ['xiǎo', 'huā']],
  'yi zhi': ['一只', ['yī', 'zhī']],
  'xiao mao': ['小猫', ['xiǎo', 'māo']],
  'jiang wen': ['降温', ['jiàng', 'wēn']],
  'zhun bei': ['准备', ['zhǔn', 'bèi']],
  'san bu': ['散步', ['sàn', 'bù']],
  'wan xia': ['晚霞', ['wǎn', 'xiá']],
  'zai lai': ['再来', ['zài', 'lái']],
  'yi wan': ['一碗', ['yī', 'wǎn']],
  'zao qi': ['早起', ['zǎo', 'qǐ']],
  'shou ge': ['首歌', ['shǒu', 'gē']],
  'you kong': ['有空', ['yǒu', 'kòng']],
  'hui ge xin': ['回个信', ['huí', 'gè', 'xìn']],
  'xia wu': ['下午', ['xià', 'wǔ']],
  'shui guo': ['水果', ['shuǐ', 'guǒ']],
  'piao liang': ['漂亮', ['piào', 'liang']],
  'yi dao': ['一道', ['yī', 'dào']],
  'zao shang': ['早上', ['zǎo', 'shang']],
  'kong qi': ['空气', ['kōng', 'qì']],
  'xin xian': ['新鲜', ['xīn', 'xiān']],
  'wan shang': ['晚上', ['wǎn', 'shang']],
  'yi zhen': ['一阵', ['yī', 'zhèn']],
  'hui jia': ['回家', ['huí', 'jiā']],
  'xi huan': ['喜欢', ['xǐ', 'huan']],
  'peng you': ['朋友', ['péng', 'you']],
  'kuai le': ['快乐', ['kuài', 'lè']],
  'shen ti': ['身体', ['shēn', 'tǐ']],
  'xue xi': ['学习', ['xué', 'xí']],
  'shui jiao': ['睡觉', ['shuì', 'jiào']],
  'qi chuang': ['起床', ['qǐ', 'chuáng']],
  'shang ban': ['上班', ['shàng', 'bān']],
  'xia ban': ['下班', ['xià', 'bān']],
  'zuo tian': ['昨天', ['zuó', 'tiān']],
  'xing qi': ['星期', ['xīng', 'qī']],
  'ying gai': ['应该', ['yīng', 'gāi']],
  'ke yi': ['可以', ['kě', 'yǐ']],
  'zhi dao': ['知道', ['zhī', 'dào']],
  'ren shi': ['认识', ['rèn', 'shi']],
  'jue de': ['觉得', ['jué', 'de']],
  'gao su': ['告诉', ['gào', 'su']],
  'xi wang': ['希望', ['xī', 'wàng']],
  'kai shi': ['开始', ['kāi', 'shǐ']],
  'jie shu': ['结束', ['jié', 'shù']],
  'bang zhu': ['帮助', ['bāng', 'zhù']],
  'mei tian': ['每天', ['měi', 'tiān']],
  // 日常短短语（可发送词组里需要词组表确定汉字 / 读音的部分）
  'zao an': ['早安', ['zǎo', 'ān']],
  'zao shang hao': ['早上好', ['zǎo', 'shang', 'hǎo']],
  'xia wu hao': ['下午好', ['xià', 'wǔ', 'hǎo']],
  'wan shang hao': ['晚上好', ['wǎn', 'shang', 'hǎo']],
  'wan an': ['晚安', ['wǎn', 'ān']],
  'wan an hao meng': ['晚安好梦', ['wǎn', 'ān', 'hǎo', 'mèng']],
  'hao jiu bu jian': ['好久不见', ['hǎo', 'jiǔ', 'bù', 'jiàn']],
  'ming tian jian': ['明天见', ['míng', 'tiān', 'jiàn']],
  'zhou mo yu kuai': ['周末愉快', ['zhōu', 'mò', 'yú', 'kuài']],
  'sheng ri kuai le': ['生日快乐', ['shēng', 'rì', 'kuài', 'lè']],
  'yi qie shun li': ['一切顺利', ['yī', 'qiè', 'shùn', 'lì']],
  'wan shi ru yi': ['万事如意', ['wàn', 'shì', 'rú', 'yì']],
  'xin xiang shi cheng': ['心想事成', ['xīn', 'xiǎng', 'shì', 'chéng']],
  'duo he re shui': ['多喝热水', ['duō', 'hē', 'rè', 'shuǐ']],
  'zhu yi xiu xi': ['注意休息', ['zhù', 'yì', 'xiū', 'xi']],
  'zao dian xiu xi': ['早点休息', ['zǎo', 'diǎn', 'xiū', 'xi']],
  'ji de chi fan': ['记得吃饭', ['jì', 'de', 'chī', 'fàn']],
  'an shi chi fan': ['按时吃饭', ['àn', 'shí', 'chī', 'fàn']],
  'zhao gu hao zi ji': ['照顾好自己', ['zhào', 'gù', 'hǎo', 'zì', 'jǐ']],
  'bao zhong': ['保重', ['bǎo', 'zhòng']],
  'lu shang xiao xin': ['路上小心', ['lù', 'shang', 'xiǎo', 'xīn']],
  'chu men dai san': ['出门带伞', ['chū', 'mén', 'dài', 'sǎn']],
  'zhu yi bao nuan': ['注意保暖', ['zhù', 'yì', 'bǎo', 'nuǎn']],
  'shui ge hao jiao': ['睡个好觉', ['shuì', 'ge', 'hǎo', 'jiào']],
  'zao shui zao qi': ['早睡早起', ['zǎo', 'shuì', 'zǎo', 'qǐ']],
  'fang qing song': ['放轻松', ['fàng', 'qīng', 'sōng']],
  'man man lai': ['慢慢来', ['màn', 'màn', 'lái']],
  'jia you': ['加油', ['jiā', 'yóu']],
  'xin ku le': ['辛苦了', ['xīn', 'kǔ', 'le']],
  'shen ti jian kang': ['身体健康', ['shēn', 'tǐ', 'jiàn', 'kāng']],
  'mei wen ti': ['没问题', ['méi', 'wèn', 'tí']],
  'bu ke qi': ['不客气', ['bù', 'kè', 'qi']],
  'xie xie': ['谢谢', ['xiè', 'xie']],
  'xie xie ni': ['谢谢你', ['xiè', 'xie', 'nǐ']],
  'shou dao': ['收到', ['shōu', 'dào']],
  'zhi dao le': ['知道了', ['zhī', 'dào', 'le']],
  'tai bang le': ['太棒了', ['tài', 'bàng', 'le']],
  'fang xin': ['放心', ['fàng', 'xīn']],
  'bie ji': ['别急', ['bié', 'jí']],
  'you kong zai liao': ['有空再聊', ['yǒu', 'kòng', 'zài', 'liáo']],
  'deng hui zai liao': ['等会再聊', ['děng', 'huì', 'zài', 'liáo']],
  'gan xie': ['感谢', ['gǎn', 'xiè']]
};

// ---------- 可发送内容：中性词组 / 短短语的拼音（不是句子语料） ----------
// 只表达日常问候 / 关心 / 应答，不预设人设、关系或口吻；
// 发送前先“打出”这里的拼音，再由 pinyinLookup 检索字典得到汉字正文与逐字拼音。
var PINYIN_TYPING_BANK = [
  'ni hao',
  'ni men hao',
  'hao de',
  'zao an',
  'zao shang hao',
  'xia wu hao',
  'wan shang hao',
  'wan an',
  'wan an hao meng',
  'hao jiu bu jian',
  'ming tian jian',
  'zhou mo yu kuai',
  'sheng ri kuai le',
  'yi qie shun li',
  'yi lu ping an',
  'wan shi ru yi',
  'xin xiang shi cheng',
  'tian tian kai xin',
  'duo he re shui',
  'zhu yi xiu xi',
  'zao dian xiu xi',
  'ji de chi fan',
  'an shi chi fan',
  'zhao gu hao zi ji',
  'bao zhong',
  'lu shang xiao xin',
  'chu men dai san',
  'zhu yi bao nuan',
  'shui ge hao jiao',
  'zao shui zao qi',
  'fang qing song',
  'man man lai',
  'jia you',
  'xin ku le',
  'shen ti jian kang',
  'mei wen ti',
  'mei guan xi',
  'dui bu qi',
  'bu ke qi',
  'xie xie',
  'xie xie ni',
  'shou dao',
  'zhi dao le',
  'tai hao le',
  'tai bang le',
  'bu cuo',
  'mei cuo',
  'zhen hao',
  'hen hao',
  'ming bai',
  'you kong',
  'you kong zai liao',
  'deng hui zai liao',
  'fang xin',
  'bie ji',
  'gan xie',
  'hao chi',
  'hao kan',
  'hao ting',
  'ke ai'
];

// ---------- 拼音规范化 / 单字索引（来自 pinyin-dict.js 的 3500 字） ----------
var _PINYIN_TONE_MAP = {
  'ā': 'a', 'á': 'a', 'ǎ': 'a', 'à': 'a',
  'ē': 'e', 'é': 'e', 'ě': 'e', 'è': 'e',
  'ī': 'i', 'í': 'i', 'ǐ': 'i', 'ì': 'i',
  'ō': 'o', 'ó': 'o', 'ǒ': 'o', 'ò': 'o',
  'ū': 'u', 'ú': 'u', 'ǔ': 'u', 'ù': 'u',
  'ǖ': 'v', 'ǘ': 'v', 'ǚ': 'v', 'ǜ': 'v', 'ü': 'v',
  'ń': 'n', 'ň': 'n', 'ǹ': 'n', 'ḿ': 'm'
};

function _pinyinNfc(s) {
  return (s && typeof s.normalize === 'function') ? s.normalize('NFC') : s;
}

function _pinyinStripTone(py) {
  return _pinyinNfc(String(py == null ? '' : py)).toLowerCase()
    .replace(/u:/g, 'v')
    .replace(/[üǖǘǚǜ]/g, 'v')
    .replace(/[āáǎàēéěèīíǐìōóǒòūúǔùńňǹḿ]/g, function (ch) {
      return _PINYIN_TONE_MAP[ch] || ch;
    })
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z]/g, '');
}

function _pinyinNormalizeInput(input) {
  var s = Array.isArray(input) ? input.join(' ') : String(input == null ? '' : input);
  s = _pinyinNfc(s).toLowerCase().replace(/u:/g, 'v').replace(/[üǖǘǚǜ]/g, 'v');
  s = s.replace(/[āáǎàēéěèīíǐìōóǒòūúǔùńňǹḿ]/g, function (ch) {
    return _PINYIN_TONE_MAP[ch] || ch;
  }).replace(/[\u0300-\u036f]/g, '');
  return s.replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

var _pinyinCharIndex = null;
var _pinyinCharCount = 0;

// 逐字解析 PINYIN_CHAR_DATA（数据已按字频从高到低排好）：
// 每个音节 -> 同音字候选 [汉字, 带调拼音]，先列该字常用读音，再按字频排序。
function _pinyinBuildCharIndex() {
  if (_pinyinCharIndex) return _pinyinCharIndex;
  var index = {};
  var data = (typeof PINYIN_CHAR_DATA === 'string') ? PINYIN_CHAR_DATA : '';
  var list = data ? data.split('|') : [];
  _pinyinCharCount = 0;
  for (var order = 0; order < list.length; order++) {
    var item = list[order];
    if (!item) continue;
    var ch = item.charAt(0);
    var readings = item.slice(1).split(',');
    var seen = {};
    for (var ri = 0; ri < readings.length; ri++) {
      var py = readings[ri];
      var key = _pinyinStripTone(py);
      if (!key || seen[key]) continue;
      seen[key] = true;
      var bucket = index[key] || (index[key] = []);
      bucket.push({ c: ch, p: py, primary: ri === 0, o: order });
    }
    _pinyinCharCount++;
  }
  for (var k in index) {
    if (!Object.prototype.hasOwnProperty.call(index, k)) continue;
    index[k].sort(function (a, b) {
      if (a.primary !== b.primary) return a.primary ? -1 : 1;
      return a.o - b.o;
    });
    index[k] = index[k].map(function (it) { return [it.c, it.p]; });
  }
  _pinyinCharIndex = index;
  return index;
}

// 单个音节查字典：取该音节下最常用的汉字；兼容 lue/nue 这类 ü 省略写法
function _pinyinSingleEntry(token) {
  var index = _pinyinBuildCharIndex();
  var cand = index[token];
  if ((!cand || !cand.length) && /^[ln]ue$/.test(token)) {
    cand = index[token.replace(/ue$/, 've')];
  }
  return (cand && cand.length) ? cand[0] : null;
}

// ---------- 查字典 ----------
// 输入一段拼音（字符串或音节数组）：先尝试最长词组匹配，再逐音节查 3500 字单字字典。
// 返回 { text: '汉字正文', ruby: [{ char, pinyin }], tokens, missing }
function pinyinLookup(input) {
  var norm = _pinyinNormalizeInput(input);
  var tokens = norm ? norm.split(' ') : [];
  var text = '';
  var ruby = [];
  var missing = [];
  var i = 0;
  while (i < tokens.length) {
    var entry = null;
    var used = 0;
    var maxLen = Math.min(PINYIN_TYPING_MAX_PHRASE, tokens.length - i);
    for (var len = maxLen; len >= 1; len--) {
      var key = tokens.slice(i, i + len).join(' ');
      if (Object.prototype.hasOwnProperty.call(PINYIN_PHRASE_DICT, key)) {
        entry = PINYIN_PHRASE_DICT[key];
        used = len;
        break;
      }
    }
    if (!entry) {
      var single = _pinyinSingleEntry(tokens[i]);
      if (single) {
        entry = [single[0], [single[1]]];
        used = 1;
      }
    }
    if (!entry) {
      missing.push(tokens[i]);
      i += 1;
      continue;
    }
    var chars = String(entry[0]).split('');
    var pyList = Array.isArray(entry[1]) ? entry[1] : [];
    for (var j = 0; j < chars.length; j++) {
      text += chars[j];
      ruby.push({ char: chars[j], pinyin: pyList[j] || '' });
    }
    i += used;
  }
  return { text: text, ruby: ruby, tokens: tokens, missing: missing };
}

var _pinyinLastBank = '';
function pinyinPickBankPhrase() {
  var list = PINYIN_TYPING_BANK || [];
  if (!list.length) return '';
  var pool = list;
  if (list.length > 1) {
    pool = list.filter(function (x) { return x !== _pinyinLastBank; });
    if (!pool.length) pool = list;
  }
  var picked = pool[Math.floor(Math.random() * pool.length)];
  _pinyinLastBank = picked;
  return picked;
}

// “打出一段拼音 → 检索字典匹配汉字”的完整内容生成；有未收录音节就换一条重试。
function pinyinGenerateTypedContent() {
  for (var tries = 0; tries < 8; tries++) {
    var raw = pinyinPickBankPhrase();
    if (!raw) return null;
    var res = pinyinLookup(raw);
    if (res && res.text && res.ruby.length && !res.missing.length) {
      return { raw: raw, text: res.text, ruby: res.ruby };
    }
  }
  return null;
}

// ---------- 开关：全局 + 单个梦角覆盖 ----------
// 单个梦角：c.pinyinTyping = undefined（跟随全局）/ true（开启）/ false（关闭）
function pinyinTypingModeForContact(contact) {
  if (!contact) return 'inherit';
  if (contact.pinyinTyping === true) return 'on';
  if (contact.pinyinTyping === false) return 'off';
  return 'inherit';
}

function pinyinTypingEnabledFor(contact) {
  if (!contact) return false;
  if (typeof isGroupContact === 'function' && isGroupContact(contact)) return false; // 群聊没有单独开关
  var mode = pinyinTypingModeForContact(contact);
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return settings.pinyinTypingEnabled !== false;
}

// ---------- 气泡内拼音注音渲染（仅在聊天气泡里调用） ----------
function pinyinRubyHtml(msg, contact) {
  if (!msg || msg.sender === 'user') return '';
  if (!msg.pinyinTyping) return '';
  if (msg.type && msg.type !== 'normal') return '';
  if (!contact || !pinyinTypingEnabledFor(contact)) return '';
  var ruby = Array.isArray(msg.pinyinRuby) ? msg.pinyinRuby : [];
  if (!ruby.length) return '';
  // pinyinRuby 只是 text 的注音索引：两者不一致时宁可退回纯汉字，避免显示出错位注音
  var joined = '';
  ruby.forEach(function (it) {
    if (it && it.char != null) joined += String(it.char);
  });
  if (joined !== String(msg.text || '')) return '';
  var html = '';
  ruby.forEach(function (it) {
    if (!it || it.char == null) return;
    var ch = String(it.char);
    if (!ch) return;
    var py = String(it.pinyin == null ? '' : it.pinyin);
    if (!py) {
      html += escapeHtml(ch);
      return;
    }
    html += '<ruby class="py-ruby">' + escapeHtml(ch) + '<rt>' + escapeHtml(py) + '</rt></ruby>';
  });
  return html ? '<span class="py-ruby-text">' + html + '</span>' : '';
}

// ---------- 发送：生成并投递一条带拼音注音的梦角消息 ----------
function postPartnerPinyinMessage(contactId, senderId, opts) {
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
  if (!opts.skipEnabledCheck && !pinyinTypingEnabledFor(sender)) return null;
  if (typeof _groupSenderBlocked === 'function' && _groupSenderBlocked(contactId, senderId || null)) return null;
  var content = pinyinGenerateTypedContent();
  if (!content) return null;

  var at = Number(opts.timestamp) || Date.now();
  var msg = {
    id: newId(),
    contactId: contactId,
    sender: 'partner',
    senderId: senderId || null,
    text: content.text,
    pinyinTyping: true,
    pinyinRuby: content.ruby,
    pinyinSource: opts.source || 'reply',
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
window.postPartnerPinyinMessage = postPartnerPinyinMessage;

// 后台原生通知补投递：通知栏已经弹过，回到前台补一条当时没落地的拼音消息
function receivePartnerPinyinMessage(contactId, at) {
  if (!contactId || !contactAlive(contactId)) return null;
  var c = contacts.find(function (x) { return x.id === contactId; }) || null;
  if (!c || isGroupContact(c)) return null;
  var atMs = Number(at) || Date.now();
  // 去重：前台定时器和原生补投递可能先后落到同一次活动
  var list = messagesByContact[contactId] || [];
  for (var i = list.length - 1; i >= 0 && i >= list.length - 20; i--) {
    var old = list[i];
    if (!old || old.sender !== 'partner' || !old.pinyinTyping) continue;
    if (old.pinyinSource !== 'activity') continue;
    if (Math.abs((Number(old.timestamp) || 0) - atMs) < 5 * 60000) return null;
  }
  return postPartnerPinyinMessage(contactId, null, {
    source: 'activity',
    timestamp: atMs,
    fromOffline: true,
    // 通知已经弹过，聊天里要补上这条；即使中途关了开关也按普通汉字消息落库
    skipEnabledCheck: true
  });
}
window.receivePartnerPinyinMessage = receivePartnerPinyinMessage;

// 回复替换：用户发言后，梦角的普通字卡回复有概率改成「拼音打字」
function pinyinTypingReplaceReply(chatId, senderId, replyTo, userMsg) {
  if (!userMsg) return null;                       // 只替换「用户发言后」的普通回复
  if (!chatId || settings.replyEnabled === false) return null;
  var chat = contacts.find(function (c) { return c.id === chatId; }) || null;
  if (!chat) return null;
  var group = isGroupContact(chat);
  var sender = group ? (senderId ? memberById(senderId) : null) : chat;
  if (!sender || !pinyinTypingEnabledFor(sender)) return null;
  if (typeof _groupSenderBlocked === 'function' && _groupSenderBlocked(chatId, group ? senderId : null)) return null;
  if (!(Math.random() * 100 < PINYIN_TYPING_REPLY_CHANCE)) return null;
  return postPartnerPinyinMessage(chatId, group ? senderId : null, {
    replyTo: replyTo || null,
    source: 'reply'
  });
}
window.pinyinTypingReplaceReply = pinyinTypingReplaceReply;

// ---------- 梦角主动发送：登记为每位梦角各自独立的活动 ----------
// 35~85 分钟后掷一次 45% 概率；只对单聊生效（partnerActivityTick 已跳过群聊）。
// 关闭全局且未单独开启、或单个梦角关闭时，enabled 直接返回 false，不参与掷骰。
registerPartnerActivity({
  key: 'pinyin-typing',
  nextAt: function () { return Date.now() + (35 + Math.random() * 50) * 60000; },
  chance: function () { return PINYIN_TYPING_ACTIVITY_CHANCE; },
  enabled: function (c) {
    return !!(c && !isGroupContact(c) && pinyinTypingEnabledFor(c) && settings.replyEnabled !== false);
  },
  run: function (c) {
    if (!c || isGroupContact(c) || !pinyinTypingEnabledFor(c) || settings.replyEnabled === false) return;
    var shown = false;
    if (activeContactId === c.id && typeof showTyping === 'function') {
      var typingBefore = (typeof _typingSavedStatus !== 'undefined') ? _typingSavedStatus : null;
      showTyping();
      shown = (typingBefore === null && typeof _typingSavedStatus !== 'undefined' && _typingSavedStatus !== null);
    }
    setTimeout(function () {
      if (shown && typeof hideTyping === 'function') hideTyping();
      if (!contactAlive(c.id)) return;
      if (!pinyinTypingEnabledFor(c) || settings.replyEnabled === false) return;
      postPartnerPinyinMessage(c.id, null, { source: 'activity' });
    }, shown ? Math.round(randomBetween(1100, 2200)) : 900);
  }
});

// 调试 / 自检接口（也便于确认单字字典覆盖与可发送词组是否都能查出汉字）
window.PinyinTyping = (function () {
  var index = _pinyinBuildCharIndex();
  return {
    bank: PINYIN_TYPING_BANK,
    phraseDict: PINYIN_PHRASE_DICT,
    charDict: index,
    charCount: _pinyinCharCount,
    syllableCount: Object.keys(index).length,
    replyChance: PINYIN_TYPING_REPLY_CHANCE,
    activityChance: PINYIN_TYPING_ACTIVITY_CHANCE,
    lookup: pinyinLookup,
    generate: pinyinGenerateTypedContent,
    renderRuby: pinyinRubyHtml,
    modeFor: pinyinTypingModeForContact,
    enabledFor: pinyinTypingEnabledFor,
    postMessage: postPartnerPinyinMessage
  };
})();
