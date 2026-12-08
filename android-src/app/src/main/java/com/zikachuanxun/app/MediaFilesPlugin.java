package com.zikachuanxun.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Log;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 本地大文件插件。
 *
 * 影院选片不再经过 WebView 的 IndexedDB：Android 的 video 文件动辄 2~15GB，
 * 塞进 IndexedDB 既写不进去，也会让每日自动备份把整个视频 base64 进 JSON 里。
 *
 * 这里用系统文件选择器拿到 content:// URI，用 256KB 缓冲流式复制到
 * getExternalFilesDir/media（应用私有外部目录，升级 App 不会丢，卸载才清），
 * 复制过程通过 importProgress 事件回报进度。
 * 播放时由 serveVideo 返回一个只监听 127.0.0.1 的本地 HTTP 地址，
 * 用 long 精确处理 Range，几 GB 的影片也能正常拖动进度条。
 */
@CapacitorPlugin(name = "MediaFiles")
public class MediaFilesPlugin extends Plugin {

    private static final String DIR_NAME = "media";
    private static final int BUFFER_BYTES = 256 * 1024;
    // 复制前至少预留的空间，避免边写边满把手机撑爆
    private static final long FREE_MARGIN_BYTES = 64L * 1024 * 1024;
    // 复制过程中剩余空间低于这个值就中止
    private static final long ABORT_FREE_BYTES = 16L * 1024 * 1024;

    // ---------- 大文件本地播放服务 ----------
    // Capacitor 的 convertFileSrc 走 WebView 的 shouldInterceptRequest，Range 支持不完整，
    // 超过 2GB 的影片会卡在 2^31-1 字节、非 faststart 的 mp4 甚至打不开。
    // 这里自带一个只监听 127.0.0.1 的微型 HTTP 服务，用 long 计算 Range，
    // 播放 / 拖动进度条都和普通网页视频一样。
    private static final String HTTP_TAG = "MediaFilesHttp";
    private static final String SERVER_SALT = UUID.randomUUID().toString();
    private static final Map<String, File> MEDIA_TOKENS = new ConcurrentHashMap<>();
    private static final Object MEDIA_SERVER_LOCK = new Object();
    private static ServerSocket mediaServer;
    private static int mediaPort = 0;
    private static boolean mediaServerStarting = false;

    @PluginMethod
    public void pickVideo(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("video/*");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivityForResult(call, intent, "onPickedVideo");
    }

    @ActivityCallback
    private void onPickedVideo(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.reject("cancelled");
            return;
        }

        final Uri uri = data.getData();
        final String cid = call.getString("cid", "");
        final Context ctx = getContext();
        final ContentResolver resolver = ctx.getContentResolver();

        final String originalName = queryName(resolver, uri);
        final String ext = pickExtension(originalName, resolver.getType(uri));
        final long declaredSize = Math.max(0L, querySize(resolver, uri));

        final File dir = mediaDir(ctx);
        if (dir == null) {
            call.reject("无法创建影片目录");
            return;
        }

        if (declaredSize > 0) {
            long free = dir.getUsableSpace();
            if (free < declaredSize + FREE_MARGIN_BYTES) {
                call.reject("手机剩余空间不足：这部影片约 " + mb(declaredSize) +
                        "，当前可用约 " + mb(free) + "。请清理空间后重试");
                return;
            }
        }

        final String base = "v" + System.currentTimeMillis() + "-" +
                Integer.toHexString((int) (Math.random() * 0xffff));
        final File part = new File(dir, base + ".part");
        final File dest = new File(dir, base + "." + ext);

        new Thread(new Runnable() {
            @Override
            public void run() {
                long copied = 0;
                long lastNotify = 0;
                InputStream in = null;
                FileOutputStream out = null;
                try {
                    in = resolver.openInputStream(uri);
                    if (in == null) throw new IOException("系统没有返回可读的文件流");
                    out = new FileOutputStream(part);
                    byte[] buf = new byte[BUFFER_BYTES];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        copied += n;
                        long now = System.currentTimeMillis();
                        if (now - lastNotify > 200) {
                            lastNotify = now;
                            JSObject p = new JSObject();
                            p.put("cid", cid);
                            p.put("loaded", copied);
                            p.put("total", declaredSize);
                            notifyListeners("importProgress", p);
                        }
                        // 声明大小不可靠时（部分网盘 / 内容提供器返回 -1），边写边查剩余空间
                        if ((copied & 0xFFFFF) < BUFFER_BYTES && dir.getUsableSpace() < ABORT_FREE_BYTES) {
                            throw new IOException("手机剩余空间不足，已中止导入");
                        }
                    }
                    out.flush();
                    out.close();
                    out = null;
                    if (part.length() != copied || copied <= 0) {
                        throw new IOException("写入不完整（" + part.length() + "/" + copied + "）");
                    }
                    if (!part.renameTo(dest)) {
                        throw new IOException("无法重命名临时文件");
                    }

                    JSObject ret = new JSObject();
                    ret.put("path", dest.getAbsolutePath());
                    ret.put("name", originalName);
                    ret.put("size", dest.length());
                    ret.put("mime", resolver.getType(uri));
                    call.resolve(ret);
                } catch (Exception e) {
                    part.delete();
                    dest.delete();
                    call.reject("导入影片失败：" + (e.getMessage() == null ? e.toString() : e.getMessage()));
                } finally {
                    if (out != null) {
                        try { out.close(); } catch (IOException ignored) {}
                    }
                    if (in != null) {
                        try { in.close(); } catch (IOException ignored) {}
                    }
                }
            }
        }, "kismet-media-import").start();
    }

    /** 删除指定影片。只允许删 media/ 目录内的文件，防止前端误删别的东西。 */
    @PluginMethod
    public void deleteFile(PluginCall call) {
        String path = call.getString("path", "");
        File f = safeChild(path);
        if (f != null && f.exists()) {
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
        call.resolve();
    }

    /** 查询某个影片文件是否还在（恢复数据后用来判断要不要提示重新选片）。 */
    @PluginMethod
    public void statFile(PluginCall call) {
        File f = safeChild(call.getString("path", ""));
        JSObject ret = new JSObject();
        ret.put("exists", f != null && f.isFile());
        ret.put("size", (f != null && f.isFile()) ? f.length() : 0);
        call.resolve(ret);
    }

    /**
     * 清理没有被任何观影约定引用的影片。启动时调用一次，
     * 用来回收「选片后取消约定」「闪退导致记录没写回」留下的孤儿文件。
     * 传入的 keep 是当前所有梦角 cinema.appt.mediaPath 的并集。
     */
    @PluginMethod
    public void cleanup(PluginCall call) {
        File dir = mediaDir(getContext());
        if (dir == null) {
            call.resolve();
            return;
        }
        Set<String> keep = new HashSet<>();
        JSArray arr = call.getArray("keep");
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                try {
                    File f = safeChild(arr.getString(i));
                    if (f != null) keep.add(f.getCanonicalPath());
                } catch (Exception ignored) {}
            }
        }
        File[] files = dir.listFiles();
        long now = System.currentTimeMillis();
        if (files != null) {
            for (File f : files) {
                try {
                    if (!f.isFile()) continue;
                    // 正在复制的临时文件不要动；超过 6 小时还没完成说明进程被杀了
                    if (f.getName().endsWith(".part")) {
                        if (now - f.lastModified() > 6L * 60 * 60 * 1000) {
                            //noinspection ResultOfMethodCallIgnored
                            f.delete();
                        }
                        continue;
                    }
                    // 刚导入但前端还没来得及写回路径的文件先留着，10 分钟后再回收
                    if (!keep.contains(f.getCanonicalPath()) &&
                            now - f.lastModified() > 10L * 60 * 1000) {
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                } catch (Exception ignored) {}
            }
        }
        call.resolve();
    }

    /**
     * 为某个影片启动/复用本地播放地址，返回 http://127.0.0.1:<port>/m/<token>。
     * 前端在 mountCinemaVideo 时调用；同一路径每次拿到同一个 token。
     */
    @PluginMethod
    public void serveVideo(PluginCall call) {
        String path = call.getString("path", "");
        File file = safeChild(path);
        if (file == null || !file.isFile()) {
            call.reject("影片文件不存在");
            return;
        }
        try {
            ensureMediaServer();
            String token = tokenFor(file);
            MEDIA_TOKENS.put(token, file);
            JSObject ret = new JSObject();
            ret.put("url", "http://127.0.0.1:" + mediaPort + "/m/" + token);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("无法启动本地播放服务：" + (e.getMessage() == null ? e.toString() : e.getMessage()));
        }
    }

    // 注意：插件方法默认在主线程执行，ServerSocket 绑定属于网络操作，
    // 直接在主线程 new ServerSocket 会触发 NetworkOnMainThreadException。
    // 这里把绑定放到后台线程，主线程只等待很短的时间拿端口。
    private static void ensureMediaServer() throws IOException {
        synchronized (MEDIA_SERVER_LOCK) {
            if (mediaServer != null && !mediaServer.isClosed()) return;
            if (mediaServerStarting) {
                waitForServerLocked(5000);
                if (mediaServer != null && !mediaServer.isClosed()) return;
                throw new IOException("播放服务启动超时");
            }
            mediaServerStarting = true;
        }

        final IOException[] bindError = new IOException[1];
        Thread starter = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    ServerSocket ss = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
                    synchronized (MEDIA_SERVER_LOCK) {
                        mediaServer = ss;
                        mediaPort = ss.getLocalPort();
                        mediaServerStarting = false;
                        MEDIA_SERVER_LOCK.notifyAll();
                    }
                    acceptLoop(ss);
                } catch (IOException e) {
                    synchronized (MEDIA_SERVER_LOCK) {
                        bindError[0] = e;
                        mediaServerStarting = false;
                        MEDIA_SERVER_LOCK.notifyAll();
                    }
                }
            }
        }, "kismet-media-http");
        starter.setDaemon(true);
        starter.start();

        synchronized (MEDIA_SERVER_LOCK) {
            waitForServerLocked(5000);
            if (mediaServer != null && !mediaServer.isClosed()) return;
        }
        throw bindError[0] != null ? bindError[0] : new IOException("播放服务启动超时");
    }

    private static void waitForServerLocked(long timeoutMs) {
        long deadline = System.currentTimeMillis() + timeoutMs;
        while (mediaServer == null && mediaServerStarting) {
            long remain = deadline - System.currentTimeMillis();
            if (remain <= 0) break;
            try {
                MEDIA_SERVER_LOCK.wait(remain);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            }
        }
    }

    private static void acceptLoop(ServerSocket ss) {
        while (!ss.isClosed()) {
            try {
                final Socket socket = ss.accept();
                Thread worker = new Thread(new Runnable() {
                    @Override
                    public void run() {
                        handleMediaClient(socket);
                    }
                }, "kismet-media-conn");
                worker.setDaemon(true);
                worker.start();
            } catch (IOException e) {
                break;
            }
        }
    }

    private static void handleMediaClient(Socket socket) {
        try {
            socket.setSoTimeout(20000);
            BufferedReader reader = new BufferedReader(
                    new InputStreamReader(socket.getInputStream(), StandardCharsets.US_ASCII), 4096);
            String requestLine = reader.readLine();
            if (requestLine == null) return;
            String[] req = requestLine.split(" ");
            if (req.length < 2) return;
            String method = req[0];
            String rawPath = req[1];

            String rangeHeader = null;
            String line;
            while ((line = reader.readLine()) != null && !line.isEmpty()) {
                int colon = line.indexOf(':');
                if (colon <= 0) continue;
                if (line.substring(0, colon).trim().equalsIgnoreCase("Range")) {
                    rangeHeader = line.substring(colon + 1).trim();
                }
            }

            int q = rawPath.indexOf('?');
            if (q >= 0) rawPath = rawPath.substring(0, q);
            File file = rawPath.startsWith("/m/") ? MEDIA_TOKENS.get(rawPath.substring(3)) : null;

            OutputStream out = socket.getOutputStream();
            if (file == null || !file.isFile()) {
                writeSimpleResponse(out, 404, "Not Found", "text/plain; charset=utf-8",
                        "not found".getBytes(StandardCharsets.UTF_8), null);
                return;
            }

            long len = file.length();
            long start = 0;
            long end = len - 1;
            boolean partial = false;

            if (rangeHeader != null && rangeHeader.startsWith("bytes=")) {
                String spec = rangeHeader.substring(6).split(",")[0].trim();
                int dash = spec.indexOf('-');
                if (dash >= 0) {
                    String a = spec.substring(0, dash).trim();
                    String b = spec.substring(dash + 1).trim();
                    try {
                        if (a.isEmpty() && !b.isEmpty()) {
                            long suffix = Long.parseLong(b);
                            if (suffix > 0) {
                                start = Math.max(0, len - suffix);
                                end = len - 1;
                                partial = true;
                            }
                        } else if (!a.isEmpty()) {
                            start = Long.parseLong(a);
                            if (!b.isEmpty()) end = Long.parseLong(b);
                            if (start < 0) start = 0;
                            if (end >= len) end = len - 1;
                            partial = true;
                        }
                    } catch (NumberFormatException ignored) {
                        partial = false;
                        start = 0;
                        end = len - 1;
                    }
                }
            }

            if (partial && (start > end || start >= len)) {
                writeSimpleResponse(out, 416, "Range Not Satisfiable", "text/plain; charset=utf-8",
                        new byte[0], "bytes */" + len);
                return;
            }

            long contentLen = end - start + 1;
            StringBuilder h = new StringBuilder();
            h.append(partial ? "HTTP/1.1 206 Partial Content\r\n" : "HTTP/1.1 200 OK\r\n");
            h.append("Content-Type: ").append(mimeFor(file.getName())).append("\r\n");
            h.append("Content-Length: ").append(contentLen).append("\r\n");
            h.append("Accept-Ranges: bytes\r\n");
            if (partial) {
                h.append("Content-Range: bytes ").append(start).append('-').append(end)
                        .append('/').append(len).append("\r\n");
            }
            h.append("Access-Control-Allow-Origin: *\r\n");
            h.append("Cache-Control: no-store\r\n");
            h.append("Connection: close\r\n\r\n");
            out.write(h.toString().getBytes(StandardCharsets.US_ASCII));

            if (!"HEAD".equalsIgnoreCase(method)) {
                RandomAccessFile raf = new RandomAccessFile(file, "r");
                try {
                    raf.seek(start);
                    byte[] buf = new byte[64 * 1024];
                    long remain = contentLen;
                    while (remain > 0) {
                        int want = (int) Math.min(buf.length, remain);
                        int n = raf.read(buf, 0, want);
                        if (n < 0) break;
                        out.write(buf, 0, n);
                        remain -= n;
                    }
                    out.flush();
                } finally {
                    raf.close();
                }
            }
        } catch (Exception e) {
            Log.w(HTTP_TAG, "serve failed: " + e.getMessage());
        } finally {
            try { socket.close(); } catch (IOException ignored) {}
        }
    }

    private static void writeSimpleResponse(OutputStream out, int code, String reason,
                                            String contentType, byte[] body, String contentRange) throws IOException {
        StringBuilder h = new StringBuilder();
        h.append("HTTP/1.1 ").append(code).append(' ').append(reason).append("\r\n");
        h.append("Content-Type: ").append(contentType).append("\r\n");
        h.append("Content-Length: ").append(body.length).append("\r\n");
        if (contentRange != null) h.append("Content-Range: ").append(contentRange).append("\r\n");
        h.append("Accept-Ranges: bytes\r\n");
        h.append("Access-Control-Allow-Origin: *\r\n");
        h.append("Connection: close\r\n\r\n");
        out.write(h.toString().getBytes(StandardCharsets.US_ASCII));
        out.write(body);
        out.flush();
    }

    private static String tokenFor(File file) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] d = md.digest((SERVER_SALT + "|" + file.getCanonicalPath())
                    .getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < 16; i++) {
                sb.append(String.format(Locale.US, "%02x", d[i]));
            }
            return sb.toString();
        } catch (Exception e) {
            return Integer.toHexString(file.getAbsolutePath().hashCode());
        }
    }

    private static String mimeFor(String name) {
        int dot = name.lastIndexOf('.');
        String ext = dot >= 0 ? name.substring(dot + 1).toLowerCase(Locale.US) : "";
        switch (ext) {
            case "mp4":
            case "m4v":
                return "video/mp4";
            case "mkv":
                return "video/x-matroska";
            case "webm":
                return "video/webm";
            case "mov":
                return "video/quicktime";
            case "avi":
                return "video/x-msvideo";
            case "mpg":
            case "mpeg":
                return "video/mpeg";
            case "wmv":
                return "video/x-ms-wmv";
            case "flv":
                return "video/x-flv";
            case "3gp":
                return "video/3gpp";
            case "ts":
            case "m2ts":
                return "video/mp2t";
            case "ogv":
                return "video/ogg";
            default:
                return "application/octet-stream";
        }
    }

    /** 影片目录：getExternalFilesDir/media，无需存储权限。 */
    private File mediaDir(Context ctx) {
        File base = ctx.getExternalFilesDir(null);
        if (base == null) base = ctx.getFilesDir();
        File dir = new File(base, DIR_NAME);
        if (!dir.exists() && !dir.mkdirs()) return null;
        return dir;
    }

    /** 把前端传来的路径限制在 media/ 目录内。 */
    private File safeChild(String path) {
        if (path == null || path.isEmpty()) return null;
        File dir = mediaDir(getContext());
        if (dir == null) return null;
        try {
            File f = new File(path);
            String root = dir.getCanonicalPath() + File.separator;
            String real = f.getCanonicalPath();
            if (!real.startsWith(root)) return null;
            return f;
        } catch (Exception e) {
            return null;
        }
    }

    private static String queryName(ContentResolver resolver, Uri uri) {
        String name = null;
        Cursor c = null;
        try {
            c = resolver.query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (c != null && c.moveToFirst()) {
                int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) name = c.getString(idx);
            }
        } catch (Exception ignored) {
        } finally {
            if (c != null) c.close();
        }
        if (name == null || name.trim().isEmpty()) {
            name = uri.getLastPathSegment();
        }
        if (name == null || name.trim().isEmpty()) name = "影片";
        return name;
    }

    private static long querySize(ContentResolver resolver, Uri uri) {
        long size = -1;
        Cursor c = null;
        try {
            c = resolver.query(uri, new String[]{OpenableColumns.SIZE}, null, null, null);
            if (c != null && c.moveToFirst()) {
                int idx = c.getColumnIndex(OpenableColumns.SIZE);
                if (idx >= 0 && !c.isNull(idx)) size = c.getLong(idx);
            }
        } catch (Exception ignored) {
        } finally {
            if (c != null) c.close();
        }
        return size;
    }

    private static String pickExtension(String name, String mime) {
        if (name != null) {
            int dot = name.lastIndexOf('.');
            if (dot > 0 && dot < name.length() - 1) {
                String ext = name.substring(dot + 1).toLowerCase(Locale.US);
                if (ext.matches("[a-z0-9]{1,8}")) return ext;
            }
        }
        if (mime != null) {
            int slash = mime.indexOf('/');
            if (slash >= 0 && slash < mime.length() - 1) {
                String ext = mime.substring(slash + 1).toLowerCase(Locale.US);
                int semi = ext.indexOf(';');
                if (semi >= 0) ext = ext.substring(0, semi);
                if (ext.matches("[a-z0-9]{1,8}")) {
                    if (ext.equals("quicktime")) return "mov";
                    if (ext.equals("mpeg")) return "mpg";
                    return ext;
                }
            }
        }
        return "mp4";
    }

    private static String mb(long bytes) {
        return String.format(Locale.US, "%.0fMB", bytes / 1024.0 / 1024.0);
    }
}
