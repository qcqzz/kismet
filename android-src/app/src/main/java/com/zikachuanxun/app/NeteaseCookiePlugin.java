package com.zikachuanxun.app;

import android.webkit.CookieManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 读取 / 清除 WebView 里的网易云 Cookie。
 *
 * 网易云登录态 MUSIC_U 是 HttpOnly，网页 JS 的 document.cookie 读不到；
 * CapacitorHttp 又不保证把 Set-Cookie 放进响应头。好在 CapacitorCookies
 * 会把原生请求的 Set-Cookie 写进 WebView CookieManager，所以直接从这里取，
 * 扫码登录后就不会再出现「明明扫了却显示未登录」。
 */
@CapacitorPlugin(name = "NeteaseCookie")
public class NeteaseCookiePlugin extends Plugin {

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
}
