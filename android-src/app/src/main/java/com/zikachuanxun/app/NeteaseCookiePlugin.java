package com.zikachuanxun.app;

import android.app.Activity;
import android.app.Dialog;
import android.text.TextUtils;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.CookieHandler;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.GZIPInputStream;

/**
 * 网易云登录态专用插件。
 *
 * 网易云登录态 MUSIC_U 是 HttpOnly，网页 JS 的 document.cookie 读不到；
 * CapacitorHttp 又不保证把 Set-Cookie 放进响应头。这里做三件事：
 *   1. 直接读写 WebView CookieManager（含 HttpOnly）；
 *   2. 用一个独立的原生请求通道，显式收集并返回 Set-Cookie；
 *   3. 提供诊断信息，方便真机上确认到底卡在哪一步。
 */
@CapacitorPlugin(name = "NeteaseCookie")
public class NeteaseCookiePlugin extends Plugin {

    private final ExecutorService executor = Executors.newCachedThreadPool();

    /** 读取 WebView CookieJar 里的 Cookie（含 HttpOnly）。 */
    @PluginMethod
    public void get(PluginCall call) {
        String url = call.getString("url", "https://music.163.com");
        String cookie = "";
        try {
            String v = CookieManager.getInstance().getCookie(url);
            if (v != null) cookie = v;
        } catch (Exception ignored) {
            // 取不到就当没有，页面会走账号接口兜底
        }
        JSObject ret = new JSObject();
        ret.put("cookie", cookie);
        call.resolve(ret);
    }

    /** 把本地保存的 Cookie 写回 WebView CookieJar，避免重启后会话丢失。 */
    @PluginMethod
    public void set(PluginCall call) {
        String url = call.getString("url", "https://music.163.com");
        String cookie = call.getString("cookie", "");
        try {
            CookieManager cm = CookieManager.getInstance();
            cm.setAcceptCookie(true);
            for (String pair : cookie.split(";")) {
                String trimmed = pair.trim();
                if (trimmed.isEmpty()) continue;
                cm.setCookie(url, trimmed + "; Path=/");
            }
            cm.flush();
        } catch (Exception ignored) {}
        call.resolve();
    }

    /** 清掉 WebView CookieJar 里的网易云 Cookie。 */
    @PluginMethod
    public void clear(PluginCall call) {
        try {
            CookieManager cm = CookieManager.getInstance();
            String[] urls = { "https://music.163.com", "https://music.163.com/" };
            for (String url : urls) {
                String raw = cm.getCookie(url);
                if (raw == null || raw.isEmpty()) continue;
                for (String pair : raw.split(";")) {
                    String name = pair.split("=", 2)[0].trim();
                    if (name.isEmpty()) continue;
                    // 同时清 host-only 和 .music.163.com 域下的同名 cookie
                    cm.setCookie(url, name + "=; Max-Age=0; Path=/");
                    cm.setCookie(url, name + "=; Max-Age=0; Path=/; Domain=.music.163.com");
                }
            }
            cm.flush();
        } catch (Exception ignored) {}
        call.resolve();
    }

    /** 诊断：返回当前 CookieJar 状态和 CookieHandler 类型。 */
    @PluginMethod
    public void diagnose(PluginCall call) {
        String url = call.getString("url", "https://music.163.com");
        String cookie = "";
        try {
            String v = CookieManager.getInstance().getCookie(url);
            if (v != null) cookie = v;
        } catch (Exception ignored) {}
        CookieHandler handler = CookieHandler.getDefault();
        JSObject ret = new JSObject();
        ret.put("cookie", cookie);
        ret.put("length", cookie.length());
        ret.put("hasMusicU", cookie.contains("MUSIC_U="));
        ret.put("hasCsrf", cookie.contains("__csrf="));
        ret.put("cookieHandler", handler == null ? "" : handler.getClass().getName());
        call.resolve(ret);
    }

    /**
     * 备用登录：在 APP 内打开网易云官方网页登录。
     * 页面和游戏共用一个 WebView CookieManager，登录成功后可立即读到 MUSIC_U。
     */
    @PluginMethod
    public void openLogin(PluginCall call) {
        final String startUrl = call.getString("url", "https://music.163.com");
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("no activity");
            return;
        }
        activity.runOnUiThread(() -> {
            final boolean[] done = { false };
            final Dialog dialog = new Dialog(activity, android.R.style.Theme_DeviceDefault_Light_NoActionBar);
            final CookieManager cm = CookieManager.getInstance();
            final WebView web = new WebView(activity);

            final Runnable collect = () -> {
                if (done[0]) return;
                done[0] = true;
                String cookie = "";
                try {
                    String c = cm.getCookie("https://music.163.com");
                    if (c != null) cookie = c;
                } catch (Exception ignored) {}
                if (dialog.isShowing()) {
                    try { dialog.dismiss(); } catch (Exception ignored) {}
                }
                JSObject ret = new JSObject();
                ret.put("cookie", cookie);
                ret.put("hasMusicU", cookie.contains("MUSIC_U="));
                call.resolve(ret);
            };

            try {
                cm.setAcceptCookie(true);
                cm.setAcceptThirdPartyCookies(web, true);
                WebSettings ws = web.getSettings();
                ws.setJavaScriptEnabled(true);
                ws.setDomStorageEnabled(true);
                ws.setUseWideViewPort(true);
                ws.setLoadWithOverviewMode(true);
                ws.setUserAgentString(
                    "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 " +
                    "(KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36"
                );

                web.setWebViewClient(new WebViewClient() {
                    @Override
                    public void onPageFinished(WebView view, String url) {
                        try {
                            String c = cm.getCookie("https://music.163.com");
                            if (c != null && c.contains("MUSIC_U=")) collect.run();
                        } catch (Exception ignored) {}
                    }
                });

                Button closeBtn = new Button(activity);
                closeBtn.setText("完成 / 关闭");
                closeBtn.setOnClickListener(v -> collect.run());

                LinearLayout root = new LinearLayout(activity);
                root.setOrientation(LinearLayout.VERTICAL);
                root.addView(closeBtn, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
                root.addView(web, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

                dialog.setContentView(root);
                dialog.setOnDismissListener(d -> {
                    if (!done[0]) {
                        done[0] = true;
                        String cookie = "";
                        try {
                            String c = cm.getCookie("https://music.163.com");
                            if (c != null) cookie = c;
                        } catch (Exception ignored) {}
                        JSObject ret = new JSObject();
                        ret.put("cookie", cookie);
                        ret.put("hasMusicU", cookie.contains("MUSIC_U="));
                        call.resolve(ret);
                    }
                    try { web.destroy(); } catch (Exception ignored) {}
                });
                dialog.show();
                Window win = dialog.getWindow();
                if (win != null) {
                    win.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
                }
                web.loadUrl(startUrl + "/#/login");
            } catch (Exception e) {
                try { dialog.dismiss(); } catch (Exception ignored) {}
                call.reject("openLogin failed: " + e.getMessage(), e);
            }
        });
    }

    /**
     * 原生请求通道：显式读写 Cookie，返回 setCookie 数组。
     * 只给网易云用，避免依赖 CapacitorHttp 在部分机型上的 Cookie 行为。
     */
    @PluginMethod
    public void request(PluginCall call) {
        final String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("url required");
            return;
        }
        final String method = call.getString("method", "GET");
        final String data = call.getString("data", null);
        final JSObject headers = call.getObject("headers", new JSObject());

        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                CookieManager cm = CookieManager.getInstance();
                cm.setAcceptCookie(true);

                conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setRequestMethod(method);
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(15000);
                conn.setInstanceFollowRedirects(true);
                conn.setUseCaches(false);

                if (headers != null) {
                    Iterator<String> keys = headers.keys();
                    while (keys.hasNext()) {
                        String k = keys.next();
                        String v = headers.getString(k);
                        if (k == null || v == null) continue;
                        // Cookie 由下面的 CookieJar / CookieHandler 统一处理
                        if ("cookie".equalsIgnoreCase(k)) continue;
                        conn.setRequestProperty(k, v);
                    }
                }

                // 系统 CookieHandler 没生效时，手动把 CookieJar 里的会话带上
                if (CookieHandler.getDefault() == null) {
                    String jarCookie = cm.getCookie(url);
                    if (jarCookie != null && !jarCookie.isEmpty()) {
                        conn.setRequestProperty("Cookie", jarCookie);
                    }
                }

                if (data != null) {
                    conn.setDoOutput(true);
                    byte[] bytes = data.getBytes(StandardCharsets.UTF_8);
                    conn.setFixedLengthStreamingMode(bytes.length);
                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(bytes);
                    }
                }

                int status = conn.getResponseCode();

                // 登录态最关键的一步：显式收集 Set-Cookie，并立刻回写 CookieJar
                List<String> setCookies = new ArrayList<>();
                for (Map.Entry<String, List<String>> entry : conn.getHeaderFields().entrySet()) {
                    if (entry.getKey() != null &&
                        "Set-Cookie".equalsIgnoreCase(entry.getKey()) &&
                        entry.getValue() != null) {
                        setCookies.addAll(entry.getValue());
                    }
                }
                for (String sc : setCookies) {
                    try { cm.setCookie(url, sc); } catch (Exception ignored) {}
                }
                try { cm.flush(); } catch (Exception ignored) {}

                // 请求结束后回读 CookieJar，部分机型不会把 HttpOnly 的 MUSIC_U 暴露在响应头里
                String jarCookie = "";
                try {
                    String jc = cm.getCookie(url);
                    if (jc != null) jarCookie = jc;
                } catch (Exception ignored) {}

                InputStream is = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                String body = readAll(is, conn.getContentEncoding());

                JSObject outHeaders = new JSObject();
                for (Map.Entry<String, List<String>> entry : conn.getHeaderFields().entrySet()) {
                    if (entry.getKey() == null) continue;
                    outHeaders.put(entry.getKey(), TextUtils.join(", ", entry.getValue()));
                }

                JSObject ret = new JSObject();
                ret.put("status", status);
                ret.put("headers", outHeaders);
                ret.put("setCookie", new JSArray(setCookies));
                ret.put("jarCookie", jarCookie);
                ret.put("data", body);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("request failed: " + e.getMessage(), e);
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    private static String readAll(InputStream is, String contentEncoding) throws Exception {
        if (is == null) return "";
        InputStream in = is;
        if (contentEncoding != null && contentEncoding.toLowerCase().contains("gzip")) {
            in = new GZIPInputStream(is);
        }
        try (InputStream stream = in; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = stream.read(buf)) != -1) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        try { executor.shutdownNow(); } catch (Exception ignored) {}
    }
}
