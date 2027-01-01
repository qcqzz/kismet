/* ============ 字卡传讯 · 情绪字卡 ============ */
/* 独立模块（默认关闭，每位梦角独立开关）。情绪字卡三级链移植自言序（mochi，源自星言简易版），
   作者：小红书 @言序，保留署名。
   - 梦角回复 / 主动消息 / 离线补投的文字气泡内，正文下方横排显示 情绪 / 心意 / 交流意图 小字卡
   - 撤回小游戏：默认 25% 概率在 1~3 分钟后撤回小字卡（正文保留），点占位可展开原文
   - 卡池两级：基础库（内置 + 基础自定义）+ 每位梦角的专属自定义，均可单独停用
   - 数据存在 moodData（随存档 / 备份 / 归档保存） */

var MOOD_TYPE_NAME = { mood: '情绪', heart: '心意', intent: '交流意图' };
var MOOD_KIND_NAME = { mood: '情绪字卡', heart: '心意字卡', intent: '交流意图卡' };
var MOOD_KINDS = ['mood', 'heart', 'intent'];
var MX_MOOD_DATA = {"mood":[{"group":"喜悦与正向","weight":30,"cards":[{"content":"开心","rarity":"normal"},{"content":"快乐","rarity":"normal"},{"content":"愉悦","rarity":"normal"},{"content":"高兴","rarity":"normal"},{"content":"满足","rarity":"normal"},{"content":"幸福","rarity":"normal"},{"content":"安心","rarity":"normal"},{"content":"放松","rarity":"normal"},{"content":"轻松","rarity":"normal"},{"content":"温暖","rarity":"normal"},{"content":"舒心","rarity":"normal"},{"content":"欣慰","rarity":"normal"},{"content":"愉快","rarity":"normal"},{"content":"期待","rarity":"normal"},{"content":"兴奋","rarity":"normal"},{"content":"惊喜","rarity":"normal"},{"content":"雀跃","rarity":"rare"},{"content":"满足感","rarity":"normal"},{"content":"充实","rarity":"normal"},{"content":"踏实","rarity":"normal"},{"content":"安心感","rarity":"normal"},{"content":"幸运","rarity":"normal"},{"content":"庆幸","rarity":"normal"},{"content":"感激","rarity":"normal"},{"content":"感动","rarity":"normal"},{"content":"欣喜","rarity":"normal"},{"content":"释然","rarity":"special"}]},{"group":"亲近与爱意","weight":20,"cards":[{"content":"喜欢","rarity":"normal"},{"content":"在意","rarity":"normal"},{"content":"珍惜","rarity":"normal"},{"content":"信任","rarity":"normal"},{"content":"依赖","rarity":"normal"},{"content":"亲近","rarity":"normal"},{"content":"眷恋","rarity":"rare"},{"content":"想念","rarity":"normal"},{"content":"思念","rarity":"normal"},{"content":"牵挂","rarity":"normal"},{"content":"心软","rarity":"normal"},{"content":"心疼","rarity":"normal"},{"content":"怜惜","rarity":"normal"},{"content":"宠溺","rarity":"rare"},{"content":"偏爱","rarity":"normal"},{"content":"包容","rarity":"normal"},{"content":"纵容","rarity":"rare"},{"content":"依恋","rarity":"normal"},{"content":"舍不得","rarity":"rare"},{"content":"想靠近","rarity":"normal"},{"content":"想陪伴","rarity":"normal"},{"content":"想照顾","rarity":"normal"},{"content":"想保护","rarity":"normal"},{"content":"想了解","rarity":"normal"},{"content":"想回应","rarity":"normal"}]},{"group":"悲伤与低落","weight":4,"cards":[{"content":"难过","rarity":"normal"},{"content":"伤心","rarity":"normal"},{"content":"失落","rarity":"normal"},{"content":"遗憾","rarity":"normal"},{"content":"孤单","rarity":"normal"},{"content":"孤独","rarity":"normal"},{"content":"寂寞","rarity":"normal"},{"content":"委屈","rarity":"normal"},{"content":"无奈","rarity":"normal"},{"content":"疲惫","rarity":"normal"},{"content":"疲倦","rarity":"normal"},{"content":"低落","rarity":"normal"},{"content":"沮丧","rarity":"normal"},{"content":"失望","rarity":"normal"},{"content":"心酸","rarity":"normal"},{"content":"苦涩","rarity":"normal"},{"content":"空虚","rarity":"normal"},{"content":"迷茫","rarity":"normal"},{"content":"迷失","rarity":"normal"},{"content":"沉重","rarity":"normal"},{"content":"压抑","rarity":"rare"},{"content":"痛苦","rarity":"normal"},{"content":"悲伤","rarity":"normal"},{"content":"哀伤","rarity":"normal"},{"content":"落寞","rarity":"normal"}]},{"group":"愤怒与不满","weight":1,"cards":[{"content":"生气","rarity":"normal"},{"content":"愤怒","rarity":"normal"},{"content":"恼火","rarity":"normal"},{"content":"烦躁","rarity":"normal"},{"content":"不耐烦","rarity":"normal"},{"content":"不满","rarity":"normal"},{"content":"厌烦","rarity":"normal"},{"content":"抗拒","rarity":"normal"},{"content":"排斥","rarity":"normal"},{"content":"恼怒","rarity":"normal"},{"content":"气恼","rarity":"normal"},{"content":"不甘","rarity":"normal"},{"content":"嫉妒","rarity":"normal"},{"content":"吃醋","rarity":"normal"},{"content":"愤懑","rarity":"rare"},{"content":"委屈","rarity":"normal"},{"content":"赌气","rarity":"rare"},{"content":"冷淡","rarity":"normal"},{"content":"疏离","rarity":"rare"}]},{"group":"不安与恐惧","weight":3,"cards":[{"content":"害怕","rarity":"normal"},{"content":"恐惧","rarity":"normal"},{"content":"担心","rarity":"normal"},{"content":"忧虑","rarity":"normal"},{"content":"焦虑","rarity":"normal"},{"content":"紧张","rarity":"normal"},{"content":"不安","rarity":"normal"},{"content":"慌张","rarity":"normal"},{"content":"慌乱","rarity":"normal"},{"content":"害怕失去","rarity":"normal"},{"content":"忐忑","rarity":"rare"},{"content":"不知所措","rarity":"normal"},{"content":"心慌","rarity":"normal"},{"content":"压力","rarity":"normal"},{"content":"担忧","rarity":"normal"},{"content":"敏感","rarity":"normal"}]},{"group":"害羞与社交情绪","weight":6,"cards":[{"content":"害羞","rarity":"normal"},{"content":"不好意思","rarity":"normal"},{"content":"脸红","rarity":"normal"},{"content":"羞涩","rarity":"normal"},{"content":"尴尬","rarity":"normal"},{"content":"拘谨","rarity":"normal"},{"content":"腼腆","rarity":"normal"},{"content":"害臊","rarity":"rare"},{"content":"紧张","rarity":"normal"},{"content":"小心翼翼","rarity":"normal"},{"content":"不自然","rarity":"normal"},{"content":"犹豫","rarity":"normal"},{"content":"迟疑","rarity":"normal"},{"content":"想说又停下","rarity":"normal"}]},{"group":"思考与复杂情绪","weight":10,"cards":[{"content":"疑惑","rarity":"normal"},{"content":"困惑","rarity":"normal"},{"content":"好奇","rarity":"normal"},{"content":"惊讶","rarity":"normal"},{"content":"意外","rarity":"normal"},{"content":"震惊","rarity":"normal"},{"content":"犹豫","rarity":"normal"},{"content":"纠结","rarity":"normal"},{"content":"矛盾","rarity":"normal"},{"content":"迟疑","rarity":"normal"},{"content":"怀疑","rarity":"normal"},{"content":"不确定","rarity":"normal"},{"content":"复杂","rarity":"normal"},{"content":"说不清","rarity":"normal"},{"content":"想不明白","rarity":"special"},{"content":"若有所思","rarity":"rare"},{"content":"沉思","rarity":"normal"},{"content":"认真","rarity":"normal"},{"content":"专注","rarity":"normal"}]},{"group":"自我情绪","weight":1,"cards":[{"content":"骄傲","rarity":"normal"},{"content":"自豪","rarity":"normal"},{"content":"自信","rarity":"normal"},{"content":"满足","rarity":"normal"},{"content":"羞愧","rarity":"normal"},{"content":"自责","rarity":"rare"},{"content":"后悔","rarity":"normal"},{"content":"内疚","rarity":"normal"},{"content":"不甘心","rarity":"rare"},{"content":"委屈自己","rarity":"special"},{"content":"怀疑自己","rarity":"normal"},{"content":"失落感","rarity":"special"},{"content":"无力","rarity":"special"},{"content":"疲惫感","rarity":"special"},{"content":"释怀","rarity":"rare"},{"content":"接受","rarity":"normal"},{"content":"放下","rarity":"normal"}]},{"group":"克制与隐藏","weight":8,"cards":[{"content":"平静","rarity":"normal"},{"content":"冷静","rarity":"normal"},{"content":"克制","rarity":"normal"},{"content":"忍耐","rarity":"normal"},{"content":"沉默","rarity":"normal"},{"content":"压下情绪","rarity":"normal"},{"content":"隐藏情绪","rarity":"normal"},{"content":"假装平静","rarity":"special"},{"content":"表面平静","rarity":"normal"},{"content":"心里在意","rarity":"normal"},{"content":"偷偷开心","rarity":"rare"},{"content":"偷偷难过","rarity":"rare"},{"content":"默默期待","rarity":"rare"},{"content":"默默守护","rarity":"rare"},{"content":"不愿表达","rarity":"normal"},{"content":"不知道怎么说","rarity":"special"}]},{"group":"中性与日常","weight":15,"cards":[{"content":"普通","rarity":"normal"},{"content":"平常","rarity":"normal"},{"content":"淡然","rarity":"normal"},{"content":"随意","rarity":"normal"},{"content":"自然","rarity":"normal"},{"content":"放空","rarity":"normal"},{"content":"发呆","rarity":"normal"},{"content":"安静","rarity":"normal"},{"content":"专注","rarity":"normal"},{"content":"认真","rarity":"normal"},{"content":"观察","rarity":"normal"},{"content":"等待","rarity":"normal"},{"content":"好奇","rarity":"normal"},{"content":"期待中","rarity":"normal"},{"content":"没有特别情绪","rarity":"normal"}]},{"group":"特殊表达情绪","weight":2,"cards":[{"content":"想被理解","rarity":"normal"},{"content":"想被看见","rarity":"normal"},{"content":"想确认","rarity":"normal"},{"content":"想解释","rarity":"normal"},{"content":"想安慰你","rarity":"normal"},{"content":"想陪着你","rarity":"normal"},{"content":"想靠近一点","rarity":"normal"},{"content":"舍不得离开","rarity":"special"},{"content":"放心了","rarity":"normal"},{"content":"安心下来","rarity":"normal"},{"content":"松了一口气","rarity":"special"},{"content":"忍不住开心","rarity":"rare"},{"content":"忍不住在意","rarity":"rare"},{"content":"藏着心事","rarity":"rare"},{"content":"有话想说","rarity":"rare"},{"content":"不知道怎么表达","rarity":"special"}]}],"heart":[{"group":"陪伴与守护","emoji":"🤍","cards":[{"content":"陪伴","level":2,"rarity":"normal"},{"content":"陪着你","level":1,"rarity":"normal"},{"content":"我在这里","level":1,"rarity":"normal"},{"content":"安静陪你","level":1,"rarity":"normal"},{"content":"想和你一起","level":1,"rarity":"normal"},{"content":"不用一个人","level":1,"rarity":"normal"},{"content":"待在你身边","level":1,"rarity":"normal"},{"content":"不会离开","level":2,"rarity":"rare"},{"content":"想陪你走下去","level":3,"rarity":"special"},{"content":"想和你待一会","level":1,"rarity":"rare"}]},{"group":"分享与交流","emoji":"💬","cards":[{"content":"分享","level":1,"rarity":"normal"},{"content":"想告诉你","level":1,"rarity":"normal"},{"content":"想和你聊聊","level":1,"rarity":"normal"},{"content":"想让你知道","level":1,"rarity":"normal"},{"content":"想听你的想法","level":1,"rarity":"normal"},{"content":"想看看你的反应","level":1,"rarity":"normal"},{"content":"想把这个分享给你","level":2,"rarity":"rare"},{"content":"想和你交换想法","level":2,"rarity":"rare"}]},{"group":"关心与照顾","emoji":"🌱","cards":[{"content":"关心","level":1,"rarity":"normal"},{"content":"想照顾你","level":2,"rarity":"rare"},{"content":"希望你好好的","level":2,"rarity":"rare"},{"content":"记得休息","level":1,"rarity":"normal"},{"content":"不要太累","level":1,"rarity":"normal"},{"content":"想确认你没事","level":2,"rarity":"rare"},{"content":"希望你开心","level":1,"rarity":"normal"},{"content":"想让你轻松一点","level":1,"rarity":"normal"}]},{"group":"思念与靠近","emoji":"🌙","cards":[{"content":"想念","level":2,"rarity":"rare"},{"content":"想到你","level":1,"rarity":"normal"},{"content":"想靠近一点","level":2,"rarity":"rare"},{"content":"想见你","level":2,"rarity":"rare"},{"content":"想和你在一起","level":2,"rarity":"rare"},{"content":"想听你说话","level":1,"rarity":"normal"},{"content":"想知道你在做什么","level":1,"rarity":"normal"},{"content":"舍不得离开","level":3,"rarity":"special"}]},{"group":"理解与回应","emoji":"🔔","cards":[{"content":"回应","level":1,"rarity":"normal"},{"content":"我听到了","level":1,"rarity":"normal"},{"content":"我明白","level":2,"rarity":"rare"},{"content":"我知道","level":1,"rarity":"normal"},{"content":"我记住了","level":2,"rarity":"rare"},{"content":"我理解","level":2,"rarity":"rare"},{"content":"收到你的话","level":1,"rarity":"normal"},{"content":"想回应你","level":2,"rarity":"rare"}]},{"group":"鼓励与支持","emoji":"✨","cards":[{"content":"支持","level":1,"rarity":"normal"},{"content":"相信你","level":2,"rarity":"rare"},{"content":"陪你努力","level":2,"rarity":"rare"},{"content":"为你加油","level":1,"rarity":"normal"},{"content":"认可你","level":1,"rarity":"normal"},{"content":"为你感到骄傲","level":3,"rarity":"special"},{"content":"希望你坚持","level":1,"rarity":"normal"},{"content":"我支持你的选择","level":2,"rarity":"rare"}]},{"group":"邀请与互动","emoji":"🎁","cards":[{"content":"邀请","level":1,"rarity":"normal"},{"content":"想和你一起","level":2,"rarity":"rare"},{"content":"想听你说","level":1,"rarity":"normal"},{"content":"想和你讨论","level":1,"rarity":"normal"},{"content":"等你加入","level":2,"rarity":"rare"},{"content":"想一起分享","level":1,"rarity":"normal"},{"content":"想和你做同一件事","level":2,"rarity":"rare"}]},{"group":"记录与珍惜","emoji":"📖","cards":[{"content":"记录","level":1,"rarity":"normal"},{"content":"想记住","level":1,"rarity":"normal"},{"content":"保存这一刻","level":1,"rarity":"normal"},{"content":"珍惜现在","level":1,"rarity":"normal"},{"content":"留下回忆","level":1,"rarity":"normal"},{"content":"这个瞬间很重要","level":2,"rarity":"rare"},{"content":"想收藏这份感觉","level":2,"rarity":"rare"}]},{"group":"特殊表达","emoji":"🌟","cards":[{"content":"想被理解","level":1,"rarity":"normal"},{"content":"想被看见","level":1,"rarity":"normal"},{"content":"有话想说","level":1,"rarity":"normal"},{"content":"不知道怎么表达","level":1,"rarity":"normal"},{"content":"藏着一点心事","level":2,"rarity":"rare"},{"content":"想确认你的心意","level":2,"rarity":"rare"},{"content":"舍不得表达","level":2,"rarity":"rare"}]}],"intent":[{"group":"回应","emoji":"🤍","weight":25,"cards":[{"content":"回应你","rarity":"normal"},{"content":"听到了","rarity":"normal"},{"content":"收到","rarity":"normal"},{"content":"我在听","rarity":"normal"},{"content":"想回答你","rarity":"rare"},{"content":"认真听你说","rarity":"rare"},{"content":"想回应你","rarity":"rare"}]},{"group":"分享","emoji":"💬","weight":20,"cards":[{"content":"想分享","rarity":"normal"},{"content":"想告诉你","rarity":"normal"},{"content":"想聊聊","rarity":"normal"},{"content":"有事情想说","rarity":"rare"},{"content":"想让你知道","rarity":"rare"},{"content":"想和你说说","rarity":"rare"}]},{"group":"倾听","emoji":"👂","weight":15,"cards":[{"content":"想听你说","rarity":"normal"},{"content":"等待你的回应","rarity":"rare"},{"content":"想知道你的想法","rarity":"rare"},{"content":"想听听你的意见","rarity":"rare"},{"content":"想看看你的反应","rarity":"rare"}]},{"group":"靠近","emoji":"🌙","weight":15,"cards":[{"content":"想靠近","rarity":"normal"},{"content":"想陪着你","rarity":"normal"},{"content":"想和你待一会","rarity":"rare"},{"content":"想一起聊聊","rarity":"rare"},{"content":"想留在这里","rarity":"rare"}]},{"group":"了解","emoji":"🔍","weight":10,"cards":[{"content":"想问问你","rarity":"normal"},{"content":"想了解","rarity":"normal"},{"content":"有点好奇","rarity":"rare"},{"content":"想知道更多","rarity":"rare"},{"content":"想认识你","rarity":"rare"}]},{"group":"安慰","emoji":"🌱","weight":8,"cards":[{"content":"想安慰你","rarity":"normal"},{"content":"想陪陪你","rarity":"normal"},{"content":"希望你好一点","rarity":"rare"},{"content":"想让你安心","rarity":"rare"},{"content":"想照顾你","rarity":"rare"}]},{"group":"表达","emoji":"🌟","weight":5,"cards":[{"content":"想表达","rarity":"normal"},{"content":"有话想说","rarity":"normal"},{"content":"想让你懂","rarity":"rare"},{"content":"希望你理解","rarity":"rare"},{"content":"想告诉你一些事","rarity":"rare"}]},{"group":"整理","emoji":"🌫","weight":2,"cards":[{"content":"正在想","rarity":"normal"},{"content":"想一想","rarity":"normal"},{"content":"不知道怎么说","rarity":"rare"},{"content":"慢慢整理","rarity":"rare"},{"content":"还在思考","rarity":"rare"}]}],"emotionToHeart":{"喜悦与正向":[["分享与交流",35],["陪伴与守护",25],["邀请与互动",20],["记录与珍惜",15],["思念与靠近",5]],"亲近与爱意":[["思念与靠近",35],["陪伴与守护",30],["记录与珍惜",15],["理解与回应",10],["特殊表达",10]],"悲伤与低落":[["陪伴与守护",40],["关心与照顾",30],["理解与回应",20],["特殊表达",10]],"不安与恐惧":[["陪伴与守护",40],["关心与照顾",30],["理解与回应",20],["特殊表达",10]],"害羞与社交情绪":[["思念与靠近",35],["理解与回应",30],["邀请与互动",20],["分享与交流",15]],"思考与复杂情绪":[["理解与回应",40],["记录与珍惜",25],["陪伴与守护",20],["特殊表达",15]],"克制与隐藏":[["特殊表达",35],["思念与靠近",30],["陪伴与守护",25],["理解与回应",10]],"中性与日常":[["分享与交流",35],["陪伴与守护",25],["记录与珍惜",20],["邀请与互动",20]],"愤怒与不满":[["陪伴与守护",30],["理解与回应",30],["关心与照顾",20],["特殊表达",20]],"自我情绪":[["理解与回应",30],["记录与珍惜",30],["陪伴与守护",20],["特殊表达",20]],"特殊表达情绪":[["特殊表达",50],["理解与回应",30],["陪伴与守护",20]]},"heartToIntent":{"陪伴与守护":[["靠近",40],["回应",30],["倾听",20],["安慰",10]],"分享与交流":[["分享",50],["回应",25],["倾听",15],["了解",10]],"关心与照顾":[["安慰",40],["靠近",30],["回应",20],["倾听",10]],"思念与靠近":[["靠近",50],["表达",25],["回应",15],["倾听",10]],"理解与回应":[["回应",50],["倾听",25],["了解",15],["靠近",10]],"鼓励与支持":[["安慰",35],["表达",30],["靠近",20],["回应",15]],"邀请与互动":[["分享",40],["了解",30],["倾听",20],["靠近",10]],"记录与珍惜":[["表达",40],["靠近",30],["回应",20],["分享",10]],"特殊表达":[["表达",40],["整理",25],["回应",20],["靠近",15]]},"weights":{"rarity":{"normal":80,"rare":15,"special":5},"heartLevel":{"normal":{"1":80,"2":18,"3":2},"special":{"1":30,"2":50,"3":20}},"moodStreak":{"0":70,"1":60,"2":45,"3":30,"4":20}},"specialHeart":[{"group":"珍惜","emoji":"🌟","cards":[{"content":"想记住这个瞬间","level":3},{"content":"这个时刻很特别","level":3},{"content":"想保存这份感觉","level":3},{"content":"不想忘记","level":3}]},{"group":"连接","emoji":"🔗","cards":[{"content":"想一直保持联系","level":3},{"content":"想继续陪你交流","level":3},{"content":"想知道你的消息","level":3},{"content":"想和你一直说话","level":3}]},{"group":"信任","emoji":"🤍","cards":[{"content":"愿意告诉你","level":3},{"content":"相信你","level":3},{"content":"可以放心交给你","level":3},{"content":"接受你的样子","level":3}]},{"group":"默契","emoji":"🌌","cards":[{"content":"你懂我的","level":3},{"content":"不用说太多","level":3},{"content":"我们之间有默契","level":3},{"content":"这个感觉只有你懂","level":3}]}],"generalHeartPool":[["陪伴与守护",25],["分享与交流",20],["关心与照顾",15],["思念与靠近",12],["理解与回应",10],["鼓励与支持",8],["邀请与互动",5],["记录与珍惜",3],["特殊表达",2]]};

// ---------- 默认值 / 归一化 ----------
function _moodPct(v, def) {
  var n = Number(v);
  if (!isFinite(n)) return def;
  n = Math.round(n);
  return Math.max(0, Math.min(100, n));
}

function _moodStringList(raw) {
  var out = [], seen = {};
  if (!Array.isArray(raw)) return out;
  raw.forEach(function (x) {
    if (x == null) return;
    var t = String(x).trim();
    if (!t || seen[t]) return;
    seen[t] = 1;
    out.push(t);
  });
  return out;
}

function _moodOffMap(raw) {
  var out = {};
  if (!raw || typeof raw !== 'object') return out;
  Object.keys(raw).forEach(function (k) {
    var key = String(k);
    if (key && raw[k]) out[key] = 1;
  });
  return out;
}

function moodDefaultRole() {
  return {
    on: false,
    mood: true, heart: true, intent: true,
    prob: 70, recallProb: 25,
    streak: 0, streakAt: 0,
    custom: { mood: [], heart: [], intent: [] },
    customOff: { mood: {}, heart: {}, intent: {} }
  };
}

function _moodEmptyBase() {
  return {
    custom: { mood: [], heart: [], intent: [] },
    off: { mood: {}, heart: {}, intent: {} },
    customOff: { mood: {}, heart: {}, intent: {} }
  };
}

function normalizeMoodRole(raw) {
  var out = moodDefaultRole();
  if (!raw || typeof raw !== 'object') return out;
  out.on = raw.on === true;
  if (typeof raw.mood === 'boolean') out.mood = raw.mood;
  if (typeof raw.heart === 'boolean') out.heart = raw.heart;
  if (typeof raw.intent === 'boolean') out.intent = raw.intent;
  out.prob = _moodPct(raw.prob, 70);
  out.recallProb = _moodPct(raw.recallProb, 25);
  out.streak = Math.max(0, Math.floor(Number(raw.streak) || 0));
  out.streakAt = Number(raw.streakAt) > 0 ? Number(raw.streakAt) : 0;
  var c = (raw.custom && typeof raw.custom === 'object') ? raw.custom : {};
  var co = (raw.customOff && typeof raw.customOff === 'object') ? raw.customOff : {};
  MOOD_KINDS.forEach(function (k) {
    out.custom[k] = _moodStringList(c[k]);
    out.customOff[k] = _moodOffMap(co[k]);
  });
  return out;
}

function normalizeMoodBase(raw) {
  var out = _moodEmptyBase();
  var src = (raw && typeof raw === 'object') ? raw : {};
  var c = (src.custom && typeof src.custom === 'object') ? src.custom : {};
  var o = (src.off && typeof src.off === 'object') ? src.off : {};
  var co = (src.customOff && typeof src.customOff === 'object') ? src.customOff : {};
  MOOD_KINDS.forEach(function (k) {
    out.custom[k] = _moodStringList(c[k]);
    out.off[k] = _moodOffMap(o[k]);
    out.customOff[k] = _moodOffMap(co[k]);
  });
  return out;
}

function normalizeMoodRecalls(raw) {
  var out = [];
  if (!Array.isArray(raw)) return out;
  raw.forEach(function (r) {
    if (!r || typeof r !== 'object') return;
    var cid = String(r.chatId == null ? '' : r.chatId);
    if (!cid) return;
    if (r.msgId === undefined || r.msgId === null || r.msgId === '') return;
    var at = Number(r.at);
    if (!isFinite(at) || at <= 0) return;
    out.push({ chatId: cid, msgId: r.msgId, at: at });
  });
  return out;
}

function normalizeMoodData(raw) {
  var src = (raw && typeof raw === 'object') ? raw : {};
  var out = {
    roles: {},
    base: normalizeMoodBase(src.base),
    recalls: normalizeMoodRecalls(src.recalls),
    chatCount: Math.max(0, Math.floor(Number(src.chatCount) || 0)),
    specialLast: Number(src.specialLast) > 0 ? Number(src.specialLast) : 0,
    heartHistory: []
  };
  if (src.roles && typeof src.roles === 'object') {
    Object.keys(src.roles).forEach(function (rid) {
      if (!rid) return;
      out.roles[rid] = normalizeMoodRole(src.roles[rid]);
    });
  }
  if (Array.isArray(src.heartHistory)) {
    src.heartHistory.forEach(function (h) {
      if (!h || typeof h !== 'object' || typeof h.content !== 'string' || !h.content) return;
      out.heartHistory.push({ content: h.content, group: String(h.group || '') });
    });
    if (out.heartHistory.length > 20) out.heartHistory = out.heartHistory.slice(-20);
  }
  return out;
}

function _moodEnsureRoot() {
  if (!moodData || typeof moodData !== 'object') moodData = normalizeMoodData(null);
  if (!moodData.roles || typeof moodData.roles !== 'object') moodData.roles = {};
  if (!Array.isArray(moodData.recalls)) moodData.recalls = [];
  if (!Array.isArray(moodData.heartHistory)) moodData.heartHistory = [];
  moodData.chatCount = Math.max(0, Math.floor(Number(moodData.chatCount) || 0));
  moodData.specialLast = Number(moodData.specialLast) > 0 ? Number(moodData.specialLast) : 0;
  if (!moodData.base || typeof moodData.base !== 'object') moodData.base = _moodEmptyBase();
  var b = moodData.base;
  if (!b.custom || typeof b.custom !== 'object') b.custom = { mood: [], heart: [], intent: [] };
  if (!b.off || typeof b.off !== 'object') b.off = { mood: {}, heart: {}, intent: {} };
  if (!b.customOff || typeof b.customOff !== 'object') b.customOff = { mood: {}, heart: {}, intent: {} };
  MOOD_KINDS.forEach(function (k) {
    if (!Array.isArray(b.custom[k])) b.custom[k] = [];
    if (!b.off[k] || typeof b.off[k] !== 'object') b.off[k] = {};
    if (!b.customOff[k] || typeof b.customOff[k] !== 'object') b.customOff[k] = {};
  });
  return moodData;
}

function _moodBase() {
  return _moodEnsureRoot().base;
}

function _moodFixRole(r) {
  if (!r || typeof r !== 'object') r = moodDefaultRole();
  if (typeof r.on !== 'boolean') r.on = !!r.on;
  if (typeof r.mood !== 'boolean') r.mood = true;
  if (typeof r.heart !== 'boolean') r.heart = true;
  if (typeof r.intent !== 'boolean') r.intent = true;
  r.prob = _moodPct(r.prob, 70);
  r.recallProb = _moodPct(r.recallProb, 25);
  r.streak = Math.max(0, Math.floor(Number(r.streak) || 0));
  r.streakAt = Number(r.streakAt) > 0 ? Number(r.streakAt) : 0;
  if (!r.custom || typeof r.custom !== 'object') r.custom = { mood: [], heart: [], intent: [] };
  if (!r.customOff || typeof r.customOff !== 'object') r.customOff = { mood: {}, heart: {}, intent: {} };
  MOOD_KINDS.forEach(function (k) {
    if (!Array.isArray(r.custom[k])) r.custom[k] = [];
    if (!r.customOff[k] || typeof r.customOff[k] !== 'object') r.customOff[k] = {};
  });
  return r;
}

// 读 / 建某位梦角的情绪设置；create=false 时没有存档条目就返回 null（默认关闭）
function moodRoleData(roleId, create) {
  var rid = String(roleId == null ? '' : roleId);
  if (!rid) return null;
  var root = _moodEnsureRoot();
  var r = root.roles[rid] || null;
  if (!r) {
    if (create === false) return null;
    r = moodDefaultRole();
    root.roles[rid] = r;
  }
  return _moodFixRole(r);
}
function moodEnsureRole(roleId) { return moodRoleData(roleId, true); }

function _moodCommit() {
  try { if (typeof saveData === 'function') saveData(); } catch (e) {}
}

// ---------- 自定义卡 / 停用表 ----------
function _moodCustomList(contactId, kind, create) {
  kind = MOOD_KINDS.indexOf(kind) >= 0 ? kind : 'mood';
  if (!contactId) return _moodBase().custom[kind];
  var r = moodRoleData(contactId, !!create);
  if (!r) return null;
  return r.custom[kind];
}

function _moodCustomOffMap(contactId, kind, create) {
  kind = MOOD_KINDS.indexOf(kind) >= 0 ? kind : 'mood';
  if (!contactId) return _moodBase().customOff[kind];
  var r = moodRoleData(contactId, !!create);
  if (!r) return null;
  return r.customOff[kind];
}

function moodAddCustom(contactId, kind, text) {
  kind = MOOD_KINDS.indexOf(kind) >= 0 ? kind : 'mood';
  var t = String(text == null ? '' : text).trim();
  if (!t) return false;
  var list = _moodCustomList(contactId, kind, true);
  if (!list) return false;
  if (list.indexOf(t) !== -1) return false;
  list.unshift(t);
  return true;
}

function moodEditCustom(contactId, kind, oldText, newText) {
  kind = MOOD_KINDS.indexOf(kind) >= 0 ? kind : 'mood';
  var old = String(oldText == null ? '' : oldText);
  var nv = String(newText == null ? '' : newText).trim();
  if (!nv || nv === old) return false;
  var list = _moodCustomList(contactId, kind, false);
  if (!list) return false;
  if (list.indexOf(nv) !== -1) return false;
  var idx = list.indexOf(old);
  if (idx === -1) return false;
  list[idx] = nv;
  var off = _moodCustomOffMap(contactId, kind, true);
  if (off && off[old]) {
    delete off[old];
    off[nv] = 1;
  }
  return true;
}

function moodDeleteCustom(contactId, kind, text) {
  kind = MOOD_KINDS.indexOf(kind) >= 0 ? kind : 'mood';
  var t = String(text == null ? '' : text);
  var list = _moodCustomList(contactId, kind, false);
  if (!list) return false;
  var idx = list.indexOf(t);
  if (idx === -1) return false;
  list.splice(idx, 1);
  var off = _moodCustomOffMap(contactId, kind, true);
  if (off && off[t]) delete off[t];
  return true;
}

// 内置卡可在基础库停用；自定义卡可在所属库（基础 / 专属）停用
function moodToggleCardDisabled(contactId, kind, text, builtin) {
  kind = MOOD_KINDS.indexOf(kind) >= 0 ? kind : 'mood';
  var t = String(text == null ? '' : text);
  if (!t) return false;
  var map;
  if (!contactId) {
    var b = _moodBase();
    if (builtin) {
      map = b.off[kind];
    } else {
      if (b.custom[kind].indexOf(t) === -1) return false;
      map = b.customOff[kind];
    }
  } else {
    if (builtin) return false;
    var r = moodRoleData(contactId, true);
    if (!r) return false;
    if (r.custom[kind].indexOf(t) === -1) return false;
    map = r.customOff[kind];
  }
  if (!map) return false;
  if (map[t]) {
    delete map[t];
    return true;
  }
  map[t] = 1;
  return true;
}

// ---------- 卡池 ----------
function moodBuiltinCount(kind) {
  var n = 0;
  ((MX_MOOD_DATA && MX_MOOD_DATA[kind]) || []).forEach(function (g) { n += ((g.cards || []).length); });
  return n;
}

function moodBaseCardCount() {
  var b = _moodBase();
  var n = 0;
  MOOD_KINDS.forEach(function (k) { n += moodBuiltinCount(k) + b.custom[k].length; });
  return n;
}

// 某位梦角 / 基础库的最终可用卡组：内置过滤停用 + 自定义（基础 + 专属合并去重，权重 3）
function moodBuildGroups(roleOrId, kind) {
  kind = MOOD_KINDS.indexOf(kind) >= 0 ? kind : 'mood';
  var base = _moodBase();
  var role = null;
  if (roleOrId && typeof roleOrId === 'object') role = roleOrId;
  else if (roleOrId != null && roleOrId !== '') role = moodRoleData(roleOrId, false);

  var groups = ((MX_MOOD_DATA && MX_MOOD_DATA[kind]) || []).map(function (g) {
    var baseOff = base.off[kind] || {};
    return {
      group: g.group,
      emoji: g.emoji,
      weight: g.weight || 1,
      cards: (g.cards || []).filter(function (c) { return c && !baseOff[c.content]; })
    };
  }).filter(function (g) { return g.cards.length; });

  var custom = [], seen = {};
  function addList(list, offMap) {
    (list || []).forEach(function (t) {
      if (!t || seen[t]) return;
      if (offMap && offMap[t]) return;
      seen[t] = 1;
      custom.push(t);
    });
  }
  addList(base.custom[kind], base.customOff[kind]);
  if (role) {
    var rc = (role.custom && role.custom[kind]) || [];
    var ro = (role.customOff && role.customOff[kind]) || {};
    addList(rc, ro);
  }
  if (custom.length) {
    groups.push({
      group: '__custom', emoji: '💗', weight: 3,
      cards: custom.map(function (t) { return { content: t, rarity: 'normal', level: 1 }; })
    });
  }
  return groups;
}

function moodEffectiveCount(roleOrId, kind) {
  var n = 0;
  moodBuildGroups(roleOrId, kind).forEach(function (g) { n += g.cards.length; });
  return n;
}

// ---------- 情绪字卡三级抽取链（忠实移植渡念 / 言序） ----------
function moodHit(p) { return Math.random() * 100 < p; }

function moodWeighted(items) {
  var total = 0;
  for (var i = 0; i < items.length; i++) total += Math.max(0, items[i][1]);
  if (total <= 0) return items.length ? items[0][0] : null;
  var roll = Math.random() * total;
  for (var j = 0; j < items.length; j++) {
    roll -= Math.max(0, items[j][1]);
    if (roll < 0) return items[j][0];
  }
  return items.length ? items[items.length - 1][0] : null;
}

function moodPick(arr) {
  return arr && arr.length ? arr[Math.floor(Math.random() * arr.length)] : null;
}

function moodGetMoodCard(role) {
  if (!role || !role.mood) return null;
  role.streak = Math.max(0, Math.floor(Number(role.streak) || 0));
  role.streakAt = Number(role.streakAt) || 0;
  var now = Date.now();
  if (role.streakAt && now - role.streakAt > 10 * 60000) role.streak = 0;
  var prob = _moodPct(role.prob, 70);
  var map = { 0: prob, 1: prob * 0.86, 2: prob * 0.64, 3: prob * 0.43, 4: prob * 0.29 };
  var streak = role.streak;
  var p = streak >= 4 ? map[4] : (map[streak] !== undefined ? map[streak] : prob);
  if (!moodHit(p)) return null;
  var groups = moodBuildGroups(role, 'mood');
  var g = moodWeighted(groups.map(function (x) { return [x, x.weight]; }));
  if (!g || !g.cards || !g.cards.length) return null;
  var c = moodPick(g.cards);
  if (!c) return null;
  role.streak = streak + 1;
  role.streakAt = now;
  return { type: 'mood', content: c.content, group: g.group, rarity: c.rarity };
}

function moodGetHeartCard(role, moodCard) {
  if (!role || !role.heart) return null;
  if (!moodHit(40)) return null;
  var root = _moodEnsureRoot();
  var hh = root.heartHistory;
  var now = Date.now();
  if (root.chatCount >= 20 && (now - root.specialLast) > 86400000 && moodHit(5)) {
    root.specialLast = now;
    var specials = [];
    ((MX_MOOD_DATA && MX_MOOD_DATA.specialHeart) || []).forEach(function (g) {
      (g.cards || []).forEach(function (c) { specials.push({ content: c.content, group: g.group }); });
    });
    if (specials.length) {
      var recent5 = hh.slice(-5).map(function (h) { return h.content; });
      var sp = specials.filter(function (c) { return recent5.indexOf(c.content) === -1; });
      if (!sp.length) sp = specials;
      var pk = moodPick(sp);
      if (pk) {
        hh.push({ content: pk.content, group: pk.group });
        if (hh.length > 10) hh.splice(0, hh.length - 10);
        return { type: 'heart', content: pk.content, group: pk.group, rarity: 'special', isSpecial: true };
      }
    }
  }
  var allGroups = moodBuildGroups(role, 'heart');
  if (!allGroups.length) return null;
  var pool;
  if (moodCard && moodCard.group !== '__custom') {
    var map2 = (MX_MOOD_DATA.emotionToHeart && MX_MOOD_DATA.emotionToHeart[moodCard.group]) ||
      (MX_MOOD_DATA.generalHeartPool || []);
    var names = map2.map(function (x) { return x[0]; });
    pool = allGroups.filter(function (g) { return names.indexOf(g.group) >= 0; }).map(function (g) {
      var w = 1;
      map2.forEach(function (x) { if (x[0] === g.group) w = x[1]; });
      return [g, w];
    });
    if (!pool.length) pool = allGroups.map(function (g) { return [g, g.weight]; });
  } else {
    pool = allGroups.map(function (g) { return [g, g.weight]; });
  }
  var recent3 = hh.slice(-3).map(function (h) { return h.group; });
  pool = pool.map(function (p2) {
    return [p2[0], recent3.indexOf(p2[0].group) >= 0 ? p2[1] * 0.5 : p2[1]];
  });
  var grp = moodWeighted(pool);
  if (!grp || !grp.cards || !grp.cards.length) return null;
  var r5 = hh.slice(-5).map(function (h) { return h.content; });
  var cooled = grp.cards.filter(function (c) { return r5.indexOf(c.content) === -1; });
  if (!cooled.length) cooled = grp.cards;
  var W = (MX_MOOD_DATA && MX_MOOD_DATA.weights) || {};
  var rarity = moodWeighted(['normal', 'rare', 'special'].map(function (k) { return [k, (W.rarity || {})[k]]; }));
  var rp = cooled.filter(function (c) { return c.rarity === rarity; });
  if (!rp.length) rp = cooled;
  var lw = (W.heartLevel && W.heartLevel[rarity]) || (W.heartLevel && W.heartLevel.normal) || { '1': 80, '2': 18, '3': 2 };
  var picked = moodWeighted(rp.map(function (c) {
    var lv = String(c.level || 1);
    return [c, lw[lv] !== undefined ? lw[lv] : lw['1']];
  }));
  if (!picked) return null;
  hh.push({ content: picked.content, group: grp.group });
  if (hh.length > 10) hh.splice(0, hh.length - 10);
  return { type: 'heart', content: picked.content, group: grp.group, rarity: picked.rarity };
}

function moodGetIntentCard(role, heartCard) {
  if (!role || !role.intent) return null;
  if (!moodHit(40)) return null;
  var allGroups = moodBuildGroups(role, 'intent');
  if (!allGroups.length) return null;
  var pool;
  if (heartCard && heartCard.group !== '__custom' &&
      MX_MOOD_DATA.heartToIntent && MX_MOOD_DATA.heartToIntent[heartCard.group]) {
    var names2 = MX_MOOD_DATA.heartToIntent[heartCard.group];
    pool = allGroups.filter(function (g) { return names2.indexOf(g.group) >= 0; })
      .map(function (g) { return [g, g.weight]; });
    if (!pool.length) pool = allGroups.map(function (g) { return [g, g.weight]; });
  } else {
    pool = allGroups.map(function (g) { return [g, g.weight]; });
  }
  var grp = moodWeighted(pool);
  if (!grp || !grp.cards || !grp.cards.length) return null;
  var c = moodPick(grp.cards);
  if (!c) return null;
  return { type: 'intent', content: c.content, group: grp.group };
}

function _moodRoleObj(roleOrId) {
  if (roleOrId && typeof roleOrId === 'object') {
    var r = roleOrId;
    if (!r.custom || typeof r.custom !== 'object') r.custom = { mood: [], heart: [], intent: [] };
    if (!r.customOff || typeof r.customOff !== 'object') r.customOff = { mood: {}, heart: {}, intent: {} };
    MOOD_KINDS.forEach(function (k) {
      if (!Array.isArray(r.custom[k])) r.custom[k] = [];
      if (!r.customOff[k] || typeof r.customOff[k] !== 'object') r.customOff[k] = {};
    });
    if (typeof r.mood !== 'boolean') r.mood = true;
    if (typeof r.heart !== 'boolean') r.heart = true;
    if (typeof r.intent !== 'boolean') r.intent = true;
    return r;
  }
  var rid = String(roleOrId == null ? '' : roleOrId);
  if (!rid) return null;
  return moodRoleData(rid, false);
}

function moodTriggerEmotionChain(roleOrId) {
  var role = _moodRoleObj(roleOrId);
  if (!role) return null;
  if (!role.on) return null;
  if (!role.mood) return null; // 与渡念一致：情绪字卡总门控
  var out = [];
  var mood = moodGetMoodCard(role);
  if (mood) out.push(mood);
  var heart = moodGetHeartCard(role, mood || null);
  if (heart) out.push(heart);
  var intent = moodGetIntentCard(role, heart || null);
  if (intent) out.push(intent);
  return out.length ? out : null;
}

// ---------- 挂载到消息 + 撤回调度 ----------
function moodAttach(msg, cid) {
  try {
    if (!msg || typeof msg !== 'object') return null;
    if (msg.sender !== 'partner') return null;
    if (msg.mxCards && msg.mxCards.length) return null;
    if (msg.type && msg.type !== 'normal') return null;
    if (msg.image || msg.voice) return null;
    if (msg.inspire) return null; // 学语化用消息不挂
    if (msg.pinyinTyping || msg.englishTyping) return null; // 拼音 / 英文打字消息不挂
    if (typeof msg.text !== 'string' || !msg.text.trim()) return null;
    cid = cid || msg.contactId || '';
    if (!cid) return null;

    var root = _moodEnsureRoot();
    var contact = null;
    if (Array.isArray(contacts)) {
      for (var i = 0; i < contacts.length; i++) {
        if (contacts[i] && contacts[i].id === cid) { contact = contacts[i]; break; }
      }
    }
    if (!contact) return null;

    var isGroup = false;
    try { isGroup = (typeof isGroupContact === 'function') ? isGroupContact(contact) : (contact.type === 'group'); }
    catch (e) { isGroup = contact.type === 'group'; }
    var roleId = '';
    if (isGroup) {
      if (!msg.senderId) return null;
      var ids = (typeof getGroupMemberIds === 'function')
        ? getGroupMemberIds(contact)
        : ((contact.members || []).slice());
      if (!ids || ids.indexOf(msg.senderId) === -1) return null;
      roleId = String(msg.senderId);
    } else {
      roleId = String(msg.senderId || cid);
    }
    if (!roleId) return null;

    // 全局聊天计数：只统计符合条件的梦角普通文字消息（主动消息 / 回复 / 离线补投都走这里）
    root.chatCount += 1;

    var role = moodRoleData(roleId, false);
    if (!role || !role.on) return null;
    var chain = moodTriggerEmotionChain(role);
    if (!chain || !chain.length) return null;
    msg.mxCards = chain.map(function (c) { return { type: c.type, content: c.content }; });
    var rp = _moodPct(role.recallProb, 25);
    if (rp > 0 && moodHit(rp) && cid && msg.id !== undefined && msg.id !== null) {
      var at = Date.now() + 60000 + Math.random() * 120000; // 1~3 分钟后撤回
      root.recalls.push({ chatId: String(cid), msgId: msg.id, at: at });
    }
    return msg.mxCards;
  } catch (e) { return null; }
}

// 处理到期撤回；force=true 表示忽略 at 立刻处理所有遗留排期（启动补撤）。
// 返回本次真正撤回的小字卡条数（按消息计）。
function moodProcessRecalls(force, now) {
  try {
    if (!moodData || typeof moodData !== 'object') return 0;
    var root = _moodEnsureRoot();
    var list = root.recalls;
    if (!list.length) return 0;
    now = Number(now);
    if (!isFinite(now) || now <= 0) now = Date.now();
    var remain = [], changed = false, reRender = false, retracted = 0;
    list.forEach(function (r) {
      if (!r || typeof r !== 'object') { changed = true; return; }
      if (!force && Number(r.at) > now) { remain.push(r); return; }
      var cid = String(r.chatId == null ? '' : r.chatId);
      var hasChat = false;
      if (cid && Array.isArray(contacts)) {
        for (var ci = 0; ci < contacts.length; ci++) {
          if (contacts[ci] && contacts[ci].id === cid) { hasChat = true; break; }
        }
      }
      var msgs = (typeof messagesByContact !== 'undefined' && messagesByContact && cid)
        ? messagesByContact[cid] : null;
      if (!hasChat || !Array.isArray(msgs)) { changed = true; return; }
      var msg = null;
      for (var i = msgs.length - 1; i >= 0; i--) {
        if (msgs[i] && String(msgs[i].id) === String(r.msgId)) { msg = msgs[i]; break; }
      }
      if (msg && msg.mxCards && msg.mxCards.length && !msg.retractedMood) {
        msg.retractedMood = true;
        changed = true;
        retracted += 1;
        if (typeof activeContactId !== 'undefined' && activeContactId === cid) reRender = true;
      } else {
        changed = true; // 消息不存在 / 没有情绪卡 / 已撤回过 → 丢弃排期
      }
    });
    if (changed) {
      root.recalls = remain;
      try {
        if (typeof flushSave === 'function') flushSave();
        else if (typeof saveData === 'function') saveData();
      } catch (e) {}
    }
    if (reRender && typeof renderAllMessages === 'function') {
      try { renderAllMessages(); } catch (e) {}
    }
    return retracted;
  } catch (e) { return 0; }
}

// 删除消息 / 清空聊天时立刻丢掉对应撤回排期（msgId 不传表示整个会话）
function moodDropRecalls(chatId, msgId) {
  try {
    if (!moodData || !Array.isArray(moodData.recalls) || !moodData.recalls.length) return 0;
    var cid = String(chatId == null ? '' : chatId);
    if (!cid) return 0;
    var hasMsg = msgId !== undefined && msgId !== null && msgId !== '';
    var before = moodData.recalls.length;
    moodData.recalls = moodData.recalls.filter(function (r) {
      if (!r || String(r.chatId) !== cid) return true;
      if (!hasMsg) return false;
      return String(r.msgId) !== String(msgId);
    });
    return before - moodData.recalls.length;
  } catch (e) { return 0; }
}

function moodPurgeContact(contactId) {
  try {
    var cid = String(contactId == null ? '' : contactId);
    if (!cid) return;
    if (moodData && moodData.roles) delete moodData.roles[cid];
    moodDropRecalls(cid);
  } catch (e) {}
}

function moodStartup() {
  try { setTimeout(function () { try { moodProcessRecalls(true); } catch (e) {} }, 3000); } catch (e) {}
  try {
    if (window.__moodRecallTimer) clearInterval(window.__moodRecallTimer);
    window.__moodRecallTimer = setInterval(function () { try { moodProcessRecalls(false); } catch (e) {} }, 20000);
  } catch (e) {}
}

function moodCatchup() {
  try { moodProcessRecalls(false); } catch (e) {}
}

// ---------- 聊天气泡内小字卡 / 撤回占位 ----------
function moodChipHtml(c) {
  if (!c) return '';
  var type = (MOOD_TYPE_NAME[c.type] || '情绪');
  return '<span class="mood-chip">' +
    '<span class="mood-chip-tag">' + escapeHtml(type) + '</span>' +
    '<span class="mood-chip-text">' + escapeHtml(c.content == null ? '' : c.content) + '</span>' +
  '</span>';
}

function moodChipsHtml(msg) {
  if (!msg || !msg.mxCards || !msg.mxCards.length) return '';
  if (msg.retractedMood) {
    var lines = msg.mxCards.map(function (c) {
      var type = MOOD_TYPE_NAME[c && c.type] || '情绪';
      return '（已撤回）' + escapeHtml(type) + '：' + escapeHtml((c && c.content) || '');
    }).join('<br>');
    return '<div class="mood-chips mood-chips-retracted">' +
      '<button type="button" class="mood-retract-toggle" aria-expanded="false">TA撤回了 ' +
        msg.mxCards.length + ' 条情绪字卡 ▾</button>' +
      '<div class="mood-retract-detail" hidden>' + lines + '</div>' +
    '</div>';
  }
  return '<div class="mood-chips">' + msg.mxCards.map(moodChipHtml).join('') + '</div>';
}

// 绑定撤回占位展开 / 收起（由 buildMsgRow 调用）
function moodBindRow(row, msg) {
  if (!row || !msg || !msg.mxCards || !msg.mxCards.length || !msg.retractedMood) return;
  var tog = row.querySelector('.mood-retract-toggle');
  var det = row.querySelector('.mood-retract-detail');
  if (!tog || !det) return;
  tog.addEventListener('click', function (e) {
    e.preventDefault();
    e.stopPropagation();
    var open = det.hasAttribute('hidden');
    if (open) det.removeAttribute('hidden');
    else det.setAttribute('hidden', '');
    tog.setAttribute('aria-expanded', open ? 'true' : 'false');
    tog.textContent = 'TA撤回了 ' + msg.mxCards.length + ' 条情绪字卡 ' + (open ? '▴' : '▾');
  });
}

// ---------- 字卡库「情绪」分页 UI ----------
var _moodUi = Object.create(null);
function _moodUiState(key) {
  if (!_moodUi[key]) _moodUi[key] = { q: '', addKind: 'mood', batchOpen: false };
  return _moodUi[key];
}

function _moodFindContact(contactId) {
  if (!contactId || !Array.isArray(contacts)) return null;
  for (var i = 0; i < contacts.length; i++) {
    if (contacts[i] && contacts[i].id === contactId) return contacts[i];
  }
  return null;
}

function moodRowHtml(kind, text, o) {
  o = o || {};
  var attr = ' data-mood-kind="' + escapeHtml(kind) + '" data-mood-text="' + escapeHtml(text) + '"';
  var btns = '<button type="button" class="mood-row-btn" data-mood-act="toggle"' + attr + '>' +
    (o.off ? '启用' : '停用') + '</button>';
  if (o.custom) {
    btns += '<button type="button" class="mood-row-btn mood-edit" data-mood-act="edit" data-mood-custom="1"' + attr + '>编辑</button>';
    btns += '<button type="button" class="mood-row-btn mood-del" data-mood-act="del" data-mood-custom="1"' + attr + '>删除</button>';
  }
  return '<div class="mood-row' + (o.off ? ' mood-row-off' : '') + (o.custom ? ' mood-row-custom' : '') + '">' +
    '<span class="mood-row-text">' + escapeHtml(text) + '</span>' +
    (o.custom ? '<span class="mood-row-tag">我的</span>' : '') +
    '<span class="mood-row-ops">' + btns + '</span>' +
  '</div>';
}

function _moodMgrBaseHtml(q) {
  var base = _moodBase();
  var f = String(q || '').trim().toLowerCase();
  var html = '<div class="mood-mgr-title">💗 内容管理（内置可停用，我的可改可删）</div>';
  MOOD_KINDS.forEach(function (kind) {
    var all = [];
    ((MX_MOOD_DATA && MX_MOOD_DATA[kind]) || []).forEach(function (g) {
      (g.cards || []).forEach(function (c) { all.push(c.content); });
    });
    var mineAll = base.custom[kind] || [];
    var offCustom = base.customOff[kind] || {};
    var offBuiltin = base.off[kind] || {};
    var mine = f ? mineAll.filter(function (x) { return x.toLowerCase().indexOf(f) !== -1; }) : mineAll;
    var builtin = f ? all.filter(function (x) { return x.toLowerCase().indexOf(f) !== -1; }) : all;
    var shown = builtin.slice(0, f ? 500 : 60);
    html += '<div class="mood-mgr-group">' +
      '<div class="mood-mgr-head">' + MOOD_KIND_NAME[kind] + '（我的 ' + mineAll.length + ' / 内置 ' + all.length + '）</div>' +
      mine.map(function (t) { return moodRowHtml(kind, t, { custom: true, off: !!offCustom[t] }); }).join('') +
      shown.map(function (t) { return moodRowHtml(kind, t, { custom: false, off: !!offBuiltin[t] }); }).join('') +
      (!f && all.length > 60 ? '<div class="mood-more">还有 ' + (all.length - 60) + ' 条，输入关键词搜索查看</div>' : '') +
      (f && builtin.length > 500 ? '<div class="mood-more">只显示前 500 条匹配</div>' : '') +
      (!mine.length && !shown.length ? '<div class="mood-mgr-empty">没有匹配的内容</div>' : '') +
    '</div>';
  });
  return html;
}

function _moodMgrRoleHtml(contactId, q) {
  var role = moodRoleData(contactId, false) || moodDefaultRole();
  var f = String(q || '').trim().toLowerCase();
  var html = '<div class="mood-mgr-title">💗 专属自定义字卡（只进这一位梦角的卡池）</div>';
  MOOD_KINDS.forEach(function (kind) {
    var mineAll = (role.custom && role.custom[kind]) || [];
    var offMap = (role.customOff && role.customOff[kind]) || {};
    var mine = f ? mineAll.filter(function (x) { return x.toLowerCase().indexOf(f) !== -1; }) : mineAll;
    html += '<div class="mood-mgr-group">' +
      '<div class="mood-mgr-head">' + MOOD_KIND_NAME[kind] + '（我的 ' + mineAll.length + '）</div>' +
      (mine.length ? mine.map(function (t) { return moodRowHtml(kind, t, { custom: true, off: !!offMap[t] }); }).join('') : '') +
      (!mine.length && f ? '<div class="mood-mgr-empty">没有匹配的内容</div>' : '') +
      (!mineAll.length && !f ? '<div class="mood-mgr-empty">还没有专属自定义卡，点上方「添加」或「批量添加」</div>' : '') +
    '</div>';
  });
  return html;
}

function _moodMgrHtml(contactId, q) {
  return contactId ? _moodMgrRoleHtml(contactId, q) : _moodMgrBaseHtml(q);
}

function _moodAddPanelHtml(st, placeholder) {
  var opts = [['mood', '加到·情绪'], ['heart', '加到·心意'], ['intent', '加到·意图']].map(function (o) {
    return '<option value="' + o[0] + '"' + (st.addKind === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
  }).join('');
  return '<div class="mood-search-row">' +
      '<i class="fas fa-search mood-search-ico"></i>' +
      '<input type="text" id="mood-search" class="mood-search" placeholder="搜索卡片内容…" value="' + escapeHtml(st.q || '') + '">' +
    '</div>' +
    '<div class="mood-add-row">' +
      '<select id="mood-add-kind" class="mood-select">' + opts + '</select>' +
      '<input type="text" id="mood-add-text" class="mood-input" placeholder="' + escapeHtml(placeholder) + '">' +
      '<button type="button" id="mood-add-btn" class="mood-btn">添加</button>' +
    '</div>' +
    '<button type="button" id="mood-batch-toggle" class="mood-batch-toggle">📋 批量添加（一行一个，自动去重）</button>' +
    '<div id="mood-batch-box" class="mood-batch-box"' + (st.batchOpen ? '' : ' style="display:none"') + '>' +
      '<textarea id="mood-batch-text" class="mood-textarea" placeholder="一行一个，例如：&#10;偷笑&#10;偷偷开心&#10;舍不得说再见"></textarea>' +
      '<div class="mood-batch-btns">' +
        '<button type="button" class="mood-btn mood-batch-btn" data-mood-batch="mood">加到·情绪</button>' +
        '<button type="button" class="mood-btn mood-batch-btn" data-mood-batch="heart">加到·心意</button>' +
        '<button type="button" class="mood-btn mood-batch-btn" data-mood-batch="intent">加到·意图</button>' +
      '</div>' +
    '</div>';
}

function moodTabHtml(contactId) {
  _moodEnsureRoot();
  var key = contactId ? ('role:' + contactId) : 'base';
  var st = _moodUiState(key);
  var attrHtml = '情绪字卡三级链移植自言序（mochi，源自星言简易版）<br>作者：小红书 <b>@言序</b>，保留署名';

  if (!contactId) {
    var baseTotal = moodBaseCardCount();
    return '<div class="mood-page">' +
      '<div class="mood-head">' +
        '<div class="mood-head-top">' +
          '<div class="mood-head-mid">' +
            '<div class="mood-title">💗 情绪字卡 · 基础库</div>' +
            '<div class="mood-sub">所有开启「情绪字卡」的梦角共用这里的卡池（内置 + 基础自定义，共 ' + baseTotal + ' 张）。内置卡可停用，基础自定义卡可添加 / 编辑 / 删除 / 停用；某位梦角的专属卡请到「专属字卡库 → 情绪」里管理。</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="mood-panel">' + _moodAddPanelHtml(st, '输入基础自定义字卡内容') + '</div>' +
      '<div id="mood-mgr" class="mood-mgr">' + _moodMgrBaseHtml(st.q) + '</div>' +
      '<div class="mood-attr">' + attrHtml + '</div>' +
    '</div>';
  }

  var sel = _moodFindContact(contactId);
  if (!sel) return '<div class="mood-empty">先选择一位梦角</div>';
  var rr = moodRoleData(contactId, false) || moodDefaultRole();
  var kindRows = [
    ['mood', '情绪字卡', '如：开心、委屈、想靠近'],
    ['heart', '心意字卡', '如：陪着你、想告诉你'],
    ['intent', '交流意图卡', '如：想分享、想听你说']
  ].map(function (it) {
    var cnt = moodEffectiveCount(rr, it[0]);
    return '<label class="mood-kind">' +
      '<input type="checkbox" data-mood-kind-toggle="' + it[0] + '"' + (rr[it[0]] !== false ? ' checked' : '') + '>' +
      '<span class="mood-kind-mid">' +
        '<span class="mood-kind-title">' + it[1] + ' <em>可用 ' + cnt + ' 张</em></span>' +
        '<span class="mood-kind-sub">' + it[2] + '</span>' +
      '</span>' +
    '</label>';
  }).join('');

  return '<div class="mood-page">' +
    '<div class="mood-head">' +
      '<div class="mood-head-top">' +
        '<div class="mood-ava">' + avatarHtml(contactAvatar(sel)) + '</div>' +
        '<div class="mood-head-mid">' +
          '<div class="mood-title">「' + escapeHtml(sel.name || '梦角') + '」的情绪字卡</div>' +
          '<div class="mood-sub">开启后，TA 的回复和主动消息里，文字气泡下方会横排显示「情绪 / 心意 / 交流意图」小字卡；群聊中只对这位梦角发的消息生效。</div>' +
        '</div>' +
        '<label class="switch mood-switch" title="情绪字卡开关">' +
          '<input type="checkbox" id="mood-role-on"' + (rr.on ? ' checked' : '') + '>' +
          '<span class="knob"></span>' +
        '</label>' +
      '</div>' +
    '</div>' +
    '<div class="mood-panel">' +
      kindRows +
      '<div class="mood-slider-lab">情绪卡基础概率：<b id="mood-prob-val">' + rr.prob + '</b>%（连续触发自动递减防刷屏）</div>' +
      '<input type="range" id="mood-prob" class="mood-range" min="0" max="100" step="1" value="' + rr.prob + '">' +
      '<div class="mood-slider-lab">TA 撤回情绪卡概率：<b id="mood-recall-val">' + rr.recallProb + '</b>%</div>' +
      '<input type="range" id="mood-recall" class="mood-range" min="0" max="100" step="1" value="' + rr.recallProb + '">' +
      '<div class="mood-hint">命中后 TA 会在 1~3 分钟后撤走这些小字卡（正文不动），你点「TA撤回了 N 条情绪字卡 ▾」仍可展开查看原文；拖到 0% 关闭撤回。情绪卡概率拖到 0% 不再触发情绪卡（心意 / 交流意图卡仍按各自 40% 独立抽取）。</div>' +
      '<button type="button" id="mood-test-btn" class="mood-test-btn">🎲 试触发一次情绪链</button>' +
      '<div id="mood-test-out" class="mood-test-out" style="display:none"></div>' +
    '</div>' +
    '<div class="mood-panel">' +
      _moodAddPanelHtml(st, '输入这位梦角的专属字卡内容') +
      '<div class="mood-mgr-note">这里添加的是「' + escapeHtml(sel.name || '梦角') + '」的专属卡，只进 TA 自己的情绪卡池；内置卡与基础自定义卡在基础字库的「情绪」页管理。</div>' +
    '</div>' +
    '<div id="mood-mgr" class="mood-mgr">' + _moodMgrRoleHtml(contactId, st.q) + '</div>' +
    '<div class="mood-attr">' + attrHtml + '</div>' +
  '</div>';
}

function moodBindTab(body, contactId, rerender) {
  if (!body) return;
  var page = body.querySelector('.mood-page');
  if (!page) return;
  var key = contactId ? ('role:' + contactId) : 'base';
  var st = _moodUiState(key);
  var mgr = page.querySelector('#mood-mgr');

  function refreshList() {
    if (mgr) mgr.innerHTML = _moodMgrHtml(contactId, st.q);
  }
  function doRerender() {
    try { if (typeof rerender === 'function') rerender(); } catch (e) {}
  }

  // 搜索：只刷新列表，保住输入法焦点
  var search = page.querySelector('#mood-search');
  if (search) {
    search.addEventListener('input', function () {
      st.q = search.value || '';
      refreshList();
    });
  }

  // 添加
  var kindSel = page.querySelector('#mood-add-kind');
  var addInput = page.querySelector('#mood-add-text');
  var addBtn = page.querySelector('#mood-add-btn');
  if (kindSel) {
    kindSel.value = st.addKind;
    kindSel.addEventListener('change', function () { st.addKind = kindSel.value; });
  }
  function doAdd() {
    var kind = kindSel ? kindSel.value : st.addKind;
    var v = addInput ? String(addInput.value || '').trim() : '';
    if (!v) { if (addInput) { try { addInput.focus(); } catch (e) {} } return; }
    if (!moodAddCustom(contactId, kind, v)) { if (typeof toast === 'function') toast('已经有了'); return; }
    _moodCommit();
    doRerender();
    if (typeof toast === 'function') toast('已添加');
  }
  if (addBtn) addBtn.addEventListener('click', doAdd);
  if (addInput) {
    addInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        doAdd();
      }
    });
  }

  // 批量添加
  var batchToggle = page.querySelector('#mood-batch-toggle');
  var batchBox = page.querySelector('#mood-batch-box');
  if (batchToggle && batchBox) {
    batchToggle.addEventListener('click', function () {
      st.batchOpen = !st.batchOpen;
      batchBox.style.display = st.batchOpen ? 'block' : 'none';
    });
  }
  page.querySelectorAll('[data-mood-batch]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var kind = btn.getAttribute('data-mood-batch');
      if (MOOD_KINDS.indexOf(kind) === -1) return;
      var ta = page.querySelector('#mood-batch-text');
      var lines = String(ta ? ta.value : '').split(/[\r\n]+/);
      var added = 0, dup = 0;
      lines.forEach(function (ln) {
        var t = String(ln || '').trim();
        if (!t) return;
        if (moodAddCustom(contactId, kind, t)) added++;
        else dup++;
      });
      if (added) {
        if (ta) ta.value = '';
        st.q = '';
        _moodCommit();
        doRerender();
        if (typeof toast === 'function') toast('已添加 ' + added + ' 条' + (dup ? '，重复跳过 ' + dup : ''));
      } else if (typeof toast === 'function') {
        toast(dup ? '全部重复，未添加' : '没有可添加的内容');
      }
    });
  });

  // 卡片列表操作（事件委托，刷新列表后无需重绑）
  if (mgr) {
    mgr.addEventListener('click', function (ev) {
      var btn = (ev.target && ev.target.closest) ? ev.target.closest('[data-mood-act]') : null;
      if (!btn) return;
      var act = btn.getAttribute('data-mood-act');
      var kind = btn.getAttribute('data-mood-kind');
      var text = btn.getAttribute('data-mood-text') || '';
      var custom = btn.getAttribute('data-mood-custom') === '1';
      if (!kind || !text || MOOD_KINDS.indexOf(kind) === -1) return;
      if (act === 'toggle') {
        moodToggleCardDisabled(contactId, kind, text, !custom);
        _moodCommit();
        doRerender();
      } else if (act === 'edit' && custom) {
        if (typeof promptModal !== 'function') return;
        promptModal('编辑' + (MOOD_KIND_NAME[kind] || '字卡'), '修改后会直接替换这张卡的内容', text, function (val) {
          var nv = String(val == null ? '' : val).trim();
          if (!nv || nv === text) return;
          if (!moodEditCustom(contactId, kind, text, nv)) {
            if (typeof toast === 'function') toast('已经有了');
            return;
          }
          _moodCommit();
          doRerender();
          if (typeof toast === 'function') toast('已修改');
        });
      } else if (act === 'del' && custom) {
        if (!moodDeleteCustom(contactId, kind, text)) return;
        _moodCommit();
        doRerender();
        if (typeof toast === 'function') toast('已删除');
      }
    });
  }

  if (!contactId) return;

  // 角色开关
  var onCb = page.querySelector('#mood-role-on');
  if (onCb) {
    onCb.addEventListener('change', function () {
      var r = moodEnsureRole(contactId);
      r.on = !!onCb.checked;
      _moodCommit();
      doRerender();
      if (typeof toast === 'function') toast(r.on ? '已开启情绪字卡' : '已关闭情绪字卡');
    });
  }

  // 三类字卡勾选
  page.querySelectorAll('[data-mood-kind-toggle]').forEach(function (cb) {
    cb.addEventListener('change', function () {
      var k = cb.getAttribute('data-mood-kind-toggle');
      if (MOOD_KINDS.indexOf(k) === -1) return;
      var r = moodEnsureRole(contactId);
      r[k] = !!cb.checked;
      _moodCommit();
    });
  });

  // 滑条
  var prob = page.querySelector('#mood-prob');
  if (prob) {
    prob.addEventListener('input', function () {
      var r = moodEnsureRole(contactId);
      r.prob = _moodPct(prob.value, 70);
      var lab = page.querySelector('#mood-prob-val');
      if (lab) lab.textContent = String(r.prob);
    });
    prob.addEventListener('change', function () {
      var r = moodEnsureRole(contactId);
      r.prob = _moodPct(prob.value, 70);
      prob.value = r.prob;
      _moodCommit();
    });
  }
  var recall = page.querySelector('#mood-recall');
  if (recall) {
    recall.addEventListener('input', function () {
      var r = moodEnsureRole(contactId);
      r.recallProb = _moodPct(recall.value, 25);
      var lab = page.querySelector('#mood-recall-val');
      if (lab) lab.textContent = String(r.recallProb);
    });
    recall.addEventListener('change', function () {
      var r = moodEnsureRole(contactId);
      r.recallProb = _moodPct(recall.value, 25);
      recall.value = r.recallProb;
      _moodCommit();
    });
  }

  // 试触发（临时强制 开启 / 情绪开 / 100% / 不撤回；不改动画线状态）
  var testBtn = page.querySelector('#mood-test-btn');
  if (testBtn) {
    testBtn.addEventListener('click', function () {
      var stored = moodRoleData(contactId, false);
      var r = stored || moodDefaultRole();
      var saved = {
        on: r.on, mood: r.mood, prob: r.prob, recallProb: r.recallProb,
        streak: r.streak, streakAt: r.streakAt
      };
      var root = _moodEnsureRoot();
      var histBefore = root.heartHistory.slice();
      var specialBefore = root.specialLast;
      var chain = null;
      r.on = true;
      r.mood = true;
      r.prob = 100;
      r.recallProb = 0;
      try { chain = moodTriggerEmotionChain(r); } catch (e) { chain = null; }
      r.on = saved.on;
      r.mood = saved.mood;
      r.prob = saved.prob;
      r.recallProb = saved.recallProb;
      r.streak = saved.streak;
      r.streakAt = saved.streakAt;
      root.heartHistory = histBefore;
      root.specialLast = specialBefore;
      var out = page.querySelector('#mood-test-out');
      if (out) {
        out.style.display = '';
        if (chain && chain.length) {
          out.innerHTML = '<div class="mood-chips">' + chain.map(moodChipHtml).join('') + '</div>';
        } else {
          out.textContent = '这次没抽到情绪字卡（概率未命中或卡池为空）';
        }
      }
    });
  }
}

// 供自检 / 其他模块桥接使用
window.__mood = {
  builtinCount: moodBuiltinCount,
  buildGroups: moodBuildGroups,
  trigger: moodTriggerEmotionChain,
  attach: moodAttach,
  processRecalls: moodProcessRecalls,
  dropRecalls: moodDropRecalls,
  purgeContact: moodPurgeContact,
  tabHtml: moodTabHtml,
  bindTab: moodBindTab
};
