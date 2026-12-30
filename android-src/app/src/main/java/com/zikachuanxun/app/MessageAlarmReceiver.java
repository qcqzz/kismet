package com.zikachuanxun.app;

import android.app.ActivityManager;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.os.Build;
import android.os.PowerManager;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.concurrent.atomic.AtomicInteger;

/**
 * 到点弹消息通知的原生闹钟（多梦角版）。
 *
 * 为什么要它：梦角的"主动找你"原本只靠 WebView 里的 setInterval，一旦用户切到别的
 * 应用，WebView 的定时器会被系统降频甚至冻结，进程被回收后更是彻底不动——
 * 表现就是「别人在用的应用开着，我就不收消息了」。
 *
 * 本接收器把未来几次"梦角说话"作为 Android 精确闹钟原生预定：
 *   - 由 AlarmManager 负责准点到点，即使 JS 冻结 / 进程被杀也能送达；
 *   - 每位梦角一条通知，标题=梦角名，正文=提前挑好的字卡；
 *   - 到点后把这条消息记进"待投递"，用户打开 App 由 JS 补进聊天，
 *     做到「通知上看到什么，聊天里就有什么」；
 *   - 到点后自己往后顺延下一格（每格换一句），所以即使 App 长时间不被打开，
 *     消息也不会断。
 *
 * 页面端每次 tick 都会重新 sync 一次，把整条链换成最新的排期。
 */
public class MessageAlarmReceiver extends BroadcastReceiver {

    private static final String TAG = "MessageAlarmReceiver";
    public static final String ACTION = "com.zikachuanxun.app.MESSAGE_ALARM";

    private static final String PREFS = "kismet_scheduled_msg";
    private static final String KEY_ITEMS = "items";
    private static final String KEY_PENDING = "pending";
    private static final String KEY_ACTIVE_CALL = "active_call_cid";
    private static final String KEY_AVATAR_PREFIX = "avatar_";
    // 应用长期不打开时，待投递会持续累积；上限给足，避免只补回最近几条。
    private static final int PENDING_MAX = 300;

    private static final int REQUEST_CODE_BASE = 900100;
    private static final int NOTIF_ID_BASE = 600000000;
    private static final int NOTIF_ID_RANGE = 1000000;
    // 每条到点通知独立 id（不再按梦角固定覆盖），并用时间做种子避免进程重启后与旧通知撞号。
    private static final AtomicInteger sNotifSeq =
            new AtomicInteger((int) (System.currentTimeMillis() % NOTIF_ID_RANGE));

    // ---------------- 排期 ----------------

    /**
     * 用最新的排期整体替换旧排期。
     * itemsJson: [{"cid":"c_xy","name":"小语","atMs":123,"intervalMs":300000,"texts":["a","b"]}]
     */
    public static void sync(Context context, String itemsJson) {
        try {
            cancelAll(context);
            if (itemsJson == null) return;
            JSONArray items = new JSONArray(itemsJson);
            SharedPreferences.Editor ed = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
            // 头像单独存一份（cid → data URL），再从排期项里摘掉：
            // Base64 头像动辄几百 KB，塞进 PendingIntent 的 extras 会撞上
            // Binder 1MB 事务上限，导致闹钟预定失败甚至进程崩溃。
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.optJSONObject(i);
                if (it == null) continue;
                String cid = it.optString("cid", "");
                String avatar = it.optString("avatar", "");
                if (!cid.isEmpty()) {
                    if (avatar.isEmpty()) ed.remove(KEY_AVATAR_PREFIX + cid);
                    else ed.putString(KEY_AVATAR_PREFIX + cid, avatar);
                }
                it.remove("avatar");
            }
            ed.putString(KEY_ITEMS, items.toString());
            ed.apply();
            // 只预定最近的一条。一次挂多个精确闹钟时，Doze / 厂商省电会把它们
            // 合并到同一个唤醒窗口，解锁瞬间一起弹出（消息挤压）；只保留一条链，
            // 每次到点后再续下一条，才能保证一条一条准时到。
            armNext(context, items);
            Log.i(TAG, "排期同步完成，共 " + items.length() + " 条，已预定最近一条");
        } catch (Exception e) {
            Log.e(TAG, "同步排期失败: " + e.getMessage());
        }
    }

    /** 按持久化的排期重建闹钟（开机 / 升级 / 进程冷启动后调用）。 */
    public static void rearm(Context context) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String json = prefs.getString(KEY_ITEMS, null);
            if (json == null) return;
            // 先撤掉旧闹钟再重排，避免旧时刻和新时刻同时存在。
            cancelArmed(context);

            JSONArray items = new JSONArray(json);
            JSONArray keep = new JSONArray();
            long now = System.currentTimeMillis();

            // 聊天项在关机 / Doze 期间一起过期时，如果都顺延到"同一时刻"，
            // 解锁后会一口气弹好几条——这里按原来的间隔重新错开。
            int chatCount = 0;
            long chatPeriod = 0L;
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.optJSONObject(i);
                if (it == null || it.optBoolean("once", false)) continue;
                chatCount++;
                if (chatPeriod <= 0) chatPeriod = it.optLong("intervalMs", 0L);
            }
            long chatGap = 5 * 60 * 1000L;
            if (chatCount > 0 && chatPeriod > 0) {
                chatGap = Math.max(60 * 1000L, chatPeriod / chatCount);
            }

            int chatIdx = 0;
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.optJSONObject(i);
                if (it == null) continue;
                long at = it.optLong("atMs", 0L);
                boolean once = it.optBoolean("once", false);
                if (at <= now) {
                    if (once) {
                        // 一次性事件在关机 / Doze 期间错过了：6 小时内视为还该补弹，
                        // 超过 6 小时再作废，避免开机后突然刷一堆旧消息。
                        if (now - at > 6 * 60 * 60 * 1000L) continue;
                        // 先都排到 1 分钟后；armNext 每次只会挂最近的一条，
                        // 后续过期的会被自动推后 3 分钟，自然错开、不会一起响。
                        it.put("atMs", now + 60 * 1000L);
                    } else {
                        // 过期的聊天项按"一排格子的原节奏"重新铺开：
                        // 第一条 1 个间隔后，第二条 2 个间隔后……
                        it.put("atMs", now + chatGap * (chatIdx + 1));
                    }
                }
                if (!once) chatIdx++;
                keep.put(it);
            }
            prefs.edit().putString(KEY_ITEMS, keep.toString()).apply();
            armNext(context, keep);
            Log.i(TAG, "已按持久化排期重建 " + keep.length() + " 条，已预定最近一条");
        } catch (Exception e) {
            Log.e(TAG, "重建排期失败: " + e.getMessage());
        }
    }

    /** 取消全部排期（含持久化配置）。 */
    public static void cancelAll(Context context) {
        cancelArmed(context);
        try {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    .edit().remove(KEY_ITEMS).apply();
        } catch (Exception e) {
            Log.e(TAG, "清空排期失败: " + e.getMessage());
        }
    }

    /**
     * 记录/清除"当前正在通话的梦角"。
     * 页面开始/结束通话或闪退恢复时同步；原生侧据此在闹钟触发的一瞬间也不弹同一位的来电通知，
     * 并顺手清掉待投递队列里同一位的旧来电事件（避免回前台又补弹或记成未接）。
     */
    public static void setActiveCallCid(Context context, String cid) {
        try {
            String next = cid == null ? "" : cid;
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            if (next.isEmpty()) {
                prefs.edit().remove(KEY_ACTIVE_CALL).apply();
            } else {
                prefs.edit().putString(KEY_ACTIVE_CALL, next).apply();
                removePendingCallFor(context, next);
            }
        } catch (Exception e) {
            Log.w(TAG, "记录通话状态失败: " + e.getMessage());
        }
    }

    private static String getActiveCallCid(Context context) {
        try {
            return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    .getString(KEY_ACTIVE_CALL, "");
        } catch (Exception e) {
            return "";
        }
    }

    private static void removePendingCallFor(Context context, String cid) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_PENDING, "[]");
            JSONArray arr = new JSONArray(raw == null ? "[]" : raw);
            JSONArray keep = new JSONArray();
            boolean changed = false;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                if (cid.equals(o.optString("cid", "")) && "call".equals(o.optString("kind", ""))) {
                    changed = true;
                    continue;
                }
                keep.put(o);
            }
            if (changed) prefs.edit().putString(KEY_PENDING, keep.toString()).apply();
        } catch (Exception e) {
            Log.w(TAG, "清理待投递来电失败: " + e.getMessage());
        }
    }

    /** 只取消已预定的闹钟，保留持久化排期（重排前用）。 */
    private static void cancelArmed(Context context) {
        try {
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            String json = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    .getString(KEY_ITEMS, null);
            if (json == null) return;
            JSONArray items = new JSONArray(json);
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.optJSONObject(i);
                if (it == null) continue;
                try { am.cancel(pendingIntent(context, it, 0)); }
                catch (Exception ignored) {}
            }
        } catch (Exception e) {
            Log.e(TAG, "取消闹钟失败: " + e.getMessage());
        }
    }

    /** 从持久化排期里挑出最近的一条预定。幂等：重复调用只是重设同一个 PendingIntent。 */
    public static void armNext(Context context) {
        try {
            String json = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    .getString(KEY_ITEMS, "[]");
            armNext(context, new JSONArray(json == null ? "[]" : json));
        } catch (Exception e) {
            Log.w(TAG, "续排闹钟失败: " + e.getMessage());
        }
    }

    private static void armNext(Context context, JSONArray items) {
        JSONObject best = null;
        long bestAt = Long.MAX_VALUE;
        for (int i = 0; i < items.length(); i++) {
            JSONObject it = items.optJSONObject(i);
            if (it == null) continue;
            long at = it.optLong("atMs", 0L);
            if (at <= 0) continue;
            if (at < bestAt) {
                bestAt = at;
                best = it;
            }
        }
        if (best == null) return;
        // 系统刚从 Doze / 关机里醒来时，可能有好几条都已经过期。只把最近一条
        // 立刻挂上，剩下的推后 1 分钟再排——否则它们会趁同一分钟连续弹出。
        long now = System.currentTimeMillis();
        if (bestAt <= now) {
            // 一次性事件过期太久（>6 小时，通常是厂商清掉了闹钟）：直接作废，
            // 免得几天后突然弹出一条早已过时的邀约/提醒。
            if (best.optBoolean("once", false) && now - bestAt > 6 * 60 * 60 * 1000L) {
                String key = keyOf(best);
                JSONArray keep = new JSONArray();
                for (int i = 0; i < items.length(); i++) {
                    JSONObject it = items.optJSONObject(i);
                    if (it == null || key.equals(keyOf(it))) continue;
                    keep.put(it);
                }
                persistAll(context, keep);
                armNext(context, keep);
                return;
            }
            long defer = best.optBoolean("once", false)
                    ? 3 * 60 * 1000L
                    : Math.max(60 * 1000L, best.optLong("intervalMs", 5 * 60 * 1000L));
            try {
                best.put("atMs", now + defer);
            } catch (Exception e) {
                return;
            }
            persistAll(context, items);
            // 推后这一条后要重新挑最早的一条：可能还有比它更早、但尚未到点的
            // 其它事件（例如 5 分钟后的聊天），直接挂推后的这条会让那条被跳过。
            armNext(context, items);
            return;
        }
        arm(context, best, best.optInt("next", 0));
    }

    /** 把整份排期写回（仅在 armNext 调整了过期事件时用）。 */
    private static void persistAll(Context context, JSONArray items) {
        try {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    .edit().putString(KEY_ITEMS, items.toString()).apply();
        } catch (Exception e) {
            Log.w(TAG, "写回排期失败: " + e.getMessage());
        }
    }

    private static int requestCodeFor(String key) {
        int h = (key == null || key.isEmpty()) ? 1 : key.hashCode();
        return REQUEST_CODE_BASE + ((h & 0x7FFFFFFF) % 100000) * 8;
    }

    public static int notifIdFor(String cid) {
        int h = (cid == null || cid.isEmpty()) ? 1 : cid.hashCode();
        return NOTIF_ID_BASE + ((h & 0x7FFFFFFF) % 1000000);
    }

    private static String keyOf(JSONObject item) {
        String key = item.optString("key", "");
        if (key.isEmpty()) key = item.optString("cid", "");
        return key;
    }

    private static PendingIntent pendingIntent(Context context, JSONObject item, int index) {
        Intent intent = new Intent(context, MessageAlarmReceiver.class);
        intent.setAction(ACTION);
        intent.putExtra("item", item.toString());
        intent.putExtra("index", index);
        return PendingIntent.getBroadcast(
                context, requestCodeFor(keyOf(item)), intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static boolean arm(Context context, JSONObject item, int index) {
        try {
            long at = item.optLong("atMs", 0L);
            if (at <= 0) return false;
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return false;
            PendingIntent pi = pendingIntent(context, item, index);

            boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S
                    || am.canScheduleExactAlarms();
            if (canExact && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            } else {
                am.set(AlarmManager.RTC_WAKEUP, at, pi);
            }
            return true;
        } catch (SecurityException e) {
            Log.w(TAG, "精确闹钟受限，已跳过: " + e.getMessage());
            return false;
        } catch (Exception e) {
            Log.e(TAG, "预定失败: " + e.getMessage());
            return false;
        }
    }

    // ---------------- 触发 ----------------

    /** 本进程当前是否真的在前台/可见。前台服务常驻时也能区分（服务态是 125，不是 100）。 */
    private static boolean appInForeground() {
        try {
            ActivityManager.RunningAppProcessInfo info = new ActivityManager.RunningAppProcessInfo();
            ActivityManager.getMyMemoryState(info);
            int imp = info.importance;
            return imp == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
                    || imp == ActivityManager.RunningAppProcessInfo.IMPORTANCE_VISIBLE;
        } catch (Throwable t) {
            // 查询失败按后台处理：宁可多弹一条通知，也不要漏消息
            return false;
        }
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        // 闹钟回调通常只有几秒；先拿一小段 WakeLock，保证弹通知、写待投递、
        // 续下一格这些动作不会做到一半被 CPU 休眠打断。
        PowerManager.WakeLock wl = null;
        try {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "kismet::message_alarm");
                wl.acquire(30 * 1000L);
            }
        } catch (Exception e) {
            Log.w(TAG, "获取 WakeLock 失败(忽略): " + e.getMessage());
        }

        try {
            String raw = intent != null ? intent.getStringExtra("item") : null;
            int index = intent != null ? intent.getIntExtra("index", 0) : 0;
            if (raw == null) return;
            JSONObject item = new JSONObject(raw);

            String cid = item.optString("cid", "");
            String name = item.optString("name", "对方");
            String kind = item.optString("kind", "chat");
            JSONObject payload = item.optJSONObject("payload");
            JSONArray texts = item.optJSONArray("texts");
            String text = (texts != null && texts.length() > 0)
                    ? texts.optString(index % texts.length(), "")
                    : "";

            // 正在和这位梦角通话时，任何到点的来电闹钟（含同步前就挂上的旧闹钟）都直接作废：
            // 不弹系统通知、不记待投递，只按一次性事件正常推进，避免同一梦角重复来电。
            boolean suppressCall = false;
            if ("call".equals(kind)) {
                String activeCallCid = getActiveCallCid(context);
                if (!activeCallCid.isEmpty() && activeCallCid.equals(cid)) {
                    suppressCall = true;
                    Log.i(TAG, "正在与 " + name + " 通话，跳过重复来电事件");
                }
            }

            if (!text.isEmpty() && !suppressCall) {
                // App 正在前台时页面自己会实时投递消息，闹钟这里不再弹系统通知，
                // 避免重复通知；但事件状态仍必须记进待投递队列——页面 JS 可能刚好
                // 被暂停/冻结（例如用户关闭保活、锁屏、分屏失焦），只跳过通知不补状态
                // 会把这句消息或这次活动直接吞掉。JS 在前台时会在下一轮维护 tick 里
                // drain 补进聊天（同文本 2 分钟内去重，不会和页面自己发的重复）。
                if (appInForeground()) {
                    Log.i(TAG, "应用在前台，跳过系统通知，仅记录待投递: " + name);
                } else {
                    postNotification(context, cid, name, text, kind);
                }
                pushPending(context, cid, name, text, kind, payload);
            }

            // 一次性事件（来信 / 邀约 / 来电 / 红包 / 朋友圈 / 日程 / 经期提醒）弹过就结束
            if (item.optBoolean("once", false)) {
                removeItem(context, keyOf(item));
                // 续下一条最近的事件，而不是把剩下所有闹钟一次性都挂上去
                armNext(context);
                return;
            }

            // 自己往后顺延下一格：即使 App 再也不打开，下一条也会照常到点。
            // 文案按下标取模循环使用，所以不存在"话说完就停"。
            // 注意这里不再设 24 小时上限——用户可能几天不打开 App，
            // 保活的意义就是这段时间里聊天也继续到点弹。
            long at = item.optLong("atMs", 0L);
            long interval = item.optLong("intervalMs", 30 * 60 * 1000L);
            // 最少 1 分钟：用户可在设置里把主动发送间隔调到 1 分钟，
            // 以前硬性抬到 5 分钟会让后台实际节奏比设置慢 5 倍。
            if (interval < 60 * 1000L) interval = 60 * 1000L;
            int nextIndex = index + 1;
            long now = System.currentTimeMillis();
            // 以原定时刻为基准推进，保持设置好的长期节奏；若闹钟被 Doze 推迟、
            // 已经错过一个或多个周期，则直接对齐到未来的那一格，不补发、不挤压，
            // 也避免用 now + interval 导致每延迟一次就永久后移一段。
            long nextAt = at + interval;
            if (nextAt <= now) {
                long steps = (now - at) / interval + 1;
                nextAt = at + steps * interval;
            }

            item.put("atMs", nextAt);
            item.put("next", nextIndex);
            // 把新时刻写回持久化排期，再预定"当前最近的一条"（通常就是它自己，
            // 但如果中途有更早的邀约/提醒，会优先让那条先弹）。
            persistItem(context, item);
            armNext(context);
        } catch (Exception e) {
            Log.e(TAG, "处理闹钟失败: " + e.getMessage());
        } finally {
            if (wl != null && wl.isHeld()) {
                try { wl.release(); } catch (Exception e) {}
            }
            // 闹钟触发说明保活链可能已经被系统/厂商清掉：顺手把服务、保活闹钟和
            // 周期任务都续上，避免"弹过这一次之后又静默"。
            ensureKeepAlive(context);
        }
    }

    /** 闹钟触发后顺手续上保活链（服务 + 定时唤醒 + JobScheduler 周期任务）。 */
    private void ensureKeepAlive(Context context) {
        try { armNext(context); } catch (Exception e) {}
        // 用户主动关闭保活：只续消息闹钟，不再排保活唤醒/周期任务/拉起前台服务。
        if (ForegroundService.isUserStopped(context)) return;
        try { KeepAliveReceiver.scheduleNext(context); } catch (Exception e) {}
        try { KeepAliveJobService.schedule(context); } catch (Exception e) {}
        try {
            Intent svc = new Intent(context, ForegroundService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(svc);
            } else {
                context.startService(svc);
            }
        } catch (Exception e) {
            Log.w(TAG, "续前台服务受限(忽略): " + e.getMessage());
        }
    }

    private void persistItem(Context context, JSONObject item) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            JSONArray items = new JSONArray(prefs.getString(KEY_ITEMS, "[]"));
            String key = keyOf(item);
            for (int i = 0; i < items.length(); i++) {
                JSONObject o = items.optJSONObject(i);
                if (o != null && key.equals(keyOf(o))) {
                    items.put(i, item);
                    break;
                }
            }
            prefs.edit().putString(KEY_ITEMS, items.toString()).apply();
        } catch (Exception e) {
            Log.w(TAG, "写回排期失败: " + e.getMessage());
        }
    }

    private void removeItem(Context context, String key) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            JSONArray items = new JSONArray(prefs.getString(KEY_ITEMS, "[]"));
            JSONArray keep = new JSONArray();
            for (int i = 0; i < items.length(); i++) {
                JSONObject o = items.optJSONObject(i);
                if (o == null) continue;
                if (!key.equals(keyOf(o))) keep.put(o);
            }
            prefs.edit().putString(KEY_ITEMS, keep.toString()).apply();
        } catch (Exception e) {
            Log.w(TAG, "移除排期失败: " + e.getMessage());
        }
    }

    private void pushPending(Context context, String cid, String name, String text,
                             String kind, JSONObject payload) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(prefs.getString(KEY_PENDING, "[]"));
            long now = System.currentTimeMillis();
            // 同一条事件可能因为闹钟重排/服务重建被投递两次；一分钟内同人同文只记一次，
            // 避免回到前台补出两条一模一样的消息。
            for (int i = arr.length() - 1; i >= 0 && i >= arr.length() - 20; i--) {
                JSONObject old = arr.optJSONObject(i);
                if (old == null) continue;
                if (!old.optString("cid").equals(cid == null ? "" : cid)) continue;
                if (!old.optString("kind").equals(kind == null ? "" : kind)) continue;
                if (!old.optString("text").equals(text == null ? "" : text)) continue;
                if (Math.abs(old.optLong("ts", 0L) - now) < 60 * 1000L) return;
            }
            JSONObject o = new JSONObject();
            o.put("cid", cid);
            o.put("name", name);
            o.put("text", text);
            o.put("kind", kind == null || kind.isEmpty() ? "chat" : kind);
            if (payload != null) o.put("payload", payload);
            o.put("ts", now);
            arr.put(o);
            while (arr.length() > PENDING_MAX) arr.remove(0);
            prefs.edit().putString(KEY_PENDING, arr.toString()).apply();
        } catch (Exception e) {
            Log.w(TAG, "记录待投递失败: " + e.getMessage());
        }
    }

    /** 取出并清空"到点已弹过通知、但还没进聊天"的消息。 */
    public static String drainPending(Context context) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String json = prefs.getString(KEY_PENDING, "[]");
            prefs.edit().remove(KEY_PENDING).apply();
            return json == null ? "[]" : json;
        } catch (Exception e) {
            return "[]";
        }
    }

    // ---------------- 通知 ----------------

    private static int nextNotifId() {
        int n = sNotifSeq.incrementAndGet();
        if (n <= 0 || n >= NOTIF_ID_RANGE) {
            sNotifSeq.set(1);
            n = 1;
        }
        return NOTIF_ID_BASE + n;
    }

    private void postNotification(Context context, String cid, String name, String text, String kind) {
        String channelId = "partner-messages";
        NotificationPlugin.ensureChannel(context, channelId);

        final int notifId = nextNotifId();
        Intent appIntent = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        PendingIntent contentIntent = null;
        if (appIntent != null) {
            appIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            if (cid != null && !cid.isEmpty()) appIntent.putExtra(NotificationPlugin.EXTRA_CID, cid);
            if (kind != null && !kind.isEmpty()) appIntent.putExtra(NotificationPlugin.EXTRA_KIND, kind);
            contentIntent = PendingIntent.getActivity(
                    context, notifId, appIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        }

        String category = NotificationCompat.CATEGORY_MESSAGE;
        if ("call".equals(kind)) category = NotificationCompat.CATEGORY_CALL;
        else if ("reminder".equals(kind) || "schedule".equals(kind) || "period".equals(kind))
            category = NotificationCompat.CATEGORY_REMINDER;
        else if ("letter".equals(kind)) category = NotificationCompat.CATEGORY_EMAIL;
        else if (kind != null && kind.startsWith("moment")) category = NotificationCompat.CATEGORY_SOCIAL;
        else if ("invite".equals(kind)) category = NotificationCompat.CATEGORY_EVENT;

        String group = "kismet-" + ((cid == null || cid.isEmpty()) ? "app" : cid);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, channelId)
                .setSmallIcon(R.drawable.ic_stat_notification)
                .setContentTitle(name)
                .setContentText(text)
                .setSubText(name)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(category)
                .setAutoCancel(true)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setDefaults(NotificationCompat.DEFAULT_ALL)
                .setVibrate(new long[]{0, 300, 200, 300})
                .setGroup(group)
                .setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_ALL)
                .setWhen(System.currentTimeMillis())
                .setShowWhen(true)
                .setOnlyAlertOnce(false);
        if (contentIntent != null) builder.setContentIntent(contentIntent);
        // 来电：屏幕熄灭 / 锁屏时也尽量直接亮起（Android 14+ 若用户未授予
        // 全屏通知权限，系统会自动降级成高优先级横幅，不会崩溃）。
        if ("call".equals(kind) && contentIntent != null) {
            try { builder.setFullScreenIntent(contentIntent, true); } catch (Exception e) {}
        }

        // 大图标 = 该梦角头像（图库为空时前端会传空串，这里回退到 App 图标）
        Bitmap icon = null;
        try {
            String avatar = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    .getString(KEY_AVATAR_PREFIX + cid, null);
            if (avatar != null && !avatar.isEmpty()) {
                icon = NotificationPlugin.decodeAvatarData(avatar);
            }
        } catch (Exception e) {
            Log.w(TAG, "读取头像失败: " + e.getMessage());
        }
        if (icon != null) builder.setLargeIcon(icon);

        if (text.length() > 80) {
            builder.setStyle(new NotificationCompat.BigTextStyle().bigText(text).setBigContentTitle(name));
        }

        try {
            NotificationManagerCompat.from(context).notify(notifId, builder.build());
            // 与 NotificationPlugin.send 一致：记下每条通知的 id 供打开会话时清理，
            // 并维护同梦角分组汇总，避免同一梦角的后一条通知顶掉前一条。
            NotificationPlugin.rememberSentId(context, cid, notifId);
            NotificationPlugin.updateGroupSummary(context, group, name, icon, cid);
            Log.i(TAG, "到点通知: " + name + " / " + text);
        } catch (SecurityException e) {
            Log.w(TAG, "通知权限未授予: " + e.getMessage());
        } catch (Exception e) {
            Log.e(TAG, "弹通知失败: " + e.getMessage());
        }
    }
}
