package com.zikachuanxun.app;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.util.Log;

/**
 * 周期性保活兜底（JobScheduler）。
 *
 * 为什么还要它：KeepAliveReceiver 依赖 AlarmManager，部分厂商在「清理后台 /
 * 深度省电 / 重启后」会把闹钟整批清掉；此时前台服务可能还活着，但没人再续闹钟，
 * 保活链就断了。JobScheduler 的 persisted 周期任务由系统托管，App 升级 / 重启后
 * 会自动恢复，是独立于 AlarmManager 的第二条自愈路径。
 *
 * 任务本身只做三件事：拉起前台服务、续 5 分钟唤醒闹钟、按持久化排期重建消息通知。
 */
public class KeepAliveJobService extends JobService {
    private static final String TAG = "KeepAliveJobService";
    private static final int JOB_ID = 7321;
    private static final long PERIOD_MS = 15 * 60 * 1000L;

    /** 注册/刷新周期任务。重复调用是安全的，同一个 JOB_ID 会覆盖旧任务。 */
    public static void schedule(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP) return;
        // 用户主动关闭保活后不允许任何路径重新注册周期任务。
        if (ForegroundService.isUserStopped(context)) return;
        try {
            JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (scheduler == null) return;
            JobInfo job = new JobInfo.Builder(
                    JOB_ID, new ComponentName(context, KeepAliveJobService.class))
                    .setPeriodic(PERIOD_MS)
                    .setPersisted(true)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_NONE)
                    .build();
            scheduler.schedule(job);
        } catch (Exception e) {
            Log.w(TAG, "注册周期保活任务失败: " + e.getMessage());
        }
    }

    /** 用户主动关闭保活时，连同周期任务一起取消。 */
    public static void cancel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP) return;
        try {
            JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (scheduler != null) scheduler.cancel(JOB_ID);
        } catch (Exception e) {
            Log.w(TAG, "取消周期保活任务失败: " + e.getMessage());
        }
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        Log.i(TAG, "周期保活任务触发");
        if (ForegroundService.isUserStopped(this)) {
            Log.i(TAG, "保活已被用户关闭，取消周期任务");
            cancel(this);
            jobFinished(params, false);
            return false;
        }
        try {
            KeepAliveReceiver.scheduleNext(this);
        } catch (Exception e) {
            Log.w(TAG, "续定时唤醒失败: " + e.getMessage());
        }
        // 消息排期只在服务冷启动（ForegroundService.onCreate）和开机/升级时重建，
        // 这里不重复 rearm：周期任务若恰好和某条闹钟同时触发，重建可能把刚弹出的
        // 一次性事件又排一遍，造成重复通知。只把"最近一条"重新挂回 AlarmManager
        // （幂等，不改变时刻），防止厂商清理闹钟后整条链断掉。
        try { MessageAlarmReceiver.armNext(this); } catch (Exception e) {}
        if (!ForegroundService.isUserStopped(this)) {
            try {
                Intent svc = new Intent(this, ForegroundService.class);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    startForegroundService(svc);
                } else {
                    startService(svc);
                }
            } catch (Exception e) {
                Log.w(TAG, "拉起前台服务受限(忽略): " + e.getMessage());
            }
        }
        jobFinished(params, false);
        return false;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        // 被系统中断时要求重新排期，避免周期任务在一次失败后彻底消失。
        return true;
    }
}
