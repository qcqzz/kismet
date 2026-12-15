/* ============ 字卡传讯 · 游戏室（五子棋 / 2048 / 围棋 / 猜数字 / 记忆翻牌 / 黑白棋） ============ */
/*
 * 从 chat 的游戏室移植：
 *   棋局 = 撒娇 / 开始 / 耍赖，输一盘碎一颗心，三颗碎完整局结束；
 *   2048 = 双人轮流滑动合并；猜数字 = 双人回合在范围内猜数；
 *   记忆翻牌 = 轮流翻两张配对，配对多者赢下本轮；
 *   黑白棋 = 夹子翻转，双方无子可下时数子定胜负。
 *
 * 与 chat 的差异：
 *   - 对战记录按梦角独立存（Storage: gameRecords_<contactId>）
 *   - 梦角 / 我的名字、头像都用 kismet 当前梦角与本地头像
 *   - 提示改用应用内 toast
 *   - 四宫格入口使用与底部导航一致的线条图标
 */
(function (global) {
    'use strict';

    var BOARD_PX = 320;        // 画布内部像素
    var MARGIN = 18;           // 画布边距
    var DIRS = [[1, 0], [0, 1], [1, 1], [1, -1]];
    var GAME_META = {
        gomoku: { name: '五子棋', n: 15, go: false },
        go:     { name: '围棋',   n: 13, go: true  },
        '2048': { name: '2048',   n: 4,  go: false, g2: true },
        guessnum: { name: '猜数字对决', n: 100, go: false, gn: true },
        memory: { name: '记忆翻牌', n: 4, go: false, mem: true },
        reversi: { name: '黑白棋', n: 8, go: false, rev: true }
    };
    // 每个游戏的配色（极简底 + 参考色点缀）：
    // 参考色：绿#E7EEC7 / 粉#F8D7DC / 蓝#DFEEFC
    // 五子棋 → 蓝粉，围棋 → 粉绿；两者共享粉色点缀（爱心/撒娇）
    var PALETTES = {
        gomoku: {
            ac: '#9fc9e6', acRgb: '159,201,230',
            softbg: 'linear-gradient(145deg,#fde9ed,#f8d3db)', softc: '#dd94a8',
            dropbg: 'linear-gradient(145deg,#f0f2f6,#e6e8ef)', dropc: '#6a6e80',
            grid: 'rgba(159,201,230,.38)', dot: 'rgba(159,201,230,.5)',
            boardbg: 'linear-gradient(160deg,#ffffff 0%,#f8fbff 55%,#eaf5fd 100%)',
            boardsh: 'inset 0 0 0 1px rgba(159,201,230,.24),0 10px 24px rgba(159,201,230,.16),0 4px 10px rgba(159,201,230,.08)',
            stroke: 'rgba(160,196,225,.28)'
        },
        go: {
            ac: '#b8d477', acRgb: '184,212,119',
            softbg: 'linear-gradient(145deg,#fde9ed,#f8d3db)', softc: '#dd94a8',
            dropbg: 'linear-gradient(145deg,#f3f7ec,#e9efde)', dropc: '#6a7d52',
            grid: 'rgba(188,212,135,.36)', dot: 'rgba(186,210,130,.48)',
            boardbg: 'linear-gradient(160deg,#ffffff 0%,#fbfdf6 55%,#f3f9e9 100%)',
            boardsh: 'inset 0 0 0 1px rgba(188,212,135,.22),0 10px 24px rgba(184,212,119,.16),0 4px 10px rgba(184,212,119,.08)',
            stroke: 'rgba(185,205,135,.26)'
        },
        '2048': {
            ac: '#dfbf7e', acRgb: '223,191,126',
            softbg: 'linear-gradient(145deg,#faf3e6,#f3e4c8)', softc: '#a8833f',
            dropbg: 'linear-gradient(145deg,#f2efe8,#e8e2d6)', dropc: '#6a6e5c',
            grid: 'rgba(223,191,126,.35)', dot: 'rgba(223,191,126,.5)',
            boardbg: 'linear-gradient(160deg,#ffffff 0%,#fbf7ee 55%,#f6ecd8 100%)',
            boardsh: 'inset 0 0 0 1px rgba(223,191,126,.25),0 12px 28px rgba(201,164,92,.16),0 4px 12px rgba(0,0,0,.05)',
            stroke: 'rgba(210,185,130,.28)'
        },
        guessnum: {
            ac: '#9fd4c0', acRgb: '159,212,192',
            softbg: 'linear-gradient(145deg,#fdeee5,#fad9ca)', softc: '#c0754f',
            dropbg: 'linear-gradient(145deg,#f2f6f4,#e4efe9)', dropc: '#5b7a6d',
            grid: 'rgba(159,212,192,.35)', dot: 'rgba(159,212,192,.5)',
            boardbg: 'linear-gradient(160deg,#ffffff 0%,#fbfcf8 55%,#effaf4 100%)',
            boardsh: 'inset 0 0 0 1px rgba(159,212,192,.22),0 12px 28px rgba(120,190,165,.16),0 4px 12px rgba(0,0,0,.05)',
            stroke: 'rgba(120,185,165,.26)'
        },
        memory: {
            ac: '#b7a5e0', acRgb: '183,165,224',
            softbg: 'linear-gradient(145deg,#fde9ed,#f8d3db)', softc: '#dd94a8',
            dropbg: 'linear-gradient(145deg,#f4f1fa,#e9e3f4)', dropc: '#6a6280',
            grid: 'rgba(183,165,224,.35)', dot: 'rgba(183,165,224,.5)',
            boardbg: 'linear-gradient(160deg,#ffffff 0%,#fbf8ff 55%,#f0e9fb 100%)',
            boardsh: 'inset 0 0 0 1px rgba(183,165,224,.24),0 12px 28px rgba(160,135,215,.16),0 4px 12px rgba(0,0,0,.05)',
            stroke: 'rgba(170,150,215,.28)'
        },
        reversi: {
            ac: '#8fc0c8', acRgb: '143,192,200',
            softbg: 'linear-gradient(145deg,#fde9ed,#f8d3db)', softc: '#dd94a8',
            dropbg: 'linear-gradient(145deg,#f0f6f6,#e2eeee)', dropc: '#5b7476',
            grid: 'rgba(143,192,200,.38)', dot: 'rgba(143,192,200,.5)',
            boardbg: 'linear-gradient(160deg,#ffffff 0%,#f7fdfd 55%,#e8f5f6 100%)',
            boardsh: 'inset 0 0 0 1px rgba(143,192,200,.24),0 10px 24px rgba(120,185,195,.16),0 4px 10px rgba(0,0,0,.05)',
            stroke: 'rgba(140,185,195,.28)'
        }
    };
    function applyPalette(el, game) {
        var p = PALETTES[game] || PALETTES.gomoku;
        if (state) state.pal = p;
        var s = el.style;
        s.setProperty('--ac', p.ac);
        s.setProperty('--ac-rgb', p.acRgb);
        s.setProperty('--softbg', p.softbg);
        s.setProperty('--softc', p.softc);
        s.setProperty('--dropbg', p.dropbg);
        s.setProperty('--dropc', p.dropc);
        s.setProperty('--boardbg', p.boardbg);
        s.setProperty('--boardsh', p.boardsh);
    }
    var USER = 1, DREAM = 2;

    var state = null;   // 当前对局会话状态
    var aiTimer = null;
    var styleInjected = false;
    var _bound = false;
    var KEY_CID = 'gameContactId';
    var _gcid = Storage.get(KEY_CID) || '';
    var KEY_APPT = 'gameAppts';
    var _appts = Storage.get(KEY_APPT);
    if (!_appts || typeof _appts !== 'object') _appts = {};

    // 调试/测试取数钩子（浏览器控制台与自动化验证用）
    global._goDebug = function () { return state; };

    // ── 当前梦角 / 名字 / 头像 ──────────────
    // 对局一旦开始就锁定当时的梦角：游戏室头像切了人，也不能把上一盘
    // 的棋盘、战绩和称呼算到新梦角头上。
    function gameContact() {
        var id = (state && state.cid) ? state.cid : _gcid;
        var c = null;
        if (id) {
            c = contacts.filter(function (x) { return x.id === id && !isGroupContact(x); })[0] || null;
        }
        return c || getHomeContact();
    }
    function partnerName() {
        var c = gameContact();
        return (c && c.name) ? c.name : '梦角';
    }
    function myName() {
        return (typeof _myName === 'function' && _myName()) || '我';
    }

    // ── 游戏约定（与邀请中心对接，按梦角独立） ─────────
    function saveAppts() { Storage.set(KEY_APPT, _appts); }
    function gameAppt(cid) {
        var a = cid ? _appts[cid] : null;
        return (a && a.game) ? a : null;
    }
    function setGameAppt(cid, a) {
        if (!cid) return;
        if (a) _appts[cid] = a; else delete _appts[cid];
        saveAppts();
    }
    function clearGameAppt(cid) {
        setGameAppt(cid, null);
        if (window.InviteCenter && InviteCenter.cancelAppt) InviteCenter.cancelAppt(cid, 'game');
    }
    function inviteNego(cid) {
        try { return (window.InviteCenter && InviteCenter.nego) ? InviteCenter.nego(cid, 'game') : null; }
        catch (e) { return null; }
    }
    function gameNameOf(id) {
        return (GAME_META[id] && GAME_META[id].name) || id || '游戏';
    }
    function apptCountdown(a) {
        if (!a || !a.ts) return '';
        var diff = a.ts - Date.now();
        if (diff <= 0) return '约定时间到啦，可以开始';
        var mins = Math.ceil(diff / 60000);
        if (mins < 60) return mins + ' 分钟后开始';
        var h = Math.floor(mins / 60), m = mins % 60;
        return h + ' 小时后' + (m ? ' ' + m + ' 分' : '') + '开始';
    }
    function apptBlockHtml(cid) {
        var a = gameAppt(cid);
        if (a) {
            return '<div class="app-card gr-appt">' +
                '<div class="app-card-title"><span>游戏约定</span><span class="app-mini" id="gr-appt-count">' + esc(apptCountdown(a)) + '</span></div>' +
                '<div class="ent-list-main"><div class="ent-list-title">' + esc(gameNameOf(a.game)) + '</div>' +
                '<div class="ent-list-sub">' + esc((a.date || '') + ' ' + (a.time || '')) + ' · 和 ' + esc(partnerName()) + ' 一起</div></div>' +
                '<div class="ent-toolbar" style="margin-top:10px">' +
                    '<button class="app-btn sm primary" data-act="startAppt"><i class="fas fa-play"></i> 开始游戏</button>' +
                    '<button class="app-btn sm" data-act="cancelGameAppt">取消约定</button>' +
                '</div>' +
            '</div>';
        }
        var ing = inviteNego(cid);
        if (ing) {
            var line = ing.state === 'pending'
                ? '已向 ' + partnerName() + ' 发出游戏邀请，等 TA 回复'
                : partnerName() + ' 提议玩「' + (ing.subject || gameNameOf(ing.meta && ing.meta.game)) + '」' + (ing.date ? ' ' + ing.date + ' ' + (ing.time || '') : '');
            return '<div class="app-card gr-appt">' +
                '<div class="app-card-title"><span>' + (ing.state === 'pending' ? '等待回复' : 'TA 有新提议') + '</span></div>' +
                '<div class="app-mini" style="line-height:1.6">' + esc(line) + '</div>' +
                '<div class="ent-toolbar" style="margin-top:10px">' +
                    '<button class="app-btn sm" data-act="gotoChat">去聊天回复</button>' +
                    '<button class="app-btn sm danger" data-act="cancelGameInvite">取消邀请</button>' +
                '</div>' +
            '</div>';
        }
        return '<button class="app-btn primary gr-invite-btn" data-act="gameInvite">' +
            '<i class="fas fa-gamepad"></i> 邀请 TA 一起玩</button>';
    }
    function avHTML(isPartner, size) {
        var s = size || 34;
        var src = isPartner ? contactAvatar(gameContact()) : myAvatar();
        return '<span class="gs-av" style="width:' + s + 'px;height:' + s + 'px">'
            + '<img src="' + esc(src || DREAM_AVATAR_PLACEHOLDER) + '" alt=""></span>';
    }

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function heartIcons(bools, size) {
        var sz = size || 20;
        var s = '';
        for (var i = 0; i < 3; i++) {
            var on = bools && bools[i];
            s += '<i class="' + (on ? 'fas fa-heart' : 'fas fa-heart-broken') + '" style="'
                + 'font-size:' + sz + 'px;color:' + (on ? '#f5a4b8' : '#ddd0d6') + ';'
                + (on ? '' : 'opacity:.7') + ';transition:transform .2s;"></i>';
        }
        return s;
    }
    function brokenCount(b) { return (b[0] ? 0 : 1) + (b[1] ? 0 : 1) + (b[2] ? 0 : 1); }

    // ── 对战记录（按梦角独立）─────────────
    function recordsKey() {
        var c = gameContact();
        return 'gameRecords_' + ((c && c.id) ? c.id : 'none');
    }
    function getRecords() {
        try {
            var raw = Storage.get(recordsKey());
            var data = (raw && typeof raw === 'object') ? raw : {};
            var keys = ['gomoku', 'go', '2048', 'guessnum', 'memory', 'reversi'];
            for (var i = 0; i < keys.length; i++) {
                if (!Array.isArray(data[keys[i]])) data[keys[i]] = [];
            }
            return data;
        } catch (e) { return { gomoku: [], go: [], '2048': [], guessnum: [], memory: [], reversi: [] }; }
    }
    function saveRecords(data) {
        try { Storage.set(recordsKey(), data); }
        catch (e) { console.warn('[games] 保存记录失败', e); }
    }
    function notify(msg) {
        if (typeof toast === 'function') toast(msg);
    }
    function gameVisible() {
        var v = document.getElementById('view-games');
        return !!(v && v.classList.contains('active'));
    }

    function injectStyle() {
        if (styleInjected) return;
        styleInjected = true;
        var el = document.createElement('style');
        el.id = 'gs-style';
        el.textContent = [
            // ── 游戏室四宫格 ──
            '.gr-wrap{flex:1;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:14px 16px calc(24px + var(--safe-bottom));box-sizing:border-box;}',
            '.gr-sub{text-align:center;font-size:12px;color:var(--ink-3);margin-bottom:16px;letter-spacing:.5px;}',
            '.gr-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;}',
            '.gr-card{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:7px;padding:24px 10px 20px;border-radius:18px;background:var(--card-bg);border:1px solid var(--line);box-shadow:var(--shadow);cursor:pointer;color:var(--ink);font-family:inherit;transition:transform .14s,box-shadow .14s;}',
            '.gr-card:active{transform:scale(.96);}',
            '.gr-appt{margin-bottom:14px;}',
            '.gr-invite-btn{width:100%;margin-bottom:14px;}',
            '.gr-icon{width:54px;height:54px;border-radius:16px;display:flex;align-items:center;justify-content:center;background:var(--bg);border:1px solid var(--line);color:var(--ink-2);margin-bottom:2px;}',
            '.gr-icon svg{width:27px;height:27px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;}',
            '.gr-name{font-size:14px;font-weight:700;}',
            '.gr-desc{font-size:11px;color:var(--ink-3);}',
            '.gs-av{display:inline-block;border-radius:50%;overflow:hidden;flex:none;background:var(--line);vertical-align:middle;}',
            '.gs-av img{width:100%;height:100%;object-fit:cover;display:block;}',
            // ── 对局 ──
            '.gs-screen{height:100%;min-height:0;display:flex;flex-direction:column;box-sizing:border-box;padding:calc(4px + var(--safe-top)) calc(12px + var(--safe-right)) calc(12px + var(--safe-bottom)) calc(12px + var(--safe-left));background:linear-gradient(180deg,var(--gs-bg1,#ffffff) 0%,var(--gs-bg2,#f5f5f2) 100%);overflow-y:auto;overflow-x:hidden;}',
            '.gs-topbar{display:flex;align-items:center;gap:8px;padding:6px 0 8px;flex-shrink:0;}',
            '.gs-topbar>.gs-title{flex:1;text-align:center;font-weight:700;color:var(--gs-txt,#33343b);font-size:15px;}',
            '.gs-ibtn{border:none;background:rgba(var(--ac-rgb,111,126,196),.10);color:var(--ac,#6f7ec4);width:30px;height:30px;border-radius:50%;font-size:14px;cursor:pointer;display:flex;align-items:center;justify-content:center;}',
            '.gs-seg{display:flex;border-radius:9px;overflow:hidden;border:1px solid #e3e3e0;}',
            '.gs-seg button{border:none;background:transparent;padding:4px 11px;font-size:12px;color:#9b9b93;cursor:pointer;}',
            '.gs-seg button.on{background:var(--ac,#6f7ec4);color:#fff;}',
            '.gs-body{display:flex;flex-wrap:wrap;align-items:flex-start;gap:14px;flex:1;min-height:0;}',
            '.gs-board-col{flex:1 1 320px;min-width:0;display:flex;flex-direction:column;gap:10px;}',
            '.gs-ctl{display:flex;gap:8px;justify-content:center;align-items:center;}',
            '.gs-btn{flex:1;border:none;border-radius:12px;padding:9px 8px;font-weight:700;font-size:13px;cursor:pointer;transition:transform .12s;}',
            '.gs-btn:active{transform:scale(.95);}',
            '.gs-btn-soft{background:var(--softbg,#e9ecf7);color:var(--softc,#4a5694);}',
            '.gs-btn-start{background:linear-gradient(145deg,var(--ac,#6f7ec4),rgba(var(--ac-rgb,111,126,196),.72));color:#fff;}',
            '.gs-btn-drop{background:var(--dropbg,#eef0f3);color:var(--dropc,#565a68);}',
            '.gs-board-wrap{position:relative;width:100%;max-width:340px;margin:0 auto;aspect-ratio:1/1;border-radius:22px;overflow:hidden;background:var(--boardbg,#eceff7);box-shadow:var(--boardsh,0 0 0 transparent);}',
            '.gs-board-wrap>canvas{width:100%;height:100%;display:block;}',
            '.gs-hint{position:absolute;left:50%;top:12%;transform:translateX(-50%);background:rgba(30,30,34,.6);color:#fff;font-size:11px;padding:5px 12px;border-radius:20px;white-space:nowrap;pointer-events:none;}',
            '.gs-hr{display:flex;align-items:center;justify-content:space-between;padding:4px 6px;}',
            '.gs-player{display:flex;align-items:center;gap:7px;}',
            '.gs-player.right{flex-direction:row-reverse;}',
            '.gs-player .gs-pn{font-size:12px;color:#33343b;font-weight:600;white-space:nowrap;}',
            '.gs-hearts{display:flex;gap:3px;align-items:center;}',
            '.gs-status{text-align:center;font-size:12px;color:#9b9b93;min-height:16px;}',
            '.gs-result{text-align:center;font-size:13px;font-weight:700;color:var(--ac,#6f7ec4);min-height:16px;}',
            '.gs-resbtn{display:inline-flex;border:none;border-radius:12px;padding:7px 16px;background:var(--ac,#6f7ec4);color:#fff;font-weight:700;font-size:13px;cursor:pointer;}',
            '.gs-history-col{flex:1 1 220px;min-width:200px;display:flex;flex-direction:column;border-left:1px solid #e9e9e6;padding-left:14px;min-height:0;box-sizing:border-box;}',
            '.gs-his-title{font-size:12px;font-weight:700;color:#9b9b93;margin-bottom:8px;letter-spacing:.5px;}',
            '.gs-his-list{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;display:flex;flex-direction:column;gap:8px;}',
            '.gs-rec{position:relative;display:flex;align-items:center;justify-content:space-between;gap:6px;padding:10px 10px 9px;background:#ffffff;border:1px solid #eceaea;border-radius:12px;flex-shrink:0;box-shadow:0 2px 6px rgba(0,0,0,.03);}',
            '.gs-rec .gs-recd{position:absolute;top:5px;left:10px;font-size:9px;color:#b0afaa;letter-spacing:.3px;}',
            '.gs-rec-side{display:flex;align-items:center;gap:6px;margin-top:12px;}',
            '.gs-rec-side .gs-rec-hearts{display:flex;gap:2px;}',
            '.gs-rec-who{position:absolute;top:5px;right:10px;font-size:9px;color:var(--ac,#6f7ec4);font-weight:700;}',
            '.gs-empty{color:#b0afaa;text-align:center;font-size:12px;padding:26px 0;}',
            // ── 2048 ──
            '.g2-score{display:inline-flex;align-items:center;gap:7px;margin:0 auto;padding:7px 18px;border-radius:999px;background:linear-gradient(135deg,#fffbe6,#ffeebb);color:var(--g2warm,#9a7a2a);font-size:12px;font-weight:800;letter-spacing:.6px;box-shadow:inset 0 0 0 1px rgba(201,164,92,.25),0 6px 14px rgba(226,178,92,.16);}',
            '.g2-score b{font-size:20px;color:var(--g2warmd,#8a6428);font-variant-numeric:tabular-nums;margin-left:2px;}',
            '.g2-start{min-width:150px;border-radius:999px!important;}',
            '.g2-screen .gs-seg button.on{background:linear-gradient(145deg,#fff4d6,#f9e3a8);color:#8a6d2f;}',
            '.g2-screen .gs-btn-start{background:linear-gradient(145deg,#fff4d6,#f9e3a8);color:#8a6d2f;}',
            '.g2-wrap{position:relative;width:100%;max-width:340px;margin:0 auto;aspect-ratio:1/1;border-radius:28px;padding:14px;box-sizing:border-box;background:linear-gradient(165deg,#fffbe8 0%,#fff3c4 55%,#ffe9ad 100%);box-shadow:inset 0 0 0 1px rgba(255,255,255,.9),0 14px 34px rgba(240,196,110,.22),0 4px 12px rgba(0,0,0,.04);overflow:hidden;}',
            '.g2-wrap::before{content:"";position:absolute;inset:0;border-radius:28px;pointer-events:none;background:radial-gradient(circle at 18% 12%,rgba(255,255,255,.9),transparent 42%),radial-gradient(circle at 85% 88%,rgba(255,214,140,.6),transparent 46%);}',
            '.g2-grid{position:relative;width:100%;height:100%;display:grid;grid-template-columns:repeat(4,1fr);grid-template-rows:repeat(4,1fr);gap:9px;}',
            '.g2-cell{border-radius:14px;background:#fdf1c4;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:24px;line-height:1;box-shadow:inset 0 0 0 1px rgba(255,255,255,.6);transition:transform .1s,background .12s;}',
            '.g2-cell b{color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.10);}',
            '.g2-cell.g2-2{background:#fffbe5;}.g2-cell.g2-4 b{color:#8a6a35;text-shadow:none;}.g2-cell.g2-2 b{color:#8a6a35;text-shadow:none;}',
            '.g2-cell.g2-4{background:#fff8d4;}',
            '.g2-cell.g2-8{background:#ffeab6;}',
            '.g2-cell.g2-16{background:#ffdd96;}',
            '.g2-cell.g2-32{background:#ffd078;}',
            '.g2-cell.g2-64{background:#f7c066;}',
            '.g2-cell.g2-128{background:#eeab58;}',
            '.g2-cell.g2-256{background:#e89b4d;}',
            '.g2-cell.g2-512{background:#e08a44;}',
            '.g2-cell.g2-1024{background:#d77b3d;}',
            '.g2-cell.g2-2048{background:#cd6d36;}',
            '.g2-cell.g2-big{font-size:18px;}',
            '.g2-hint{position:absolute;left:50%;bottom:7%;transform:translateX(-50%);background:rgba(60,50,60,.55);color:#fff;font-size:11px;padding:5px 14px;border-radius:20px;white-space:nowrap;pointer-events:none;}',
            '.g2-turn{text-align:center;font-size:12px;color:var(--gs-muted,#9b9b93);min-height:16px;font-weight:600;letter-spacing:.3px;}',
            '.g2-av{display:flex;align-items:center;justify-content:space-between;padding:2px 8px;}',
            '.g2-pl,.g2-pr{display:flex;align-items:center;gap:6px;}',
            '.g2-av .gs-pn{font-size:11px;color:var(--gs-muted2,#6a6e80);font-weight:700;white-space:nowrap;}',
            '.g2-hb{width:118px;height:30px;flex:none;overflow:visible;margin:0 4px;}',
            '.g2-hb path{fill:none;stroke:#f6a9c0;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:500;stroke-dashoffset:0;filter:drop-shadow(0 0 4px rgba(246,169,192,.5));animation:g2-beat 1.5s ease-in-out infinite;}',
            '@keyframes g2-beat{0%,100%{opacity:.72;stroke-width:2.0;}50%{opacity:1;stroke-width:2.8;}}',
            '.g2-result{text-align:center;font-size:13px;color:var(--g2warmd,#8a6428);font-weight:700;min-height:16px;}',
            '.g2-result b{font-size:17px;}',
            '.g2-rec{position:relative;flex-direction:row;align-items:center;}',
            '.g2-rec-av{display:flex;align-items:center;}',
            '.g2-rec-av>*{margin-left:-12px;}',
            '.g2-rec-av>*:first-child{margin-left:0;border:2px solid var(--gs-bg2,#f5f5f2);border-radius:50%;box-shadow:0 1px 3px rgba(0,0,0,.10);}',
            '.g2-rec-score{font-size:15px;font-weight:800;color:var(--g2warmd,#8a6428);font-variant-numeric:tabular-nums;}',
            // ── 2048 花边装饰 ──
            '.g2-wrap{outline:1.5px dotted rgba(226,178,120,.55);outline-offset:-9px;}',
            // ── 樱花花瓣散落 ──
            // gs-screen 建立层叠上下文，花瓣以负 z-index 置于所有内容之下，避免覆盖按钮/文字导致排版混乱
            '.gs-screen{position:relative;z-index:0;}',
            '.sakura{position:absolute;pointer-events:none;z-index:-1;}',
            '.sakura-leaf{display:block;animation:sakuraFall ease-in-out infinite;}',
            '@keyframes sakuraFall{0%,100%{transform:translateY(-5px) rotate(-10deg);}50%{transform:translateY(9px) rotate(12deg);}}',
            // 顶层内容行浮于花瓣之上，避免花瓣遮挡按钮/文字导致排版混乱
            '.gs-board-col>*:not(.sakura){position:relative;z-index:1;}',
            // ── 猜数字对决 ──
            '.gn-range{display:flex;align-items:center;justify-content:center;gap:4px;margin:0 auto;padding:6px 16px;border-radius:999px;background:linear-gradient(135deg,#f2fbf6,#e4f4ec);color:var(--gs-muted,#5f7a6f);font-size:12px;font-weight:700;letter-spacing:.5px;box-shadow:inset 0 0 0 1px rgba(159,212,192,.30),0 6px 14px rgba(120,190,165,.10);}',
            '.gn-range b{color:var(--ac-strong,#4f9e83);font-size:14px;margin:0 2px;font-variant-numeric:tabular-nums;}',
            '.gn-diff{display:flex;gap:8px;justify-content:center;margin:0 auto 6px;}',
            '.gn-diff-btn{flex:0 1 auto;padding:7px 16px;border-radius:999px;border:1.5px solid rgba(159,212,192,.42);background:rgba(255,255,255,.72);color:var(--gs-muted,#5f7a6f);font-size:12px;font-weight:700;letter-spacing:.5px;cursor:pointer;transition:all .15s;}',
            '.gn-diff-btn.sel{border-color:transparent;background:linear-gradient(135deg,#8fd0b2,#5fb393);color:#fff;box-shadow:0 4px 10px rgba(95,179,147,.35);}',
            'html[data-theme="dark"] .gn-diff-btn{background:rgba(31,44,38,.8);border-color:rgba(159,212,192,.2);color:#9fb7ad;}',
            // ── 猜数字：难易选择(毛玻璃胶囊) ──
            '.gn-stage{display:flex;flex-direction:column;align-items:center;justify-content:center;flex:1;min-height:0;gap:16px;margin:auto;width:100%;max-width:400px;text-align:center;}',
            '.gn-stage-title{font-size:22px;font-weight:800;color:var(--gn-title,#3f7a63);letter-spacing:.5px;}',
            '.gn-stage-sub{font-size:12px;color:var(--gs-muted,#7c9a8f);letter-spacing:1.5px;}',
            '.gn-caps{display:flex;gap:20px;width:100%;justify-content:center;margin-top:6px;}',
            '.gn-cap{flex:1;max-width:158px;display:flex;flex-direction:column;align-items:center;gap:7px;padding:22px 14px;border-radius:999px;border:none;cursor:pointer;color:var(--gs-txt,#33343b);background:rgba(255,255,255,.38);-webkit-backdrop-filter:blur(16px) saturate(150%);backdrop-filter:blur(16px) saturate(150%);border:1px solid rgba(255,255,255,.6);box-shadow:0 10px 26px rgba(120,190,165,.22),inset 0 1px 0 rgba(255,255,255,.65);transition:transform .15s,box-shadow .15s;}',
            '.gn-cap:active{transform:scale(.94);}',
            '.gn-cap-name{font-size:17px;font-weight:800;color:var(--ac-strong,#3f9a7a);}',
            '.gn-cap-sub{font-size:11px;color:var(--gs-muted,#7c9a8f);letter-spacing:.5px;font-variant-numeric:tabular-nums;}',
            '.gn-stage-tip{margin-top:2px;font-size:11px;color:var(--gs-muted,#9aafa6);letter-spacing:.5px;opacity:.8;}',
            '.gn-diffstage-col{align-self:stretch;justify-content:center;}',
            'html[data-theme="dark"] .gn-stage-title{color:#9ad7bc;}',
            'html[data-theme="dark"] .gn-cap{background:rgba(42,54,48,.42);border-color:rgba(159,212,192,.22);}',
            'html[data-theme="dark"] .gn-cap-name{color:#8fd4b8;}',
            'html[data-theme="dark"] .gn-cap-sub,html[data-theme="dark"] .gn-stage-sub,html[data-theme="dark"] .gn-stage-tip{color:#9aa9a5;}',
            '.gn-pad{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:16px;border-radius:28px;background:linear-gradient(165deg,#ffffff 0%,#f3faf6 60%,#eaf5ef 100%);box-shadow:inset 0 0 0 1px rgba(255,255,255,.7),0 14px 34px rgba(120,190,165,.13),0 4px 12px rgba(0,0,0,.04);min-height:300px;overflow:hidden;position:relative;flex-shrink:0;box-sizing:border-box;width:100%;}',
            '.gn-pad::before{content:"";position:absolute;top:-46px;right:-34px;width:160px;height:160px;border-radius:50%;background:radial-gradient(circle,rgba(159,212,192,.38),transparent 70%);pointer-events:none;}',
            '.gn-pad::after{content:"";position:absolute;bottom:-54px;left:-36px;width:180px;height:180px;border-radius:50%;background:radial-gradient(circle,rgba(248,214,220,.42),transparent 70%);pointer-events:none;}',
            '.gn-pad{outline:1.5px dotted rgba(159,212,192,.5);outline-offset:-9px;}',
            '.gn-big{position:relative;z-index:1;font-size:54px;line-height:1;filter:drop-shadow(0 8px 12px rgba(120,190,165,.20));animation:gn-float 2.6s ease-in-out infinite;}',
            '@keyframes gn-float{0%,100%{transform:translateY(0);}50%{transform:translateY(-6px);}}',
            '.gn-fb{position:relative;z-index:1;font-size:15px;color:var(--gs-txt,#33343b);text-align:center;line-height:1.7;padding:0 8px;font-weight:500;}',
            '.gn-fb b{color:var(--ac-strong,#4f9e83);font-variant-numeric:tabular-nums;font-weight:800;}',
            '.gn-input-row{position:relative;z-index:1;display:flex;gap:10px;align-items:stretch;}',
            '.gn-input{width:160px;padding:12px 16px;border:none;border-radius:999px;font-size:17px;text-align:center;background:rgba(255,255,255,.92);color:var(--gs-txt,#33343b);outline:none;box-shadow:inset 0 2px 6px rgba(120,190,165,.14),inset 0 0 0 1px rgba(120,190,165,.25);}',
            '.gn-input:focus{box-shadow:inset 0 2px 6px rgba(120,190,165,.14),0 0 0 3px rgba(159,212,192,.35);}',
            '.gn-submit{border:none;border-radius:999px;padding:12px 26px;font-size:15px;font-weight:800;background:linear-gradient(135deg,#7fc9ae,#4fae90);color:#fff;cursor:pointer;box-shadow:0 6px 14px rgba(79,174,144,.30);transition:transform .12s;}',
            '.gn-submit:active{transform:scale(.95);box-shadow:0 3px 8px rgba(79,174,144,.20);}',
            // ── 记忆翻牌 ──
            '.gm-score{display:flex;align-items:center;justify-content:center;gap:8px;margin:0 auto;padding:7px 18px;border-radius:999px;background:linear-gradient(135deg,#f8f5ff,#eee7fb);color:#6c5f92;font-size:12px;font-weight:800;letter-spacing:.4px;box-shadow:inset 0 0 0 1px rgba(183,165,224,.28),0 6px 14px rgba(160,135,215,.12);}',
            '.gm-score b{font-size:16px;color:var(--ac-strong,#7c66b8);font-variant-numeric:tabular-nums;}',
            '.gm-score i{font-style:normal;opacity:.45;margin:0 1px;}',
            '.gm-score span{font-size:11px;font-weight:600;color:#8b80a8;}',
            '.gm-wrap{position:relative;width:100%;max-width:340px;margin:0 auto;aspect-ratio:1/1;}',
            '.gm-grid{width:100%;height:100%;display:grid;grid-template-columns:repeat(4,1fr);grid-template-rows:repeat(4,1fr);gap:8px;}',
            '.gm-card{perspective:640px;border:none;background:none;padding:0;cursor:pointer;font-family:inherit;}',
            '.gm-inner{position:relative;display:block;width:100%;height:100%;transform-style:preserve-3d;transition:transform .38s ease;}',
            '.gm-card.on .gm-inner{transform:rotateY(180deg);}',
            '.gm-side{position:absolute;inset:0;border-radius:14px;display:flex;align-items:center;justify-content:center;backface-visibility:hidden;-webkit-backface-visibility:hidden;}',
            '.gm-back{background:linear-gradient(145deg,#f0e8fd,#dccbf3);box-shadow:inset 0 0 0 1px rgba(255,255,255,.7),0 4px 10px rgba(160,135,215,.16);}',
            '.gm-back::after{content:"";width:30%;height:30%;border-radius:50%;border:2px solid rgba(150,120,200,.32);}',
            '.gm-face{background:#fff;transform:rotateY(180deg);font-size:26px;line-height:1;box-shadow:inset 0 0 0 1px rgba(183,165,224,.2),0 3px 8px rgba(0,0,0,.06);}',
            '.gm-card.match .gm-face{background:linear-gradient(145deg,#fff,#f2e9ff);box-shadow:inset 0 0 0 1.5px rgba(160,135,215,.45),0 3px 8px rgba(0,0,0,.06);}',
            '.gm-card.match{animation:gmPop .32s ease;}',
            '@keyframes gmPop{0%{transform:scale(1);}50%{transform:scale(1.07);}100%{transform:scale(1);}}',
            '.gm-status{text-align:center;font-size:12px;color:#9b9b93;min-height:16px;font-weight:600;letter-spacing:.3px;}',
            // ── 黑白棋 ──
            '.rv-score{display:flex;align-items:center;justify-content:center;gap:10px;margin:0 auto;padding:7px 18px;border-radius:999px;background:linear-gradient(135deg,#f4fbfb,#e2f2f3);color:#4f7377;font-size:12px;font-weight:800;letter-spacing:.4px;box-shadow:inset 0 0 0 1px rgba(143,192,200,.3),0 6px 14px rgba(120,185,195,.12);}',
            '.rv-score b{font-size:16px;color:var(--ac-strong,#4f858c);font-variant-numeric:tabular-nums;margin:0 2px;}',
            '.rv-score i{font-style:normal;opacity:.45;}',
            '.rv-score .rv-dot{width:9px;height:9px;border-radius:50%;display:inline-block;margin-right:3px;vertical-align:-1px;}',
            '.rv-score .rv-dot.u{background:#2f2f35;}',
            '.rv-score .rv-dot.d{background:#f5f5f2;box-shadow:inset 0 0 0 1px rgba(120,130,170,.45);}',
            'html[data-theme="dark"] .rv-score{background:linear-gradient(135deg,#20302f,#1b292c);color:#9fc4c6;box-shadow:inset 0 0 0 1px rgba(143,192,200,.18);}',
            'html[data-theme="dark"] .rv-score b{color:#a9d3d6;}',
            'html[data-theme="dark"] .rv-score .rv-dot.d{background:#d8d8d4;}',
            'html[data-theme="dark"] .gm-score{background:linear-gradient(135deg,#262233,#211d2c);color:#b6a9d6;box-shadow:inset 0 0 0 1px rgba(183,165,224,.16);}',
            'html[data-theme="dark"] .gm-score b{color:#c7b6ee;}',
            'html[data-theme="dark"] .gm-score span{color:#9d93b5;}',
            'html[data-theme="dark"] .gm-back{background:linear-gradient(145deg,#3a3348,#2b2637);box-shadow:inset 0 0 0 1px rgba(255,255,255,.06),0 4px 10px rgba(0,0,0,.35);}',
            'html[data-theme="dark"] .gm-back::after{border-color:rgba(200,180,240,.24);}',
            'html[data-theme="dark"] .gm-face{background:#2a2634;box-shadow:inset 0 0 0 1px rgba(255,255,255,.06),0 3px 8px rgba(0,0,0,.3);}',
            'html[data-theme="dark"] .gm-card.match .gm-face{background:linear-gradient(145deg,#363045,#2b2636);box-shadow:inset 0 0 0 1.5px rgba(183,165,224,.4);}',
            'html[data-theme="dark"] .gm-status{color:#9a9aa5;}',
            // ── 深色跟随系统 ──
            'html[data-theme="dark"] .gs-screen{--gs-bg1:#17181c;--gs-bg2:#1e1f24;--gs-txt:#e7e6ee;--gs-muted:#9a9aa5;--gs-muted2:#a9a9b5;}',
            'html[data-theme="dark"] .gs-player .gs-pn{color:#e7e6ee;}',
            'html[data-theme="dark"] .g2-score{color:#d8c39a;}',
            'html[data-theme="dark"] .g2-score b,html[data-theme="dark"] .g2-result,html[data-theme="dark"] .g2-rec-score{color:#e8d09d;}',
            'html[data-theme="dark"] .g2-wrap{background:#23251f;}',
            'html[data-theme="dark"] .g2-cell{background:rgba(215,182,120,.14);}',
            'html[data-theme="dark"] .g2-rec-av>*:first-child{border-color:#1e1f24;}',
            'html[data-theme="dark"] .gs-seg{border-color:#33343b;}',
            'html[data-theme="dark"] .gs-seg button{color:#9a9aa5;}',
            'html[data-theme="dark"] .gs-history-col{border-color:#2c2d33;}',
            'html[data-theme="dark"] .gs-rec,html[data-theme="dark"] .gs-empty{background:#232329;}',
            'html[data-theme="dark"] .gs-rec{border-color:#2f2f36;}',
            'html[data-theme="dark"] .gs-empty{color:#8a8a94;}',
            'html[data-theme="dark"] .gs-rec .gs-recd{color:#7f7f88;}',
            'html[data-theme="dark"] .gs-status{color:#9a9aa5;}',
            'html[data-theme="dark"] .gs-btn-soft{background:rgba(246,169,192,.16);color:#f2b3c6;}',
            'html[data-theme="dark"] .gs-btn-drop{background:rgba(255,255,255,.08);color:#cfcfd8;}',
            'html[data-theme="dark"] .gs-btn-start{background:linear-gradient(145deg,rgba(var(--ac-rgb,111,126,196),.85),rgba(var(--ac-rgb,111,126,196),.42));color:#fff;}',
            'html[data-theme="dark"] .gs-resbtn{background:rgba(var(--ac-rgb,111,126,196),.8);}',
            'html[data-theme="dark"] .gn-fb,html[data-theme="dark"] .gn-range b{color:#e7e6ee;}',
            'html[data-theme="dark"] .gn-range{background:linear-gradient(135deg,#22312b,#1f2c26);box-shadow:inset 0 0 0 1px rgba(159,212,192,.16);}',
            'html[data-theme="dark"] .gn-range b{color:#8fd4b8;}',
            'html[data-theme="dark"] .gn-fb b{color:#8fd4b8;}',
            'html[data-theme="dark"] .gn-pad{background:linear-gradient(165deg,#1c221e 0%,#232b26 60%,#26302a 100%);box-shadow:inset 0 0 0 1px rgba(255,255,255,.05);}',
            'html[data-theme="dark"] .gn-pad::after{background:radial-gradient(circle,rgba(79,174,144,.22),transparent 70%);}',
            'html[data-theme="dark"] .gn-input{background:rgba(255,255,255,.06);color:#e7e6ee;box-shadow:inset 0 2px 6px rgba(0,0,0,.35),inset 0 0 0 1px rgba(159,212,192,.20);}',
            // ── 窄屏 / 布局兜底：避免两栏挤压成细列、内容溢出或被截断 ──
            '.gs-hr{flex-wrap:wrap;row-gap:6px;}',
            '.gs-player .gs-hearts{flex-shrink:0;}',
            '.gs-pn{overflow:hidden;text-overflow:ellipsis;max-width:46vw;}',
            '.gn-fb{white-space:normal;word-break:break-word;}',
            '@media(max-width:900px){.gs-history-col{display:none;}',
            '.gs-body.gs-show-hist .gs-board-col{display:none;}',
            '.gs-body.gs-show-hist .gs-history-col{display:flex;}}'
        ].join('\n');
        document.head.appendChild(el);
    }

    // ── 会话 ────────────────────────────────
    function newSession (game) {
        var n = GAME_META[game].n;
        var board = [];
        for (var i = 0; i < n; i++) { board.push(new Array(n).fill(0)); }
        // 黑白棋：中心四子开局（黑=玩家，白=梦角）
        if (game === 'reversi') {
            board[3][3] = USER; board[4][4] = USER;
            board[3][4] = DREAM; board[4][3] = DREAM;
        }
        state = {
            cid: (gameContact() && gameContact().id) || '',
            game: game,
            n: n,
            board: board,
            turn: 'user',
            started: false,
            over: false,
            sessionOver: false,
            score: 0,            // 2048：累计得分
            guessCount: 0,       // 猜数字：本轮已猜次数
            gnDiff: 'easy',      // 猜数字：难度 easy(0~100) / hard(0~1000)
            gnDiffPicked: false, // 猜数字：是否已选择难度(进入开局界面)
            gnLo: 0,             // 猜数字：当前已知下限
            gnHi: n,             // 猜数字：当前已知上限
            gnAnswer: 0,         // 猜数字：本轮秘密数字
            dreamHearts: [true, true, true],
            userHearts: [true, true, true],
            coqUsed: 0, cheUsed: 0,
            prisoners: [0, 0],   // [捕黑, 捕白]
            moves: [],           // 棋盘快照栈（保留）
            userUndo: [],        // 玩家每手落子前快照（悔棋用）
            lastMove: null,      // {r,c,color}
            koHist: [],          // go：每手后的局面字符串（简单劫）
            passes: 0,
            userPassed: false,   // 围棋：玩家是否让手
            dreamPassed: false,  // 围棋：梦角是否让手
            result: null,         // 整局结果 {winner, dBroken, uBroken}
            memCards: game === 'memory' ? memDeck() : [],        // 记忆翻牌：牌面 {v,done}
            memUp: [],           // 记忆翻牌：当前翻开的牌
            memBusy: false,      // 记忆翻牌：结算两张牌中
            memKnown: {},        // 记忆翻牌：梦角记住的牌 position -> 值
            userPairs: 0,        // 记忆翻牌：本轮玩家配对数
            dreamPairs: 0,       // 记忆翻牌：本轮梦角配对数
            revScore: null,      // 黑白棋：终局子数 {u,d}
            dreamMercy: (game === 'gomoku' || game === 'go' || game === 'reversi') && Math.random() < 0.15  // 棋类：本盘 15% 概率梦角让着用户，整体下弱
        };
    }

    // ── 主界面渲染 ─────────────────────────
    function openGame(game) {
        injectStyle();
        clearAi();
        var view = document.getElementById('view-games');
        if (view) view.classList.add('games-playing');
        newSession(game);
        renderScreen();
    }
    global._goOpen = openGame;
    global._goBack = function () {
        clearAi();
        state = null;
        renderGrid();
    };
    global._goSwitchView = function (v, el) {
        if (!state) return;
        var body = document.querySelector('.gs-body');
        if (!body) return;
        if (v === 'hist') body.classList.add('gs-show-hist');
        else body.classList.remove('gs-show-hist');
        var seg = body.closest('.gs-screen').querySelectorAll('.gs-seg button');
        for (var i = 0; i < seg.length; i++) seg[i].classList.toggle('on', seg[i].getAttribute('data-v') === v);
    };

    function renderScreen() {
        if (!state) return;
        var panel = document.getElementById('games-body');
        if (!panel) return;
        if (state.game === '2048') { renderScreen2048(panel); return; }
        if (state.game === 'guessnum') { renderScreenGuessNum(panel); return; }
        if (state.game === 'memory') { renderScreenMemory(panel); return; }
        var m = GAME_META[state.game];
        var dream = partnerName(), you = myName();
        panel.innerHTML =
            '<div class="gs-screen">'
            + '<div class="gs-topbar">'
            +   '<button class="gs-ibtn" onclick="window._goBack()"><i class="fas fa-chevron-left"></i></button>'
            +   '<span class="gs-title">' + esc(m.name) + '</span>'
            +   '<div class="gs-seg">'
            +     '<button data-v="board" class="on" onclick="window._goSwitchView(\'board\',this)">棋局</button>'
            +     '<button data-v="hist" onclick="window._goSwitchView(\'hist\',this)">历史</button>'
            +   '</div>'
            + '</div>'
            + '<div class="gs-body">'
            +   '<div class="gs-board-col">'
            +     ctlHTML()
            +     (state.game === 'reversi' ? rvScoreHTML() : '')
            +     '<div class="gs-board-wrap" id="gs-board-wrap">'
            +       '<canvas id="gs-board"></canvas>'
            +      (state.started && !state.sessionOver && !state.draw ? '<div class="gs-hint">' + (state.turn === 'user' ? '轮到' + esc(myName()) + '落子' : esc(dream) + '思考中…') + '</div>' : '')
            +     '</div>'
            +     statusHTML()
            +     heartsHTML(dream, you)
            +     resultHTML()
            +   '</div>'
            +   histPanelHTML()
            + '</div>'
            + '</div>';
        var scr = panel.querySelector('.gs-screen');
        if (scr) applyPalette(scr, state.game);
        var cv = document.getElementById('gs-board');
        if (cv) {
            cv.width = BOARD_PX; cv.height = BOARD_PX;
            cv.addEventListener('click', onBoardClick);
        }
        var wrap = document.getElementById('gs-board-wrap');
        if (wrap) {
            wrap.addEventListener('click', function () {
                // 当前为窄屏历史视图时点击返回棋局
                if (wrap.closest('.gs-body').classList.contains('gs-show-hist')) global._goSwitchView('board');
            });
        }
        renderBoard();
        // 若游戏未开始，给出提示
        if (!state.started && !state.sessionOver) setTimeout(function () { hint('点击「开始」开局'); }, 60);
    }

    function ctlHTML() {
        var d = (state.coqUsed >= 2) ? ' title="本局撒娇次数已用完"' : '';
        var c = (state.cheUsed >= 5) ? ' title="本局耍赖次数已用完"' : '';
        var passBtn = state.game === 'go'
            ? '<button class="gs-btn gs-btn-soft" onclick="window._goPass(this)"><i class="fas fa-hand-paper"></i> 让手</button>'
            : '';
        return '<div class="gs-ctl">'
            + '<button class="gs-btn gs-btn-soft" onclick="window._goCoquettish(this)"' + d + '><i class="fas fa-heart-broken"></i> 撒娇</button>'
            + '<button class="gs-btn gs-btn-start" onclick="window._goStart(this)">开始</button>'
            + '<button class="gs-btn gs-btn-drop" onclick="window._goCheat(this)"' + c + '><i class="fas fa-undo"></i> 耍赖</button>'
            + passBtn
            + '</div>';
    }
    function statusHTML() {
        if (state.sessionOver || state.draw) return '';
        return '<div class="gs-status" id="gs-status">' + (state.started ? (state.turn === 'user' ? '🙂 轮到' + esc(myName()) + '落子' : '🤖 ' + esc(partnerName()) + '回合') : '点击「开始」开始游戏') + '</div>';
    }
    function heartsHTML(dream, you) {
        return '<div class="gs-hr">'
            + '<div class="gs-player"><span class="gs-hearts">' + heartIcons(state.dreamHearts) + '</span>' + avHTML(true, 36) + ' <span class="gs-pn">' + esc(dream) + '</span></div>'
            + '<div class="gs-player right"><span class="gs-pn">' + esc(you) + '</span>' + avHTML(false, 36) + ' <span class="gs-hearts">' + heartIcons(state.userHearts) + '</span></div>'
            + '</div>';
    }
    function resultHTML() {
        // 平局不算整局结束（不扣心），单独展示结果与「继续下一轮」
        if (state.draw && state.result && state.result.winner === 'draw') {
            return '<div class="gs-result">平局！双方都不扣心'
                + ' <button class="gs-resbtn" onclick="window._goDrawNext()">再来一局</button></div>';
        }
        if (!state.sessionOver || !state.result) return '';
        if (state.game === '2048') {
            return '<div class="g2-result">本局得分 <b>' + (state.result.score || 0) + '</b>'
                + ' <button class="gs-resbtn" onclick="window._goRestart(this)">再来一局</button></div>';
        }
        var w = state.result.winner === 'user' ? esc(myName()) : esc(partnerName());
        return '<div class="gs-result">' + w + ' 获胜！'
            + ' <button class="gs-resbtn" onclick="window._goRestart(this)">再来一局</button></div>';
    }
    global._goRestart = function () { if (!state) return; clearAi(); newSession(state.game); renderScreen(); };
    // 平局后继续下一轮：保留双方爱心与已用次数，不重新开一整局
    global._goDrawNext = function () {
        if (!state) return;
        state.draw = false;
        state.result = null;
        state.over = false;
        beginRound('user');
    };

    function histPanelHTML() {
        var m = GAME_META[state.game];
        var recs = getRecords()[state.game];
        var items = recs && recs.length
            ? recs.slice().reverse().map(function (r) { return recordHTML(r); }).join('')
            : '<div class="gs-empty">暂无对战记录</div>';
        return '<div class="gs-history-col">'
            + '<div class="gs-his-title">对战记录 · ' + esc(m.name) + '</div>'
            + '<div class="gs-his-list">' + items + '</div>'
            + '</div>';
    }
    function recordHTML(r) {
        if (state.game === '2048') return recordHTML2048(r);
        var who = r.winner === 'draw' ? '平局' : (r.winner === 'user' ? myName() + ' 获胜' : partnerName() + ' 获胜');
        if (r.uPairs != null) who += ' · ' + r.uPairs + ':' + r.dPairs;
        if (r.uScore != null) who += ' · ' + r.uScore + ':' + r.dScore;
        return '<div class="gs-rec">'
            + '<span class="gs-recd">' + esc(r.d) + '</span>'
            + '<span class="gs-rec-who">' + esc(who) + '</span>'
            + '<div class="gs-rec-side">' + avHTML(true, 30) + '<span class="gs-rec-hearts">' + heartIcons(brokenToBools(r.dBroken), 13) + '</span></div>'
            + '<div class="gs-rec-side">' + avHTML(false, 30) + '<span class="gs-rec-hearts">' + heartIcons(brokenToBools(r.uBroken), 13) + '</span></div>'
            + '</div>';
    }
    function brokenToBools(k) {
        return [(k < 1), (k < 2), (k < 3)];
    }
    function dateStr() {
        var d = new Date();
        return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
    }

    // ── 顶栏按钮 ───────────────────────────
    // 开启一轮：清空棋盘，指定先手方；梦角先手则自动下第一手。
    function beginRound(firstTurn) {
        // 2048：清空网格，初始两个血块，随机先手
        if (state.game === '2048') {
            state.over = false;
            state.sessionOver = false;
            state.started = true;
            state.score = 0;
            var b = state.board;
            for (var rr = 0; rr < b.length; rr++) for (var cc = 0; cc < b[0].length; cc++) b[rr][cc] = 0;
            g2AddTile(b); g2AddTile(b);
            state.turn = firstTurn;
            renderScreen();
            if (firstTurn === 'dream') schedule2048();
            return;
        }
        if (state.game === 'guessnum') {
            state.over = false;
            state.sessionOver = false;
            state.started = true;
            state.guessCount = 0;
            state.n = state.gnDiff === 'hard' ? 1000 : 100;
            state.gnLo = 0;
            state.gnHi = state.n;
            state.gnAnswer = Math.floor(Math.random() * (state.n + 1));
            state.turn = firstTurn;
            renderScreen();
            if (firstTurn === 'dream') scheduleGnAI();
            return;
        }
        if (state.game === 'memory') {
            state.over = false;
            state.sessionOver = false;
            state.started = true;
            state.memCards = memDeck();
            state.memUp = [];
            state.memBusy = false;
            state.memKnown = {};
            state.userPairs = 0;
            state.dreamPairs = 0;
            state.memRoundInfo = null;
            state.userUndo = [];
            state.turn = firstTurn;
            renderScreen();
            if (firstTurn === 'dream') scheduleMemoryAi();
            return;
        }
        if (state.game === 'reversi') {
            state.over = false;
            state.sessionOver = false;
            state.draw = false;
            state.result = null;
            state.started = true;
            state.board = emptyBoard(8);
            state.board[3][3] = USER; state.board[4][4] = USER;
            state.board[3][4] = DREAM; state.board[4][3] = DREAM;
            state.lastMove = null;
            state.userUndo = [];
            state.revScore = null;
            state.turn = 'user';
            renderScreen();
            return;
        }
        state.over = false;
        state.sessionOver = false;
        state.draw = false;
        state.result = null;
        state.started = true;
        state.board = emptyBoard(state.n);
        state.lastMove = null;
        state.koHist.length = 0;
        state.userUndo.length = 0;
        state.prisoners = [0, 0];
        state.userPassed = false;
        state.dreamPassed = false;
        state.turn = firstTurn;
        renderScreen();
        if (firstTurn === 'dream') scheduleAi();
    }
    global._goStart = function () {
        if (!state || state.sessionOver || state.started) return;
        // 围棋固定用户执黑先行；其他棋类随机决定谁先落子
        beginRound(state.game === 'go' ? 'user' : (Math.random() < 0.5 ? 'user' : 'dream'));
    };
    global._goCoquettish = function () {
        if (!state) return;
        if (state.coqUsed >= 2) { notify('本局撒娇次数已用完（最多2次）'); return; }
        if (brokenCount(state.userHearts) === 0) { notify('你的爱心都完好无损哦'); return; }
        var ok = Math.random() < 0.5;
        if (ok) {
            state.coqUsed++;
            for (var i = 0; i < 3; i++) if (!state.userHearts[i]) { state.userHearts[i] = true; break; }
            notify(partnerName() + '同意了你的撒娇，一颗爱心恢复完整 💗');
        } else {
            notify(partnerName() + '笑着摇摇头，拒绝了这次撒娇');
        }
        renderScreen();
    };
    global._goCheat = function () {
        if (!state) return;
        if (state.sessionOver || state.draw || !state.started) { notify('游戏进行中才能悔棋'); return; }
        if (state.cheUsed >= 5) { notify('本局耍赖次数已用完（最多5次）'); return; }
        if (state.userUndo.length === 0) { notify('还没有可悔的棋'); return; }
        var ok = Math.random() < 0.5;
        if (ok) {
            state.cheUsed++;
            undoMove();
            notify(partnerName() + '噘噘嘴，同意了你的悔棋 ⏪');
        } else {
            notify('被' + partnerName() + '识破了，耍赖失败！');
        }
        // 不管成功与否都刷新（成功时棋盘已变）
        renderScreen();
    };

    // ── 棋盘交互 ───────────────────────────
    function onBoardClick(e) {
        if (!state || !state.started || state.sessionOver || state.over || state.turn !== 'user') return;
        var cv = e.currentTarget;
        var rect = cv.getBoundingClientRect();
        var scale = rect.width / cv.width;
        var x = (e.clientX - rect.left) / scale;
        var y = (e.clientY - rect.top) / scale;
        if (state.game === 'reversi') {
            var rc = BOARD_PX / 8;
            var col2 = Math.floor(x / rc), row2 = Math.floor(y / rc);
            if (row2 >= 0 && row2 < 8 && col2 >= 0 && col2 < 8) doReversiMove(row2, col2);
            return;
        }
        var n = state.n, cell = (BOARD_PX - 2 * MARGIN) / (n - 1);
        var col = Math.round((x - MARGIN) / cell), row = Math.round((y - MARGIN) / cell);
        if (row < 0 || row >= n || col < 0 || col >= n) return;
        if (state.board[row][col]) return;
        doUserMove(row, col);
    }

    function doUserMove(r, c) {
        var res = state.game === 'go' ? simulateMove(r, c, USER) : null;
        if (state.game === 'go' && !res) { notify('该位置不能落子（禁入/自提）'); return; }
        // 记录本手落子前快照（悔棋时恢复，可连悔多手）
        state.userUndo.push({ board: cloneBoard(state.board), prisoners: state.prisoners.slice(), koLen: state.koHist.length });
        if (state.game === 'gomoku') state.board[r][c] = USER;
        else { state.board = res.board; state.prisoners = res.prisoners; }
        state.lastMove = { r: r, c: c, color: USER };
        if (state.game === 'go') {
            state.koHist.push(boardKey(state.board));
            // 真实落子后打断连续让手
            state.userPassed = false;
            state.dreamPassed = false;
        }
        var win = state.game === 'gomoku' && checkWin(r, c, USER);
        if (win) { afterRound('', true); }
        else if (boardFull() && state.game === 'gomoku') {
            // 五子棋盘满且无五连 → 平局收场，不走 AI
            endDraw('棋盘已满，本局平局');
        }
        else if (boardFull() && state.game === 'go') { scoreGo(); }
        else { state.turn = 'dream'; refresh(); scheduleAi(); }
    }

    function scheduleAi() {
        clearAi();
        // 梦角响应时间：五子棋/围棋随机 2s ~ 15s，营造思考延迟
        var delay = 2000 + Math.floor(Math.random() * 13000);
        aiTimer = setTimeout(function () {
            aiTimer = null;
            if (!state || state.sessionOver || state.over || state.turn !== 'dream') return;
            var mv = state.game === 'gomoku' ? aiGomoku() : aiGo();
            if (!mv) {
                // 满盘且没有任何候选点：五子棋判平局；围棋理论上不会出现
                if (state.game === 'gomoku' && boardFull()) endDraw('棋盘已满，本局平局');
                else { state.turn = 'user'; refresh(); }
                return;
            }
            if (mv === 'pass') { passRound('dream'); return; }
            else {
                state.board = mv.board;
                if (mv.prisoners) state.prisoners = mv.prisoners;
                state.lastMove = { r: mv.r, c: mv.c, color: DREAM };
                if (state.game === 'go') {
                    state.koHist.push(boardKey(state.board));
                    // 真实落子后打断连续让手
                    state.userPassed = false;
                    state.dreamPassed = false;
                }
                // 完成一个回合 → 轮到用户
                var win = state.game === 'gomoku' && checkWin(mv.r, mv.c, DREAM);
                if (win) afterRound('', false);
                else if (boardFull() && state.game === 'gomoku') endDraw('棋盘已满，本局平局');
                else if (boardFull() && state.game === 'go') scoreGo();
                else { state.turn = 'user'; refresh(); }
            }
        }, delay);
    }
    function clearAi() { if (aiTimer) { clearTimeout(aiTimer); aiTimer = null; } memClearTimer(); }

    // 围棋让手：一方无棋可下（或主动放弃）时跳过。双方连续让手则按数子法结算本轮。
    function passRound(player) {
        if (player === 'user') state.userPassed = true; else state.dreamPassed = true;
        var consecutive = player === 'user' ? state.dreamPassed : state.userPassed;
        if (consecutive) { scoreGo(); return; }
        notify(player === 'user' ? '你让一手' : (partnerName() + '让一手'));
        state.turn = player === 'user' ? 'dream' : 'user';
        if (state.turn === 'dream') scheduleAi();
        refresh();
    }
    // 玩家主动让手（仅围棋）
    global._goPass = function () {
        if (!state || state.sessionOver || state.draw || state.over || !state.started || state.game !== 'go' || state.turn !== 'user') return;
        passRound('user');
    };

    function undoMove() {
        if (state.userUndo.length === 0) return;
        var snap = state.userUndo.pop();
        if (state.game === 'memory' && snap.mem) {
            var m = snap.mem;
            state.memCards = m.cards.map(function (c) { return { v: c.v, done: c.done }; });
            state.memUp = m.up.slice();
            state.userPairs = m.uP;
            state.dreamPairs = m.dP;
            state.memBusy = false;
            state.turn = 'user';
            state.memKnown = {};
            memClearTimer();
            clearAi();
            return;
        }
        state.board = snap.board;
        if (snap.prisoners) state.prisoners = snap.prisoners;
        if (typeof snap.koLen === 'number') state.koHist.length = snap.koLen;
        state.turn = 'user';
        state.lastMove = null;
        state.userPassed = false;
        state.dreamPassed = false;
        clearAi();
    }

    // ══ 记忆翻牌 ═════════════════════════════
    // 4×4 共十六张牌（八对），轮流翻两张：配对成功得一分并继续，配错换手。
    // 八对全部翻完比较配对数，多者赢下本轮，输方碎一颗心。
    var MEM_FACES = ['🍓', '🌸', '🌙', '⭐', '🎀', '🍰', '🐱', '💌'];
    var _memTimer = null;
    function memClearTimer() { if (_memTimer) { clearTimeout(_memTimer); _memTimer = null; } }

    function memDeck() {
        var cards = [];
        for (var i = 0; i < MEM_FACES.length; i++) {
            cards.push({ v: MEM_FACES[i], done: false });
            cards.push({ v: MEM_FACES[i], done: false });
        }
        for (var j = cards.length - 1; j > 0; j--) {
            var k = Math.floor(Math.random() * (j + 1));
            var t = cards[j]; cards[j] = cards[k]; cards[k] = t;
        }
        return cards;
    }
    function memLeft() {
        var n = 0;
        for (var i = 0; i < state.memCards.length; i++) if (!state.memCards[i].done) n++;
        return Math.ceil(n / 2);
    }
    function memStatusText() {
        if (state.sessionOver) return '';
        if (!state.started) return '点击「开始」开始游戏';
        if (state.memBusy) return '看看翻到了什么…';
        if (state.memUp.length === 1) return state.turn === 'user' ? '再翻一张' : partnerName() + '正在翻牌…';
        return state.turn === 'user' ? '轮到' + myName() + '翻牌' : partnerName() + '正在翻牌…';
    }
    function memGridHTML() {
        var h = '';
        for (var i = 0; i < state.memCards.length; i++) {
            var c = state.memCards[i];
            var up = c.done || state.memUp.indexOf(i) >= 0;
            h += '<button type="button" class="gm-card' + (up ? ' on' : '') + (c.done ? ' match' : '')
                + '" data-i="' + i + '" onclick="window._gmFlip(' + i + ')">'
                + '<span class="gm-inner">'
                + '<span class="gm-side gm-back"></span>'
                + '<span class="gm-side gm-face">' + c.v + '</span>'
                + '</span></button>';
        }
        return h;
    }
    function memPaint() {
        if (!state || state.game !== 'memory') return;
        var grid = document.getElementById('gm-grid');
        if (grid) {
            var els = grid.querySelectorAll('.gm-card');
            for (var i = 0; i < els.length; i++) {
                var card = state.memCards[i];
                var done = !!(card && card.done);
                var up = done || state.memUp.indexOf(i) >= 0;
                els[i].classList.toggle('on', up);
                els[i].classList.toggle('match', done);
            }
        }
        var pd = document.getElementById('gm-pd'), pu = document.getElementById('gm-pu'), lf = document.getElementById('gm-left');
        if (pd) pd.textContent = state.dreamPairs || 0;
        if (pu) pu.textContent = state.userPairs || 0;
        if (lf) lf.textContent = memLeft();
        var st = document.getElementById('gm-status');
        if (st) st.textContent = memStatusText();
    }
    function renderScreenMemory(panel) {
        var m = GAME_META[state.game], dream = partnerName(), you = myName();
        panel.innerHTML =
            '<div class="gs-screen gm-screen">'
            + '<div class="gs-topbar">'
            +   '<button class="gs-ibtn" onclick="window._goBack()"><i class="fas fa-chevron-left"></i></button>'
            +   '<span class="gs-title">' + esc(m.name) + '</span>'
            +   '<div class="gs-seg">'
            +     '<button data-v="board" class="on" onclick="window._goSwitchView(\'board\',this)">游戏</button>'
            +     '<button data-v="hist" onclick="window._goSwitchView(\'hist\',this)">历史</button>'
            +   '</div>'
            + '</div>'
            + '<div class="gs-body">'
            +   '<div class="gs-board-col">'
            +     ctlHTML()
            +     '<div class="gm-score">'
            +       '<span>' + esc(dream) + '</span> <b id="gm-pd">' + (state.dreamPairs || 0) + '</b><i>:</i><b id="gm-pu">' + (state.userPairs || 0) + '</b> <span>' + esc(you) + '</span>'
            +       '<i>·</i><span>还剩 <b id="gm-left" style="font-size:12px">' + memLeft() + '</b> 对</span>'
            +     '</div>'
            +     '<div class="gm-wrap" id="gs-board-wrap">'
            +       '<div class="gm-grid" id="gm-grid">' + memGridHTML() + '</div>'
            +     '</div>'
            +     '<div class="gm-status" id="gm-status">' + esc(memStatusText()) + '</div>'
            +     heartsHTML(dream, you)
            +     resultHTML()
            +   '</div>'
            +   histPanelHTML()
            + '</div>'
            + '</div>';
        var scr = panel.querySelector('.gs-screen');
        if (scr) applyPalette(scr, state.game);
    }
    global._gmFlip = function (i) {
        if (!state || state.game !== 'memory' || !state.started || state.sessionOver || state.over) return;
        if (state.turn !== 'user' || state.memBusy) return;
        memFlip(i, 'user');
    };
    function memFlip(i, by) {
        if (!state || state.game !== 'memory' || state.sessionOver || state.over) return;
        var card = state.memCards[i];
        if (!card || card.done || state.memUp.indexOf(i) >= 0) return;
        if (by === 'user') {
            state.userUndo.push({
                mem: {
                    cards: state.memCards.map(function (c) { return { v: c.v, done: c.done }; }),
                    up: state.memUp.slice(),
                    uP: state.userPairs,
                    dP: state.dreamPairs,
                    turn: state.turn
                }
            });
        }
        state.memUp.push(i);
        // 翻开的牌双方都能看到；梦角按概率记住，模拟记牌水平
        if (Math.random() < 0.85) state.memKnown[i] = card.v;
        memPaint();
        if (state.memUp.length < 2) {
            // 第一张：梦角稍后再翻第二张
            if (by === 'dream') {
                memClearTimer();
                _memTimer = setTimeout(function () {
                    _memTimer = null;
                    if (!state || state.game !== 'memory' || state.turn !== 'dream' || state.sessionOver) return;
                    var j = memPickSecond(i);
                    if (j != null) memFlip(j, 'dream');
                }, 780);
            }
            return;
        }
        var same = state.memCards[state.memUp[0]].v === state.memCards[state.memUp[1]].v;
        state.memBusy = true;
        memPaint();
        memClearTimer();
        _memTimer = setTimeout(function () {
            _memTimer = null;
            if (!state || state.game !== 'memory' || state.sessionOver) return;
            if (same) {
                for (var k = 0; k < state.memUp.length; k++) {
                    var idx = state.memUp[k];
                    if (state.memCards[idx]) state.memCards[idx].done = true;
                    delete state.memKnown[idx];
                }
                if (by === 'user') state.userPairs++; else state.dreamPairs++;
            }
            state.memUp = [];
            state.memBusy = false;
            if (same) {
                var left = 0;
                for (var q = 0; q < state.memCards.length; q++) if (!state.memCards[q].done) left++;
                if (!left) { memRoundEnd(); return; }
                memPaint();
                if (by === 'dream') { state.turn = 'dream'; scheduleMemoryAi(); }
                return;
            }
            state.turn = by === 'user' ? 'dream' : 'user';
            memPaint();
            if (state.turn === 'dream') scheduleMemoryAi();
        }, same ? 470 : 900);
    }
    function memRoundEnd() {
        state.over = true;
        state.memBusy = false;
        var u = state.userPairs || 0, d = state.dreamPairs || 0;
        state.memRoundInfo = { u: u, d: d };
        if (u === d) {
            notify('这一局 ' + u + ' : ' + d + ' 打平，重新开一局');
            beginRound(Math.random() < 0.5 ? 'user' : 'dream');
            return;
        }
        resolveHearts(u > d, '配对数 ' + u + ' : ' + d);
        renderScreen();
    }
    // 梦角选第一张：优先翻已知成对的牌，否则随机
    function memPickFirst() {
        var down = [];
        for (var i = 0; i < state.memCards.length; i++) {
            if (!state.memCards[i].done && state.memUp.indexOf(i) < 0) down.push(i);
        }
        if (!down.length) return null;
        var byVal = {};
        for (var j = 0; j < down.length; j++) {
            var v = state.memKnown[down[j]];
            if (v != null) { if (!byVal[v]) byVal[v] = []; byVal[v].push(down[j]); }
        }
        for (var key in byVal) {
            if (byVal[key].length >= 2) return byVal[key][0];
        }
        return down[Math.floor(Math.random() * down.length)];
    }
    function memPickSecond(first) {
        var down = [];
        for (var i = 0; i < state.memCards.length; i++) {
            if (i === first || state.memCards[i].done || state.memUp.indexOf(i) >= 0) continue;
            down.push(i);
        }
        if (!down.length) return null;
        var fv = state.memCards[first] ? state.memCards[first].v : '';
        for (var j = 0; j < down.length; j++) {
            if (state.memKnown[down[j]] === fv) return down[j];
        }
        return down[Math.floor(Math.random() * down.length)];
    }
    function scheduleMemoryAi() {
        clearAi();
        if (!state || state.game !== 'memory' || !state.started || state.sessionOver || state.over || state.turn !== 'dream') return;
        var delay = 1200 + Math.floor(Math.random() * 2000);
        aiTimer = setTimeout(function () {
            aiTimer = null;
            if (!state || state.game !== 'memory' || state.sessionOver || state.turn !== 'dream' || state.memBusy) return;
            var i = memPickFirst();
            if (i == null) return;
            memFlip(i, 'dream');
        }, delay);
    }

    // ══ 黑白棋 ═════════════════════════════
    // 8×8 棋盘，夹住对方棋子即翻转；双方都无子可下时终局，子多者胜。
    var RV_DIRS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
    // 位置权重：角最稳，角旁和边线差
    var RV_W = [
        [120, -20, 20, 5, 5, 20, -20, 120],
        [-20, -40, -5, -5, -5, -5, -40, -20],
        [20, -5, 15, 3, 3, 15, -5, 20],
        [5, -5, 3, 3, 3, 3, -5, 5],
        [5, -5, 3, 3, 3, 3, -5, 5],
        [20, -5, 15, 3, 3, 15, -5, 20],
        [-20, -40, -5, -5, -5, -5, -40, -20],
        [120, -20, 20, 5, 5, 20, -20, 120]
    ];
    function revOpp(color) { return color === USER ? DREAM : USER; }
    function revFlips(b, r, c, color) {
        if (!inb(r, c, 8) || b[r][c]) return [];
        var out = [], opp = revOpp(color);
        for (var d = 0; d < RV_DIRS.length; d++) {
            var dr = RV_DIRS[d][0], dc = RV_DIRS[d][1], line = [];
            var rr = r + dr, cc = c + dc;
            while (inb(rr, cc, 8) && b[rr][cc] === opp) { line.push([rr, cc]); rr += dr; cc += dc; }
            if (line.length && inb(rr, cc, 8) && b[rr][cc] === color) out = out.concat(line);
        }
        return out;
    }
    function revApply(b, r, c, color, flips) {
        b[r][c] = color;
        for (var i = 0; i < flips.length; i++) b[flips[i][0]][flips[i][1]] = color;
    }
    function revMoves(b, color) {
        var list = [];
        for (var r = 0; r < 8; r++) {
            for (var c = 0; c < 8; c++) {
                if (b[r][c]) continue;
                var f = revFlips(b, r, c, color);
                if (f.length) list.push({ r: r, c: c, flips: f });
            }
        }
        return list;
    }
    function revCount(b) {
        var u = 0, d = 0;
        for (var r = 0; r < 8; r++) for (var c = 0; c < 8; c++) {
            if (b[r][c] === USER) u++;
            else if (b[r][c] === DREAM) d++;
        }
        return { u: u, d: d };
    }
    function rvScoreHTML() {
        var s = revCount(state.board);
        return '<div class="rv-score">'
            + '<span><i class="rv-dot u"></i>' + esc(myName()) + ' <b id="rv-u">' + s.u + '</b></span>'
            + '<i>:</i>'
            + '<span><i class="rv-dot d"></i>' + esc(partnerName()) + ' <b id="rv-d">' + s.d + '</b></span>'
            + '</div>';
    }
    function doReversiMove(r, c) {
        if (!state || state.game !== 'reversi' || !state.started || state.sessionOver || state.over || state.turn !== 'user') return;
        var flips = revFlips(state.board, r, c, USER);
        if (!flips.length) { notify('要能夹住对方的棋子才能落子'); return; }
        state.userUndo.push({ board: cloneBoard(state.board) });
        revApply(state.board, r, c, USER, flips);
        state.lastMove = { r: r, c: c, color: USER };
        revAfter('user');
    }
    function revAfter(mover) {
        var um = revMoves(state.board, USER).length;
        var dm = revMoves(state.board, DREAM).length;
        if (!um && !dm) { revEnd(); return; }
        if (mover === 'user') {
            if (!dm) {
                state.turn = 'user';
                notify(partnerName() + '没有位置可下，让一手');
                refresh();
                return;
            }
            state.turn = 'dream';
            refresh();
            scheduleReversiAi();
        } else {
            if (!um) {
                state.turn = 'dream';
                notify('你没有位置可下，' + partnerName() + '继续');
                refresh();
                scheduleReversiAi();
                return;
            }
            state.turn = 'user';
            refresh();
        }
    }
    function aiReversi() {
        var moves = revMoves(state.board, DREAM);
        if (!moves.length) return null;
        var best = null, bestS = -1e9;
        for (var i = 0; i < moves.length; i++) {
            var m = moves[i], nb = cloneBoard(state.board);
            revApply(nb, m.r, m.c, DREAM, m.flips);
            var cnt = revCount(nb);
            var s = RV_W[m.r][m.c] + m.flips.length * 5 + (cnt.d - cnt.u) * 1.6;
            s -= revMoves(nb, USER).length * 5;      // 限制对手的选择
            s += revMoves(nb, DREAM).length * 1.2;   // 保留自己的后续
            s += Math.random() * 2.5;                // 打破平分
            if (s > bestS) { bestS = s; best = m; }
        }
        if (state.dreamMercy && moves.length > 1 && Math.random() < 0.5) {
            // 让着用户：在偏弱的合法手里随机挑一个
            var pool = moves.slice().sort(function (a, b) { return RV_W[a.r][a.c] - RV_W[b.r][b.c]; });
            best = pool[Math.floor(Math.random() * Math.ceil(pool.length / 2))];
        }
        return best;
    }
    function scheduleReversiAi() {
        clearAi();
        if (!state || state.game !== 'reversi' || !state.started || state.sessionOver || state.over || state.turn !== 'dream') return;
        var delay = 1500 + Math.floor(Math.random() * 4500);
        aiTimer = setTimeout(function () {
            aiTimer = null;
            if (!state || state.game !== 'reversi' || state.sessionOver || state.over || state.turn !== 'dream') return;
            var mv = aiReversi();
            if (!mv) {
                if (!revMoves(state.board, USER).length) { revEnd(); return; }
                state.turn = 'user';
                refresh();
                return;
            }
            revApply(state.board, mv.r, mv.c, DREAM, mv.flips);
            state.lastMove = { r: mv.r, c: mv.c, color: DREAM };
            revAfter('dream');
        }, delay);
    }
    function revEnd() {
        state.over = true;
        var s = revCount(state.board);
        state.revScore = { u: s.u, d: s.d };
        if (s.u === s.d) {
            endDraw('黑白棋 ' + s.u + ' : ' + s.d + '，平局');
            return;
        }
        resolveHearts(s.u > s.d, '黑白棋 ' + myName() + ' ' + s.u + ' : ' + s.d + ' ' + partnerName());
        renderScreen();
    }
    function renderReversiBoard(ctx) {
        var cell = BOARD_PX / 8;
        var pal = state.pal || PALETTES.reversi;
        ctx.strokeStyle = pal.grid;
        ctx.lineWidth = 1;
        for (var i = 1; i < 8; i++) {
            ctx.beginPath(); ctx.moveTo(i * cell, 0); ctx.lineTo(i * cell, BOARD_PX); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, i * cell); ctx.lineTo(BOARD_PX, i * cell); ctx.stroke();
        }
        ctx.strokeRect(0.5, 0.5, BOARD_PX - 1, BOARD_PX - 1);
        // 当前可落子位置提示
        if (state.started && !state.sessionOver && !state.over && state.turn === 'user') {
            var mv = revMoves(state.board, USER);
            ctx.fillStyle = 'rgba(143,192,200,.28)';
            for (var k = 0; k < mv.length; k++) {
                ctx.beginPath();
                ctx.arc((mv[k].c + 0.5) * cell, (mv[k].r + 0.5) * cell, cell * 0.13, 0, 2 * Math.PI);
                ctx.fill();
            }
        }
        for (var r = 0; r < 8; r++) {
            for (var c = 0; c < 8; c++) {
                var v = state.board[r][c];
                if (!v) continue;
                var cx = (c + 0.5) * cell, cy = (r + 0.5) * cell, rad = cell * 0.42;
                var grad = ctx.createRadialGradient(cx - rad * 0.35, cy - rad * 0.35, rad * 0.15, cx, cy, rad);
                if (v === USER) { grad.addColorStop(0, '#6f6f78'); grad.addColorStop(1, '#232329'); }
                else { grad.addColorStop(0, '#ffffff'); grad.addColorStop(1, '#e2e2de'); }
                ctx.fillStyle = grad;
                ctx.beginPath(); ctx.arc(cx, cy, rad, 0, 2 * Math.PI); ctx.fill();
                ctx.strokeStyle = pal.stroke;
                ctx.lineWidth = 0.8; ctx.stroke();
            }
        }
        if (state.lastMove) {
            ctx.strokeStyle = state.lastMove.color === USER ? 'rgba(95,143,201,.9)' : 'rgba(183,165,224,.9)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc((state.lastMove.c + 0.5) * cell, (state.lastMove.r + 0.5) * cell, cell * 0.46, 0, 2 * Math.PI);
            ctx.stroke();
        }
    }

    // ══ 2048 ═════════════════════════════════
    // 单行滑动合并：返回 [新行, 得分增加]
    function g2Line(line) {
        var arr = [], gain = 0;
        for (var i = 0; i < line.length; i++) if (line[i]) arr.push(line[i]);
        var out = [];
        for (var j = 0; j < arr.length; j++) {
            if (j + 1 < arr.length && arr[j] === arr[j + 1]) { out.push(arr[j] * 2); gain += arr[j] * 2; j++; }
            else out.push(arr[j]);
        }
        while (out.length < line.length) out.push(0);
        return [out, gain];
    }
    function g2Move(b, d) {
        var n = b.length, b2 = [], gain = 0, changed = false;
        for (var i = 0; i < n; i++) b2.push(b[i].slice());
        if (d === 0 || d === 1) { // 0上 / 1下（按列）
            for (var c = 0; c < n; c++) {
                var line = [];
                for (var r = 0; r < n; r++) line.push(b2[r][c]);
                if (d === 1) line.reverse();
                var res = g2Line(line);
                if (d === 1) res[0].reverse();
                for (var r2 = 0; r2 < n; r2++) { if (b2[r2][c] !== res[0][r2]) changed = true; b2[r2][c] = res[0][r2]; }
                gain += res[1];
            }
        } else { // 2左 / 3右（按行）
            for (var r = 0; r < n; r++) {
                var line = (d === 3) ? b2[r].slice().reverse() : b2[r].slice();
                var res = g2Line(line);
                var out = (d === 3) ? res[0].reverse() : res[0];
                for (var c = 0; c < n; c++) { if (b2[r][c] !== out[c]) changed = true; b2[r][c] = out[c]; }
                gain += res[1];
            }
        }
        return { b2: b2, gain: gain, changed: changed };
    }
    function g2AddTile(b) {
        var empty = [];
        for (var r = 0; r < b.length; r++) for (var c = 0; c < b[0].length; c++) if (!b[r][c]) empty.push([r, c]);
        if (!empty.length) return;
        var p = empty[Math.floor(Math.random() * empty.length)];
        b[p[0]][p[1]] = Math.random() < 0.9 ? 2 : 4;
    }
    function g2AnyMove(b) {
        for (var d = 0; d < 4; d++) if (g2Move(b, d).changed) return true;
        return false;
    }
    function userSwipe(d) {
        if (!state || state.game !== '2048' || !state.started || state.sessionOver || state.over || state.turn !== 'user') return;
        var res = g2Move(state.board, d);
        if (!res.changed) { notify('这个方向滑不动哦'); return; }
        state.board = res.b2;
        state.score += res.gain;
        g2AddTile(state.board);
        if (!g2AnyMove(state.board)) { end2048(); return; }
        state.turn = 'dream';
        refresh2048();
        schedule2048();
    }
    global._g2dir = function (d) { userSwipe(d); };
    // 梦角：随机 2s~6s 后，以 25% 均等概率选上/下/左/右
    function schedule2048() {
        clearAi();
        // 梦角操作时间随机 2s ~ 6s
        var delay = 2000 + Math.floor(Math.random() * 4000);
        aiTimer = setTimeout(function () {
            aiTimer = null;
            if (!state || state.game !== '2048' || state.sessionOver || state.over || state.turn !== 'dream') return;
            var d = Math.floor(Math.random() * 4);
            var res = g2Move(state.board, d);
            if (res.changed) {
                state.board = res.b2;
                state.score += res.gain;
                g2AddTile(state.board);
            }
            if (!g2AnyMove(state.board)) { end2048(); return; }
            state.turn = 'user';
            refresh2048();
        }, delay);
    }
    function end2048() {
        state.over = true;
        state.sessionOver = true;
        state.result = { score: state.score };
        record2048(state.score);
        notify('本局结束，最终得分 ' + state.score);
        renderScreen();
    }
    function record2048(score) {
        var data = getRecords();
        if (!data['2048']) data['2048'] = [];
        data['2048'].push({ d: dateStr(), score: score });
        if (data['2048'].length > 60) data['2048'].shift();
        saveRecords(data);
    }
    function renderBoard2048() {
        var grid = document.getElementById('g2-grid');
        if (!grid || !state) return;
        var b = state.board || [], n = state.n, h = '';
        for (var r = 0; r < n; r++) {
            for (var c = 0; c < n; c++) {
                var v = (b[r] && b[r][c]) || 0;
                var big = v >= 1024 ? ' g2-big' : '';
                h += '<div class="g2-cell g2-' + v + big + '">' + (v ? '<b>' + v + '</b>' : '') + '</div>';
            }
        }
        grid.innerHTML = h;
    }
    function refresh2048() {
        var sc = document.getElementById('g2-score');
        if (sc) sc.textContent = state.score || 0;
        renderBoard2048();
        g2Hint(state.turn === 'user' ? '轮到' + myName() + '滑动' : partnerName() + '操作中…');
    }
    function g2Hint(t) {
        var h = document.getElementById('gs-hint2048');
        if (h) h.textContent = t;
    }
    // 樱花花瓣随机散落层（cherry-blossom sakura）
    function sakuraLayer(petalColor, count) {
        count = count || 16;
        var html = '';
        for (var i = 0; i < count; i++) {
            var size = 12 + Math.random() * 11;          // 12~23px
            var left = 1 + Math.random() * 94;            // 1%~95%
            var top = 2 + Math.random() * 88;             // 2%~90%
            var rot = Math.random() * 360;
            var op = (0.4 + Math.random() * 0.55).toFixed(2);
            var dur = (6 + Math.random() * 6).toFixed(1); // 6~12s
            var del = (Math.random() * 9).toFixed(1);
            html += '<i class="sakura" style="left:' + left.toFixed(1) + '%;top:' + top.toFixed(1)
                + '%;transform:rotate(' + rot.toFixed(0) + 'deg);opacity:' + op + '">'
                + '<svg class="sakura-leaf" width="' + size.toFixed(1) + '" height="' + size.toFixed(1)
                + '" viewBox="0 0 22 22" style="animation-duration:' + dur + 's;animation-delay:-' + del + 's">'
                + '<path d="M11 0 C17 3 20 10 17 15 C14 19 12 22 11 22 C10 22 8 19 5 15 C2 10 5 3 11 0 Z" fill="' + petalColor + '"/>'
                + '<path d="M11 4 C7 6 5 10 7 13 C8 10 9 7 11 4Z" fill="rgba(255,255,255,.35)"/>'
                + '</svg></i>';
        }
        return html;
    }
    function renderScreen2048(panel) {
        var m = GAME_META[state.game], dream = partnerName();
        var beat = 'M6,20 L66,20 L74,18 L82,20 L116,20 L130,8 L142,32 L150,20 L212,20';
        panel.innerHTML =
            '<div class="gs-screen g2-screen">'
            + '<div class="gs-topbar">'
            +   '<button class="gs-ibtn" onclick="window._goBack()"><i class="fas fa-chevron-left"></i></button>'
            +   '<span class="gs-title">' + esc(m.name) + '</span>'
            +   '<div class="gs-seg">'
            +     '<button data-v="board" class="on" onclick="window._goSwitchView(\'board\',this)">游戏</button>'
            +     '<button data-v="hist" onclick="window._goSwitchView(\'hist\',this)">历史</button>'
            +   '</div>'
            + '</div>'
            + '<div class="gs-body">'
            +   '<div class="gs-board-col">'
            +     '<div class="g2-score">得分 <b id="g2-score">' + (state.score || 0) + '</b></div>'
            +     (state.sessionOver
                ? '<div class="g2-turn">本局已结束</div>'
                : (state.started
                    ? '<div class="g2-turn" id="gs-hint2048">' + (state.turn === 'user' ? '轮到' + esc(myName()) + '滑动' : esc(dream) + '操作中…') + '</div>'
                    : '<div class="gs-ctl"><button class="gs-btn gs-btn-start g2-start" onclick="window._goStart(this)">开始</button></div>'))
            +     sakuraLayer('#e9e2f6', 30)
            +     '<div class="g2-wrap" id="gs-board-wrap">'
            +       '<div class="g2-grid" id="g2-grid"></div>'
            +     '</div>'
            +     '<div class="g2-av">'
            +       '<div class="g2-pl">' + avHTML(true, 40) + ' <span class="gs-pn">' + esc(dream) + '</span></div>'
            +       '<svg class="g2-hb" viewBox="0 0 220 40" preserveAspectRatio="none"><path d="' + beat + '"></path></svg>'
            +       '<div class="g2-pr">' + avHTML(false, 40) + ' <span class="gs-pn">' + esc(myName()) + '</span></div>'
            +     '</div>'
            +     resultHTML()
            +   '</div>'
            +   histPanelHTML()
            + '</div>'
            + '</div>';
        var scr = panel.querySelector('.gs-screen');
        if (scr) applyPalette(scr, state.game);
        var wrap = document.getElementById('gs-board-wrap');
        attachSwipe(wrap);
        renderBoard2048();
        if (!state.started && !state.sessionOver) setTimeout(function () { g2Hint('点击「开始」开局'); }, 60);
    }
    function attachSwipe(el) {
        if (!el) return;
        el.style.touchAction = 'none';
        var x0 = 0, y0 = 0, dragging = false;
        el.addEventListener('pointerdown', function (e) {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            dragging = true; x0 = e.clientX; y0 = e.clientY;
        });
        el.addEventListener('pointerup', function (e) {
            if (!dragging) return; dragging = false;
            if (!state || state.game !== '2048' || !state.started || state.sessionOver || state.over || state.turn !== 'user') return;
            var dx = e.clientX - x0, dy = e.clientY - y0;
            var ax = Math.abs(dx), ay = Math.abs(dy);
            if (Math.max(ax, ay) < 26) return;
            var d = ay > ax ? (dy > 0 ? 1 : 0) : (dx > 0 ? 3 : 2);
            userSwipe(d);
        });
    }
    function g2OnKey(e) {
        if (!gameVisible()) return;
        if (!state || state.game !== '2048' || !state.started || state.sessionOver || state.turn !== 'user') return;
        var map = { ArrowUp: 0, ArrowDown: 1, ArrowLeft: 2, ArrowRight: 3 };
        if (e.key in map) { e.preventDefault(); userSwipe(map[e.key]); }
    }
    window.addEventListener('keydown', g2OnKey);
    function recordHTML2048(r) {
        return '<div class="gs-rec g2-rec">'
            + '<span class="gs-recd">' + esc(r.d) + '</span>'
            + '<div class="g2-rec-av">' + avHTML(true, 30) + avHTML(false, 30) + '</div>'
            + '<span class="g2-rec-score">' + esc(r.score) + ' 分</span>'
            + '</div>';
    }

    // ══ 猜数字对决 ═════════════════════════════
    // 每轮在 1~n 中暗定一个数字，双方交替猜测；反馈太小/太大，猜中者赢下本轮，输方碎一颗心。
    function renderScreenGuessNum(panel) {
        var m = GAME_META[state.game], dream = partnerName();
        var you = myName();
        var fb, inputRow;
        // 阶段一：未选择难度 -> 显示难易选择；其余阶段正常进入猜数字界面
        var diffStage = !state.started && !state.sessionOver && !state.gnDiffPicked;
        if (state.sessionOver) {
            fb = (state.result && state.result.winner === 'user' ? you : dream) + ' 获胜，本局结束！';
            inputRow = false;
        } else if (!state.started) {
            fb = '点击「开始」开局';
            inputRow = false;
        } else if (state.turn === 'user') {
            fb = '范围 ' + state.gnLo + ' ~ ' + state.gnHi + '，轮到' + myName() + '猜';
            inputRow = true;
        } else {
            fb = dream + ' 正在猜…';
            inputRow = false;
        }
        // 板面内容：难易选择阶段 / 猜数字阶段
        var boardInner;
        if (diffStage) {
            boardInner =
                '<div class="gn-stage">'
                +   '<div class="gn-stage-title">选择难度</div>'
                +   '<div class="gn-stage-sub">决定本局的数字范围</div>'
                +   '<div class="gn-caps">'
                +     '<button class="gn-cap" data-d="easy">'
                +       '<span class="gn-cap-name">简单</span>'
                +       '<span class="gn-cap-sub">0 ~ 100</span>'
                +     '</button>'
                +     '<button class="gn-cap" data-d="hard">'
                +       '<span class="gn-cap-name">困难</span>'
                +       '<span class="gn-cap-sub">0 ~ 1000</span>'
                +     '</button>'
                +   '</div>'
                +   '<div class="gn-stage-tip">点击胶囊即可开局</div>'
                + '</div>'
                + sakuraLayer('#fbf0c4', 24);
        } else {
            boardInner =
                '<div class="gs-ctl">'
                +   '<button class="gs-btn gs-btn-soft" onclick="window._goCoquettish(this)"><i class="fas fa-heart-broken"></i> 撒娇</button>'
                +   '<button class="gs-btn gs-btn-start" onclick="window._goStart(this)">开始</button>'
                + '</div>'
                + '<div class="gn-range">范围 <b id="gn-range">' + state.gnLo + ' ~ ' + state.gnHi + '</b>　·　已猜 <b id="gn-count">' + (state.guessCount || 0) + '</b> 次</div>'
                + sakuraLayer('#fbf0c4', 30)
                + '<div class="gn-pad">'
                +   '<div class="gn-big" id="gn-big">' + (state.sessionOver ? '🎉' : '🎯') + '</div>'
                +   '<div class="gn-fb" id="gn-fb">' + esc(fb) + '</div>'
                +   '<div class="gn-input-row" id="gn-input-row" style="display:' + (inputRow ? 'flex' : 'none') + '">'
                +     '<input class="gn-input" id="gn-input" type="number" min="0" max="' + state.n + '" placeholder="输入你的猜测" autocomplete="off" />'
                +     '<button class="gn-submit" onclick="window._gnGuess()">猜</button>'
                +   '</div>'
                + '</div>'
                + heartsHTML(dream, you)
                + resultHTML();
        }
        panel.innerHTML =
            '<div class="gs-screen">'
            + '<div class="gs-topbar">'
            +   '<button class="gs-ibtn" onclick="window._goBack()"><i class="fas fa-chevron-left"></i></button>'
            +   '<span class="gs-title">' + esc(m.name) + '</span>'
            +   '<div class="gs-seg">'
            +     '<button data-v="board" class="on" onclick="window._goSwitchView(\'board\',this)">游戏</button>'
            +     '<button data-v="hist" onclick="window._goSwitchView(\'hist\',this)">历史</button>'
            +   '</div>'
            + '</div>'
            + '<div class="gs-body">'
            +   '<div class="gs-board-col' + (diffStage ? ' gn-diffstage-col' : '') + '">' + boardInner + '</div>'
            +   histPanelHTML()
            + '</div>'
            + '</div>';
        var scr = panel.querySelector('.gs-screen');
        if (scr) applyPalette(scr, state.game);
        // 难易选择(毛玻璃胶囊)：点击后进入猜数字界面
        var caps = panel.querySelectorAll('.gn-cap');
        for (var i = 0; i < caps.length; i++) {
            (function (b) {
                b.addEventListener('click', function () {
                    if (!state || state.game !== 'guessnum' || state.started || state.sessionOver) return;
                    state.gnDiff = b.getAttribute('data-d');
                    state.n = state.gnDiff === 'hard' ? 1000 : 100;
                    state.gnLo = 0; state.gnHi = state.n;
                    state.gnDiffPicked = true;
                    renderScreen();
                });
            })(caps[i]);
        }
        var inp = document.getElementById('gn-input');
        if (inp) inp.focus();
        if (!state.started && !state.sessionOver && !diffStage) setTimeout(function () { hint('点击「开始」开局'); }, 60);
    }
    function gnRefresh() {
        var fb = document.getElementById('gn-fb'), dream = partnerName();
        var rg = document.getElementById('gn-range'), ct = document.getElementById('gn-count');
        var row = document.getElementById('gn-input-row');
        if (rg) rg.textContent = state.gnLo + ' ~ ' + state.gnHi;
        if (ct) ct.textContent = state.guessCount || 0;
        if (row) row.style.display = (state.started && !state.sessionOver && state.turn === 'user') ? 'flex' : 'none';
        if (fb) {
            if (state.sessionOver) fb.textContent = (state.result && state.result.winner === 'user' ? myName() : dream) + ' 获胜，本局结束！';
            else if (state.turn === 'user') fb.textContent = '范围 ' + state.gnLo + ' ~ ' + state.gnHi + '，轮到' + myName() + '猜';
            else fb.textContent = dream + ' 正在猜…';
        }
        var inp = document.getElementById('gn-input');
        if (inp) { inp.value = ''; if (state.started && !state.sessionOver && state.turn === 'user') inp.focus(); }
    }
    function gnCheck(val) {
        if (typeof val !== 'number' || isNaN(val) || val < 0 || val > state.n) { notify('请输入 0~' + state.n + ' 之间的数字'); return false; }
        if (val < state.gnLo || val > state.gnHi) { notify('这个范围已经排除了哦，缩小一下试试'); return false; }
        return true;
    }
    global._gnGuess = function () {
        var inp = document.getElementById('gn-input');
        if (!inp) return;
        var val = parseInt(inp.value, 10);
        if (!state || state.game !== 'guessnum' || !state.started || state.sessionOver || state.over || state.turn !== 'user') return;
        if (!gnCheck(val)) return;
        gnUserGuess(val);
    };
    window.addEventListener('keydown', function (e) {
        if (!gameVisible()) return;
        if (e.key !== 'Enter' || !state || state.game !== 'guessnum' || !state.started || state.sessionOver || state.over || state.turn !== 'user') return;
        e.preventDefault();
        var inp = document.getElementById('gn-input');
        if (inp) global._gnGuess();
    });
    function gnUserGuess(val) {
        state.guessCount++;
        var a = state.gnAnswer;
        if (val === a) { gnResult('user', val); return; }
        if (val < a) { state.gnLo = val + 1; notify(myName() + ' 猜了 ' + val + ' —— 太小啦'); }
        else { state.gnHi = val - 1; notify(myName() + ' 猜了 ' + val + ' —— 太大啦'); }
        if (state.gnLo > state.gnHi) state.gnLo = state.gnHi = val;
        state.turn = 'dream';
        gnRefresh();
        scheduleGnAI();
    }
    function scheduleGnAI() {
        clearAi();
        // 梦角响应时间随机 2s ~ 30s
        var delay = 2000 + Math.floor(Math.random() * 28000);
        aiTimer = setTimeout(function () {
            aiTimer = null;
            if (!state || state.game !== 'guessnum' || state.sessionOver || state.over || state.turn !== 'dream') return;
            var lo = state.gnLo, hi = state.gnHi;
            var g = lo + Math.floor(Math.random() * (hi - lo + 1)); // 已知范围内随机猜一数
            state.guessCount++;
            var a = state.gnAnswer;
            if (g === a) { gnResult('dream', g); return; }
            if (g < a) { state.gnLo = g + 1; notify(partnerName() + ' 猜了 ' + g + ' —— 太小啦'); }
            else { state.gnHi = g - 1; notify(partnerName() + ' 猜了 ' + g + ' —— 太大啦'); }
            if (state.gnLo > state.gnHi) state.gnLo = state.gnHi = g;
            state.turn = 'user';
            gnRefresh();
        }, delay);
    }
    function gnResult(winner, val) {
        state.over = true;
        var who = winner === 'user' ? myName() : partnerName();
        notify('🎯 ' + who + ' 猜中了 ' + val + '！');
        resolveHearts(winner === 'user');
        renderScreen();
    }

    // 一局(棋盘局)分出胜负：winnerWinner 为 'user'/'dream'（或 '' 表示和棋不生变）
    function afterRound(msg, userWon) {
        state.over = true;
        resolveHearts(userWon);
        renderScreen();
    }

    function resolveHearts(userWon, detail) {
        if (userWon === undefined) { /* 保留占位 */ }
        var loser = userWon ? 'dream' : 'user';
        var arr = loser === 'dream' ? state.dreamHearts : state.userHearts;
        for (var i = 0; i < 3; i++) if (arr[i]) { arr[i] = false; break; }
        var whoLostAll = brokenCount(state.dreamHearts) === 3 ? 'dream' : (brokenCount(state.userHearts) === 3 ? 'user' : null);
        if (whoLostAll) {
            state.sessionOver = true;
            state.over = true;
            state.result = { winner: whoLostAll === 'dream' ? 'user' : 'dream', dBroken: brokenCount(state.dreamHearts), uBroken: brokenCount(state.userHearts) };
            recordGame(state.game, state.result);
            notify((detail ? detail + '，' : '') + (state.result.winner === 'user' ? myName() : partnerName()) + ' 获胜，本局结束！');
        } else {
            if (userWon !== undefined) notify((detail ? detail + '，' : '') + (userWon ? myName() : partnerName()) + ' 赢了这一局');
            // 非终局：自动开启下一轮，且上一轮输家先手（本局已碎一颗心）
            // 围棋例外：用户固定执黑先行，保证贴目与先后手一致
            beginRound(state.game === 'go' ? 'user' : (userWon ? 'dream' : 'user'));
        }
    }

    // 平局：算一轮、不扣心、写入历史，等玩家点「再来一局」继续
    function endDraw(msg) {
        clearAi();
        state.over = true;
        state.draw = true;
        state.turn = 'user';
        state.result = {
            winner: 'draw',
            dBroken: brokenCount(state.dreamHearts),
            uBroken: brokenCount(state.userHearts)
        };
        recordGame(state.game, state.result);
        notify(msg || '本局平局');
        renderScreen();
    }

    function recordGame(game, result) {
        var data = getRecords();
        var rec = { d: dateStr(), dBroken: result.dBroken, uBroken: result.uBroken, winner: result.winner };
        if (game === 'memory' && state && state.memRoundInfo) {
            rec.uPairs = state.memRoundInfo.u;
            rec.dPairs = state.memRoundInfo.d;
        }
        if (game === 'reversi' && state && state.revScore) {
            rec.uScore = state.revScore.u;
            rec.dScore = state.revScore.d;
        }
        data[game].push(rec);
        if (data[game].length > 60) data[game].shift();
        saveRecords(data);
    }

    // ── 图形渲染 ───────────────────────────
    function refresh() {
        renderBoard();
        if (state.game === 'reversi') {
            var s = revCount(state.board);
            var eu = document.getElementById('rv-u'), ed = document.getElementById('rv-d');
            if (eu) eu.textContent = s.u;
            if (ed) ed.textContent = s.d;
        }
        var st = document.getElementById('gs-status');
        var hintEl = document.querySelector('#gs-board-wrap .gs-hint');
        if (st) {
            if (state.sessionOver) st.innerHTML = '';
            else if (!state.started) st.innerHTML = '点击「开始」开始游戏';
            else st.innerHTML = state.turn === 'user' ? '🙂 轮到' + esc(myName()) + '落子' : '🤖 ' + esc(partnerName()) + '回合';
        }
        if (hintEl) {
            if (state.started && !state.sessionOver) hintEl.textContent = state.turn === 'user' ? '轮到' + myName() + '落子' : partnerName() + '思考中…';
            else hintEl.style.display = 'none';
        }
    }
    function hint(t) {
        var h = document.querySelector('#gs-board-wrap .gs-hint');
        if (h) h.textContent = t;
    }
    function renderBoard() {
        var cv = document.getElementById('gs-board');
        if (!cv || !state) return;
        var ctx = cv.getContext('2d');
        ctx.clearRect(0, 0, BOARD_PX, BOARD_PX);
        if (state.game === 'reversi') { renderReversiBoard(ctx); return; }
        var n = state.n, cell = (BOARD_PX - 2 * MARGIN) / (n - 1);
        var pal = (state.pal) || PALETTES.gomoku;
        ctx.strokeStyle = pal.grid;
        ctx.lineWidth = 1;
        // 外框细线
        ctx.lineWidth = 1; ctx.strokeRect(MARGIN, MARGIN, (BOARD_PX - 2 * MARGIN), (BOARD_PX - 2 * MARGIN)); ctx.lineWidth = 1;
        for (var i = 0; i < n; i++) {
            var p = MARGIN + i * cell;
            ctx.beginPath(); ctx.moveTo(MARGIN, p); ctx.lineTo(BOARD_PX - MARGIN, p); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(p, MARGIN); ctx.lineTo(p, BOARD_PX - MARGIN); ctx.stroke();
        }
        // 星位
        if (state.game === 'go') {
            var stars = [[3, 3], [3, 9], [9, 3], [9, 9], [6, 6]];
            for (var s = 0; s < stars.length; s++) { drawDot(ctx, MARGIN + stars[s][0] * cell, MARGIN + stars[s][1] * cell, 3); }
        }
        // 棋子
        for (var r = 0; r < n; r++) {
            for (var c = 0; c < n; c++) {
                if (state.board[r][c]) drawStone(ctx, MARGIN + c * cell, MARGIN + r * cell, state.board[r][c], cell);
            }
        }
        // 最后一手（主题色圆点标记）
        if (state.lastMove) {
            var lr = MARGIN + state.lastMove.c * cell, lc = MARGIN + state.lastMove.r * cell;
            ctx.fillStyle = state.board[state.lastMove.r][state.lastMove.c] === USER ? '#ffffff' : pal.ac;
            ctx.beginPath(); ctx.arc(lr, lc, cell * 0.11, 0, 2 * Math.PI); ctx.fill();
        }
    }
    function drawDot(ctx, x, y, r) {
        ctx.fillStyle = (state && state.pal) ? state.pal.dot : 'rgba(122,134,182,.45)';
        ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fill();
    }
    function drawStone(ctx, x, y, color, cell) {
        var r = cell * 0.42;
        var grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
        if (color === USER) { grad.addColorStop(0, '#7a7a80'); grad.addColorStop(1, '#2f2f35'); }
        else { grad.addColorStop(0, '#ffffff'); grad.addColorStop(1, '#e6e6e4'); }
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fill();
        ctx.strokeStyle = (state && state.pal) ? state.pal.stroke : 'rgba(120,130,170,.28)';
        ctx.lineWidth = 0.7; ctx.stroke();
    }

    // ── 棋局判定（通用）────────────────────
    function inb(r, c, n) { return r >= 0 && r < n && c >= 0 && c < n; }
    function checkWin(r, c, color) {
        var n = state.n, b = state.board;
        for (var d = 0; d < DIRS.length; d++) {
            var dr = DIRS[d][0], dc = DIRS[d][1], cnt = 1;
            for (var k = 1; k < 5; k++) { var rr = r + dr * k, cc = c + dc * k; if (inb(rr, cc, n) && b[rr][cc] === color) cnt++; else break; }
            for (var k2 = 1; k2 < 5; k2++) { var r2 = r - dr * k2, c2 = c - dc * k2; if (inb(r2, c2, n) && b[r2][c2] === color) cnt++; else break; }
            if (cnt >= 5) return true;
        }
        return false;
    }
    function boardFull() {
        var n = state.n;
        for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (!state.board[r][c]) return false;
        return true;
    }
    function emptyBoard(n) { var b = []; for (var i = 0; i < n; i++) b.push(new Array(n).fill(0)); return b; }
    function cloneBoard(b) { return b.map(function (row) { return row.slice(); }); }

    // ── 五子棋 AI（梦角=白 2）────────────
    function threatAt(r, c, color) {
        var n = state.n, b = state.board, best = 1;
        for (var d = 0; d < DIRS.length; d++) {
            var dr = DIRS[d][0], dc = DIRS[d][1], cnt = 1;
            for (var k = 1; k < 5; k++) { var rr = r + dr * k, cc = c + dc * k; if (inb(rr, cc, n) && b[rr][cc] === color) cnt++; else break; }
            for (var k2 = 1; k2 < 5; k2++) { var r2 = r - dr * k2, c2 = c - dc * k2; if (inb(r2, c2, n) && b[r2][c2] === color) cnt++; else break; }
            if (cnt > best) best = cnt;
        }
        return best;
    }
    function aiGomoku() {
        var n = state.n, center = (n - 1) / 2;
        var best = -1, bestV = -1e9, cand = [];
        for (var r = 0; r < n; r++) {
            for (var c = 0; c < n; c++) {
                if (state.board[r][c]) continue;
                var dream = threatAt(r, c, DREAM);  // 我方(梦角)在此落子的连子数
                var user  = threatAt(r, c, USER);   // 对方(玩家)在此落子的连子数
                // 若我方可在本手成五，直接落子致胜
                if (dream >= 5) { bestV = 1e12; best = cand.length; }
                var v = dream * 100 + user * 74;   // 攻守并重，稍偏防守
                if (user >= 5) v += 6000;          // 玩家下一手就能成五：必须优先堵
                if (user >= 4) v += 420;           // 必须堵住对方的活四/冲四
                if (dream >= 4) v += 680;          // 我方冲四/活四，制造必胜
                if (user >= 3) v += 120;           // 对方活三/冲三也尽早防备
                if (dream >= 3) v += 150;          // 我方成三多占一点，便于后续发展
                var dist = Math.abs(r - center) + Math.abs(c - center);
                v += (n - dist) * 0.5;
                v += Math.random() * 0.8;
                if (v > bestV) { bestV = v; best = cand.length; }
                cand.push({ v: v, r: r, c: c });
            }
        }
        if (!cand.length) return null;   // 棋盘已满：交给调用方判平局，避免 mv.r 崩溃
        var mv, nb;
        if (state.dreamMercy && Math.random() < 0.6) {
            // 让着用户：随机落子，不刻意赌/堵，整体变弱
            mv = cand[Math.floor(Math.random() * cand.length)];
        } else {
            mv = cand[best];
        }
        nb = cloneBoard(state.board); nb[mv.r][mv.c] = DREAM;
        return { board: nb, r: mv.r, c: mv.c };
    }

    // ── 围棋引擎 ──────────────────────────
    var ADJ = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    function groupInfo(board, n, r, c) {
        var color = board[r][c];
        var seen = {}, libs = [], stones = [];
        var stack = [[r, c]]; seen[r + ',' + c] = 1;
        while (stack.length) {
            var cur = stack.pop();
            stones.push(cur);
            for (var d = 0; d < ADJ.length; d++) {
                var nr = cur[0] + ADJ[d][0], nc = cur[1] + ADJ[d][1];
                if (!inb(nr, nc, n)) continue;
                var v = board[nr][nc];
                if (v === 0) { if (libs.indexOf(nr + ',' + nc) < 0) libs.push(nr + ',' + nc); }
                else if (v === color && !seen[nr + ',' + nc]) { seen[nr + ',' + nc] = 1; stack.push([nr, nc]); }
            }
        }
        return { stones: stones, libs: libs.length };
    }
    function simulateMove(r, c, color) {
        var n = state.n, board = cloneBoard(state.board), pris = state.prisoners.slice();
        if (board[r][c]) return null;   // 防直接调用时覆盖已有棋子
        board[r][c] = color;
        var captured = false;
        for (var d = 0; d < ADJ.length; d++) {
            var nr = r + ADJ[d][0], nc = c + ADJ[d][1];
            if (!inb(nr, nc, n) || board[nr][nc] === 0 || board[nr][nc] === color) continue;
            var opp = board[nr][nc];
            var gi = groupInfo(board, n, nr, nc);
            if (gi.libs === 0) {
                for (var i = 0; i < gi.stones.length; i++) { board[gi.stones[i][0]][gi.stones[i][1]] = 0; }
                pris[opp === USER ? 0 : 1] += gi.stones.length;   // 按子计数，不是按组
                captured = true;
            }
        }
        var own = groupInfo(board, n, r, c);
        if (own.libs === 0 && !captured) return null; // 自杀，非法
        // 简单劫：禁止立即还原上一局面
        if (state.koHist.length >= 2) {
            var key = boardKey(board);
            if (key === state.koHist[state.koHist.length - 2]) return null;
        }
        return { board: board, prisoners: pris };
    }
    function boardKey(board) { return JSON.stringify(board); }
    function aiGo() {
        var n = state.n, center = (n - 1) / 2, legal = [];
        // 梦角为白(DREAM)，落子吃掉的只能是黑方(USER) → 被提子记在 prisoners[0]，不能用 [1]
        var prePris = state.prisoners[0];

        // 布局期判定：盘面空点多于 85% 视为开局，此时优先占角/星位，避免开局乱点散子
        var emptyCount = 0;
        for (var rr = 0; rr < n; rr++) for (var cc = 0; cc < n; cc++) { if (!state.board[rr][cc]) emptyCount++; }
        var opening = emptyCount > n * n * 0.85;

        // 布局教学点（角三三 / 星位 / 高目小目 / 三线边 / 天元），越贴这些点分越高，让开局落子有章法
        function layoutScore(r, c) {
            var e = Math.min(r, n - 1 - r), et = Math.min(c, n - 1 - c);
            var half = Math.floor((n - 1) / 2);
            // 角部三三 (3,3)
            if (((r === 3 || r === n - 4)) && (c === 3 || c === n - 4)) return 46;
            // 星位 (4,4)
            if ((r === 4 || r === n - 5) && (c === 4 || c === n - 5)) return 40;
            // 高目/小目（贴 3、4 线的位置）
            if ((e === 3 || e === 4) && (et === 3 || et === 4)) return 34;
            // 三线边（贴边但非角）
            if ((e === 3 || e === 4) || (et === 3 || et === 4)) return 18;
            // 天元
            if (e === half && et === half) return 12;
            return 0;
        }

        for (var r = 0; r < n; r++) {
            for (var c = 0; c < n; c++) {
                if (state.board[r][c]) continue;
                var sim = simulateMove(r, c, DREAM);
                if (!sim) continue;
                var score = 0;

                // 1) 吃子：提掉黑方一支棋是实质收益
                var gains = sim.prisoners[0] - prePris;
                if (gains > 0) score += 260 + gains * 40;

                // 2) 邻接：贴住对手紧气 > 连自己扩张
                var ownN = 0, oppN = 0;
                for (var d = 0; d < ADJ.length; d++) {
                    var dr = ADJ[d][0], dc = ADJ[d][1], nr = r + dr, nc = c + dc;
                    if (!inb(nr, nc, n)) continue;
                    var v = state.board[nr][nc];
                    if (v === DREAM) {
                        ownN++;
                        // 己方气紧的棋（被打吃的边角）尽早接应
                        var myG = groupInfo(state.board, n, nr, nc);
                        if (myG.libs <= 2) score += 62;
                    } else if (v === USER) {
                        oppN++;
                        // 对手被打吃（气=1）时紧贴上去打吃
                        var opG = groupInfo(state.board, n, nr, nc);
                        if (opG.libs === 1) score += 112;
                    }
                }
                score += ownN * 24 + oppN * 46;

                // 3) 落点自身气：孤子(气1)重罚，稳(气≥3)奖励
                var own = groupInfo(sim.board, n, r, c);
                if (own.libs === 1 && gains === 0) score -= 90;
                else if (own.libs === 2) score += 2;
                else if (own.libs >= 3) score += 18;

                // 4) 开局布局章法：星位/角/低线优先，避免开天辟地满盘散点
                if (opening) score += layoutScore(r, c);

                // 5) 中盘方向感：适度贴近中心，但别全军挤到天元
                if (!opening) score += (n - (Math.abs(r - center) + Math.abs(c - center))) * 1.6;

                // 6) 抑制散点：既不成棋也不紧贴对手的"上下左右皆空"孤着，中盘略罚
                if (!opening && ownN === 0 && oppN === 0) score -= 22;

                // 极小扰动打破平分即可，绝不主导选择
                score += Math.random() * 0.8;

                legal.push({ sim: sim, r: r, c: c, s: score });
            }
        }
        if (!legal.length) return 'pass';
        legal.sort(function (a, b) { return b.s - a.s; });
        var pick = legal[0];
        if (state.dreamMercy && legal.length > 1) {
            // 让着用户："合理程度"地退让——从评分中等偏下的合法点里挑一个
            // （既不是最强着，也绝不是无意义的随机点），让棋更像正常对手在放水
            var mid = Math.max(1, Math.floor(legal.length * 0.25));
            var poolSize = Math.max(1, Math.round(legal.length * 0.4));
            var pool = legal.slice(mid, mid + poolSize);
            if (pool.length) pick = pool[Math.floor(Math.random() * pool.length)];
        }
        return { board: pick.sim.board, prisoners: pick.sim.prisoners, r: pick.r, c: pick.c };
    }
    function scoreGo() {
        state.over = true;
        var n = state.n, b = state.board;
        var black = 0, white = 0, neutral = 0;
        // 领地：对每个空格做 flood，得到连通区域，统计仅被单色包围
        var seen = {};
        for (var r = 0; r < n; r++) {
            for (var c = 0; c < n; c++) {
                if (b[r][c] || seen[r + ',' + c]) continue;
                var region = [], open = [[r, c]], borders = { 0: 0, 1: 0, 2: 0 };
                seen[r + ',' + c] = 1;
                while (open.length) {
                    var cur = open.pop(); region.push(cur);
                    for (var d = 0; d < ADJ.length; d++) {
                        var nr = cur[0] + ADJ[d][0], nc = cur[1] + ADJ[d][1];
                        if (!inb(nr, nc, n)) { borders[0] = 1; continue; }
                        var v = b[nr][nc];
                        if (v === 0 && !seen[nr + ',' + nc]) { seen[nr + ',' + nc] = 1; open.push([nr, nc]); }
                        else if (v !== 0) borders[v] = 1;
                    }
                }
                var owner = borders[1] && !borders[2] ? 1 : (borders[2] && !borders[1] ? 2 : 0);
                if (owner === 1) black += region.length;
                else if (owner === 2) white += region.length;
                else neutral += region.length;
            }
        }
        // 中国规则面积计分：只算「活子 + 领地」，提掉的子已不在盘上，不再另加提子数
        for (var rr = 0; rr < n; rr++) for (var cc = 0; cc < n; cc++) { if (b[rr][cc] === 1) black++; else if (b[rr][cc] === 2) white++; }
        // 黑贴 3.75 子 = 7.5 分：黑需领先超过 2*komi 才算胜，中立点不偏向任何一方
        var komi = 3.75;
        var blackWon = black > white + komi * 2;
        var userWon = blackWon;
        notify('围棋结算（面积计分）：' + myName() + '(黑) ' + black + ' : ' + white + ' ' + partnerName()
            + '（黑贴 ' + komi + ' 子' + (neutral ? '，中立 ' + neutral + ' 点' : '') + '）');
        resolveHearts(userWon);
        renderScreen();
    }

    // ══ 游戏室主界面（四宫格）═══════════════
    var GAMES = [
        { id: 'gomoku', name: '五子棋', desc: '双人轮流 · 五子连珠' },
        { id: '2048',   name: '2048',   desc: '双人轮流 · 合并数字' },
        { id: 'go',     name: '围棋',   desc: '双人轮流 · 围地争胜' },
        { id: 'guessnum', name: '猜数字对决', desc: '双人回合 · 快猜制胜' },
        { id: 'memory', name: '记忆翻牌', desc: '双人轮流 · 翻牌配对' },
        { id: 'reversi', name: '黑白棋', desc: '双人轮流 · 夹子翻转' }
    ];
    var GAME_ICONS = {
        gomoku:
            '<rect x="3" y="3" width="18" height="18" rx="2.5"/>' +
            '<path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>' +
            '<circle cx="9" cy="9" r="2" fill="currentColor" stroke="none"/>' +
            '<circle cx="15" cy="15" r="2" fill="currentColor" stroke="none"/>',
        '2048':
            '<rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/>' +
            '<rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/>' +
            '<rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/>' +
            '<rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/>',
        go:
            '<rect x="3" y="3" width="18" height="18" rx="2.5"/>' +
            '<path d="M8 3v18M16 3v18M3 8h18M3 16h18"/>' +
            '<circle cx="8" cy="8" r="2.1" fill="currentColor" stroke="none"/>' +
            '<circle cx="16" cy="16" r="2.1"/>',
        guessnum:
            '<circle cx="12" cy="12" r="8.5"/>' +
            '<circle cx="12" cy="12" r="4.8"/>' +
            '<circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
        memory:
            '<rect x="4" y="3.5" width="9" height="13" rx="2"/>' +
            '<rect x="11" y="7.5" width="9" height="13" rx="2"/>' +
            '<path d="M15.5 13.4c1.4-1 2.2-.3 2.2.5 0 .9-1.3 1.7-2.2 2.4-1-.7-2.3-1.5-2.3-2.4 0-.8.8-1.5 2.3-.5z" fill="currentColor" stroke="none"/>',
        reversi:
            '<rect x="3" y="3" width="18" height="18" rx="4"/>' +
            '<circle cx="8.5" cy="8.5" r="2.3" fill="currentColor" stroke="none"/>' +
            '<circle cx="15.5" cy="8.5" r="2.3"/>' +
            '<circle cx="8.5" cy="15.5" r="2.3"/>' +
            '<circle cx="15.5" cy="15.5" r="2.3" fill="currentColor" stroke="none"/>'
    };

    function renderGrid() {
        injectStyle();
        clearAi();
        var view = document.getElementById('view-games');
        if (view) view.classList.remove('games-playing');
        state = null;
        var body = document.getElementById('games-body');
        if (!body) return;
        var cards = GAMES.map(function (g) {
            return '<button class="gr-card" type="button" onclick="window._grLaunch(\'' + g.id + '\')">'
                + '<span class="gr-icon"><svg viewBox="0 0 24 24">' + GAME_ICONS[g.id] + '</svg></span>'
                + '<span class="gr-name">' + g.name + '</span>'
                + '<span class="gr-desc">' + g.desc + '</span>'
                + '</button>';
        }).join('');
        var c = gameContact();
        body.innerHTML =
            '<div class="gr-wrap">'
            + '<div class="gr-sub">双人小游戏 · 选择一项开始</div>'
            + (c ? apptBlockHtml(c.id) : '')
            + '<div class="gr-grid">' + cards + '</div>'
            + '</div>';
    }
    global._grLaunch = function (id) {
        if (GAME_META[id]) { openGame(id); return; }
        notify('这个游戏还没准备好');
    };
    global._gameRoomRender = renderGrid;

    // ── 梦角切换 ───────────────────────────
    function singles() {
        return contacts.filter(function (c) { return !isGroupContact(c); });
    }
    function renderSwitch() {
        var sw = document.getElementById('games-switch');
        if (!sw) return;
        var c = gameContact();
        if (!c) {
            sw.innerHTML = '<div class="ent-switch-name">还没有梦角</div>';
            return;
        }
        var src = contactAvatar(c) || DREAM_AVATAR_PLACEHOLDER;
        sw.innerHTML =
            '<span class="ent-switch-av"><img src="' + esc(src) + '" alt=""></span>' +
            '<span class="ent-switch-name">' + esc(c.name) + '</span>' +
            '<button class="ent-switch-btn" data-act="pickContact">切换</button>';
    }
    function closeSheet() {
        var w = document.getElementById('kismet-app-sheet');
        if (w) w.remove();
    }
    function openSheet(title, html, onMount) {
        closeSheet();
        var wrap = document.createElement('div');
        wrap.className = 'app-overlay open';
        wrap.id = 'kismet-app-sheet';
        wrap.innerHTML = '<div class="app-sheet"><div class="app-sheet-title">' + esc(title) + '</div>' + html + '</div>';
        document.body.appendChild(wrap);
        wrap.addEventListener('click', function (e) { if (e.target === wrap) closeSheet(); });
        if (onMount) onMount(wrap);
        return wrap;
    }
    function openContactPicker() {
        var list = singles();
        if (!list.length) { notify('还没有梦角'); return; }
        var cur = gameContact();
        var html = list.map(function (c) {
            var src = contactAvatar(c) || DREAM_AVATAR_PLACEHOLDER;
            return '<button class="ent-list-item" style="width:100%;background:none;border:0;border-bottom:1px solid var(--line);cursor:pointer;text-align:left" data-act="pickContact" data-id="' + esc(c.id) + '">' +
                '<span class="ent-switch-av" style="width:38px;height:38px"><img src="' + esc(src) + '" alt=""></span>' +
                '<span class="ent-list-main"><span class="ent-list-title">' + esc(c.name) + '</span></span>' +
                (cur && c.id === cur.id ? '<i class="fas fa-check" style="color:var(--ink-3)"></i>' : '') +
            '</button>';
        }).join('');
        openSheet('选择梦角', html, function (wrap) {
            wrap.addEventListener('click', function (e) {
                var btn = e.target.closest('[data-act="pickContact"]');
                if (!btn) return;
                var id = btn.dataset.id;
                if (id && id !== _gcid) {
                    _gcid = id;
                    Storage.set(KEY_CID, _gcid);
                    clearAi();
                    state = null;
                }
                closeSheet();
                renderSwitch();
                renderGrid();
            });
        });
    }

    // ── 事件 ───────────────────────────────
    function bind() {
        if (_bound) return;
        _bound = true;
        var topBtn = document.getElementById('games-contact-btn');
        if (topBtn) topBtn.addEventListener('click', openContactPicker);
        var view = document.getElementById('view-games');
        if (!view) return;
        view.addEventListener('click', function (e) {
            var el = e.target.closest('[data-act]');
            if (!el) return;
            var act = el.getAttribute('data-act');
            if (act === 'pickContact') { openContactPicker(); return; }
            var c = gameContact();
            if (!c) return;
            if (act === 'gameInvite') {
                if (window.InviteCenter && InviteCenter.openCompose) {
                    InviteCenter.openCompose('game', c.id, { game: 'gomoku' });
                }
            } else if (act === 'startAppt') {
                var a = gameAppt(c.id);
                if (!a) { renderGrid(); return; }
                clearGameAppt(c.id);
                openGame(a.game);
            } else if (act === 'cancelGameAppt') {
                confirmModal('取消约定', '确定取消这次游戏约定吗？', function () {
                    clearGameAppt(c.id);
                    renderGrid();
                }, { danger: true });
            } else if (act === 'cancelGameInvite') {
                if (window.InviteCenter && InviteCenter.cancel) InviteCenter.cancel(c.id, 'game');
            } else if (act === 'gotoChat') {
                if (typeof openChat === 'function') openChat(c.id);
            }
        });
    }

    // 约定倒计时每 30 秒刷新一次
    setInterval(function () {
        var el = document.getElementById('gr-appt-count');
        if (!el) return;
        var c = gameContact();
        var a = c ? gameAppt(c.id) : null;
        if (a) el.textContent = apptCountdown(a);
    }, 30000);

    window.GamesApp = {
        onShow: function () {
            bind();
            // 游戏室已经切到别的梦角时，旧对局必须先结束，不能继续算在新梦角头上
            if (state && state.cid && _gcid && state.cid !== _gcid) {
                clearAi();
                state = null;
            }
            // 存档里的梦角被删掉时，回落到首页梦角
            var c = gameContact();
            var switched = !!(c && c.id !== _gcid);
            if (switched) {
                _gcid = c.id;
                Storage.set(KEY_CID, _gcid);
            }
            renderSwitch();
            // 对局进行中切页再回来：保留棋盘，不要把人踢回九宫格
            if (state && !switched) {
                var view = document.getElementById('view-games');
                if (view) view.classList.add('games-playing');
                renderScreen();
                return;
            }
            renderGrid();
        },
        render: renderGrid,
        // 邀请中心刷新用：对局进行中不要把人踢回九宫格
        refresh: function () {
            if (state) return;
            renderSwitch();
            renderGrid();
        },
        // 邀请卡跳转：指定梦角打开游戏室
        openFor: function (cid) {
            if (cid) {
                // 从 A 的对局直接跳到 B 的邀请：A 的棋盘不能当成 B 的继续下
                if (cid !== _gcid && state) {
                    clearAi();
                    state = null;
                }
                _gcid = cid;
                Storage.set(KEY_CID, cid);
            }
            if (typeof showView === 'function') showView('games');
            window.GamesApp.onShow();
        },
        // ---------- 邀请中心对接 ----------
        applyInviteAccept: function (cid, n) {
            var game = (n && n.meta && n.meta.game) || 'gomoku';
            setGameAppt(cid, {
                id: n.id,
                game: game,
                name: gameNameOf(game),
                subject: n.subject || gameNameOf(game),
                date: n.date || '',
                time: n.time || '',
                ts: n.ts || 0
            });
            if (cid === _gcid) {
                renderSwitch();
                if (!state) renderGrid();
            }
        },
        hasGameAppt: function (cid) { return !!gameAppt(cid); }
    };

    // 预渲染一次，入口打开时不出现空屏
    renderGrid();
})(window);
