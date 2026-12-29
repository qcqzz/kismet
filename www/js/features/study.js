/* ============ 字卡传讯 · 书房（TXT 导入 / 阅读 / 批注 / 感想 / 梦角评鉴） ============ */
/*
 * 数据：
 *   Storage 键 studyBooks：书架元数据列表
 *     [{ id, title, sourceName, charCount, paraCount, pages, addedAt, lastReadAt,
 *        progress: { page }, recommended: { [contactId]: { name, at, rating, notes:[{id,para,text,cards,at}] } },
 *        notes: [{ id, para, text, at }], reflection, reflectionAt }]
 *   IndexedDB 库 kismet_study / books：书籍正文 { paragraphs: [...], chars, at }
 *
 * 规则：共享书架；推荐后梦角给 10 分制评分，并从该梦角的字卡池（poolFor）随机抽 1~2 句，
 * 写到随机段落的批注里；我的批注挂段落，感想按整本书写。
 */
(function () {
  if (window.__KismetStudyLoaded) return;
  window.__KismetStudyLoaded = true;

  var KEY_BOOKS = 'studyBooks';
  var DB_NAME = 'kismet_study';
  var STORE = 'books';
  var PAGE_CHARS = 560;          // 阅读分页：每页大致字数（至少一段）
  var MAX_TXT_SIZE = 8 * 1024 * 1024;
  var RATING_MIN = 6.0, RATING_MAX = 10.0;
  var DREAM_NOTES_MIN = 2, DREAM_NOTES_MAX = 3;
  var MAX_PARA_LEN = 900;        // 单行超过这个长度按句拆段

  var _bound = false;
  var _screen = 'shelf';         // shelf | detail | reader
  var _detailId = null;
  var _reader = null;            // { id, title, paragraphs, pages, page }
  var _sheetEl = null;
  var _fileInput = null;
  var _openSeq = 0;

  // ---------- 工具 ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function uid(prefix) {
    return (prefix || 'id') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtDate(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    var y = d.getFullYear(), now = new Date().getFullYear();
    var md = (d.getMonth() + 1) + '月' + d.getDate() + '日';
    return y === now ? md : y + '年' + md;
  }
  function fmtChars(n) {
    n = Number(n) || 0;
    if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + ' 万字';
    return n + ' 字';
  }
  function firstChar(title) {
    var s = String(title || '').trim();
    if (!s) return '书';
    try { return Array.from(s)[0]; } catch (e) { return s.charAt(0); }
  }

  // ---------- 元数据存取 ----------
  function getBooks() {
    var v = Storage.get(KEY_BOOKS);
    return Array.isArray(v) ? v : [];
  }
  function saveBooks(list) { Storage.set(KEY_BOOKS, list || []); }
  function findBook(id) {
    var list = getBooks();
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
  }
  function progressPercent(b) {
    if (!b || !b.lastReadAt) return 0;
    var pages = Number(b.pages) || 0;
    var page = (b.progress && Number(b.progress.page)) || 0;
    if (pages <= 1) return 100;
    if (page >= pages - 1) return 100;
    return Math.max(0, Math.min(99, Math.round(page / (pages - 1) * 100)));
  }

  // ---------- 正文 IndexedDB ----------
  var _dbPromise = null;
  function openDB() {
    if (_dbPromise) return _dbPromise;
    _dbPromise = new Promise(function (resolve, reject) {
      if (typeof indexedDB === 'undefined') { reject(new Error('当前环境不支持书籍存储')); return; }
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onblocked = function () { reject(new Error('书籍库被其他页面占用，请关掉多余的窗口')); };
      req.onsuccess = function () {
        var db = req.result;
        db.onversionchange = function () {
          try { db.close(); } catch (e) {}
          if (_dbPromise) _dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = function () { reject(req.error || new Error('书籍库打开失败')); };
    });
    _dbPromise.catch(function () { _dbPromise = null; });
    return _dbPromise;
  }
  function idbDo(mode, fn) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx, store, req, result;
        try {
          tx = db.transaction(STORE, mode);
          store = tx.objectStore(STORE);
          req = fn(store);
        } catch (e) { reject(e); return; }
        if (req) req.onsuccess = function () { result = req.result; };
        tx.oncomplete = function () { resolve(result); };
        tx.onerror = function () { reject(tx.error || new Error('书籍库读写失败')); };
        tx.onabort = function () { reject(tx.error || new Error('书籍库写入被中止')); };
      });
    });
  }
  function putBookText(id, paragraphs, chars) {
    return idbDo('readwrite', function (store) {
      return store.put({ paragraphs: paragraphs, chars: chars || 0, at: Date.now() }, id);
    });
  }
  function loadBookText(id) {
    return idbDo('readonly', function (store) { return store.get(id); });
  }
  function deleteBookText(id) {
    return idbDo('readwrite', function (store) { return store.delete(id); });
  }

  // ---------- TXT 解码 / 分段 / 分页 ----------
  function decodeBuffer(buf) {
    var bytes = new Uint8Array(buf);
    if (typeof TextDecoder === 'undefined') {
      var bin = '';
      for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      try { return decodeURIComponent(escape(bin)); } catch (e) { return bin; }
    }
    if (bytes.length >= 2) {
      if (bytes[0] === 0xFF && bytes[1] === 0xFE) {
        try { return new TextDecoder('utf-16le').decode(buf); } catch (e) {}
      }
      if (bytes[0] === 0xFE && bytes[1] === 0xFF) {
        try { return new TextDecoder('utf-16be').decode(buf); } catch (e) {}
      }
    }
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
    catch (e) {
      try { return new TextDecoder('gb18030').decode(buf); }
      catch (e2) {
        try { return new TextDecoder('gbk').decode(buf); }
        catch (e3) { return new TextDecoder('utf-8').decode(buf); }
      }
    }
  }

  function splitLongLine(line, max) {
    var out = [], start = 0, lastBreak = -1;
    for (var i = 0; i < line.length; i++) {
      var ch = line.charAt(i);
      if ('。！？!?…；;'.indexOf(ch) >= 0) lastBreak = i + 1;
      if (i - start + 1 >= max) {
        var end = (lastBreak > start + Math.floor(max * 0.4)) ? lastBreak : i + 1;
        out.push(line.slice(start, end).trim());
        start = end;
        lastBreak = -1;
      }
    }
    if (start < line.length) out.push(line.slice(start).trim());
    return out.filter(function (s) { return !!s; });
  }

  function splitParagraphs(raw) {
    var text = String(raw || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
    var lines = text.split('\n');
    var paras = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].replace(/^[\s\u3000]+/, '').replace(/[\s\u3000]+$/, '').replace(/[ \t]+/g, ' ');
      if (!line) continue;
      if (line.length > MAX_PARA_LEN) {
        var chunks = splitLongLine(line, 560);
        for (var j = 0; j < chunks.length; j++) paras.push(chunks[j]);
      } else {
        paras.push(line);
      }
    }
    return paras;
  }

  function paginate(paragraphs) {
    var pages = [];
    var cur = { start: 0, end: 0, chars: 0 };
    for (var i = 0; i < paragraphs.length; i++) {
      var len = paragraphs[i].length;
      if (cur.end > cur.start && cur.chars + len > PAGE_CHARS) {
        pages.push(cur);
        cur = { start: i, end: i, chars: 0 };
      }
      cur.end = i + 1;
      cur.chars += len;
    }
    if (cur.end > cur.start || !pages.length) pages.push(cur);
    return pages;
  }
  function pageOfPara(pages, paraIdx) {
    for (var i = 0; i < pages.length; i++) {
      if (paraIdx >= pages[i].start && paraIdx < pages[i].end) return i;
    }
    return 0;
  }

  // ---------- 梦角 & 字卡池 ----------
  function contactById(cid) {
    if (typeof memberById === 'function') {
      var c = memberById(cid);
      if (c) return c;
    }
    if (typeof contacts !== 'undefined' && Array.isArray(contacts)) {
      for (var i = 0; i < contacts.length; i++) if (contacts[i] && contacts[i].id === cid) return contacts[i];
    }
    return null;
  }
  function isGroup(c) { return !!(c && c.type === 'group'); }
  function avatarUrl(c) {
    var src = '';
    try { if (c && typeof contactAvatar === 'function') src = contactAvatar(c) || ''; } catch (e) {}
    return src || (typeof DREAM_AVATAR_PLACEHOLDER !== 'undefined' ? DREAM_AVATAR_PLACEHOLDER : '');
  }
  function avatarFor(cid, rec) {
    var c = contactById(cid);
    if (c) return avatarUrl(c);
    return (rec && rec.avatar) || (typeof DREAM_AVATAR_PLACEHOLDER !== 'undefined' ? DREAM_AVATAR_PLACEHOLDER : '');
  }
  function nameFor(cid, rec) {
    var c = contactById(cid);
    return (c && c.name) || (rec && rec.name) || '梦角';
  }

  function cleanPool(cid) {
    var pool = [];
    try { pool = (typeof poolFor === 'function' ? poolFor(cid) : []) || []; } catch (e) { pool = []; }
    var seen = {}, out = [];
    for (var i = 0; i < pool.length; i++) {
      var t = String(pool[i] == null ? '' : pool[i]).trim();
      if (!t || seen[t]) continue;
      seen[t] = 1;
      out.push(t);
    }
    return out;
  }
  function poolCount(cid) { return cleanPool(cid).length; }

  function pickCards(pool) {
    if (!pool.length) return [];
    var want = pool.length === 1 ? 1 : (Math.random() < 0.5 ? 1 : 2);
    var idx = [];
    for (var i = 0; i < pool.length; i++) idx.push(i);
    for (var j = idx.length - 1; j > 0; j--) {
      var k = Math.floor(Math.random() * (j + 1));
      var tmp = idx[j]; idx[j] = idx[k]; idx[k] = tmp;
    }
    var out = [];
    for (var n = 0; n < want && n < idx.length; n++) out.push(pool[idx[n]]);
    return out;
  }
  function randomPara(total, used) {
    var cand = [];
    for (var i = 0; i < total; i++) if (!used[i]) cand.push(i);
    if (!cand.length) return -1;
    return cand[Math.floor(Math.random() * cand.length)];
  }
  function makeDreamNote(cid, paraCount, usedParas, usedTexts) {
    var pool = cleanPool(cid).filter(function (t) { return !usedTexts[t]; });
    if (!pool.length || paraCount <= 0) return null;
    var picked = pickCards(pool);
    if (!picked.length) return null;
    var para = randomPara(paraCount, usedParas);
    if (para < 0) return null;
    usedParas[para] = 1;
    picked.forEach(function (t) { usedTexts[t] = 1; });
    return { id: uid('dn'), para: para, text: picked.join('；'), cards: picked, at: Date.now() };
  }
  function markUsed(note, usedParas, usedTexts) {
    if (!note) return;
    if (typeof note.para === 'number') usedParas[note.para] = 1;
    if (Array.isArray(note.cards)) {
      note.cards.forEach(function (t) { usedTexts[t] = 1; });
    } else {
      String(note.text || '').split('；').forEach(function (t) { usedTexts[t] = 1; });
    }
  }
  function randomRating() {
    return Math.round((RATING_MIN + Math.random() * (RATING_MAX - RATING_MIN)) * 10) / 10;
  }

  // ---------- 弹层 ----------
  function closeSheet() {
    if (_sheetEl && _sheetEl.parentNode) _sheetEl.parentNode.removeChild(_sheetEl);
    _sheetEl = null;
  }
  function openSheet(title, html, onMount) {
    closeSheet();
    var wrap = document.createElement('div');
    wrap.className = 'app-overlay open';
    wrap.id = 'study-sheet';
    wrap.innerHTML = '<div class="app-sheet">' +
      (title ? '<div class="app-sheet-title">' + esc(title) + '</div>' : '') +
      html + '</div>';
    document.body.appendChild(wrap);
    _sheetEl = wrap;
    wrap.addEventListener('click', function (e) { if (e.target === wrap) closeSheet(); });
    if (onMount) onMount(wrap);
    return wrap;
  }

  // ---------- 页面渲染 ----------
  function render() {
    var body = document.getElementById('study-body');
    if (!body) return;

    var titleEl = document.getElementById('study-title');
    var importBtn = document.getElementById('study-import-btn');
    var book = _detailId ? findBook(_detailId) : null;

    if (_screen === 'detail' && !book) { _screen = 'shelf'; _detailId = null; }
    if (_screen === 'reader' && !_reader) { _screen = 'shelf'; }

    if (importBtn) importBtn.style.display = (_screen === 'shelf') ? '' : 'none';
    if (titleEl) {
      titleEl.textContent = (_screen === 'reader') ? (_reader.title || '阅读')
        : (_screen === 'detail' && book ? '书籍详情' : '书房');
    }

    if (_screen === 'shelf') { renderShelf(); return; }
    if (_screen === 'detail') { renderDetail(book); return; }
    if (_screen === 'reader') { renderReader(false); return; }
  }

  function renderShelf() {
    var body = document.getElementById('study-body');
    if (!body) return;
    var books = getBooks().slice().sort(function (a, b) {
      return (b.addedAt || 0) - (a.addedAt || 0);
    });

    if (!books.length) {
      body.innerHTML =
        '<div class="st-shelf-head">' +
          '<div class="st-shelf-title">我的书架</div>' +
          '<div class="st-shelf-sub">导入 TXT 开始阅读，写批注和感想，也可以把书推荐给梦角</div>' +
        '</div>' +
        '<div class="st-empty">' +
          '<div class="st-empty-icon">' +
            '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6.2C10.3 4.9 8.1 4.3 5.3 4.5a.7.7 0 0 0-.6.7v11.7c0 .5.4.8.9.8 2.5-.2 4.4.4 5.8 1.4 1.4-1 3.3-1.6 5.8-1.4.5 0 .9-.3.9-.8V5.2a.7.7 0 0 0-.6-.7c-2.8-.2-5 .4-6.7 1.7z"/><path d="M12 6.4v12.6"/></svg>' +
          '</div>' +
          '<div class="st-empty-title">书架还是空的</div>' +
          '<div class="st-empty-desc">把手机里的 TXT 小说或文档导进来吧</div>' +
          '<button class="app-btn primary st-import-big" type="button" data-act="import">导入 TXT 书籍</button>' +
        '</div>';
      return;
    }

    var html = '<div class="st-shelf-head">' +
      '<div class="st-shelf-title">我的书架<span class="st-count">' + books.length + '</span></div>' +
      '<div class="st-shelf-sub">共 ' + books.length + ' 本 · 轻点书籍查看详情</div>' +
    '</div><div class="st-list">';

    books.forEach(function (b) {
      var percent = progressPercent(b);
      var recIds = Object.keys(b.recommended || {});
      var noteCount = (b.notes || []).length;
      var meta = fmtChars(b.charCount) + ' · ' + (b.lastReadAt ? '已读 ' + percent + '%' : '未开始');
      if (recIds.length) meta += ' · ' + recIds.length + ' 位梦角已评';
      if (noteCount) meta += ' · 批注 ' + noteCount;
      html += '<button class="st-book" type="button" data-act="openBook" data-id="' + esc(b.id) + '">' +
        '<span class="st-cover"><span class="st-cover-t">' + esc(firstChar(b.title)) + '</span></span>' +
        '<span class="st-book-main">' +
          '<span class="st-book-title">' + esc(b.title) + '</span>' +
          '<span class="st-book-meta">' + esc(meta) + '</span>' +
          '<span class="st-progress"><i style="width:' + percent + '%"></i></span>' +
        '</span>' +
        '<span class="st-book-arrow" aria-hidden="true">›</span>' +
      '</button>';
    });
    html += '</div>';
    body.innerHTML = html;
  }

  function renderDetail(book) {
    var body = document.getElementById('study-body');
    if (!body || !book) return;
    var percent = progressPercent(book);
    var rec = book.recommended || {};
    var recIds = Object.keys(rec);
    var myNotes = (book.notes || []).slice().sort(function (a, b) { return a.para - b.para; });

    var html = '<div class="st-detail-top">' +
      '<button class="st-crumb" type="button" data-act="backToShelf">‹ 返回书架</button>' +
    '</div>';

    html += '<div class="app-card st-detail-card">' +
      '<div class="st-detail-title">' + esc(book.title) + '</div>' +
      '<div class="st-detail-meta">' + fmtChars(book.charCount) + ' · ' + (book.paraCount || 0) + ' 段 · 导入于 ' + esc(fmtDate(book.addedAt)) + '</div>' +
      '<div class="st-read-row">' +
        '<span class="st-progress st-progress-lg"><i style="width:' + percent + '%"></i></span>' +
        '<span class="st-read-pct">' + (book.lastReadAt ? '已读 ' + percent + '%' : '尚未开始') + '</span>' +
      '</div>' +
      '<div class="st-detail-btns">' +
        '<button class="app-btn primary" type="button" data-act="read" data-id="' + esc(book.id) + '">' + (book.lastReadAt ? '继续阅读' : '开始阅读') + '</button>' +
        '<button class="app-btn" type="button" data-act="recommend" data-id="' + esc(book.id) + '">推荐给梦角</button>' +
      '</div>' +
    '</div>';

    // 梦角评鉴
    html += '<div class="app-card">' +
      '<div class="app-card-title"><span>梦角评鉴</span><span class="app-mini">' +
        (recIds.length ? recIds.length + ' 位已读 · 10 分制' : '10 分制') + '</span></div>';
    if (!recIds.length) {
      html += '<div class="st-hint">还没有推荐给梦角。推荐后 TA 会给出评分，并从字卡库里随机抽句子写批注。</div>';
    } else {
      recIds.sort(function (a, b) { return (rec[a].at || 0) - (rec[b].at || 0); });
      recIds.forEach(function (cid) {
        var r = rec[cid] || {};
        var n = (r.notes || []).length;
        html += '<div class="st-rec">' +
          '<span class="st-rec-av"><img src="' + esc(avatarFor(cid, r)) + '" alt=""></span>' +
          '<div class="st-rec-main">' +
            '<div class="st-rec-name"><span>' + esc(nameFor(cid, r)) + '</span>' +
              '<span class="st-score">' + Number(r.rating || 0).toFixed(1) + '<small> / 10</small></span></div>' +
            '<div class="st-rec-sub">' + (n ? '写了 ' + n + ' 条批注' : '还没写出批注') + ' · ' + esc(fmtDate(r.at)) + ' 推荐</div>' +
            '<div class="st-rec-actions">' +
              '<button class="st-chip" type="button" data-act="dreamNoteMore" data-id="' + esc(book.id) + '" data-cid="' + esc(cid) + '">再写一条</button>' +
              (n ? '<button class="st-chip" type="button" data-act="viewDreamNotes" data-id="' + esc(book.id) + '" data-cid="' + esc(cid) + '">查看批注</button>' : '') +
            '</div>' +
          '</div>' +
        '</div>';
      });
    }
    html += '</div>';

    // 我的感想
    html += '<div class="app-card">' +
      '<div class="app-card-title"><span>我的感想</span>' +
        '<button class="st-link" type="button" data-act="editReflect" data-id="' + esc(book.id) + '">' + (book.reflection ? '编辑' : '写感想') + '</button></div>' +
      (book.reflection
        ? '<div class="st-reflection">' + esc(book.reflection).replace(/\n/g, '<br>') + '</div>'
        : '<div class="st-hint">读完这本书，记下一点整体的想法吧。</div>') +
    '</div>';

    // 我的批注
    html += '<div class="app-card">' +
      '<div class="app-card-title"><span>我的批注</span><span class="app-mini">' + myNotes.length + ' 条</span></div>';
    if (!myNotes.length) {
      html += '<div class="st-hint">阅读时轻点任意段落，就可以给它写批注。</div>';
    } else {
      myNotes.forEach(function (n) {
        html += '<button class="st-note-item" type="button" data-act="jumpNote" data-id="' + esc(book.id) + '" data-para="' + n.para + '">' +
          '<span class="st-note-text">' + esc(n.text) + '</span>' +
          '<span class="st-note-pos">第 ' + (n.para + 1) + ' 段 ›</span>' +
        '</button>';
      });
    }
    html += '</div>';

    html += '<button class="st-delete" type="button" data-act="deleteBook" data-id="' + esc(book.id) + '">删除这本书</button>';

    body.innerHTML = html;
  }

  function renderReader(keepScroll) {
    var r = _reader;
    var body = document.getElementById('study-body');
    if (!r || !body) return;
    var total = r.pages.length;
    var pg = r.pages[r.page];
    var book = findBook(r.id) || {};
    var scrollTop = keepScroll ? body.scrollTop : 0;

    // 每段的批注索引：我的 / 梦角
    var notesByPara = {};
    (book.notes || []).forEach(function (n) {
      if (!n || typeof n.para !== 'number') return;
      var slot = notesByPara[n.para] || (notesByPara[n.para] = { mine: [], dream: [] });
      slot.mine.push(n);
    });
    Object.keys(book.recommended || {}).forEach(function (cid) {
      var rec = book.recommended[cid] || {};
      (rec.notes || []).forEach(function (n) {
        if (!n || typeof n.para !== 'number') return;
        var slot = notesByPara[n.para] || (notesByPara[n.para] = { mine: [], dream: [] });
        slot.dream.push({ cid: cid, name: nameFor(cid, rec), text: n.text || '' });
      });
    });

    var html = '<div class="st-reader-bar">' +
      '<button class="st-crumb" type="button" data-act="backToDetail">‹ 返回详情</button>' +
      '<span class="st-reader-pos">第 ' + (r.page + 1) + ' / ' + total + ' 页</span>' +
    '</div>' +
    '<div class="st-reader-tip">轻点任意段落，写批注或查看梦角批注</div>' +
    '<div class="st-paper">';

    for (var i = pg.start; i < pg.end; i++) {
      var marks = notesByPara[i];
      html += '<p class="st-para' + (marks ? ' has-note' : '') + '" data-act="para" data-idx="' + i + '">' +
        esc(r.paragraphs[i]);
      if (marks) {
        if (marks.mine.length) {
          html += '<span class="st-pmark st-pmark-me">我的批注' + (marks.mine.length > 1 ? ' +' + (marks.mine.length - 1) : '') + '</span>';
        }
        if (marks.dream.length) {
          html += '<span class="st-pmark st-pmark-dream">' + esc(marks.dream[0].name) + ' 批注' + (marks.dream.length > 1 ? ' +' + (marks.dream.length - 1) : '') + '</span>';
        }
      }
      html += '</p>';
    }
    html += '</div>';

    html += '<div class="st-reader-nav">' +
      '<button class="app-btn" type="button" data-act="prevPage"' + (r.page <= 0 ? ' disabled' : '') + '>‹ 上一页</button>' +
      '<button class="app-btn primary" type="button" data-act="nextPage"' + (r.page >= total - 1 ? ' disabled' : '') + '>下一页 ›</button>' +
    '</div>';

    body.innerHTML = html;
    body.scrollTop = keepScroll ? scrollTop : 0;
  }

  function showLoading(text) {
    var body = document.getElementById('study-body');
    if (!body) return;
    body.innerHTML = '<div class="app-empty"><i class="fas fa-book-open"></i>' + esc(text || '加载中…') + '</div>';
    body.scrollTop = 0;
  }

  // ---------- 书架操作 ----------
  function openBook(bookId) {
    if (!findBook(bookId)) { toast('这本书已经不在书架里了'); render(); return; }
    _screen = 'detail';
    _detailId = bookId;
    render();
  }

  function changePage(delta) {
    if (!_reader) return;
    var total = _reader.pages.length;
    var next = Math.max(0, Math.min(total - 1, _reader.page + delta));
    if (next === _reader.page) return;
    _reader.page = next;
    saveProgress(_reader.id, next, total);
    renderReader(false);
  }

  function saveProgress(bookId, page, pages) {
    var list = getBooks();
    var b = null;
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === bookId) { b = list[i]; break; }
    if (!b) return;
    b.progress = { page: page };
    if (pages) b.pages = pages;
    b.lastReadAt = Date.now();
    saveBooks(list);
  }

  async function openReader(bookId, targetPara) {
    var book = findBook(bookId);
    if (!book) { toast('这本书已经不在书架里了'); render(); return; }
    closeSheet();
    var seq = ++_openSeq;
    if (!_reader || _reader.id !== bookId) {
      showLoading('正在翻开书页…');
      var rec;
      try {
        rec = await loadBookText(bookId);
      } catch (e) {
        if (seq !== _openSeq) return;
        console.warn('[study] 读取书籍失败:', e);
        toast('读取书籍失败：' + ((e && e.message) || '未知错误'));
        render();
        return;
      }
      if (seq !== _openSeq) return;
      book = findBook(bookId);
      if (!book) { toast('这本书已经不在书架里了'); render(); return; }
      var paragraphs = (rec && Array.isArray(rec.paragraphs)) ? rec.paragraphs : [];
      if (!paragraphs.length) {
        toast('这本书的正文找不到了，请重新导入');
        render();
        return;
      }
      _reader = {
        id: bookId,
        title: book.title || '阅读',
        paragraphs: paragraphs,
        pages: paginate(paragraphs),
        page: (book.progress && Number(book.progress.page)) || 0
      };
    }
    var total = _reader.pages.length;
    var page = _reader.page;
    if (typeof targetPara === 'number' && !isNaN(targetPara) && targetPara >= 0) {
      page = pageOfPara(_reader.pages, targetPara);
    }
    page = Math.max(0, Math.min(total - 1, page));
    _reader.page = page;
    _reader.title = (findBook(bookId) || {}).title || _reader.title;
    _screen = 'reader';
    saveProgress(bookId, page, total);
    render();
  }

  // ---------- 导入 TXT ----------
  function readFileBuffer(file) {
    if (file.arrayBuffer) return file.arrayBuffer();
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(fr.error || new Error('读取文件失败')); };
      fr.readAsArrayBuffer(file);
    });
  }

  function pickTxtFile() {
    if (!_fileInput) {
      _fileInput = document.createElement('input');
      _fileInput.type = 'file';
      _fileInput.accept = '.txt,text/plain';
      _fileInput.style.display = 'none';
      document.body.appendChild(_fileInput);
      _fileInput.addEventListener('change', onTxtPicked);
    }
    _fileInput.value = '';
    _fileInput.click();
  }

  async function onTxtPicked() {
    var file = _fileInput && _fileInput.files && _fileInput.files[0];
    if (_fileInput) _fileInput.value = '';
    if (!file) return;
    if (file.size > MAX_TXT_SIZE) {
      toast('TXT 请小于 ' + Math.round(MAX_TXT_SIZE / 1024 / 1024) + 'MB');
      return;
    }
    toast('正在导入…');
    try {
      var buf = await readFileBuffer(file);
      var text = decodeBuffer(buf);
      var paras = splitParagraphs(text);
      if (!paras.length) { toast('这个 TXT 里没有可读的文字'); return; }
      var title = String(file.name || '').replace(/\.[^.]+$/, '').trim() || '未命名';
      var charCount = 0;
      for (var i = 0; i < paras.length; i++) charCount += paras[i].length;
      var pages = paginate(paras);
      var id = uid('b');
      await putBookText(id, paras, charCount);
      var book = {
        id: id,
        title: title,
        sourceName: file.name || '',
        charCount: charCount,
        paraCount: paras.length,
        pages: pages.length,
        addedAt: Date.now(),
        lastReadAt: 0,
        progress: { page: 0 },
        recommended: {},
        notes: [],
        reflection: '',
        reflectionAt: 0
      };
      var list = getBooks();
      list.push(book);
      saveBooks(list);
      if (_reader) _reader = null;
      _screen = 'shelf';
      _detailId = null;
      render();
      toast('已导入《' + title + '》，共 ' + paras.length + ' 段');
    } catch (e) {
      console.warn('[study] 导入 TXT 失败:', e);
      toast('导入失败：' + ((e && e.message) || '未知错误'));
    }
  }

  // ---------- 删除 ----------
  function deleteBook(bookId) {
    var book = findBook(bookId);
    if (!book) return;
    confirmModal('删除这本书', '确定从书房删除《' + book.title + '》吗？你的批注、感想和梦角们的评分、批注都会一起删除，无法恢复。', function () {
      saveBooks(getBooks().filter(function (b) { return b && b.id !== bookId; }));
      deleteBookText(bookId).catch(function (e) { console.warn('[study] 删除正文失败:', e); });
      if (_reader && _reader.id === bookId) _reader = null;
      _screen = 'shelf';
      _detailId = null;
      render();
      toast('已删除《' + book.title + '》');
    }, { danger: true });
  }

  // ---------- 推荐给梦角 ----------
  function openRecommendSheet(bookId) {
    var book = findBook(bookId);
    if (!book) return;
    var list = (typeof contacts !== 'undefined' && Array.isArray(contacts) ? contacts : []).filter(function (c) {
      return c && !isGroup(c);
    });
    if (!list.length) { toast('还没有梦角，先去聊天页新建一个吧'); return; }
    var rec = book.recommended || {};

    var html = '<div class="app-mini st-sheet-sub">可多选。推荐后 TA 会给出 10 分制评分，并从字卡库里随机抽句子写批注。</div>' +
      '<div class="st-pick-list">';
    list.forEach(function (c) {
      var done = rec[c.id];
      html += '<label class="st-pick' + (done ? ' is-done' : '') + '">' +
        '<input type="checkbox" value="' + esc(c.id) + '"' + (done ? ' disabled' : '') + '>' +
        '<span class="st-rec-av"><img src="' + esc(avatarUrl(c)) + '" alt=""></span>' +
        '<span class="st-pick-main">' +
          '<span class="st-pick-name">' + esc(c.name || '未命名') + '</span>' +
          '<span class="st-pick-sub">' + (done ? '已推荐 · ' + Number(done.rating || 0).toFixed(1) + ' 分' : '字卡 ' + poolCount(c.id) + ' 张') + '</span>' +
        '</span>' +
      '</label>';
    });
    html += '</div>' +
      '<div class="st-sheet-btns">' +
        '<button class="app-btn" type="button" data-sheet="cancel">取消</button>' +
        '<button class="app-btn primary" type="button" data-sheet="ok" disabled>推荐</button>' +
      '</div>';

    openSheet('推荐给梦角', html, function (wrap) {
      var okBtn = wrap.querySelector('[data-sheet="ok"]');
      var boxes = Array.prototype.slice.call(wrap.querySelectorAll('input[type="checkbox"]:not(:disabled)'));
      function sync() {
        var n = boxes.filter(function (b) { return b.checked; }).length;
        okBtn.disabled = !n;
        okBtn.textContent = n ? '推荐给 ' + n + ' 位梦角' : '推荐';
      }
      boxes.forEach(function (b) { b.addEventListener('change', sync); });
      wrap.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-sheet]');
        if (!btn) return;
        if (btn.dataset.sheet === 'cancel') { closeSheet(); return; }
        if (btn.dataset.sheet === 'ok') {
          var ids = boxes.filter(function (b) { return b.checked; }).map(function (b) { return b.value; });
          if (!ids.length) return;
          closeSheet();
          recommendBook(bookId, ids);
        }
      });
    });
  }

  function recommendBook(bookId, contactIds) {
    var list = getBooks();
    var book = null;
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === bookId) { book = list[i]; break; }
    if (!book) return;
    book.recommended = book.recommended || {};
    var paraCount = Number(book.paraCount) || 0;
    var names = [];
    contactIds.forEach(function (cid) {
      if (book.recommended[cid]) return;
      var c = contactById(cid);
      var name = (c && c.name) || '梦角';
      var notes = [];
      if (paraCount > 0 && cleanPool(cid).length) {
        var usedParas = {}, usedTexts = {};
        var want = DREAM_NOTES_MIN + (Math.random() < 0.5 ? 0 : (DREAM_NOTES_MAX - DREAM_NOTES_MIN));
        want = Math.min(want, paraCount);
        for (var k = 0; k < want; k++) {
          var note = makeDreamNote(cid, paraCount, usedParas, usedTexts);
          if (!note) break;
          notes.push(note);
        }
      }
      book.recommended[cid] = {
        name: name,
        avatar: c ? avatarUrl(c) : '',
        at: Date.now(),
        rating: randomRating(),
        notes: notes
      };
      names.push(name);
    });
    saveBooks(list);
    if (_screen === 'detail' && _detailId === bookId) render();
    else if (_screen === 'reader' && _reader && _reader.id === bookId) renderReader(true);
    if (names.length) toast('已推荐给 ' + names.join('、'));
  }

  function addDreamNote(bookId, cid) {
    var list = getBooks();
    var book = null;
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === bookId) { book = list[i]; break; }
    if (!book || !book.recommended || !book.recommended[cid]) return;
    var rec = book.recommended[cid];
    rec.notes = rec.notes || [];
    var paraCount = Number(book.paraCount) || 0;
    var usedParas = {}, usedTexts = {};
    rec.notes.forEach(function (n) { markUsed(n, usedParas, usedTexts); });
    var note = makeDreamNote(cid, paraCount, usedParas, usedTexts);
    if (!note) {
      if (!cleanPool(cid).length) toast(nameFor(cid, rec) + ' 的字卡库还是空的，先去字卡库添几张吧');
      else if (paraCount <= 0) toast('这本书没有可批注的段落');
      else if (Object.keys(usedParas).length >= paraCount) toast(nameFor(cid, rec) + ' 已经给每一段都写过批注啦');
      else toast(nameFor(cid, rec) + ' 的字卡库已经写完了，再去加几张字卡吧');
      return;
    }
    rec.notes.push(note);
    saveBooks(list);
    if (_screen === 'detail' && _detailId === bookId) render();
    else if (_screen === 'reader' && _reader && _reader.id === bookId) renderReader(true);
    toast(nameFor(cid, rec) + ' 又写了一条批注');
  }

  function openDreamNotesSheet(bookId, cid) {
    var book = findBook(bookId);
    if (!book || !book.recommended || !book.recommended[cid]) return;
    var rec = book.recommended[cid];
    var name = nameFor(cid, rec);
    var notes = (rec.notes || []).slice().sort(function (a, b) { return a.para - b.para; });
    var html = '<div class="app-mini st-sheet-sub">' + esc(name) + ' 的打分 ' + Number(rec.rating || 0).toFixed(1) + ' / 10 · 轻点批注可跳到对应段落</div>';
    if (!notes.length) {
      html += '<div class="st-hint">TA 还没写出批注（可能是字卡库为空）。</div>';
    } else {
      notes.forEach(function (n) {
        html += '<button class="st-note-item" type="button" data-sheet="jump" data-para="' + n.para + '">' +
          '<span class="st-note-text">' + esc(n.text) + '</span>' +
          '<span class="st-note-pos">第 ' + (n.para + 1) + ' 段 ›</span>' +
        '</button>';
      });
    }
    html += '<div class="st-sheet-btns"><button class="app-btn" type="button" data-sheet="close">关闭</button></div>';

    openSheet(name + ' 的批注', html, function (wrap) {
      wrap.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-sheet]');
        if (!btn) return;
        if (btn.dataset.sheet === 'close') { closeSheet(); return; }
        if (btn.dataset.sheet === 'jump') {
          var para = Number(btn.dataset.para);
          closeSheet();
          openReader(bookId, para);
        }
      });
    });
  }

  // ---------- 感想 ----------
  function editReflection(bookId) {
    var book = findBook(bookId);
    if (!book) return;
    confirmModal('我的感想', '写下读完《' + book.title + '》的想法，留空保存可清除', function (v) {
      var list = getBooks();
      var b = null;
      for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === bookId) { b = list[i]; break; }
      if (!b) return;
      b.reflection = (v || '').trim();
      b.reflectionAt = b.reflection ? Date.now() : 0;
      saveBooks(list);
      if (_screen === 'detail' && _detailId === bookId) render();
    }, { textarea: book.reflection || '' });
  }

  // ---------- 段落批注弹层 ----------
  function openParaSheet(paraIdx) {
    var r = _reader;
    if (!r) return;
    var excerpt = r.paragraphs[paraIdx] || '';
    var editId = null;
    var draftText = '';

    function paint(focusInput) {
      var book = findBook(r.id);
      if (!book) { closeSheet(); return; }
      var myNotes = (book.notes || []).filter(function (n) { return n && n.para === paraIdx; });
      var dreamNotes = [];
      Object.keys(book.recommended || {}).forEach(function (cid) {
        var rec = book.recommended[cid] || {};
        (rec.notes || []).forEach(function (n) {
          if (n && n.para === paraIdx) {
            dreamNotes.push({ cid: cid, name: nameFor(cid, rec), rec: rec, text: n.text || '' });
          }
        });
      });

      var html = '<div class="app-sheet-title">第 ' + (paraIdx + 1) + ' 段 · 批注</div>' +
        '<div class="st-para-quote">' + esc(excerpt.length > 90 ? excerpt.slice(0, 90) + '…' : excerpt) + '</div>';

      if (myNotes.length) {
        html += '<div class="st-notes-block"><div class="st-notes-label">我的批注</div>';
        myNotes.forEach(function (n) {
          if (editId === n.id) {
            html += '<div class="st-editbox">' +
              '<textarea class="app-textarea" data-role="edit-text" rows="3">' + esc(draftText) + '</textarea>' +
              '<div class="st-edit-ops">' +
                '<button class="app-btn sm" type="button" data-para-act="cancelEdit">取消</button>' +
                '<button class="app-btn sm primary" type="button" data-para-act="saveEdit" data-note="' + esc(n.id) + '">保存</button>' +
              '</div>' +
            '</div>';
          } else {
            html += '<div class="st-note-row">' +
              '<div class="st-note-body">' + esc(n.text) + '</div>' +
              '<div class="st-note-ops">' +
                '<button class="st-chip" type="button" data-para-act="editNote" data-note="' + esc(n.id) + '">编辑</button>' +
                '<button class="st-chip danger" type="button" data-para-act="delNote" data-note="' + esc(n.id) + '">删除</button>' +
              '</div>' +
            '</div>';
          }
        });
        html += '</div>';
      }

      if (dreamNotes.length) {
        html += '<div class="st-notes-block"><div class="st-notes-label">梦角批注</div>';
        dreamNotes.forEach(function (d) {
          html += '<div class="st-dnote">' +
            '<span class="st-rec-av"><img src="' + esc(avatarFor(d.cid, d.rec)) + '" alt=""></span>' +
            '<div class="st-dnote-main">' +
              '<div class="st-dnote-name">' + esc(d.name) + '</div>' +
              '<div class="st-dnote-text">' + esc(d.text) + '</div>' +
            '</div>' +
          '</div>';
        });
        html += '</div>';
      }

      if (!myNotes.length && !dreamNotes.length) {
        html += '<div class="st-hint st-hint-sm">这一段还没有批注，写下你的第一句吧。</div>';
      }

      if (editId === null) {
        html += '<div class="st-notes-block">' +
          '<div class="st-notes-label">写一条批注</div>' +
          '<textarea class="app-textarea" id="st-note-input" rows="3" placeholder="想在这一段旁边写点什么…"></textarea>' +
          '<div class="st-sheet-btns">' +
            '<button class="app-btn" type="button" data-para-act="close">关闭</button>' +
            '<button class="app-btn primary" type="button" data-para-act="addNote">保存批注</button>' +
          '</div>' +
        '</div>';
      }

      wrap.querySelector('.app-sheet').innerHTML = html;
      if (focusInput) {
        var ta = editId !== null ? wrap.querySelector('[data-role="edit-text"]') : wrap.querySelector('#st-note-input');
        if (ta) { try { ta.focus(); } catch (e) {} }
      }
    }

    var wrap = openSheet('', '', function (w) {
      wrap = w;
      paint(false);
      w.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-para-act]');
        if (!btn) return;
        var act = btn.dataset.paraAct;
        if (act === 'close') { closeSheet(); return; }

        var list = getBooks();
        var book = null;
        for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === r.id) { book = list[i]; break; }
        if (!book) { closeSheet(); return; }
        book.notes = Array.isArray(book.notes) ? book.notes : [];

        if (act === 'addNote') {
          var ta = wrap.querySelector('#st-note-input');
          var val = ta ? String(ta.value || '').trim() : '';
          if (!val) { toast('先写点批注内容吧'); if (ta) { try { ta.focus(); } catch (e2) {} } return; }
          book.notes.push({ id: uid('sn'), para: paraIdx, text: val, at: Date.now() });
          saveBooks(list);
          paint(false);
          if (_screen === 'reader') renderReader(true);
          toast('批注已保存');
        } else if (act === 'editNote') {
          var nid = btn.dataset.note;
          var target = null;
          book.notes.forEach(function (n) { if (n.id === nid) target = n; });
          if (!target) return;
          editId = nid;
          draftText = target.text || '';
          paint(true);
        } else if (act === 'cancelEdit') {
          editId = null;
          draftText = '';
          paint(false);
        } else if (act === 'saveEdit') {
          var editTa = wrap.querySelector('[data-role="edit-text"]');
          var nv = editTa ? String(editTa.value || '').trim() : '';
          if (!nv) { toast('批注不能为空'); if (editTa) { try { editTa.focus(); } catch (e3) {} } return; }
          var eid = btn.dataset.note;
          var found = false;
          book.notes.forEach(function (n) { if (n.id === eid) { n.text = nv; found = true; } });
          if (!found) return;
          saveBooks(list);
          editId = null;
          draftText = '';
          paint(false);
          if (_screen === 'reader') renderReader(true);
          toast('批注已更新');
        } else if (act === 'delNote') {
          var did = btn.dataset.note;
          book.notes = book.notes.filter(function (n) { return n.id !== did; });
          if (editId === did) { editId = null; draftText = ''; }
          saveBooks(list);
          paint(false);
          if (_screen === 'reader') renderReader(true);
          toast('批注已删除');
        }
      });
    });
  }

  // ---------- 导航 ----------
  function goBack() {
    if (_screen === 'reader') {
      if (_reader) _detailId = _reader.id;
      _screen = 'detail';
      render();
    } else if (_screen === 'detail') {
      _screen = 'shelf';
      _detailId = null;
      render();
    } else {
      showView('home');
      if (typeof renderHome === 'function') renderHome();
    }
  }

  function bind() {
    if (_bound) return;
    _bound = true;
    var back = document.getElementById('study-back-btn');
    if (back) back.addEventListener('click', goBack);
    var imp = document.getElementById('study-import-btn');
    if (imp) imp.addEventListener('click', pickTxtFile);
    var body = document.getElementById('study-body');
    if (body) {
      body.addEventListener('click', function (e) {
        var el = e.target.closest('[data-act]');
        if (!el) return;
        var act = el.dataset.act;
        var id = el.dataset.id;
        if (act === 'import') pickTxtFile();
        else if (act === 'openBook') openBook(id);
        else if (act === 'backToShelf') { _screen = 'shelf'; _detailId = null; render(); }
        else if (act === 'read') openReader(id);
        else if (act === 'recommend') openRecommendSheet(id);
        else if (act === 'editReflect') editReflection(id);
        else if (act === 'jumpNote') openReader(id, Number(el.dataset.para));
        else if (act === 'deleteBook') deleteBook(id);
        else if (act === 'dreamNoteMore') addDreamNote(id, el.dataset.cid);
        else if (act === 'viewDreamNotes') openDreamNotesSheet(id, el.dataset.cid);
        else if (act === 'backToDetail') {
          if (_reader) _detailId = _reader.id;
          _screen = 'detail';
          render();
        }
        else if (act === 'para') openParaSheet(Number(el.dataset.idx));
        else if (act === 'prevPage') changePage(-1);
        else if (act === 'nextPage') changePage(1);
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind);
  } else {
    bind();
  }

  window.StudyApp = {
    onShow: function () {
      _openSeq++;
      closeSheet();
      bind();
      _screen = 'shelf';
      _detailId = null;
      render();
    },
    render: render,
    // 供测试/备份使用
    _books: getBooks
  };
})();
