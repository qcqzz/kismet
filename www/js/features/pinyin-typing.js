/* ============ 字卡传讯 · 拼音打字 ============ */
/* 梦角发来的文字消息可以带拼音注音：
   - 内置「拼音 → 汉字」字典（词组优先、单字兜底）+ 中性日常短句拼音语料；
   - 发送前先打出一段拼音，再按字典最长匹配查出汉字与逐字带调拼音；
   - 消息正文 text 始终是纯汉字（复制 / 搜索 / 会话预览 / 通知都用它），
     拼音注音只作为 pinyinRuby 随消息保存，并且只在聊天气泡里用 <ruby> 展示；
   - 开关：全局 settings.pinyinTypingEnabled + 单个梦角的 c.pinyinTyping
     （undefined=跟随全局 / true=开启 / false=关闭）；
   - 触发：回复时按概率替换普通字卡回复 + 定时主动活动（仅单聊）。 */

var PINYIN_TYPING_REPLY_CHANCE = 30;    // 普通文字回复被替换成拼音打字的概率（%）
var PINYIN_TYPING_ACTIVITY_CHANCE = 45; // 主动活动到点后真正触发的概率（%）
var PINYIN_TYPING_MAX_PHRASE = 4;       // 字典最长词组音节数

// ---------- 内置字典：词组（key=空格分隔的无调拼音） ----------
var PINYIN_PHRASE_DICT = {
  'ni hao': ['你好', ['nǐ', 'hǎo']],
  'jin tian': ['今天', ['jīn', 'tiān']],
  'guo de': ['过得', ['guò', 'de']],
  'zen me yang': ['怎么样', ['zěn', 'me', 'yàng']],
  'tian qi': ['天气', ['tiān', 'qì']],
  'bu cuo': ['不错', ['bù', 'cuò']],
  'chi fan': ['吃饭', ['chī', 'fàn']],
  'yi bei': ['一杯', ['yī', 'bēi']],
  're cha': ['热茶', ['rè', 'chá']],
  'wai mian': ['外面', ['wài', 'miàn']],
  'hao xiang': ['好像', ['hǎo', 'xiàng']],
  'xia yu': ['下雨', ['xià', 'yǔ']],
  'wan dian': ['晚点', ['wǎn', 'diǎn']],
  'zai liao': ['再聊', ['zài', 'liáo']],
  'yi ben': ['一本', ['yī', 'běn']],
  'you qu': ['有趣', ['yǒu', 'qù']],
  'shi jian': ['时间', ['shí', 'jiān']],
  'xin qing': ['心情', ['xīn', 'qíng']],
  'na bian': ['那边', ['nà', 'biān']],
  'ji de': ['记得', ['jì', 'de']],
  'zao dian': ['早点', ['zǎo', 'diǎn']],
  'xiu xi': ['休息', ['xiū', 'xi']],
  'zhou mo': ['周末', ['zhōu', 'mò']],
  'shen me': ['什么', ['shén', 'me']],
  'an pai': ['安排', ['ān', 'pái']],
  'ka fei': ['咖啡', ['kā', 'fēi']],
  'you dian': ['有点', ['yǒu', 'diǎn']],
  'lu bian': ['路边', ['lù', 'biān']],
  'xiao hua': ['小花', ['xiǎo', 'huā']],
  'gang gang': ['刚刚', ['gāng', 'gāng']],
  'kan dao': ['看到', ['kàn', 'dào']],
  'yi zhi': ['一只', ['yī', 'zhī']],
  'xiao mao': ['小猫', ['xiǎo', 'māo']],
  'xian zai': ['现在', ['xiàn', 'zài']],
  'ting shuo': ['听说', ['tīng', 'shuō']],
  'ming tian': ['明天', ['míng', 'tiān']],
  'jiang wen': ['降温', ['jiàng', 'wēn']],
  'zhun bei': ['准备', ['zhǔn', 'bèi']],
  'san bu': ['散步', ['sàn', 'bù']],
  'wan xia': ['晚霞', ['wǎn', 'xiá']],
  'hao kan': ['好看', ['hǎo', 'kàn']],
  'deng hui': ['等会', ['děng', 'huì']],
  'zai lai': ['再来', ['zài', 'lái']],
  'gang cai': ['刚才', ['gāng', 'cái']],
  'yi wan': ['一碗', ['yī', 'wǎn']],
  'zao qi': ['早起', ['zǎo', 'qǐ']],
  'shou ge': ['首歌', ['shǒu', 'gē']],
  'hao ting': ['好听', ['hǎo', 'tīng']],
  'you kong': ['有空', ['yǒu', 'kòng']],
  'hui ge xin': ['回个信', ['huí', 'gè', 'xìn']],
  'dao jia': ['到家', ['dào', 'jiā']],
  'xia wu': ['下午', ['xià', 'wǔ']],
  'shui guo': ['水果', ['shuǐ', 'guǒ']],
  'piao liang': ['漂亮', ['piào', 'liang']],
  'xue hui': ['学会', ['xué', 'huì']],
  'yi dao': ['一道', ['yī', 'dào']],
  'zao shang': ['早上', ['zǎo', 'shang']],
  'kong qi': ['空气', ['kōng', 'qì']],
  'xin xian': ['新鲜', ['xīn', 'xiān']],
  'zhou yi': ['周一', ['zhōu', 'yī']],
  'wan shang': ['晚上', ['wǎn', 'shang']],
  'yi zhen': ['一阵', ['yī', 'zhèn']],
  'tian hei': ['天黑', ['tiān', 'hēi']],
  'hui jia': ['回家', ['huí', 'jiā']]
};

// ---------- 内置字典：单字兜底 ----------
var PINYIN_CHAR_DICT = {
  'wo': ['我', 'wǒ'],
  'ni': ['你', 'nǐ'],
  'ya': ['呀', 'ya'],
  'zhen': ['真', 'zhēn'],
  'le': ['了', 'le'],
  'ma': ['吗', 'ma'],
  'gang': ['刚', 'gāng'],
  'he': ['喝', 'hē'],
  'yao': ['要', 'yào'],
  'zai': ['在', 'zài'],
  'kan': ['看', 'kàn'],
  'de': ['的', 'de'],
  'shu': ['书', 'shū'],
  'kuai': ['快', 'kuài'],
  'hai': ['还', 'hái'],
  'you': ['有', 'yǒu'],
  'zhe': ['这', 'zhè'],
  'bei': ['杯', 'bēi'],
  'ku': ['苦', 'kǔ'],
  'kai': ['开', 'kāi'],
  'kun': ['困', 'kùn'],
  'hui': ['会', 'huì'],
  'qu': ['去', 'qù'],
  'dao': ['道', 'dào'],
  'ti': ['题', 'tí'],
  'nan': ['难', 'nán'],
  'hen': ['很', 'hěn'],
  'xian': ['先', 'xiān'],
  'mang': ['忙', 'máng'],
  'ba': ['吧', 'ba'],
  'zhao': ['找', 'zhǎo'],
  'chi': ['吃', 'chī'],
  'mian': ['面', 'miàn'],
  'feng': ['风', 'fēng'],
  'da': ['大', 'dà'],
  'ting': ['挺', 'tǐng'],
  'hua': ['话', 'huà'],
  'ge': ['个', 'gè'],
  'xin': ['信', 'xìn'],
  'mai': ['买', 'mǎi'],
  'dian': ['点', 'diǎn'],
  'yun': ['云', 'yún'],
  'zuo': ['做', 'zuò'],
  'cai': ['菜', 'cài'],
  'shui': ['水', 'shuǐ'],
  'tang': ['烫', 'tàng'],
  'hao': ['好', 'hǎo'],
  'ne': ['呢', 'ne'],
  'xia': ['下', 'xià'],
  'yu': ['雨', 'yǔ']
};

// ---------- 中性日常短句拼音语料（梦角“打出的拼音”） ----------
// 只收日常、通用、不预设人设/关系/口吻的句子；真正发送的汉字由字典检索得出。
var PINYIN_SENTENCE_CORPUS = [
  'ni hao ya',
  'jin tian guo de zen me yang',
  'jin tian tian qi zhen bu cuo',
  'ni chi fan le ma',
  'wo gang he le yi bei re cha',
  'wai mian hao xiang yao xia yu le',
  'wan dian zai liao',
  'wo zai kan yi ben you qu de shu',
  'shi jian guo de zhen kuai',
  'jin tian xin qing hai bu cuo',
  'ni na bian tian qi zen me yang',
  'ji de zao dian xiu xi',
  'zhou mo you shen me an pai ma',
  'zhe bei ka fei you dian ku',
  'lu bian de xiao hua kai le',
  'gang gang kan dao yi zhi xiao mao',
  'xian zai you dian kun le',
  'ting shuo ming tian hui jiang wen',
  'wo zhun bei qu san bu le',
  'zhe dao ti you dian nan',
  'jin tian de wan xia hen hao kan',
  'ni xian mang ba',
  'wo deng hui zai lai zhao ni',
  'gang cai chi le yi wan mian',
  'wai mian de feng you dian da',
  'wo jin tian zao qi le',
  'zhe shou ge hai ting hao ting',
  'ni you kong de hua hui ge xin',
  'wo gang dao jia',
  'xia wu qu mai dian shui guo',
  'jin tian de yun hen piao liang',
  'wo gang xue hui zuo yi dao cai',
  'zao shang de kong qi zhen xin xian',
  'ming tian zhou yi le',
  'zhe bei shui hai you dian tang',
  'wo zhun bei qu kan shu',
  'jin tian you dian mang',
  'wan shang chi shen me hao ne',
  'gang gang xia le yi zhen yu',
  'tian hei le zao dian hui jia'
];

// ---------- 查字典 ----------
function _pinyinNormalizeInput(input) {
  var s = Array.isArray(input) ? input.join(' ') : String(input == null ? '' : input);
  s = s.toLowerCase()
    .replace(/u:/g, 'ü')
    .replace(/[^a-zü\s]/g, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

// 输入一段拼音（字符串或音节数组），按最长词组优先检索字典：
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
      if (PINYIN_PHRASE_DICT[key]) {
        entry = PINYIN_PHRASE_DICT[key];
        used = len;
        break;
      }
    }
    if (!entry) {
      var single = PINYIN_CHAR_DICT[tokens[i]];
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

var _pinyinLastSentence = '';
function pinyinPickSentence() {
  var list = PINYIN_SENTENCE_CORPUS || [];
  if (!list.length) return '';
  if (list.length === 1) return list[0];
  var picked = _pinyinLastSentence;
  var guard = 0;
  while (picked === _pinyinLastSentence && guard++ < 20) {
    picked = list[Math.floor(Math.random() * list.length)];
  }
  _pinyinLastSentence = picked;
  return picked;
}

// “打出一段拼音 → 检索字典匹配汉字”的完整内容生成；有未收录音节就换一句重试。
function pinyinGenerateTypedContent() {
  for (var tries = 0; tries < 8; tries++) {
    var raw = pinyinPickSentence();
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

// 调试 / 自检接口（也便于确认字典是否覆盖完整语料）
window.PinyinTyping = {
  corpus: PINYIN_SENTENCE_CORPUS,
  phraseDict: PINYIN_PHRASE_DICT,
  charDict: PINYIN_CHAR_DICT,
  replyChance: PINYIN_TYPING_REPLY_CHANCE,
  activityChance: PINYIN_TYPING_ACTIVITY_CHANCE,
  lookup: pinyinLookup,
  generate: pinyinGenerateTypedContent,
  renderRuby: pinyinRubyHtml,
  modeFor: pinyinTypingModeForContact,
  enabledFor: pinyinTypingEnabledFor,
  postMessage: postPartnerPinyinMessage
};
