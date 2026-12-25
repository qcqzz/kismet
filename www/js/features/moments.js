/* ============ 字卡传讯 · 朋友圈（对齐 chat 的情侣空间动态模块） ============ */
/* 规则完全对齐 chat_moments.js 的 _mPostText / _mPostContent / _mCmtContent /
   generatePartnerMoment / onUserPostCreated / onUserCommented / checkMomentsStatus / _checkAction */

// 自动发动态冷却 24~72 小时（对齐 chat _M_CD_MIN / _M_CD_MAX）
var _M_CD_MIN = 24 * 60 * 60 * 1000;
var _M_CD_MAX = 72 * 60 * 60 * 1000;

var _mPressTimer = null;      // 长按计时器
var _mLongPressed = false;    // 本次按压是否已触发长按
var _mComposeImages = [];     // 撰写弹窗中已选图片（dataURL）
var _momentsTimer = null;     // 每分钟检查定时器
var momentsFilterId = null;    // 只看某位梦角的动态（梦角资料页进入时设置）；null=全部
var momentsOnlyPartner = false;// true=只看该梦角发的（不含我发的）

// ---------- 小工具 ----------
function _mUid(prefix) {
  return (prefix || 'id') + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
}
function _mToday() { return new Date().toISOString().slice(0, 10); }
// 延迟：5~20 分钟随机（对齐 chat _csSettings.dlyMin=5 / dlyMax=20 的默认值）
function _mDly() { return 5 * 60000 + Math.random() * (20 * 60000 - 5 * 60000); }

// 时间显示（对齐 chat 的 _fmtDate）：今天 →「今天」，今年 →「M月D日」，否则原样日期
function _fmtDate(d) {
  if (!d) return '';
  if (d === _mToday()) return '今天';
  var dt = new Date(d), now = new Date();
  return dt.getFullYear() === now.getFullYear()
    ? (dt.getMonth() + 1) + '月' + dt.getDate() + '日'
    : d;
}

function _mMeName() { return (homeProfile && homeProfile.name) || '我'; }
function _mContact(id) {
  return contacts.find(function (c) { return c.id === id; }) || null;
}
function _mCName(id) {
  var c = _mContact(id);
  return (c && c.name) ? c.name : '梦角';
}
function _mCAvatar(id) {
  return contactAvatar(_mContact(id));
}
// 当前可用的梦角：优先聊天中的对象，否则退回首页展示的梦角
function _mContactId() {
  if (activeContactId) return activeContactId;
  var hc = (typeof getHomeContact === 'function') ? getHomeContact() : null;
  return hc ? hc.id : null;
}

// 全部梦角（不含群聊），用于朋友圈里梦角之间的互相点赞 / 评论
function _mDreamContacts() {
  if (typeof contacts === 'undefined' || !Array.isArray(contacts)) return [];
  return contacts.filter(function (c) {
    return c && !(typeof isGroupContact === 'function' && isGroupContact(c));
  });
}
function _mShuffle(list) {
  var arr = (list || []).slice();
  for (var i = arr.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr;
}

// 文本池 = 该梦角可用字卡（等价 chat 的 _customReplies）
function _mTextPool(contactId) {
  return (typeof poolFor === 'function') ? poolFor(contactId) : [];
}
// 贴纸池 = 我的表情库 src 数组（等价 chat 的 stickerLibrary）
function _mStickerPool() {
  var lib = (typeof myStickerLibrary !== 'undefined') ? myStickerLibrary : (window.myStickerLibrary || []);
  return (Array.isArray(lib) ? lib : []).map(function (s) { return s && s.src; }).filter(Boolean);
}

// ---------- 梦角内容规则（严格照抄 chat） ----------
// 拼句：随机取 3~5 句拼接，每句尾 20%→「！」、20%→「……」、否则「。」
function _mPostText(contactId) {
  var pool = _mTextPool(contactId);
  if (!pool.length) return null;
  var t = '', n = 3 + Math.floor(Math.random() * 3);
  for (var i = 0; i < n; i++) {
    var s = randomOf(pool);
    t += s + (Math.random() < 0.2 ? '！' : Math.random() < 0.2 ? '……' : '。');
  }
  return t;
}
// 随机 1~3 张贴纸（chat 的 randImgs）
function _mPickStickers() {
  var pool = _mStickerPool();
  if (!pool.length) return [];
  var n = 1 + Math.floor(Math.random() * 3);
  return pool.slice().sort(function () { return Math.random() - 0.5; }).slice(0, Math.min(n, pool.length));
}
// 梦角发动态内容：纯文字 40% / 纯贴纸 20% / 文字+贴纸 40%；两者皆空 → null
function _mPostContent(contactId) {
  var hasText = _mTextPool(contactId).length > 0;
  var hasSticker = _mStickerPool().length > 0;
  if (!hasText && !hasSticker) return null;
  if (!hasSticker) return { text: _mPostText(contactId), images: [] };
  if (!hasText) return { text: '', images: _mPickStickers() };
  var r = Math.random();
  if (r < 0.40) return { text: _mPostText(contactId), images: [] };
  if (r < 0.60) return { text: '', images: _mPickStickers() };
  return { text: _mPostText(contactId), images: _mPickStickers() };
}
// 梦角评论内容：纯文字 60% / 文字+贴纸 20% / 纯贴纸 20%；文字取随机 1 句
function _mCmtContent(contactId) {
  var textPool = _mTextPool(contactId);
  var stickerPool = _mStickerPool();
  var hasText = textPool.length > 0, hasSticker = stickerPool.length > 0;
  if (!hasText && !hasSticker) return null;
  if (!hasSticker) return { text: randomOf(textPool), image: null };
  if (!hasText) return { text: '', image: randomOf(stickerPool) };
  var r = Math.random();
  if (r < 0.60) return { text: randomOf(textPool), image: null };
  if (r < 0.80) return { text: randomOf(textPool), image: randomOf(stickerPool) };
  return { text: '', image: randomOf(stickerPool) };
}

// ---------- 生成 / 触发 ----------
function generatePartnerMoment(contactId) {
  contactId = contactId || _mContactId();
  var c = _mPostContent(contactId);
  if (!c) return;
  var now = Date.now();
  var post = {
    id: _mUid('partner'), type: 'partner', contactId: contactId,
    text: c.text, images: c.images, date: _mToday(), timestamp: now,
    userLiked: false, partnerLiked: false, pendingLikeTime: null, pendingLikeSilent: false,
    comments: [], pendingPartnerComment: null
  };
  // 10% 稍后自己评论自己
  if (Math.random() < 0.10) {
    var cc = _mCmtContent(contactId);
    if (cc) post.pendingPartnerComment = { text: cc.text, image: cc.image, time: now + _mDly(), isSelfComment: true };
  }
  // 10% 稍后自己赞自己
  if (Math.random() < 0.10) {
    post.pendingLikeTime = now + _mDly();
    post.pendingLikeSilent = true;
  }
  momentsData.posts.unshift(post);
  // 梦角之间也会互动：安排其他梦角来点赞 / 评论这条动态
  _scheduleCrossInteractions(post, contactId);
  saveData();
  if (typeof notifyMoment === 'function') notifyMoment(contactId, 'post', { text: c.text });
}

// 用户发新动态：梦角几分钟后来点赞
function onUserPostCreated(postId) {
  var p = momentsData.posts.find(function (x) { return x.id === postId; });
  if (!p || p.type !== 'user') return;
  p.pendingLikeTime = Date.now() + _mDly();
  p.pendingLikeSilent = false;
  saveData();
}

// 用户评论：梦角稍后回复（带 replyTo 用户昵称）
function onUserCommented(postId) {
  var p = momentsData.posts.find(function (x) { return x.id === postId; });
  if (!p) return;
  var c = _mCmtContent(p.contactId);
  if (!c) return;
  p.pendingPartnerComment = {
    text: c.text, image: c.image, time: Date.now() + _mDly(),
    replyTo: { authorName: _mMeName() }
  };
  saveData();
}

// 梦角之间的互动：A 发动态后，其他梦角会来点赞 / 评论。
// 互动时间提前记在动态上，切后台 / 进程被杀也能交给原生闹钟准时提醒；
// 回到前台由 checkMomentsStatus 静默补上，不会和系统通知重复。
function _scheduleCrossInteractions(post, authorId) {
  if (!post || post.type !== 'partner') return;
  if (post.crossScheduled) return;
  var others = _mDreamContacts().filter(function (c) { return c.id !== authorId; });
  if (!others.length) return;           // 还没有其他梦角，等以后有了再补
  post.crossScheduled = true;
  if (!Array.isArray(post.partnerLikes)) post.partnerLikes = [];
  if (!Array.isArray(post.pendingSocial)) post.pendingSocial = [];

  var now = Date.now();
  var pool = _mShuffle(others);

  // 至少一位来点赞；梦角多时再随机加一位，让朋友圈看起来有人气
  post.pendingSocial.push({
    id: _mUid('s'), cid: pool[0].id, kind: 'like',
    at: now + (3 + Math.random() * 9) * 60000
  });
  if (pool[1] && Math.random() < 0.45) {
    post.pendingSocial.push({
      id: _mUid('s'), cid: pool[1].id, kind: 'like',
      at: now + (5 + Math.random() * 12) * 60000
    });
  }

  // 60% 有一位梦角来评论；文案取评论人自己的字卡池
  if (Math.random() < 0.60) {
    for (var i = 0; i < pool.length; i++) {
      var cc = _mCmtContent(pool[i].id);
      if (!cc) continue;
      post.pendingSocial.push({
        id: _mUid('s'), cid: pool[i].id, kind: 'comment',
        at: now + (8 + Math.random() * 17) * 60000,
        text: cc.text || '', image: cc.image || null
      });
      break;
    }
  }
}

// 老版本的动态没有跨梦角互动：启动时给最近两条补上，
// 其余旧动态直接标记为已处理，避免以后每次启动都翻出来刷一串提醒。
function _injectRetroCross() {
  var partners = (momentsData.posts || []).filter(function (p) {
    return p && p.type === 'partner';
  }).sort(function (a, b) { return (b.timestamp || 0) - (a.timestamp || 0); });
  if (!partners.length) return;
  partners.forEach(function (p, i) {
    if (p.crossScheduled) return;
    if (i < 2) _scheduleCrossInteractions(p, p.contactId);
    else p.crossScheduled = true;
  });
  saveData();
}

// 到点结算：补赞 + 落评论
function checkMomentsStatus() {
  var now = Date.now(), changed = false;
  momentsData.posts.forEach(function (p) {
    if (p.pendingLikeTime && !p.partnerLiked && now >= p.pendingLikeTime) {
      p.partnerLiked = true;
      p.pendingLikeTime = null;
      p.pendingLikeSilent = false;
      changed = true;
      // 只有"梦角赞了用户的动态"才提醒；梦角给自己动态点赞不打扰
      if (p.type === 'user' && typeof notifyMoment === 'function') {
        notifyMoment(p.contactId, 'like', {});
      }
    }
    if (p.pendingPartnerComment && now >= p.pendingPartnerComment.time) {
      var ppc = p.pendingPartnerComment;
      p.comments.push({
        id: _mUid('c'), authorType: 'partner',
        text: ppc.text || '', image: ppc.image || null,
        timestamp: ppc.time, isNew: true,
        replyTo: ppc.replyTo || null
      });
      p.pendingPartnerComment = null;
      changed = true;
      // 回复我的评论 / 评论我的动态 → 提醒；梦角在自己动态下自评 → 不打扰
      if (typeof notifyMoment === 'function') {
        if (ppc.replyTo) notifyMoment(p.contactId, 'reply', { text: ppc.text });
        else if (!ppc.isSelfComment) notifyMoment(p.contactId, 'comment', { text: ppc.text });
      }
    }

    // ---------- 梦角之间的互动：点赞 / 评论 / 作者回复 ----------
    var social = Array.isArray(p.pendingSocial) ? p.pendingSocial : [];
    if (social.length) {
      var keepSocial = [];
      social.forEach(function (s) {
        if (!s || !s.at || Number(s.at) > now) { keepSocial.push(s); return; }
        // 互动的那位梦角已经被删除：静默丢掉这条
        if (!_mContact(s.cid)) { changed = true; return; }
        if (s.kind === 'like') {
          if (!Array.isArray(p.partnerLikes)) p.partnerLikes = [];
          if (p.partnerLikes.indexOf(s.cid) < 0) p.partnerLikes.push(s.cid);
          changed = true;
          if (typeof notifyMoment === 'function') {
            notifyMoment(s.cid, 'like', { authorName: _mCName(p.contactId), cross: true });
          }
          return;
        }
        if (s.kind === 'comment' || s.kind === 'reply') {
          if (!Array.isArray(p.comments)) p.comments = [];
          var exists = p.comments.some(function (x) { return x && x.id === s.id; });
          if (!exists) {
            p.comments.push({
              id: s.id || _mUid('c'), authorType: 'partner', authorId: s.cid,
              text: s.text || '', image: s.image || null,
              timestamp: Number(s.at) || now, isNew: true,
              replyTo: s.replyToName ? { authorName: s.replyToName } : null
            });
          }
          changed = true;
          if (typeof notifyMoment === 'function') {
            notifyMoment(s.cid, s.kind, {
              text: s.text || '',
              authorName: s.kind === 'comment' ? _mCName(p.contactId) : '',
              replyToName: s.replyToName || '',
              cross: true
            });
          }
          // 作者看到别的梦角评论自己的动态，有一定概率回一句，形成来回互动
          if (s.kind === 'comment' && s.cid !== p.contactId && Math.random() < 0.45) {
            var rc = _mCmtContent(p.contactId);
            if (rc) {
              keepSocial.push({
                id: _mUid('s'), cid: p.contactId, kind: 'reply',
                at: now + (5 + Math.random() * 12) * 60000,
                text: rc.text || '', image: rc.image || null,
                replyToName: _mCName(s.cid)
              });
            }
          }
          return;
        }
        changed = true;   // 未知类型直接清掉
      });
      p.pendingSocial = keepSocial;
    }
  });
  if (changed) { saveData(); renderMoments(); }
  _checkAction();
}

// 自动发动态闸门：冷却到期 → 重掷 24~72h → 70% 概率生成一条梦角动态
function _checkAction() {
  var now = Date.now();
  // 后台原生通知已经替这次"发动态"弹过通知时，回到前台必须真的补一条，
  // 否则会出现「通知说发了新动态、朋友圈里却没有」。
  var forced = Number(Storage.get('momentsForceDue')) || 0;
  if (forced && now >= forced) {
    var forcedCid = Storage.get('momentsForceDueCid') || '';
    Storage.set('momentsForceDue', 0);
    Storage.set('momentsForceDueCid', '');
    // 页面自己的定时器可能已经在这轮生成过新动态（后台通知已让给原生），不要再生成第二条；
    // 但若页面只是掷骰没中或还没跑到，原生通知已经告诉用户"发了新动态"，必须补上一条，
    // 保证通知上看到的和朋友圈里实际内容一致。
    var alreadyPosted = false;
    try {
      alreadyPosted = (momentsData.posts || []).some(function (p) {
        return p && p.type === 'partner' && (Number(p.timestamp) || 0) >= forced - 2000;
      });
    } catch (e) {}
    if (alreadyPosted) return;
    momentsData.partnerNext = now + _M_CD_MIN + Math.random() * (_M_CD_MAX - _M_CD_MIN);
    saveData();
    generatePartnerMoment(forcedCid);
    return;
  }
  if (momentsData.partnerNext && now < momentsData.partnerNext) return;
  momentsData.partnerNext = now + _M_CD_MIN + Math.random() * (_M_CD_MAX - _M_CD_MIN);
  saveData();
  if (Math.random() < 0.70) generatePartnerMoment();
}

// 未来已确定时间的朋友圈互动（点赞 / 评论 / 回复），供原生后台通知排期
function listPendingMoments() {
  var out = [];
  var now = Date.now();
  (momentsData.posts || []).forEach(function (p) {
    if (!p || !p.id) return;
    if (p.pendingLikeTime && !p.partnerLiked && Number(p.pendingLikeTime) > now) {
      // 只有"梦角给用户动态点赞"才提醒，梦角给自己动态点赞是静默的
      if (p.type === 'user') {
        out.push({ cid: p.contactId, postId: p.id, at: Number(p.pendingLikeTime), kind: 'like', text: '' });
      }
    }
    var ppc = p.pendingPartnerComment;
    if (ppc && ppc.time && Number(ppc.time) > now) {
      out.push({
        cid: p.contactId, postId: p.id, at: Number(ppc.time),
        kind: ppc.replyTo ? 'reply' : (ppc.isSelfComment ? 'self' : 'comment'),
        text: String(ppc.text || '')
      });
    }
    // 梦角之间的互动（点赞 / 评论 / 作者回复）
    (Array.isArray(p.pendingSocial) ? p.pendingSocial : []).forEach(function (s) {
      if (!s || !s.cid || !s.at || Number(s.at) <= now) return;
      if (!_mContact(s.cid)) return;   // 梦角已删除，不再排通知
      out.push({
        cid: s.cid, postId: p.id, at: Number(s.at),
        kind: s.kind === 'reply' ? 'reply' : s.kind,
        text: String(s.text || ''),
        // 点赞 / 评论别人的动态时，通知里点名动态作者，避免看起来像在赞“你”
        authorName: (s.kind === 'like' || s.kind === 'comment') && p.type === 'partner'
          ? _mCName(p.contactId) : '',
        replyToName: s.replyToName || ''
      });
    });
  });
  return out;
}
window.listPendingMoments = listPendingMoments;

// ---------- 渲染 ----------
// filter：undefined=沿用当前 / null=清除 / {contactId, onlyPartner}=按条件过滤
function renderMoments(filter) {
  var box = document.getElementById('moments-scroll');
  if (!box) return;
  if (filter === null) {
    momentsFilterId = null;
    momentsOnlyPartner = false;
  } else if (filter) {
    momentsFilterId = filter.contactId || null;
    momentsOnlyPartner = !!filter.onlyPartner;
  }

  var posts = momentsData.posts.filter(function (p) {
    if (momentsOnlyPartner && p.type !== 'partner') return false;
    return !momentsFilterId || p.contactId === momentsFilterId;
  }).slice().sort(function (a, b) {
    return (b.timestamp || 0) - (a.timestamp || 0);
  });
  box.innerHTML = momentsCoverHtml() +
    '<div class="m-feed">' +
      (posts.length ? posts.map(momentPostHtml).join('')
        : '<div class="empty-hint">' + (momentsFilterId
            ? 'TA 还没有发过动态'
            : '<i class="fas fa-camera-retro"></i> 还没有动态，点右上角 ＋ 发一条吧') + '</div>') +
    '</div>';
  // 用户正在看这一页时，清除"对方评论未读"小圆点（下次渲染不再显示）
  if (document.getElementById('view-moments').classList.contains('active')) _clearPartnerCmtsNew();
}

// 当前朋友圈的"身份"：在某个梦角的朋友圈下查看 → 用该梦角的头像昵称；否则用我自己的
function _mIdentity() {
  if (momentsFilterId) {
    var c = _mContact(momentsFilterId);
    if (c) return { name: c.name || '梦角', avatar: contactAvatar(c), cover: momentsCovers[c.id] || null };
  }
  return { name: _mMeName(), avatar: myAvatar(), cover: momentsCover };
}

// 写入封面：梦角的朋友圈写各自的，全局朋友圈写我自己的
// cidOverride 由打开选图时锁定：压缩/裁剪是异步的，途中切到别的梦角
// 也不能把这一张封面写进新梦角的朋友圈。
function _mSetCover(dataUrl, cidOverride) {
  var cid = (cidOverride !== undefined) ? cidOverride : momentsFilterId;
  if (cid) {
    if (dataUrl) momentsCovers[cid] = dataUrl;
    else delete momentsCovers[cid];
  } else {
    momentsCover = dataUrl || null;
  }
  saveData();
}

function momentsCoverHtml() {
  var me = _mIdentity();
  var viewingPartner = !!momentsFilterId;
  return '<div class="m-cover" data-act="cover">' +
    (me.cover
      ? '<img class="m-cover-img" src="' + escapeHtml(me.cover) + '" alt="">'
      : '<div class="m-cover-default"></div>') +
    '<div class="m-cover-shade"></div>' +
    '<button type="button" class="m-back" data-back-home><i class="fas fa-chevron-left"></i></button>' +
    // 看梦角的朋友圈时不显示 ＋：那里的动态都是 TA 发的，我发不出
    (viewingPartner ? '' : '<button type="button" class="m-post-btn" data-act="post"><i class="fas fa-plus"></i></button>') +
    '<div class="m-me-row">' +
      '<div class="m-me-avatar">' + avatarHtml(me.avatar) + '</div>' +
      '<div class="m-me-name">' + escapeHtml(me.name) + '</div>' +
    '</div>' +
  '</div>';
}

function momentPostHtml(post) {
  var isPartner = post.type === 'partner';
  var name = isPartner ? _mCName(post.contactId) : _mMeName();
  var avatar = isPartner ? _mCAvatar(post.contactId) : myAvatar();
  var likeOn = !!post.userLiked;
  var isMine = post.type === 'user';

  // 点赞列表：作者本人 + 其他梦角（梦角之间互相点赞）+ 我
  var likerIds = [];
  if (post.partnerLiked && post.contactId) likerIds.push(post.contactId);
  (Array.isArray(post.partnerLikes) ? post.partnerLikes : []).forEach(function (id) {
    if (id && likerIds.indexOf(id) < 0) likerIds.push(id);
  });
  var likers = likerIds.map(function (id) { return _mCName(id); });
  if (post.userLiked) likers.push(_mMeName());
  var likeCount = likers.length;

  return '<div class="m-post" data-pid="' + escapeHtml(post.id) + '" data-type="' + post.type + '">' +
    '<div class="m-pav">' + avatarHtml(avatar) + '</div>' +
    '<div class="m-pmain">' +
      '<div class="m-phead">' +
        '<div class="m-pname">' + escapeHtml(name) + '</div>' +
        (isMine ? '<button type="button" class="m-post-more" data-act="del-post" data-pid="' + escapeHtml(post.id) + '"><i class="fas fa-ellipsis-h"></i></button>' : '') +
      '</div>' +
      (post.text ? '<div class="m-ptext">' + escapeHtml(post.text) + '</div>' : '') +
      momentImgsHtml(post.images) +
      '<div class="m-prow">' +
        '<span class="m-ptime">' + escapeHtml(_fmtDate(post.date)) + '</span>' +
        '<button type="button" class="m-like-btn' + (likeOn ? ' on' : '') + '" data-act="like" data-pid="' + escapeHtml(post.id) + '">' +
          '<i class="' + (likeOn ? 'fas' : 'far') + ' fa-heart"></i>' + (likeCount > 0 ? '<span>' + likeCount + '</span>' : '') +
        '</button>' +
        '<button type="button" class="m-cmt-btn" data-act="cmt" data-pid="' + escapeHtml(post.id) + '"><i class="far fa-comment"></i></button>' +
      '</div>' +
      (likers.length
        ? '<div class="m-likers"><i class="fas fa-heart"></i><span>' + escapeHtml(likers.join('、')) + ' 赞了</span></div>'
        : '') +
      momentCmtsHtml(post) +
    '</div>' +
  '</div>';
}

function momentImgsHtml(images) {
  images = Array.isArray(images) ? images : [];
  if (!images.length) return '';
  if (images.length === 1) {
    var one = escapeHtml(images[0]);
    return '<div class="m-pimgs m-single"><img class="m-pimg" data-src="' + one + '" src="' + one + '" alt=""></div>';
  }
  var n = Math.min(images.length, 9);
  var cells = images.slice(0, n).map(function (src) {
    var s = escapeHtml(src);
    return '<img class="m-pimg" data-src="' + s + '" src="' + s + '" alt="">';
  }).join('');
  return '<div class="m-pimgs m-grid n' + n + '">' + cells + '</div>';
}

function momentCmtsHtml(post) {
  var list = post.comments || [];
  if (!list.length) return '';
  return '<div class="m-cmts">' + list.map(function (c) { return momentCmtHtml(post, c); }).join('') + '</div>';
}

function momentCmtHtml(post, c) {
  var isPartner = c.authorType === 'partner';
  var authorId = isPartner ? (c.authorId || post.contactId) : null;
  var name = isPartner ? _mCName(authorId) : _mMeName();
  var mine = !isPartner;
  var html = '<div class="m-cmt' + (mine ? ' m-cmt-mine' : '') + '" data-cid="' + escapeHtml(c.id) + '"' +
    ' data-pid="' + escapeHtml(post.id) + '"' + (mine ? ' data-mine="1"' : '') + '>';
  html += '<span class="m-cmt-name">' + escapeHtml(name) + '</span>';
  if (c.replyTo && c.replyTo.authorName) {
    html += '<span class="m-cmt-reply"> 回复 </span><span class="m-cmt-name">' + escapeHtml(c.replyTo.authorName) + '</span>';
  }
  html += '<span class="m-cmt-sep">：</span>';
  if (c.image) {
    html += '<img class="m-cimg" data-src="' + escapeHtml(c.image) + '" src="' + escapeHtml(c.image) + '" alt="">';
  }
  if (c.text) {
    html += '<span class="m-cmt-text">' + escapeHtml(c.text) + '</span>';
  }
  if (isPartner && c.isNew) html += '<span class="m-cmt-dot"></span>';
  html += '</div>';
  return html;
}

// 清除"对方评论未读"标记（不重渲染，让圆点在当前这一屏保留一次）
function _clearPartnerCmtsNew() {
  var changed = false;
  momentsData.posts.forEach(function (p) {
    (p.comments || []).forEach(function (c) {
      if (c.authorType === 'partner' && c.isNew) { c.isNew = false; changed = true; }
    });
  });
  if (changed) saveData();
}

// ---------- 交互：背景 / 发布 / 点赞 / 评论 / 删除 ----------
function openCoverSheet() {
  var who = momentsFilterId ? (_mContact(momentsFilterId) || {}).name : _mMeName();
  showSheet(who + ' 的朋友圈背景', [
    { label: '<i class="fas fa-sync"></i> 更换背景', act: 'replace' },
    { label: '<i class="fas fa-undo"></i> 恢复默认', act: 'reset' },
    { label: '取消', act: 'cancel', cancel: true }
  ], function (act) {
    if (act === 'replace') pickMomentsCover();
    else if (act === 'reset') { _mSetCover(null); renderMoments(); }
  });
}

function pickMomentsCover() {
  // 锁住当前朋友圈归属，裁剪回调里不再读可能已经变了的 momentsFilterId
  var coverCid = momentsFilterId || null;
  var input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = function () {
    var file = input.files[0];
    this.value = '';
    if (!file) return;
    if (file.size > MAX_IMAGE_SIZE) { toast('图片请小于 ' + imageLimitLabel()); return; }
    openCropper(file, 'cover', function (dataUrl) {
      _mSetCover(dataUrl, coverCid);
      renderMoments();
      toast('背景已更换');
    });
  };
  input.click();
}

// 多选选图（限数量），逐张 compressPhoto 压缩成 dataURL
function _pickMomentPhotos(max, cb) {
  var input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.multiple = true;
  input.onchange = function () {
    var files = Array.prototype.slice.call(input.files || []).filter(function (f) {
      return f && f.type && f.type.indexOf('image') === 0;
    }).slice(0, Math.max(0, max));
    var out = [], i = 0;
    (function next() {
      if (i >= files.length) { cb(out); return; }
      compressPhoto(files[i++]).then(function (d) { out.push(d); next(); })
        .catch(function () { next(); });
    })();
  };
  input.click();
}

function toggleMomentLike(postId) {
  var p = momentsData.posts.find(function (x) { return x.id === postId; });
  if (!p) return;
  p.userLiked = !p.userLiked;
  saveData();
  renderMoments();
}

function openCommentInput(postId) {
  promptModal('评论', '写下你的评论', '', function (v) {
    var text = (v || '').trim();
    if (!text) return;
    var p = momentsData.posts.find(function (x) { return x.id === postId; });
    if (!p) return;
    p.comments.push({
      id: _mUid('c'), authorType: 'user', text: text, image: null,
      timestamp: Date.now(), isNew: false, replyTo: null
    });
    saveData();
    renderMoments();
    onUserCommented(postId);
  });
}

function openDeletePostSheet(postId) {
  showSheet('这条动态', [
    { label: '<i class="fas fa-trash-alt"></i> 删除这条动态', act: 'del', danger: true },
    { label: '取消', act: 'cancel', cancel: true }
  ], function (act) {
    if (act !== 'del') return;
    confirmModal('删除动态', '确定删除这条动态吗？', function () {
      momentsData.posts = momentsData.posts.filter(function (p) { return p.id !== postId; });
      saveData();
      renderMoments();
    }, { danger: true });
  });
}

function openDeleteCmtSheet(postId, cmtId) {
  showSheet('这条评论', [
    { label: '<i class="fas fa-trash-alt"></i> 删除这条评论', act: 'del', danger: true },
    { label: '取消', act: 'cancel', cancel: true }
  ], function (act) {
    if (act !== 'del') return;
    confirmModal('删除评论', '确定删除这条评论吗？', function () {
      var p = momentsData.posts.find(function (x) { return x.id === postId; });
      if (p) p.comments = (p.comments || []).filter(function (c) { return c.id !== cmtId; });
      saveData();
      renderMoments();
    }, { danger: true });
  });
}

// ---------- 撰写弹窗（动态构建 DOM，参考 stickers.js 的动态 modal 写法） ----------
function openPostComposer() {
  var old = document.getElementById('moments-compose-modal');
  if (old) old.remove();
  _mComposeImages = [];

  var modal = document.createElement('div');
  modal.className = 'modal';
  modal.id = 'moments-compose-modal';
  modal.innerHTML =
    '<div class="modal-content m-compose">' +
      '<div class="modal-title"><i class="fas fa-camera-retro"></i><span>发布动态</span></div>' +
      '<textarea class="modal-textarea m-compose-text" id="m-compose-text" placeholder="这一刻的想法…"></textarea>' +
      '<div class="m-compose-imgs" id="m-compose-imgs"></div>' +
      '<div class="modal-buttons m-compose-btns">' +
        '<button type="button" class="modal-btn modal-btn-secondary" id="m-compose-cancel">取消</button>' +
        '<button type="button" class="modal-btn modal-btn-primary" id="m-compose-publish">发表</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(modal);
  modal.addEventListener('click', function (e) { if (e.target === modal) closePostComposer(); });

  var imgsBox = modal.querySelector('#m-compose-imgs');
  imgsBox.addEventListener('click', function (e) {
    var del = e.target.closest('.m-compose-del');
    if (del) {
      _mComposeImages.splice(Number(del.dataset.idx), 1);
      _renderComposeImgs();
      return;
    }
    if (e.target.closest('.m-compose-add')) {
      _pickMomentPhotos(9 - _mComposeImages.length, function (urls) {
        _mComposeImages = _mComposeImages.concat(urls).slice(0, 9);
        _renderComposeImgs();
      });
    }
  });

  modal.querySelector('#m-compose-cancel').onclick = closePostComposer;
  modal.querySelector('#m-compose-publish').onclick = publishCompose;

  _renderComposeImgs();
  showModal(modal, modal.querySelector('#m-compose-text'));
}

function _renderComposeImgs() {
  var box = document.getElementById('m-compose-imgs');
  if (!box) return;
  var html = '';
  _mComposeImages.forEach(function (src, i) {
    html += '<div class="m-compose-thumb">' +
      '<img src="' + escapeHtml(src) + '" alt="">' +
      '<span class="m-compose-del" data-idx="' + i + '"><i class="fas fa-times"></i></span>' +
    '</div>';
  });
  if (_mComposeImages.length < 9) {
    html += '<div class="m-compose-add"><i class="fas fa-plus"></i></div>';
  }
  box.innerHTML = html;
}

function closePostComposer() {
  var modal = document.getElementById('moments-compose-modal');
  if (modal) { hideModal(modal); modal.remove(); }
  _mComposeImages = [];
}

function publishCompose() {
  var ta = document.getElementById('m-compose-text');
  var text = ta ? ta.value.trim() : '';
  if (!text && !_mComposeImages.length) { toast('说点什么吧'); return; }
  var post = {
    id: _mUid('user'), type: 'user', contactId: _mContactId(),
    text: text, images: _mComposeImages.slice(),
    date: _mToday(), timestamp: Date.now(),
    userLiked: false, partnerLiked: false, pendingLikeTime: null, pendingLikeSilent: false,
    comments: [], pendingPartnerComment: null
  };
  momentsData.posts.unshift(post);
  saveData();
  renderMoments();
  closePostComposer();
  onUserPostCreated(post.id);
}

// ---------- 初始化 ----------
function initMoments() {
  var box = document.getElementById('moments-scroll');
  if (box && !box.dataset.bound) {
    box.dataset.bound = '1';

    box.addEventListener('click', function (e) {
      if (_mLongPressed) { _mLongPressed = false; return; }

      if (e.target.closest('[data-back-home]')) {
        // 从梦角资料页带过滤进来的 → 回梦角资料页；否则回主页。
        // 需阻止冒泡，避免 app.js 的全局 [data-back-home] 委托再跳一次主页
        e.stopPropagation();
        if (momentsFilterId) {
          renderMoments(null);              // 连带清掉 onlyPartner，避免污染全局朋友圈
          if (typeof renderContactInfo === 'function') { renderContactInfo(); showView('contactinfo'); }
          return;
        }
        showView('home');
        renderHome();
        return;
      }

      var act = e.target.closest('[data-act]');
      if (act) {
        var a = act.dataset.act, pid = act.dataset.pid;
        if (a === 'post') { openPostComposer(); return; }
        if (a === 'cover') { openCoverSheet(); return; }
        if (a === 'like') { toggleMomentLike(pid); return; }
        if (a === 'cmt') { openCommentInput(pid); return; }
        if (a === 'del-post') { openDeletePostSheet(pid); return; }
      }

      var img = e.target.closest('.m-pimg, .m-cimg');
      if (img) { openImageViewer(img.dataset.src); return; }
    });

    // 长按：自己的动态 / 自己的评论 → 删除入口
    box.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.m-pimg, .m-cimg')) return;
      var cmt = e.target.closest('.m-cmt[data-mine="1"]');
      var post = e.target.closest('.m-post[data-type="user"]');
      if (!cmt && !post) return;
      _mLongPressed = false;
      clearTimeout(_mPressTimer);
      _mPressTimer = setTimeout(function () {
        _mLongPressed = true;
        if (cmt) openDeleteCmtSheet(cmt.dataset.pid, cmt.dataset.cid);
        else openDeletePostSheet(post.dataset.pid);
      }, 550);
    });
    ['pointerup', 'pointercancel', 'pointerleave', 'pointermove'].forEach(function (ev) {
      box.addEventListener(ev, function () { clearTimeout(_mPressTimer); });
    });
  }

  // 每分钟检查（补赞/落评论/自动发动态）；首次进入立刻跑一次
  if (_momentsTimer) clearInterval(_momentsTimer);
  _momentsTimer = setInterval(checkMomentsStatus, 60 * 1000);
  checkMomentsStatus();
  // 给升级前发的梦角动态补上跨梦角互动（只补最近两条，避免刷屏）
  _injectRetroCross();
}
