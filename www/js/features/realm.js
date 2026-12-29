/* ============ 字卡传讯 · 灵境（塔罗 / 雷诺曼，仅抽牌不作解读） ============ */
/*
 * 数据：
 *   Storage 键 realmHistory：抽牌记录（最新在前，最多 50 条，随整机备份）
 *     [{ id, deck: 'tarot'|'lenormand', spreadId, question, at, cards: [{ id, rev }] }]
 *   牌面图片：img/realm/tarot/00.jpg ~ 77.jpg（Rider–Waite 1910 经典塔罗，公有领域）
 *            img/realm/lenormand/01.jpg ~ 36.jpg（经典小雷诺曼牌面，公有领域）
 *
 * 规则：选牌组与牌阵，可填一句所问，点「洗牌抽牌」一次抽完；
 *   塔罗每张牌各 50% 概率正位 / 逆位（逆位牌面翻转并标「逆位」），雷诺曼一律正位；
 *   只呈现牌面与牌位，不做任何解读。每次抽牌自动存一条记录，可回看、删除、清空。
 */
(function () {
  if (window.__KismetRealmLoaded) return;
  window.__KismetRealmLoaded = true;

  var KEY_HISTORY = 'realmHistory';
  var MAX_HISTORY = 50;
  var MAX_QUESTION = 120;
  var IMG_BASE = 'img/realm/';
  var SHUFFLE_MS = 820;
  var SHUFFLE_REDUCED_MS = 180;

  // ---------- 图标 ----------
  var ICON_SHUFFLE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h3.4c4.6 0 6.6 10 11.2 10H21"/><path d="M3 17h3.4c1.9 0 3.3-1.7 4.6-3.7M13 10.7C14.2 8.9 15.6 7 17.6 7H21"/><path d="M18.4 4.4L21 7l-2.6 2.6M18.4 14.4L21 17l-2.6 2.6"/></svg>';
  var ICON_HIST = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.6 12a8.4 8.4 0 1 0 2.4-5.9"/><path d="M3.6 4.6v4h4"/><path d="M12 7.6V12l3 2"/></svg>';
  var ICON_X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  var ICON_MOON = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M44 38.5A21 21 0 0 1 25.5 20a21 21 0 1 0 18.5 18.5z" fill="currentColor"/><path d="M45 8l1.7 4.3L51 14l-4.3 1.7L45 20l-1.7-4.3L39 14l4.3-1.7z" fill="currentColor"/><circle cx="55" cy="27" r="1.6" fill="currentColor"/></svg>';

  // ---------- 牌组数据 ----------
  var TAROT_MAJORS = [
    ['愚者', 'The Fool'], ['魔术师', 'The Magician'], ['女祭司', 'The High Priestess'], ['女皇', 'The Empress'],
    ['皇帝', 'The Emperor'], ['教皇', 'The Hierophant'], ['恋人', 'The Lovers'], ['战车', 'The Chariot'],
    ['力量', 'Strength'], ['隐士', 'The Hermit'], ['命运之轮', 'Wheel of Fortune'], ['正义', 'Justice'],
    ['倒吊人', 'The Hanged Man'], ['死神', 'Death'], ['节制', 'Temperance'], ['恶魔', 'The Devil'],
    ['高塔', 'The Tower'], ['星星', 'The Star'], ['月亮', 'The Moon'], ['太阳', 'The Sun'],
    ['审判', 'Judgement'], ['世界', 'The World']
  ];
  var TAROT_SUITS = [
    ['权杖', 'Wands', 22], ['圣杯', 'Cups', 36], ['宝剑', 'Swords', 50], ['星币', 'Pentacles', 64]
  ];
  var TAROT_RANKS = [
    ['王牌', 'Ace'], ['二', 'Two'], ['三', 'Three'], ['四', 'Four'], ['五', 'Five'], ['六', 'Six'], ['七', 'Seven'],
    ['八', 'Eight'], ['九', 'Nine'], ['十', 'Ten'], ['侍从', 'Page'], ['骑士', 'Knight'], ['王后', 'Queen'], ['国王', 'King']
  ];
  var LENORMAND = [
    ['骑士', 'Rider'], ['三叶草', 'Clover'], ['船', 'Ship'], ['房子', 'House'], ['树', 'Tree'], ['云', 'Clouds'],
    ['蛇', 'Snake'], ['棺材', 'Coffin'], ['花束', 'Bouquet'], ['镰刀', 'Scythe'], ['鞭子', 'Whip'], ['鸟', 'Birds'],
    ['孩子', 'Child'], ['狐狸', 'Fox'], ['熊', 'Bear'], ['星星', 'Stars'], ['鹳', 'Stork'], ['狗', 'Dog'],
    ['塔', 'Tower'], ['花园', 'Garden'], ['山', 'Mountain'], ['十字路口', 'Crossroads'], ['老鼠', 'Mice'], ['心', 'Heart'],
    ['戒指', 'Ring'], ['书', 'Book'], ['信', 'Letter'], ['男人', 'Man'], ['女人', 'Woman'], ['百合', 'Lilies'],
    ['太阳', 'Sun'], ['月亮', 'Moon'], ['钥匙', 'Key'], ['鱼', 'Fish'], ['锚', 'Anchor'], ['十字架', 'Cross']
  ];

  function buildDecks() {
    var tarot = [];
    TAROT_MAJORS.forEach(function (m, i) {
      tarot.push({ id: i, name: m[0], en: m[1], img: IMG_BASE + 'tarot/' + pad2(i) + '.jpg' });
    });
    TAROT_SUITS.forEach(function (suit) {
      TAROT_RANKS.forEach(function (rank, k) {
        var id = suit[2] + k;
        tarot.push({ id: id, name: suit[0] + rank[0], en: rank[1] + ' of ' + suit[1], img: IMG_BASE + 'tarot/' + pad2(id) + '.jpg' });
      });
    });
    var len = LENORMAND.map(function (m, i) {
      return { id: i, name: m[0], en: m[1], img: IMG_BASE + 'lenormand/' + pad2(i + 1) + '.jpg' };
    });
    return {
      tarot: { id: 'tarot', name: '塔罗', short: '塔罗', sub: 'Rider–Waite · 78 张', cards: tarot, reversals: true },
      lenormand: { id: 'lenormand', name: '雷诺曼', short: '雷诺曼', sub: '小雷诺曼 · 36 张', cards: len, reversals: false }
    };
  }
  var DECKS = buildDecks();
  var DECK_ORDER = ['tarot', 'lenormand'];

  // ---------- 牌阵数据 ----------
  // layout：single 单张 / row3 三张横排 / cross5 五张十字 / grid6 六张 3×2
  //        celtic 凯尔特十字 / row5 五张线性 / box9 九宫格
  var SPREADS = {
    tarot: [
      { id: 't1', name: '单张指引', n: 1, layout: 'single', positions: ['指引'], meta: '1 张 · 一张指引' },
      { id: 't3', name: '时间之流', n: 3, layout: 'row3', positions: ['过去', '现在', '未来'], meta: '3 张 · 过去 · 现在 · 未来' },
      { id: 't5', name: '五张十字', n: 5, layout: 'cross5', positions: ['现状', '阻碍', '助力', '过去', '未来'], meta: '5 张 · 现状 · 阻碍 · 助力 · 过去 · 未来' },
      { id: 't6', name: '六张关系', n: 6, layout: 'grid6', positions: ['你', '对方', '关系', '阻碍', '建议', '结果'], meta: '6 张 · 你 · 对方 · 关系 · 阻碍 · 建议 · 结果' },
      { id: 'tc', name: '凯尔特十字', n: 10, layout: 'celtic', positions: ['现状', '阻碍', '根基', '过去', '目标', '近期未来', '自身态度', '外界环境', '希望与恐惧', '结果'], meta: '10 张 · 十字六张 + 权杖四张' }
    ],
    lenormand: [
      { id: 'l1', name: '单张', n: 1, layout: 'single', positions: ['指引'], meta: '1 张 · 一张指引' },
      { id: 'l3', name: '三张线性', n: 3, layout: 'row3', positions: ['过去', '现在', '未来'], meta: '3 张 · 过去 · 现在 · 未来' },
      { id: 'l5', name: '五张线性', n: 5, layout: 'row5', positions: ['现状', '阻碍', '建议', '近期', '结果'], meta: '5 张 · 现状 · 阻碍 · 建议 · 近期 · 结果' },
      { id: 'l9', name: '九宫格', n: 9, layout: 'box9', positions: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], meta: '9 张 · 3×3，按抽牌顺序自左上至右下' }
    ]
  };

  // ---------- 状态 ----------
  var _bound = false;
  var _deckId = 'tarot';
  var _spreadId = SPREADS.tarot[0].id;
  var _question = '';
  var _result = null;            // 当前展示的抽牌结果
  var _resultFromHistory = false;
  var _drawing = false;
  var _drawSeq = 0;
  var _drawTimer = null;
  var _sheetEl = null;
  var _lightboxEl = null;
  var _delArmedId = null;
  var _delTimer = null;
  var _clearArmed = false;
  var _clearTimer = null;

  // ---------- 工具 ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function uid() {
    return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function prefersReducedMotion() {
    try {
      return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) { return false; }
  }
  function fmtTime(ts, full) {
    var d = new Date(Number(ts) || 0);
    if (isNaN(d.getTime())) return '';
    var now = new Date();
    var hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    var sameYear = d.getFullYear() === now.getFullYear();
    if (full) return (sameYear ? '' : d.getFullYear() + '年') + (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + hm;
    if (sameYear && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) return '今天 ' + hm;
    var y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (d.getFullYear() === y.getFullYear() && d.getMonth() === y.getMonth() && d.getDate() === y.getDate()) return '昨天 ' + hm;
    if (sameYear) return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + hm;
    return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + hm;
  }
  function normQuestion(s) {
    return String(s == null ? '' : s).replace(/\r\n?/g, '\n').trim().slice(0, MAX_QUESTION);
  }
  function findSpread(deckId, spreadId) {
    var list = SPREADS[deckId] || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === spreadId) return list[i];
    return null;
  }
  function currentSpread() {
    return findSpread(_deckId, _spreadId) || SPREADS[_deckId][0];
  }

  // ---------- 随机 ----------
  // 优先用 crypto 做无偏随机；拿不到时退回 Math.random
  function randBelow(n) {
    n = Math.floor(n);
    if (n <= 1) return 0;
    try {
      var c = window.crypto || window.msCrypto;
      if (c && c.getRandomValues) {
        var limit = Math.floor(0x100000000 / n) * n;
        var buf = new Uint32Array(1);
        var v;
        do { c.getRandomValues(buf); v = buf[0]; } while (v >= limit);
        return v % n;
      }
    } catch (e) {}
    return Math.floor(Math.random() * n);
  }
  function buildDraw(deck, spread, question) {
    var idx = [];
    for (var i = 0; i < deck.cards.length; i++) idx.push(i);
    // Fisher–Yates 洗牌
    for (var k = idx.length - 1; k > 0; k--) {
      var j = randBelow(k + 1);
      var t = idx[k]; idx[k] = idx[j]; idx[j] = t;
    }
    var cards = [];
    for (var m = 0; m < spread.n; m++) {
      cards.push({ id: idx[m], rev: deck.reversals ? randBelow(2) === 1 : false });
    }
    return {
      id: uid(),
      deck: deck.id,
      spreadId: spread.id,
      question: normQuestion(question),
      at: Date.now(),
      cards: cards
    };
  }

  // ---------- 记录存取 ----------
  function loadHistory() {
    var raw;
    try { raw = Storage.get(KEY_HISTORY); } catch (e) { raw = null; }
    if (!Array.isArray(raw)) return [];
    var out = [];
    for (var i = 0; i < raw.length && out.length < MAX_HISTORY; i++) {
      var e = raw[i];
      if (!e || typeof e !== 'object') continue;
      var deck = DECKS[e.deck];
      if (!deck) continue;
      var sp = findSpread(e.deck, e.spreadId);
      if (!sp || !Array.isArray(e.cards) || e.cards.length !== sp.n) continue;
      var seen = {};
      var cards = [];
      var ok = true;
      for (var k = 0; k < e.cards.length; k++) {
        var c = e.cards[k];
        if (!c || typeof c.id !== 'number' || c.id % 1 !== 0 || c.id < 0 || c.id >= deck.cards.length || seen[c.id]) { ok = false; break; }
        seen[c.id] = 1;
        cards.push({ id: c.id, rev: deck.reversals ? !!c.rev : false });
      }
      if (!ok) continue;
      out.push({
        id: String(e.id || ('r' + i)),
        deck: deck.id,
        spreadId: sp.id,
        question: typeof e.question === 'string' ? normQuestion(e.question) : '',
        at: Number(e.at) || Date.now(),
        cards: cards
      });
    }
    return out;
  }
  function saveHistory(entry) {
    var list = loadHistory();
    list.unshift(entry);
    try { Storage.set(KEY_HISTORY, list.slice(0, MAX_HISTORY)); } catch (e) {}
  }
  function removeHistoryEntry(id) {
    var list = loadHistory().filter(function (e) { return e.id !== id; });
    try { Storage.set(KEY_HISTORY, list); } catch (e) {}
  }

  // ---------- 弹层（抽牌记录） ----------
  function closeSheet() {
    clearTimeout(_delTimer); clearTimeout(_clearTimer);
    _delTimer = null; _clearTimer = null;
    _delArmedId = null; _clearArmed = false;
    if (_sheetEl && _sheetEl.parentNode) _sheetEl.parentNode.removeChild(_sheetEl);
    _sheetEl = null;
  }
  function ensureSheet(kind) {
    if (_sheetEl && _sheetEl._kind === kind) return _sheetEl;
    closeSheet();
    var wrap = document.createElement('div');
    wrap.className = 'app-overlay open';
    wrap.id = 'realm-sheet';
    wrap.innerHTML = '<div class="app-sheet rm-sheet" role="dialog" aria-modal="true" aria-label="抽牌记录">' +
      '<div class="rm-sheet-body"></div></div>';
    document.body.appendChild(wrap);
    _sheetEl = wrap;
    wrap._kind = kind;
    wrap._body = wrap.querySelector('.rm-sheet-body');
    wrap.addEventListener('click', function (e) {
      if (e.target === wrap) { closeSheet(); return; }
      var el = e.target.closest('[data-act]');
      if (!el) return;
      var act = el.dataset.act;
      if (act === 'sheetClose') closeSheet();
      else if (act === 'viewHist') viewHistoryEntry(el.dataset.id);
      else if (act === 'delHist') tapDeleteHistory(el.dataset.id);
      else if (act === 'clearHist') tapClearHistory();
    });
    return wrap;
  }
  function historySummary(e) {
    var deck = DECKS[e.deck];
    var sp = findSpread(e.deck, e.spreadId);
    return e.cards.map(function (c, i) {
      var cd = deck.cards[c.id];
      var rev = c.rev ? '（逆）' : '';
      if (sp.layout === 'box9') return cd.name + rev;
      return sp.positions[i] + ' ' + cd.name + rev;
    }).join(' · ');
  }
  function renderHistoryBody() {
    if (!_sheetEl) return;
    var body = _sheetEl._body;
    var sheetEl = _sheetEl.querySelector('.app-sheet');
    var prevTop = sheetEl ? sheetEl.scrollTop : 0;
    var list = loadHistory();
    var h = '<div class="rm-sheet-head">' +
      '<div><div class="rm-sheet-title">抽牌记录</div>' +
      '<div class="rm-sheet-sub">最近 50 次 · 仅保存在本机' + (list.length ? ' · 共 ' + list.length + ' 条' : '') + '</div></div>' +
      '<button type="button" class="rm-icon-btn" data-act="sheetClose" aria-label="关闭">' + ICON_X + '</button>' +
    '</div>';
    if (!list.length) {
      h += '<div class="app-empty rm-hist-empty">' + ICON_MOON +
        '<div>还没有抽牌记录</div>' +
        '<div class="rm-hist-empty-sub">抽一次牌，就会留在这里</div>' +
      '</div>';
    } else {
      h += '<div class="rm-hist-list">';
      list.forEach(function (e) {
        var deck = DECKS[e.deck];
        var sp = findSpread(e.deck, e.spreadId);
        var armed = _delArmedId === e.id;
        h += '<div class="rm-hist">' +
          '<button type="button" class="rm-hist-main" data-act="viewHist" data-id="' + esc(e.id) + '">' +
            '<span class="rm-hist-top">' +
              '<span class="rm-pill">' + esc(deck.short) + '</span>' +
              '<span class="rm-hist-spread">' + esc(sp.name) + '</span>' +
              '<span class="rm-hist-time">' + esc(fmtTime(e.at, false)) + '</span>' +
            '</span>' +
            (e.question ? '<span class="rm-hist-q">' + esc(e.question) + '</span>' : '') +
            '<span class="rm-hist-cards">' + esc(historySummary(e)) + '</span>' +
          '</button>' +
          '<button type="button" class="rm-hist-del' + (armed ? ' is-armed' : '') + '" data-act="delHist" data-id="' + esc(e.id) + '" aria-label="' + (armed ? '再点一次确认删除' : '删除这条记录') + '">' + (armed ? '确认' : '删除') + '</button>' +
        '</div>';
      });
      h += '</div>';
      h += '<button type="button" class="rm-clear' + (_clearArmed ? ' is-armed' : '') + '" data-act="clearHist">' +
        (_clearArmed ? '再点一次，清空全部记录' : '清空全部记录') + '</button>';
    }
    body.innerHTML = h;
    if (sheetEl) sheetEl.scrollTop = prevTop;
  }
  function openHistorySheet() {
    clearTimeout(_delTimer); clearTimeout(_clearTimer);
    _delTimer = null; _clearTimer = null;
    _delArmedId = null; _clearArmed = false;
    ensureSheet('history');
    renderHistoryBody();
    var sheetEl = _sheetEl && _sheetEl.querySelector('.app-sheet');
    if (sheetEl) sheetEl.scrollTop = 0;
  }
  function tapDeleteHistory(id) {
    if (!id) return;
    if (_delArmedId === id) {
      clearTimeout(_delTimer); _delTimer = null;
      _delArmedId = null; _clearArmed = false;
      removeHistoryEntry(id);
      renderHistoryBody();
      return;
    }
    _delArmedId = id;
    _clearArmed = false;
    clearTimeout(_clearTimer); _clearTimer = null;
    clearTimeout(_delTimer);
    _delTimer = setTimeout(function () {
      _delTimer = null;
      if (_delArmedId !== id) return;
      _delArmedId = null;
      if (_sheetEl && _sheetEl._kind === 'history') renderHistoryBody();
    }, 2600);
    renderHistoryBody();
  }
  function tapClearHistory() {
    if (!loadHistory().length) return;
    if (_clearArmed) {
      clearTimeout(_clearTimer); _clearTimer = null;
      _clearArmed = false; _delArmedId = null;
      try { Storage.set(KEY_HISTORY, []); } catch (e) {}
      renderHistoryBody();
      if (typeof toast === 'function') toast('抽牌记录已清空');
      return;
    }
    _clearArmed = true;
    _delArmedId = null;
    clearTimeout(_delTimer); _delTimer = null;
    clearTimeout(_clearTimer);
    _clearTimer = setTimeout(function () {
      _clearTimer = null;
      if (!_clearArmed) return;
      _clearArmed = false;
      if (_sheetEl && _sheetEl._kind === 'history') renderHistoryBody();
    }, 3000);
    renderHistoryBody();
  }
  function viewHistoryEntry(id) {
    var list = loadHistory();
    var hit = null;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) { hit = list[i]; break; }
    if (!hit) { renderHistoryBody(); return; }
    closeSheet();
    _deckId = hit.deck;
    _spreadId = hit.spreadId;
    _question = hit.question || '';
    _result = hit;
    _resultFromHistory = true;
    render();
    scrollToResult();
  }

  // ---------- 大图预览 ----------
  function closeLightbox() {
    if (_lightboxEl && _lightboxEl.parentNode) _lightboxEl.parentNode.removeChild(_lightboxEl);
    _lightboxEl = null;
  }
  function openLightbox(ci) {
    if (!_result) return;
    var r = _result;
    var deck = DECKS[r.deck];
    var sp = findSpread(r.deck, r.spreadId);
    if (!deck || !sp || !r.cards[ci]) return;
    var card = r.cards[ci];
    var cd = deck.cards[card.id];
    var rev = deck.reversals && !!card.rev;
    closeLightbox();
    var el = document.createElement('div');
    el.className = 'rm-lightbox';
    el.id = 'realm-lightbox';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.innerHTML = '<div class="rm-lb-inner">' +
      '<div class="rm-lb-pos">' + esc(deck.name + ' · ' + sp.name + ' · ' + sp.positions[ci]) + '</div>' +
      '<div class="rm-lb-card' + (deck.id === 'lenormand' ? ' is-lenormand' : '') + (rev ? ' is-rev' : '') + '">' +
        '<img src="' + cd.img + '" alt="' + esc(cd.name + (rev ? '（逆位）' : '')) + '" draggable="false">' +
        (rev ? '<span class="rm-rev-badge">逆位</span>' : '') +
      '</div>' +
      '<div class="rm-lb-name">' + esc(cd.name) +
        (deck.reversals ? '<span class="rm-lb-orient' + (rev ? ' is-rev' : '') + '">' + (rev ? '逆位' : '正位') + '</span>' : '') +
      '</div>' +
      '<div class="rm-lb-en">' + esc(cd.en) + '</div>' +
      '<button type="button" class="rm-lb-close" data-act="lbClose">关闭</button>' +
    '</div>';
    document.body.appendChild(el);
    _lightboxEl = el;
    el.addEventListener('click', function (e) {
      if (e.target === el || (e.target.closest && e.target.closest('.rm-lb-close'))) closeLightbox();
    });
    var img = el.querySelector('img');
    if (img) img.addEventListener('error', function () {
      var host = el.querySelector('.rm-lb-card');
      if (host) host.classList.add('is-missing');
      img.style.visibility = 'hidden';
    });
  }

  // ---------- 页面渲染 ----------
  function renderHero() {
    return '<section class="rm-hero">' +
      '<div class="rm-hero-main">' +
        '<div class="rm-hero-kicker">TAROT · LENORMAND</div>' +
        '<div class="rm-hero-title">此刻的牌面</div>' +
        '<div class="rm-hero-sub">选一副牌，静心抽牌。灵境只呈现牌面，不作解读。</div>' +
      '</div>' +
      '<div class="rm-hero-moon" aria-hidden="true">' + ICON_MOON + '</div>' +
    '</section>';
  }

  function renderPanel(deck, spread) {
    var deckBtns = DECK_ORDER.map(function (id) {
      var d = DECKS[id];
      var on = id === _deckId;
      return '<button type="button" class="rm-deck' + (on ? ' on' : '') + '" data-act="deck" data-deck="' + id + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        '<span class="rm-deck-name">' + esc(d.name) + '</span>' +
        '<span class="rm-deck-sub">' + esc(d.sub) + '</span>' +
      '</button>';
    }).join('');
    var chips = SPREADS[_deckId].map(function (sp) {
      var on = sp.id === _spreadId;
      return '<button type="button" class="app-chip rm-spread' + (on ? ' on' : '') + '" data-act="spread" data-spread="' + esc(sp.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        '<span>' + esc(sp.name) + '</span><span class="rm-chip-n">' + sp.n + '</span>' +
      '</button>';
    }).join('');
    return '<section class="app-card rm-panel">' +
      '<div class="rm-field">' +
        '<div class="rm-label">牌组</div>' +
        '<div class="rm-decks" role="group" aria-label="选择牌组">' + deckBtns + '</div>' +
      '</div>' +
      '<div class="rm-field">' +
        '<div class="rm-label">牌阵</div>' +
        '<div class="app-chips rm-spreads" role="group" aria-label="选择牌阵">' + chips + '</div>' +
        '<div class="rm-spread-meta">' + esc(spread.meta) + '</div>' +
      '</div>' +
      '<div class="rm-field">' +
        '<div class="rm-label-row">' +
          '<label class="rm-label" for="realm-question">所问（可不填）</label>' +
          '<span class="rm-q-count" id="realm-q-count">0/' + MAX_QUESTION + '</span>' +
        '</div>' +
        '<textarea id="realm-question" class="app-textarea rm-question" rows="2" maxlength="' + MAX_QUESTION + '" placeholder="把想问的事写在这里，也可以留空"></textarea>' +
      '</div>' +
      '<div class="rm-shuffle" id="realm-shuffle" aria-hidden="true"></div>' +
      '<button type="button" class="app-btn primary rm-draw-btn" id="realm-draw-btn" data-act="draw">' +
        ICON_SHUFFLE + '<span>洗牌抽牌</span>' +
      '</button>' +
      '<div class="rm-panel-note">塔罗随机正逆位，逆位牌会翻转并标注 · 雷诺曼一律正位</div>' +
    '</section>';
  }

  function faceHtml(r, deck, ci, extraClass) {
    var card = r.cards[ci];
    var cd = deck.cards[card.id];
    var rev = deck.reversals && !!card.rev;
    return '<div class="rm-face' + (rev ? ' is-rev' : '') + (extraClass ? ' ' + extraClass : '') + '" data-ci="' + ci + '" role="button" tabindex="0" aria-label="' + esc('查看大图：' + cd.name + (rev ? '（逆位）' : '')) + '">' +
      '<img src="' + cd.img + '" alt="' + esc(cd.name + (rev ? '（逆位）' : '')) + '" loading="lazy" decoding="async" draggable="false">' +
      (rev ? '<span class="rm-rev-badge">逆位</span>' : '') +
    '</div>';
  }

  function cellHtml(r, deck, sp, ci, area) {
    var cd = deck.cards[r.cards[ci].id];
    return '<div class="rm-cell"' + (area ? ' data-area="' + area + '"' : '') + '>' +
      '<div class="rm-pos">' + esc(sp.positions[ci]) + '</div>' +
      faceHtml(r, deck, ci, '') +
      '<div class="rm-cname">' + esc(cd.name) + '</div>' +
    '</div>';
  }

  function celticCrossCell(r, deck) {
    var d0 = deck.cards[r.cards[0].id];
    var d1 = deck.cards[r.cards[1].id];
    var r0 = deck.reversals && !!r.cards[0].rev;
    var r1 = deck.reversals && !!r.cards[1].rev;
    return '<div class="rm-cell rm-cc-cross" data-area="cross">' +
      '<div class="rm-cross">' +
        '<div class="rm-cross-a">' + faceHtml(r, deck, 0, '') + '</div>' +
        '<div class="rm-cross-b">' + faceHtml(r, deck, 1, '') + '</div>' +
      '</div>' +
      '<div class="rm-cross-caps">' +
        '<div class="rm-cross-cap"><b>1</b>现状·' + esc(d0.name) + (r0 ? '<i>逆</i>' : '') + '</div>' +
        '<div class="rm-cross-cap"><b>2</b>阻碍·' + esc(d1.name) + (r1 ? '<i>逆</i>' : '') + '</div>' +
      '</div>' +
    '</div>';
  }

  function renderLayout(r, deck, sp) {
    var h = '';
    var i;
    if (sp.layout === 'single' || sp.layout === 'row3' || sp.layout === 'grid6' || sp.layout === 'row5' || sp.layout === 'box9') {
      for (i = 0; i < sp.n; i++) h += cellHtml(r, deck, sp, i, '');
      return h;
    }
    if (sp.layout === 'cross5') {
      // 上 3=助力 / 左 4=过去 / 中 1=现状 / 右 5=未来 / 下 2=阻碍
      return cellHtml(r, deck, sp, 2, 'top') +
        cellHtml(r, deck, sp, 3, 'left') +
        cellHtml(r, deck, sp, 0, 'center') +
        cellHtml(r, deck, sp, 4, 'right') +
        cellHtml(r, deck, sp, 1, 'bottom');
    }
    if (sp.layout === 'celtic') {
      h += '<div class="rm-cell rm-cc-c5">' + cellInner(r, deck, sp, 4) + '</div>';
      h += '<div class="rm-cell rm-cc-c4">' + cellInner(r, deck, sp, 3) + '</div>';
      h += celticCrossCell(r, deck);
      h += '<div class="rm-cell rm-cc-c6">' + cellInner(r, deck, sp, 5) + '</div>';
      h += '<div class="rm-cell rm-cc-c3">' + cellInner(r, deck, sp, 2) + '</div>';
      h += '<div class="rm-cell rm-cc-c10">' + cellInner(r, deck, sp, 9) + '</div>';
      h += '<div class="rm-cell rm-cc-c9">' + cellInner(r, deck, sp, 8) + '</div>';
      h += '<div class="rm-cell rm-cc-c8">' + cellInner(r, deck, sp, 7) + '</div>';
      h += '<div class="rm-cell rm-cc-c7">' + cellInner(r, deck, sp, 6) + '</div>';
      h += '<div class="rm-cc-mark" aria-hidden="true"><span>CELTIC CROSS</span></div>';
      return h;
    }
    return h;
  }
  function cellInner(r, deck, sp, ci) {
    var cd = deck.cards[r.cards[ci].id];
    return '<div class="rm-pos">' + esc(sp.positions[ci]) + '</div>' +
      faceHtml(r, deck, ci, '') +
      '<div class="rm-cname">' + esc(cd.name) + '</div>';
  }

  function renderResult(r) {
    var deck = DECKS[r.deck];
    var sp = findSpread(r.deck, r.spreadId);
    if (!deck || !sp || !r.cards) return '';
    var isHist = _resultFromHistory && _result && r.id === _result.id;
    var h = '<section class="app-card rm-result" id="realm-result" data-rid="' + esc(r.id) + '">' +
      '<div class="rm-res-head">' +
        '<div class="rm-res-titles">' +
          '<div class="rm-res-title">' + esc(deck.name) + ' · ' + esc(sp.name) + '</div>' +
          '<div class="rm-res-time">' + esc(fmtTime(r.at, true)) + '</div>' +
        '</div>' +
        '<span class="rm-res-tag' + (isHist ? '' : ' is-new') + '">' + (isHist ? '历史回看' : '本次抽牌') + '</span>' +
      '</div>';
    if (r.question) {
      h += '<div class="rm-res-q"><span class="rm-res-q-k">所问</span><span class="rm-res-q-v">' + esc(r.question) + '</span></div>';
    }
    h += '<div class="rm-cards rm-layout-' + sp.layout + '" data-deck="' + esc(deck.id) + '">' + renderLayout(r, deck, sp) + '</div>';
    if (sp.layout === 'box9') {
      h += '<div class="rm-grid-note">按抽牌顺序，自左上至右下排列</div>';
    }
    h += '</section>';
    return h;
  }

  function render() {
    var body = document.getElementById('realm-body');
    if (!body) return;
    var deck = DECKS[_deckId] || DECKS.tarot;
    var spread = currentSpread();
    var h = renderHero() + renderPanel(deck, spread);
    if (_result) h += renderResult(_result);
    h += '<div class="rm-foot">' +
      '<button type="button" class="rm-foot-hist" data-act="history">' + ICON_HIST + '<span>抽牌记录</span></button>' +
      '<span class="rm-foot-note">只呈现牌面，不作解读 · 记录仅存本机</span>' +
    '</div>';
    body.innerHTML = h;
    var ta = document.getElementById('realm-question');
    if (ta) ta.value = _question;
    updateQCount();
    wireResultImages();
  }

  function updateQCount() {
    var ta = document.getElementById('realm-question');
    var c = document.getElementById('realm-q-count');
    if (ta && c) c.textContent = ta.value.length + '/' + MAX_QUESTION;
  }
  function wireResultImages() {
    var imgs = document.querySelectorAll('#realm-result img');
    Array.prototype.forEach.call(imgs, function (img) {
      img.addEventListener('error', function () {
        var host = img.closest ? img.closest('.rm-face') : null;
        if (host) host.classList.add('is-missing');
        img.style.visibility = 'hidden';
      });
    });
  }

  // ---------- 交互 ----------
  function cancelDraw() {
    if (_drawTimer) { clearTimeout(_drawTimer); _drawTimer = null; }
    _drawSeq++;
    _drawing = false;
  }
  function setDeck(id) {
    if (!DECKS[id] || id === _deckId) return;
    cancelDraw();
    _deckId = id;
    _spreadId = SPREADS[id][0].id;
    render();
  }
  function setSpread(id) {
    if (id === _spreadId) return;
    var sp = findSpread(_deckId, id);
    if (!sp) return;
    cancelDraw();
    _spreadId = id;
    render();
  }
  function shuffleBacksHtml() {
    var h = '';
    for (var i = 0; i < 5; i++) h += '<span class="rm-back"></span>';
    return h;
  }
  function scrollToResult() {
    requestAnimationFrame(function () {
      var rc = document.getElementById('realm-result');
      if (!rc) return;
      var reduced = prefersReducedMotion();
      try { rc.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' }); }
      catch (e) { rc.scrollIntoView(); }
    });
  }
  function doDraw() {
    if (_drawing) return;
    var ta = document.getElementById('realm-question');
    if (ta) _question = ta.value;
    var deck = DECKS[_deckId];
    var spread = currentSpread();
    if (!deck || !spread) return;
    _drawing = true;
    var seq = ++_drawSeq;
    var btn = document.getElementById('realm-draw-btn');
    var strip = document.getElementById('realm-shuffle');
    if (btn) {
      btn.disabled = true;
      btn.classList.add('is-shuffling');
      var lbl = btn.querySelector('span');
      if (lbl) lbl.textContent = '洗牌中…';
    }
    if (strip) {
      strip.classList.add('on');
      strip.innerHTML = shuffleBacksHtml();
    }
    var question = _question;
    var delay = prefersReducedMotion() ? SHUFFLE_REDUCED_MS : SHUFFLE_MS;
    _drawTimer = setTimeout(function () {
      _drawTimer = null;
      if (seq !== _drawSeq) return;
      _drawing = false;
      var res = buildDraw(deck, spread, question);
      _result = res;
      _resultFromHistory = false;
      saveHistory(res);
      render();
      scrollToResult();
    }, delay);
  }
  function goBack() {
    cancelDraw();
    closeSheet();
    closeLightbox();
    showView('home');
    if (typeof renderHome === 'function') renderHome();
  }

  function bind() {
    if (_bound) return;
    _bound = true;
    var back = document.getElementById('realm-back-btn');
    if (back) back.addEventListener('click', goBack);
    var hist = document.getElementById('realm-history-btn');
    if (hist) hist.addEventListener('click', openHistorySheet);
    var body = document.getElementById('realm-body');
    if (body) {
      body.addEventListener('click', function (e) {
        var face = e.target.closest ? e.target.closest('#realm-result [data-ci]') : null;
        if (face) { openLightbox(Number(face.dataset.ci)); return; }
        var el = e.target.closest ? e.target.closest('[data-act]') : null;
        if (!el) return;
        var act = el.dataset.act;
        if (act === 'deck') setDeck(el.dataset.deck);
        else if (act === 'spread') setSpread(el.dataset.spread);
        else if (act === 'draw') doDraw();
        else if (act === 'history') openHistorySheet();
      });
      body.addEventListener('input', function (e) {
        var t = e.target;
        if (t && t.id === 'realm-question') {
          if (t.value.length > MAX_QUESTION) t.value = t.value.slice(0, MAX_QUESTION);
          _question = t.value;
          updateQCount();
        }
      });
      body.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        var face = e.target.closest ? e.target.closest('#realm-result [data-ci]') : null;
        if (face) { e.preventDefault(); openLightbox(Number(face.dataset.ci)); }
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (_lightboxEl) { closeLightbox(); return; }
      if (_sheetEl) closeSheet();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind);
  } else {
    bind();
  }

  window.RealmApp = {
    onShow: function () {
      bind();
      cancelDraw();
      closeSheet();
      closeLightbox();
      _deckId = 'tarot';
      _spreadId = SPREADS.tarot[0].id;
      _question = '';
      _result = null;
      _resultFromHistory = false;
      render();
    },
    render: render,
    // 供测试 / 备份核对使用
    _history: loadHistory,
    _decks: DECKS,
    _spreads: SPREADS
  };
})();
