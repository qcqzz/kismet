package com.zikachuanxun.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.webkit.PermissionRequest;
import android.webkit.WebSettings;

import androidx.core.app.ActivityCompat;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

import java.util.Arrays;
import java.util.List;

public class MainActivity extends BridgeActivity {

    private static final int REQ_RECORD_AUDIO = 9001;
    private PermissionRequest pendingAudioPermissionRequest;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // registerPlugin 必须在 super.onCreate() 之前调用（Capacitor 8 要求）
        registerPlugin(ForegroundPlugin.class);
        registerPlugin(NotificationPlugin.class);
        registerPlugin(ExportPlugin.class);
        registerPlugin(NeteaseCookiePlugin.class);
        registerPlugin(MediaFilesPlugin.class);
        super.onCreate(savedInstanceState);

        // 冷启动时把两条独立自愈链补齐：JobScheduler 周期任务 + AlarmManager 定时唤醒；
        // 并按持久化排期重建消息通知（进程被杀/重启后即使 JS 还没加载，闹钟也已就位）。
        try { KeepAliveJobService.schedule(this); } catch (Exception e) {}
        try { KeepAliveReceiver.scheduleNext(this); } catch (Exception e) {}
        try { MessageAlarmReceiver.rearm(this); } catch (Exception e) {}

        // 覆盖 WebChromeClient，自己处理 WebView 的麦克风权限请求。
        //
        // Capacitor 默认会同时申请 MODIFY_AUDIO_SETTINGS 和 RECORD_AUDIO，
        // 旧版清单里没有声明 MODIFY_AUDIO_SETTINGS，系统会把整组请求判为拒绝，
        // 于是 getUserMedia 一直报 NotAllowedError，表现就是“明明开了麦克风还是没权限”。
        // 这里改成：只要系统已经授予 RECORD_AUDIO 就同步 grant；
        // 还没授予就先弹系统运行时权限，授权结果回来后再 grant 给 WebView。
        try {
            Bridge bridge = getBridge();
            if (bridge != null && bridge.getWebView() != null) {
                // 保护 WebView 渲染进程：声明"重要"优先级且后台不豁免，
                // 配合前台服务避免系统在后台/内存紧张时回收渲染进程——
                // 渲染进程一旦被杀，页面 JS 冻结，后台保活与通知全部失效。
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    try {
                        bridge.getWebView().setRendererPriorityPolicy(
                                android.webkit.WebView.RENDERER_PRIORITY_IMPORTANT, false);
                    } catch (Exception rpE) {
                        android.util.Log.w("MainActivity", "设置渲染进程优先级失败: " + rpE.getMessage());
                    }
                }
                // 混合内容放行：本地页面（https scheme）里若引用 http 资源会被 WebView 拦截
                bridge.getWebView().getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

                bridge.getWebView().setWebChromeClient(new BridgeWebChromeClient(bridge) {
                    @Override
                    public void onPermissionRequest(final PermissionRequest request) {
                        try {
                            List<String> resources = Arrays.asList(request.getResources());
                            boolean wantsAudio = resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
                            // 只处理纯音频请求；同时要摄像头等其它资源时交给 Capacitor 默认逻辑
                            if (!wantsAudio || resources.size() > 1) {
                                super.onPermissionRequest(request);
                                return;
                            }
                            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                                request.grant(new String[]{ PermissionRequest.RESOURCE_AUDIO_CAPTURE });
                                return;
                            }
                            if (isFinishing()) {
                                request.deny();
                                return;
                            }
                            // 上一个请求还没处理完就取消掉，避免 grant 到错误的页面
                            if (pendingAudioPermissionRequest != null) {
                                try { pendingAudioPermissionRequest.deny(); } catch (Exception ignored) {}
                                pendingAudioPermissionRequest = null;
                            }
                            pendingAudioPermissionRequest = request;
                            ActivityCompat.requestPermissions(
                                    MainActivity.this,
                                    new String[]{ Manifest.permission.RECORD_AUDIO },
                                    REQ_RECORD_AUDIO);
                        } catch (Exception e) {
                            android.util.Log.w("MainActivity", "处理麦克风权限失败: " + e.getMessage());
                            try { request.deny(); } catch (Exception ignored) {}
                        }
                    }
                });
            }
        } catch (Exception ignored) {
            // 若桥尚未就绪，回退到默认行为，不阻塞启动
        }

        // 启动前台服务保活。
        // 注意：startForegroundService() 后必须在 5 秒内调用 startForeground()，
        // 否则系统抛 ForegroundServiceDidNotStartInTimeException 崩溃。此处整体包一层防御，
        // 个别厂商或深度后台限制前台服务启动时，后台保活会退化为由 KeepAliveReceiver 的
        // 定时唤醒兜底，绝不因启动失败拖垮整个 App。
        try {
            if (ForegroundService.isUserStopped(this)) return;
            Intent serviceIntent = new Intent(this, ForegroundService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(serviceIntent);
            } else {
                startService(serviceIntent);
            }
        } catch (Exception e) {
            android.util.Log.w("MainActivity", "启动前台服务受限: " + e.getMessage());
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == REQ_RECORD_AUDIO) {
            PermissionRequest request = pendingAudioPermissionRequest;
            pendingAudioPermissionRequest = null;
            boolean granted = grantResults.length > 0
                    && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (request != null) {
                try {
                    if (granted) request.grant(new String[]{ PermissionRequest.RESOURCE_AUDIO_CAPTURE });
                    else request.deny();
                } catch (Exception e) {
                    android.util.Log.w("MainActivity", "回传麦克风权限结果失败: " + e.getMessage());
                }
            }
            return;
        }
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    }

    @Override
    public void onDestroy() {
        // 页面销毁时系统权限弹窗还没回来：先拒绝掉挂起的 WebView 请求，
        // 避免回调打到已经失效的页面。
        if (pendingAudioPermissionRequest != null) {
            try { pendingAudioPermissionRequest.deny(); } catch (Exception ignored) {}
            pendingAudioPermissionRequest = null;
        }
        super.onDestroy();
    }

    @Override
    public void onResume() {
        super.onResume();
        // 明确告诉页面"真的回到前台了"：Android WebView 在 Activity 暂停后
        // 仍可能报告 document.hasFocus() === true，靠它判断前后台并不可靠。
        pushAppStateToJs(true);
    }

    /**
     * 切到后台时不冻结 JS 定时器。
     *
     * Capacitor 的 super.onPause() 会挂起 WebView，页面里的 setInterval / setTimeout
     * 随之停摆——用户切到别的应用后，梦角的"主动发消息"就再也不触发。
     * 这里在 super.onPause() 之后立刻 resumeTimers()，让 JS 继续跑；
     * 再配合前台服务 + WakeLock，即使别的应用在前台，消息也能按时到点弹出。
     *
     * 只有"后台保活"开着（前台服务在跑）时才这么做：用户关掉保活就恢复系统默认省电行为。
     */
    @Override
    public void onPause() {
        super.onPause();
        try {
            if (!ForegroundService.sRunning) {
                pushAppStateToJs(false);
                return;
            }
            Bridge bridge = getBridge();
            if (bridge != null && bridge.getWebView() != null) {
                bridge.getWebView().resumeTimers();
            }
        } catch (Exception e) {
            android.util.Log.w("MainActivity", "恢复 WebView 定时器失败: " + e.getMessage());
        }
        // 放在 resumeTimers 之后：确保页面还能执行这条状态切换脚本。
        pushAppStateToJs(false);
    }

    /** 把真实的前后台状态推给页面（页面据此决定横幅 / 系统通知）。 */
    private void pushAppStateToJs(boolean active) {
        try {
            Bridge bridge = getBridge();
            if (bridge == null || bridge.getWebView() == null) return;
            String flag = active ? "true" : "false";
            String js = "(function(){try{if(typeof window.__kismetNativeAppState==='function')"
                    + "window.__kismetNativeAppState(" + flag + ");}catch(e){}})();";
            bridge.getWebView().evaluateJavascript(js, null);
        } catch (Exception e) {
            android.util.Log.w("MainActivity", "同步前后台状态到页面失败: " + e.getMessage());
        }
    }
}
