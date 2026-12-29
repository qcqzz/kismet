/* ============ 图片裁剪器（头像 / 封面 / 背景 / 照片墙 共用） ============ */
/* 固定比例取景框 + 拖动 + 缩放滑块 + 双指缩放。
   表情包、聊天发图、朋友圈动态图不走这里（前者要保透明，后者本来就自由比例）。

   用途预设的比例与输出尺寸见 CROP_PRESETS。                            */

// ratioText 只是标题上给人看的比例写法，不参与任何计算，
// 所以直接写死最简整数比，别用浮点去反推，免得出现 8.9998 这种。
var CROP_PRESETS = {
  avatar: { ratio: 1,     w: 480,  h: 480,  label: '头像',     ratioText: '1:1' },
  photo:  { ratio: 1,     w: 400,  h: 400,  label: '照片墙',   ratioText: '1:1' },
  cover:  { ratio: 16 / 9, w: 1200, h: 675,  label: '封面',     ratioText: '16:9' },
  bg:     { ratio: 16 / 9, w: 1200, h: 675,  label: '背景',     ratioText: '16:9' },
  // 桌面背景单独一个预设：它是铺满整屏的手机背景，用横向比例会裁掉大半个画面，
  // 所以改成竖屏 9:16。朋友圈背景库仍然走 bg（横幅本来就该是横的）。
  homebg: { ratio: 9 / 16, w: 1080, h: 1920, label: '桌面背景', ratioText: '9:16' },
  // 聊天背景与通话背景都铺在竖屏页面上，用 9:16；
  // 朋友圈横幅 / 第二页资料卡背景仍走 bg（16:9）。
  chatbg: { ratio: 9 / 16, w: 1080, h: 1920, label: '背景', ratioText: '9:16' },
  // 第二页资料卡的封面是一条窄带，套 16:9 会被强行放大、取景全丢，
  // 所以按显示区给一个 8:3，裁出来和看到的几乎一致。
  p2cover: { ratio: 8 / 3, w: 1200, h: 450, label: '封面', ratioText: '8:3' },
  // 第三页视频区的 4:3、右上缩略图的 1.12:1、右下长缩略图的 1:2，按各自方框实际比例裁。
  p3video:  { ratio: 4 / 3, w: 960, h: 720,  label: '视频封面', ratioText: '4:3' },
  p3thumbA: { ratio: 1.12,  w: 672, h: 600,  label: '右上缩略图', ratioText: '1.12:1' },
  p3thumbB: { ratio: 0.5,   w: 600, h: 1200, label: '右下缩略图', ratioText: '1:2' }
};

// 打开裁剪器。file 选好的原图，kind 取 CROP_PRESETS 的键，
// onDone(dataUrl) 在用户点「完成」后回调（取消则不回调）。
function openCropper(file, kind, onDone) {
  var preset = CROP_PRESETS[kind] || CROP_PRESETS.cover;
  if (!file) return;
  // 裁剪器也可能被直接调用，这里再兜一次底
  if (typeof MAX_IMAGE_SIZE !== 'undefined' && file.size > MAX_IMAGE_SIZE) {
    toast('图片请小于 ' + imageLimitLabel());
    return;
  }
  // 超大像素图要在创建 <img> 之前处理：一旦 <img> 加载，整张原图就已经解码进内存，
  // 再画到 canvas 只是多占一份，低内存机型会在打开裁剪器的一瞬间闪退。
  var limit = (typeof MEDIA_LIMITS !== 'undefined' && MEDIA_LIMITS.imagePixels) || 40000000;
  var probe = (typeof _readImageSize === 'function') ? _readImageSize(file) : Promise.resolve(null);
  probe.then(function (dim) {
    if (dim && dim.w && dim.h && dim.w * dim.h > limit) {
      _cropperDownscale(file, dim, function (blob) {
        if (blob) openCropper(blob, kind, onDone);
        else toast('图片尺寸过大（' + dim.w + '×' + dim.h + '），请先裁剪或缩小后再上传');
      });
      return;
    }
    _openCropperUI(file, preset, kind, onDone);
  });
}

// 只缩小、不裁剪：按长边 4096 生成一个临时 Blob，再走正常裁剪流程。
function _cropperDownscale(file, dim, cb) {
  if (typeof createImageBitmap !== 'function') { cb(null); return; }
  var scale = Math.min(1, 4096 / Math.max(dim.w, dim.h));
  var rw = Math.max(1, Math.round(dim.w * scale));
  var rh = Math.max(1, Math.round(dim.h * scale));
  createImageBitmap(file, {
    resizeWidth: rw,
    resizeHeight: rh,
    resizeQuality: 'high'
  }).then(function (bmp) {
    try {
      var c = document.createElement('canvas');
      c.width = rw;
      c.height = rh;
      var ctx = c.getContext('2d');
      if (!ctx || !c.toBlob) { cb(null); return; }
      ctx.drawImage(bmp, 0, 0, rw, rh);
      c.toBlob(function (blob) { cb(blob || null); }, 'image/jpeg', 0.9);
    } finally {
      try { bmp.close(); } catch (e) {}
    }
  }, function () { cb(null); });
}

function _cropperSafeInsets() {
  var probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;left:-9999px;top:-9999px;visibility:hidden;pointer-events:none;' +
    'padding:var(--safe-top,0px) var(--safe-right,0px) var(--safe-bottom,0px) var(--safe-left,0px);';
  document.body.appendChild(probe);
  var cs = getComputedStyle(probe);
  var out = {
    top: parseFloat(cs.paddingTop) || 0,
    right: parseFloat(cs.paddingRight) || 0,
    bottom: parseFloat(cs.paddingBottom) || 0,
    left: parseFloat(cs.paddingLeft) || 0
  };
  probe.remove();
  return out;
}

function _openCropperUI(file, preset, kind, onDone) {
  var old = document.getElementById('cropper');
  if (old) old.remove();

  var img = new Image();
  var url = URL.createObjectURL(file);
  img.onload = function () { start(); };
  img.onerror = function () { URL.revokeObjectURL(url); toast('图片读取失败'); };
  img.src = url;

  function start() {
    // 取景框：按预设比例，在可用空间里取尽量大的尺寸（避开状态栏/刘海和底部手势条）
    var ins = _cropperSafeInsets();
    var maxW = Math.max(140, Math.min(window.innerWidth - 40 - ins.left - ins.right, 460));
    var maxH = Math.max(140, Math.min(window.innerHeight - 260 - ins.top - ins.bottom, 420));
    var FW, FH;
    if (preset.ratio >= 1) { FW = maxW; FH = Math.round(FW / preset.ratio); }
    else { FH = maxH; FW = Math.round(FH * preset.ratio); }

    var mask = document.createElement('div');
    mask.className = 'modal-mask cropper-mask';
    mask.id = 'cropper';
    mask.innerHTML =
      '<div class="cropper">' +
        '<div class="cropper-t">' + escapeHtml(preset.label) + ' · ' +
          escapeHtml(preset.ratioText || '') + '</div>' +
        '<div class="cropper-stage" id="cr-stage" ' +
          'style="width:' + FW + 'px;height:' + FH + 'px">' +
          '<img class="cropper-img" id="cr-img" alt="">' +
          '<div class="cropper-frame" id="cr-frame" ' +
            'style="width:' + FW + 'px;height:' + FH + 'px"></div>' +
        '</div>' +
        '<div class="cropper-bar">' +
          '<i class="fas fa-search-minus"></i>' +
          '<input type="range" id="cr-zoom" min="0" max="100" value="0">' +
          '<i class="fas fa-search-plus"></i>' +
        '</div>' +
        '<div class="cropper-btns">' +
          '<button class="env-cbtn" id="cr-cancel">取消</button>' +
          '<button class="env-cbtn primary" id="cr-ok">完成</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(mask);

    var stage = mask.querySelector('#cr-stage');
    var el = mask.querySelector('#cr-img');
    var zoom = mask.querySelector('#cr-zoom');
    el.src = url;

    // 状态：scale 是图片绘制缩放，dx/dy 是图片左上角相对取景框左上角的偏移
    var s0 = Math.max(FW / img.width, FH / img.height);   // 刚好铺满
    var z = 1;
    var s = s0;
    var dx = 0, dy = 0;

    function clamp() {
      var w = img.width * s, h = img.height * s;
      // 图片必须始终盖住取景框，否则会出现空白
      dx = Math.min(0, Math.max(FW - w, dx));
      dy = Math.min(0, Math.max(FH - h, dy));
      if (w <= FW) dx = (FW - w) / 2;
      if (h <= FH) dy = (FH - h) / 2;
    }
    function apply() {
      el.style.width = (img.width * s) + 'px';
      el.style.height = (img.height * s) + 'px';
      el.style.left = dx + 'px';
      el.style.top = dy + 'px';
      zoom.value = Math.round((z - 1) / 3 * 100);
    }
    function setZoom(nz, anchor) {
      z = Math.max(1, Math.min(4, nz));
      var ns = s0 * z;
      if (anchor) {
        // 有锚点（双指/滚轮）：让锚点处的图块保持不动
        dx -= (ns - s) * (anchor.x - dx) / s;
        dy -= (ns - s) * (anchor.y - dy) / s;
      } else {
        // 无锚点（滑块）：图片中心始终对准取景框中心，
        // 这样缩回最小倍率时会重新居中，而不是贴在某一侧
        dx = FW / 2 - (img.width * ns) / 2;
        dy = FH / 2 - (img.height * ns) / 2;
      }
      s = ns;
      clamp(); apply();
    }
    // 初始也居中
    s = s0;
    dx = FW / 2 - (img.width * s) / 2;
    dy = FH / 2 - (img.height * s) / 2;
    clamp(); apply();

    // ---- 拖动（鼠标 + 单指）----
    var dragging = false, sx = 0, sy = 0, ox = 0, oy = 0;
    function onDown(e) {
      dragging = true;
      var p = e.touches ? e.touches[0] : e;
      sx = p.clientX; sy = p.clientY; ox = dx; oy = dy;
    }
    function onMove(e) {
      if (!dragging) return;
      var p = e.touches ? e.touches[0] : e;
      dx = ox + (p.clientX - sx);
      dy = oy + (p.clientY - sy);
      clamp(); apply();
      if (e.cancelable) e.preventDefault();
    }
    function onUp() { dragging = false; }
    stage.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    stage.addEventListener('touchstart', onDown, { passive: true });
    stage.addEventListener('touchmove', onMove, { passive: false });
    stage.addEventListener('touchend', onUp);

    // ---- 双指缩放 ----
    var pinch0 = 0, z0 = 1;
    stage.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 2) return;
      pinch0 = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      ) || 1;
      z0 = z;
      dragging = false;
    }, { passive: true });
    stage.addEventListener('touchmove', function (e) {
      if (e.touches.length !== 2) return;
      var d = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      ) || 1;
      var r = stage.getBoundingClientRect();
      var cx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left - FW / 2;
      var cy = (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top - FH / 2;
      setZoom(z0 * (d / pinch0), { x: cx, y: cy });
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
    stage.addEventListener('touchend', function (e) {
      if (e.touches.length === 0) dragging = false;
    });

    // 滚轮缩放（桌面）
    stage.addEventListener('wheel', function (e) {
      var r = stage.getBoundingClientRect();
      setZoom(z * (e.deltaY < 0 ? 1.08 : 1 / 1.08), {
        x: e.clientX - r.left - FW / 2,
        y: e.clientY - r.top - FH / 2
      });
      if (e.cancelable) e.preventDefault();
    }, { passive: false });

    zoom.addEventListener('input', function () {
      setZoom(1 + Number(zoom.value) / 100 * 3);
    });

    // ---- 输出 ----
    function finish() {
      var out = document.createElement('canvas');
      out.width = preset.w; out.height = preset.h;
      var ctx = out.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      // 取景框在原图上对应的源矩形
      var sx = -dx / s, sy = -dy / s, sw = FW / s, sh = FH / s;
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, preset.w, preset.h);
      URL.revokeObjectURL(url);
      cleanup();
      onDone(out.toDataURL('image/jpeg', 0.85));
    }
    function cancel() { URL.revokeObjectURL(url); cleanup(); }
    function cleanup() {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      mask.remove();
    }
    mask.querySelector('#cr-ok').addEventListener('click', finish);
    mask.querySelector('#cr-cancel').addEventListener('click', cancel);
    mask.addEventListener('click', function (e) { if (e.target === mask) cancel(); });
  }
}

// 便捷入口：选文件 → 裁剪 → 回调。files 可以是 File 数组（逐张裁剪）。
// 目前各调用点都自己处理了文件选择与队列，这里保留作为通用入口。
function pickAndCrop(files, kind, onEach) {
  var list = Array.prototype.slice.call(files || []);
  if (!list.length) return;
  var i = 0;
  (function next() {
    if (i >= list.length) return;
    var f = list[i++];
    if (typeof MAX_IMAGE_SIZE !== 'undefined' && f.size > MAX_IMAGE_SIZE) { toast('图片请小于 ' + imageLimitLabel()); return next(); }
    openCropper(f, kind, function (url) {
      onEach(url, f);
      next();
    });
  })();
}
window.pickAndCrop = pickAndCrop;
