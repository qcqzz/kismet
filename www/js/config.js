/* ============ 字卡传讯 · 配置与常量 ============ */

var APP_PREFIX = 'KISMET_ZK2_';
// 单张图片允许选择的原图上限（上传前会等比压缩到存储尺寸，不会把原图直接塞进存档）。
// 手机相册里的 48MP / 高码率 JPG 常超过 10MB，5MB 限制太紧，统一放宽到 30MB。
var MAX_IMAGE_SIZE = 30 * 1024 * 1024;
function imageLimitLabel() {
  return Math.round(MAX_IMAGE_SIZE / 1024 / 1024) + 'MB';
}
var VERSION = 2;

// 梦角头像库为空时的默认头像：灰色人形占位图。
// 内联成 SVG data URL，理由是 isImageSrc() 只认 data:image/ / http(s) / blob:，
// 放成独立的 .svg 文件会被当成 emoji 文本直接显示出来。
var DREAM_AVATAR_PLACEHOLDER = 'data:image/svg+xml,' +
  "%3Csvg xmlns='http://www.w3.org/2000/svg' width='512' height='512' viewBox='0 0 512 512'%3E" +
  "%3Ccircle cx='256' cy='192' r='106' fill='%23c8c8c8'/%3E" +
  "%3Cpath d='M48 512v-72c0-74 84-120 208-120s208 46 208 120v72z' fill='%23c8c8c8'/%3E" +
  '%3C/svg%3E';

// 群聊还没设置自定义头像时的默认头像：灰色多人剪影。
// 不跟随成员头像自动变化，群头像始终由用户手动控制。
var GROUP_AVATAR_PLACEHOLDER = 'data:image/svg+xml,' +
  "%3Csvg xmlns='http://www.w3.org/2000/svg' width='512' height='512' viewBox='0 0 512 512'%3E" +
  "%3Ccircle cx='158' cy='196' r='58' fill='%23d0d0d0'/%3E" +
  "%3Cpath d='M48 404c0-62 50-104 110-104s110 42 110 104z' fill='%23d0d0d0'/%3E" +
  "%3Ccircle cx='354' cy='196' r='58' fill='%23d0d0d0'/%3E" +
  "%3Cpath d='M244 404c0-62 50-104 110-104s110 42 110 104z' fill='%23d0d0d0'/%3E" +
  "%3Ccircle cx='256' cy='152' r='78' fill='%23b8b8b8'/%3E" +
  "%3Cpath d='M100 448c0-78 70-134 156-134s156 56 156 134z' fill='%23b8b8b8'/%3E" +
  '%3C/svg%3E';

// 默认设置（对齐 chat：功能 + 节奏 + 音效，去除真实语音相关）
var DEFAULT_SETTINGS = {
  // —— 回复设置 · 消息交互（chat 的"功能"） ——
  replyEnabled: true,
  quoteReplyEnabled: true,     // 引用回复
  readReceiptEnabled: true,    // 已读回执
  readReceiptStyle: 'icon',    // 已读样式：icon=图形 ✓✓ / text=文字 已读
  readNoReplyChance: 0.2,     // 已读不回概率（对齐 chat）
  typingIndicatorEnabled: true,// 正在输入
  partnerRecallEnabled: true,  // 梦角撤回消息（3% 概率）
  pokeEnabled: true,           // 拍一拍（3% 概率）
  statusChangeEnabled: true,   // 状态自动变化（chat 无此项，按要求保留）
  redPacketEnabled: true,     // 梦角主动发红包（定时 8% 概率 + 每日上限 10，对齐 chat）
  reverseQuestionnaireEnabled: true, // 梦角主动发反向问卷（偶尔发来一份由用户填写的小问卷）
  reverseDarkroomEnabled: true,      // 梦角主动把用户关进反向小黑屋（敲门 / 哄 TA 才能出来）
  partnerCheckinEnabled: true,       // 梦角主动查岗（偶尔弹窗问你正在做什么）
  // —— 情绪玩法（三项独立开关，默认全部关闭，由用户自行开启） ——
  emotionBlockEnabled: false,        // 拉黑拒收：发文字后 5% 概率拉黑 1~12 小时
  emotionExclusiveEnabled: false,    // 独占守护：发文字后 12% 概率要求只陪 TA，独占 1~24 小时
  emotionTakeoverEnabled: false,     // 顶号弹窗：发文字后 5% 概率出现「现在不是我」恶作剧
  emotionExclusiveAllowGroup: true,  // 独占守护期间是否允许进入群聊（默认允许）
  pinyinTypingEnabled: true,         // 拼音打字：梦角随机敲拼音并按词组表修正成通顺词 / 短语，气泡里逐字标注拼音（默认开启）
  englishTypingEnabled: true,        // 英文打字：梦角随机敲一长串字母分段修正成通顺英文短句，气泡里显示英文短句和翻译（默认开启）
  // 注：原先的 myPokeText（我拍一拍的默认动作）已移除。
  // 拍一拍动作改从字卡库的「我的拍一拍」池抽取，来源见 bubblecss 同级的 cardlib.js。
  timestampFormat: 'HH:mm',    // 时间戳：HH:mm / HH:mm:ss / h:mm A / h:mm:ss A / off
  timestampShowDate: true,     // 时间戳前显示日期（当年 03/05，跨年 2024/03/05）
  // —— 回复设置 · 消息节奏（chat 的"节奏"） ——
  replyDelayMin: 3000,
  replyDelayMax: 7000,
  autoSendEnabled: false,      // 梦角主动发消息给我
  autoSendInterval: 5,         // 主动发送间隔（分钟，1~180）
  autoSendNextAt: 0,           // 下一次主动发送的截止时间戳（内部调度用，跨前后台/重启保持节奏）
  emojiMixEnabled: true,       // 梦角发消息时补发一条字卡库表情包（20% 概率）
  combineCardsEnabled: false,  // 回复拼接字卡（单条消息拼接多张）
  combineCardsMax: 3,          // 最多拼接几句话
  // —— 通知与保活 ——
  notifyEnabled: true,         // 系统通知总开关（后台/锁屏时弹）
  notifyForeground: false,     // 前台也弹系统通知（默认否：前台只走应用内横幅）
  notifyChat: true,            // 聊天消息
  notifyPoke: true,            // 拍一拍
  notifyMoments: true,         // 朋友圈互动（发动态/赞/评论/回复）
  notifyLetters: true,         // 信件（主动来信 / 回信）
  keepAliveEnabled: true,      // 后台保活（APK 前台服务 / 浏览器 SW + WakeLock）
  offlineNotifyEnabled: true,  // 网页端离线提醒（PWA 周期性后台同步）
  // —— 音效设置（chat 的"音效"） ——
  soundEnabled: true,
  soundVolume: 0.15,
  mySendSoundPreset: 'tone_low',
  partnerMessageSoundPreset: 'tone_low',
  myPokeSoundPreset: 'tone_low',
  partnerPokeSoundPreset: 'tone_low',
  mySendCustomSoundUrl: '',
  partnerMessageCustomSoundUrl: '',
  myPokeCustomSoundUrl: '',
  partnerPokeCustomSoundUrl: '',
  // —— 主页 ——
  bubbleTheme: 'wechat',       // wechat=微信绿 / mono=纯黑白
  weatherCity: '',             // 天气城市（Open-Meteo 自动查）
  homeContactId: null,         // 首页梦角展示（梦角 id）
  // —— 外观 ——
  theme: 'light',              // light=浅色 / dark=深色（html[data-theme]）
  chatBg: '',                  // 聊天流背景（dataURL 或 CSS 渐变）
  headerBg: '',                // 聊天页顶部栏背景
  redpacketCover: '',          // 红包封面（颜色 / 渐变 / dataURL）
  chatBgImage: '',             // 聊天背景图（dataURL，叠加遮罩保证气泡可读）
  homeBgImage: '',             // 桌面（主页）背景图（dataURL，叠加遮罩保证文字可读）
  homeCardAlpha: 0.76,         // 桌面各组件的不透明度 0.4~1（越低越透，能透出背景）
  homeP2CapA: '',              // 第二页左侧第一个胶囊文字
  homeP2CapB: '',              // 第二页左侧第二个胶囊文字
  homeP2Cover: '',             // 第二页资料卡上半部分的封面图（dataURL）
  // —— 主页第三页：仿视频页整张卡片（留空 = 显示占位提示） ——
  homeP3Search: '',            // 搜索框文字
  homeP3Title: '',             // 视频标题
  homeP3Views: '',             // 播放量文字
  homeP3Comments: '',          // 顶部评论数文字
  homeP3Time: '',              // 日期时间文字
  homeP3Channel: '',           // 频道名
  homeP3Subs: '',              // 订阅数文字
  homeP3Avatar: '',            // 频道头像（dataURL，空 = 灰色占位头像）
  homeP3Likes: '',             // 点赞数文字
  homeP3Shares: '',            // 分享数文字
  homeP3Subscribe: '',         // 订阅按钮文字
  homeP3CommentsHead: '',      // 评论区标题文字
  homeP3Sort: '',              // 排序文字
  homeP3CommentTip: '',        // 评论输入提示文字
  homeP3VideoImg: '',          // 视频区图片（dataURL，空 = 灰色占位图）
  homeP3ThumbAImg: '',         // 右上缩略图（dataURL，空 = 灰色占位图）
  homeP3ThumbBImg: '',         // 右下缩略图（dataURL，空 = 灰色占位图）
  bubblePreset: 'classic',     // 聊天气泡画廊预设 id（见 bubblecss.js）
  bubbleMode: 'preset',       // preset=套用预设（预设即最终样式） / custom=自定义 CSS（完全不套用预设）
  bubbleCss: '',              // 手写的气泡 CSS（仅 bubbleMode==='custom' 时生效）
  bubbleUserColor: '',        // 我的气泡颜色（留空=跟随主题，深色下为深灰）
  callBgImage: '',             // 通话背景图（dataURL，与聊天背景对称）
  fontScale: 1,                // 字体缩放（0.85~1.25）
  showMsgAvatar: true,         // 每条消息都显示头像（applyAppearance 同步 showEveryAvatar）
  avatarAlign: 'left',         // 头像对齐 left / right
  globalCss: '',               // 全局主题 CSS（<style id="kc-global-css">）
  // —— 正在输入（微信式） ——
  typingText: '对方正在输入…', // 正在输入提示文案（单聊显示在标题栏）
  typingShowAvatar: true,      // 正在输入时显示对方头像
  // —— 梦角自主更换（头像 / 朋友圈背景） ——
  partnerAutoSwapEnabled: true,// 梦角隔一段时间自己换一张图
  partnerAutoSwapMinDays: 3,   // 间隔下限（天）
  partnerAutoSwapMaxDays: 30,  // 间隔上限（天）
  partnerAutoSwapChance: 30,   // 到点后真正更换的概率（0~100）
  partnerRecAcceptMin: 20,     // 收到推荐时同意的概率下限（%）
  partnerRecAcceptMax: 80      // 收到推荐时同意的概率上限（%）
};

// 音效预设（同 chat：无 / kakaoTalk / 内置合成 6 种）
var SFX_PRESETS = [
  { v: 'mute', label: '无音效' },
  { v: 'kakaotalk', label: 'kakaotalk' },
  { v: 'tone_default', label: '内置：默认' },
  { v: 'tone_soft', label: '内置：柔和' },
  { v: 'tone_low', label: '内置：低沉' },
  { v: 'tone_warm', label: '内置：厚暖' },
  { v: 'tone_dark', label: '内置：暗夜' },
  { v: 'tone_haze', label: '内置：雾感' }
];

// 时间戳格式选项（chat 时间戳同款）
var TIMESTAMP_FORMATS = [
  { v: 'HH:mm', label: '14:05' },
  { v: 'HH:mm:ss', label: '14:05:30' },
  { v: 'h:mm A', label: '2:05 PM' },
  { v: 'h:mm:ss A', label: '2:05:30 PM' },
  { v: 'off', label: '关闭时间戳' }
];

// 气泡样式预设已迁到「聊天信息 → 修改聊天气泡」的画廊（见 bubblecss.js）

// 主页个人信息卡默认值
var DEFAULT_HOME = {
  name: '我',
  handle: '',                 // 第二页资料卡的 @ 用户名，空 = 跟昵称
  avatar: '',                 // 空 = 走灰色人形占位图，和梦角默认一致
  location: '',
  expression: '(*^^*)',
  signature: ''               // 个性签名（用户自己编辑）
};

// 默认音乐条（两条，仿参照图；音频文件存在 IndexedDB）
var DEFAULT_TRACKS = [
  { id: 'trk_1', name: '歌曲一', lyric: '点右侧 ⋯ 可改名、换歌词、上传音频', hasAudio: false },
  { id: 'trk_2', name: '歌曲二', lyric: '上传音频后点 ▶ 真实播放', hasAudio: false }
];

// WMO 天气代码 → 中文（Open-Meteo current.weather_code）
var WEATHER_CODES = {
  0: '晴', 1: '大部晴朗', 2: '多云', 3: '阴',
  45: '有雾', 48: '雾凇',
  51: '毛毛雨', 53: '毛毛雨', 55: '密毛毛雨', 56: '冻毛毛雨', 57: '强毛毛雨',
  61: '小雨', 63: '中雨', 65: '大雨', 66: '冻雨', 67: '强冻雨',
  71: '小雪', 73: '中雪', 75: '大雪', 77: '雪粒',
  80: '小阵雨', 81: '阵雨', 82: '强阵雨', 85: '小阵雪', 86: '大阵雪',
  95: '雷阵雨', 96: '雷阵雨伴冰雹', 99: '强雷阵雨伴冰雹'
};

// 天气代码 → 表情图标
var WEATHER_ICONS = {
  sunny: '☀️', cloudy: '⛅', overcast: '☁️', fog: '🌫️',
  rain: '🌧️', snow: '🌨️', storm: '⛈️'
};

// 对方状态语不再内置：全部来自字卡库的「状态」分页（基础 + 专属）。

// 拍一拍动作不再有内置默认池：TA的拍一拍 / 我的拍一拍都由用户自己在
// 字卡库里添加（基础库 + 各梦角专属库，两级合并）。

// 表情（点按直接发送）已移除固定列表：表情混入改为从字卡库的「表情包」里抽。

// 基础字卡库（全员可用）——预定内容待后续指令，暂为空（勿自行预置）
var BUILTIN_REPLIES = [];

// 不预置任何梦角：首次打开是空列表，用户自己新建

// 分享图配色（黑白系）
var CARD_THEMES = {
  ink: { name: '墨白', bg: '#ffffff', ink: '#111111', sub: '#777777', border: '#d9d9d9', accent: '#111111', font: '"KaiTi", "STKaiti", serif' }
};
