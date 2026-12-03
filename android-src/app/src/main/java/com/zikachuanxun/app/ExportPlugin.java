package com.zikachuanxun.app;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/**
 * 导出插件：把备份文件直接保存到手机「下载」目录，保存后文件管理器立即可见。
 *
 * WebView 里 <a download href="blob:..."> 并不会真的下载，点完只是静默丢弃，
 * 界面还提示"已导出"，文件管理器里却什么都没有。这里改用系统媒体库落盘：
 *
 * - Android 10+（API 29+）：使用 MediaStore.Downloads 写入「Download/Kismet」，无需任何权限
 * - Android 9-（API ≤28）：先申请 WRITE_EXTERNAL_STORAGE，再写入公共下载目录「Download/Kismet」
 *
 * 内存安全说明：备份可能很大，一次性把整个 Blob 转 base64 再整写会在低内存机型上 OOM。
 * 因此提供 openSave / writeChunk / finishSave / abortSave 四步分块流式写入：
 * 前端切块上传，Native 端边收边写，峰值内存 ≈ 一块大小。saveBase64 保留作兼容回退。
 */
@CapacitorPlugin(
    name = "ExportPlugin",
    permissions = {
        @Permission(alias = "storage", strings = {Manifest.permission.WRITE_EXTERNAL_STORAGE})
    }
)
public class ExportPlugin extends Plugin {

    private static final String TAG = "ExportPlugin";
    private static final String FOLDER = "Kismet";

    // 分块流式保存：token -> 已打开的 OutputStream / Uri
    private static final Map<String, OutputStream> openStreams = new HashMap<>();
    private static final Map<String, Uri> openUris = new HashMap<>();
    // 自动备份：token -> 应用私有目录里的临时文件 / 最终文件（abort 时删除半成品）
    private static final Map<String, File> openFiles = new HashMap<>();
    private static final Map<String, File> openTargets = new HashMap<>();

    /** 兼容旧用法（一次性整写）。仍保留 catch(Throwable) 防止 OOM 闪退。 */
    @PluginMethod
    public void saveBase64(PluginCall call) {
        String data = call.getString("data");
        String fileName = call.getString("fileName", "kismet-backup.json");
        String mimeType = call.getString("mimeType", "application/octet-stream");

        if (data == null || data.isEmpty()) {
            call.reject("data is required");
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            saveViaMediaStore(data, fileName, mimeType, call);
        } else {
            // Android 9- 需要 WRITE_EXTERNAL_STORAGE 运行时权限
            if (getContext().checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)
                    == PackageManager.PERMISSION_GRANTED) {
                saveToLegacyDownload(data, fileName, mimeType, call);
            } else {
                requestPermissionForAlias("storage", call, "storagePermissionCallback");
            }
        }
    }

    // ==== 分块流式保存 ====

    /** 打开一个新输出目标，返回 token。 */
    @PluginMethod
    public void openSave(PluginCall call) {
        final String fileName = call.getString("fileName", "kismet-backup.json");
        final String mimeType = call.getString("mimeType", "application/octet-stream");
        new Thread(() -> {
            try {
                OutputStream os;
                Uri uri = null;
                ContentResolver resolver = getContext().getContentResolver();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    // 先删除同名文件，实现"覆盖导出"，避免重复文件堆积
                    deleteExisting(resolver, fileName);
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
                    values.put(MediaStore.MediaColumns.RELATIVE_PATH,
                            Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER);
                    uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) throw new Exception("MediaStore insert returned null");
                    os = resolver.openOutputStream(uri);
                } else {
                    // Android 9- 需要写权限；未授权则直接失败，前端会回退到 saveBase64（带授权流程）
                    if (getContext().checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)
                            != PackageManager.PERMISSION_GRANTED) {
                        throw new Exception("WRITE_EXTERNAL_STORAGE not granted");
                    }
                    File downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                    File dir = new File(downloads, FOLDER);
                    if (!dir.exists() && !dir.mkdirs()) {
                        throw new Exception("Failed to create directory: " + dir.getAbsolutePath());
                    }
                    os = new FileOutputStream(new File(dir, fileName));
                }
                if (os == null) throw new Exception("Failed to open output stream");

                String token = UUID.randomUUID().toString();
                synchronized (openStreams) {
                    openStreams.put(token, os);
                    if (uri != null) openUris.put(token, uri);
                }
                JSObject result = new JSObject();
                result.put("token", token);
                result.put("success", true);
                getBridge().executeOnMainThread(() -> call.resolve(result));
            } catch (Throwable t) {
                Log.e(TAG, "openSave failed: " + t.getMessage(), t);
                final String msg = "Open failed: " + t.getMessage();
                getBridge().executeOnMainThread(() -> call.reject(msg));
            }
        }).start();
    }

    /** 写一小块 base64 数据到已打开的流。 */
    @PluginMethod
    public void writeChunk(PluginCall call) {
        final String token = call.getString("token");
        final String data = call.getString("data");
        new Thread(() -> {
            OutputStream os;
            synchronized (openStreams) { os = token == null ? null : openStreams.get(token); }
            if (os == null) {
                getBridge().executeOnMainThread(() -> call.reject("no open stream for token"));
                return;
            }
            try {
                byte[] bytes = Base64.decode(data, Base64.DEFAULT);
                os.write(bytes);
                JSObject r = new JSObject();
                r.put("ok", true);
                getBridge().executeOnMainThread(() -> call.resolve(r));
            } catch (Throwable t) {
                Log.e(TAG, "writeChunk failed: " + t.getMessage(), t);
                final String msg = "Write failed: " + t.getMessage();
                getBridge().executeOnMainThread(() -> call.reject(msg));
            }
        }).start();
    }

    /** 完成写入：flush + close + 释放 token。 */
    @PluginMethod
    public void finishSave(PluginCall call) {
        final String token = call.getString("token");
        new Thread(() -> {
            try {
                OutputStream os;
                File privateFile = null;
                File targetFile = null;
                synchronized (openStreams) {
                    os = token == null ? null : openStreams.remove(token);
                    if (token != null) {
                        openUris.remove(token);
                        privateFile = openFiles.remove(token);
                        targetFile = openTargets.remove(token);
                    }
                }
                if (os != null) { os.flush(); os.close(); }
                String resolvedPath = null;
                if (privateFile != null && targetFile != null) {
                    // 先写 .part，完成后再改名，进程中途被杀不会留下半个 .json 备份
                    try { if (targetFile.exists()) targetFile.delete(); } catch (Throwable ignored) {}
                    if (!privateFile.renameTo(targetFile)) {
                        throw new Exception("rename failed: " + privateFile.getAbsolutePath());
                    }
                    resolvedPath = targetFile.getAbsolutePath();
                }
                final String privatePath = resolvedPath;
                JSObject r = new JSObject();
                r.put("success", true);
                r.put("folder", privatePath != null ? "app-files/backups" : ("Download/" + FOLDER));
                if (privatePath != null) r.put("path", privatePath);
                getBridge().executeOnMainThread(() -> call.resolve(r));
            } catch (Throwable t) {
                Log.e(TAG, "finishSave failed: " + t.getMessage(), t);
                final String msg = "Finish failed: " + t.getMessage();
                getBridge().executeOnMainThread(() -> call.reject(msg));
            }
        }).start();
    }

    /** 出错时中止：关闭流并删除已写入的半成品。 */
    @PluginMethod
    public void abortSave(PluginCall call) {
        final String token = call.getString("token");
        new Thread(() -> {
            try {
                OutputStream os;
                Uri uri = null;
                File privateFile = null;
                synchronized (openStreams) {
                    os = token == null ? null : openStreams.remove(token);
                    if (token != null) {
                        uri = openUris.remove(token);
                        privateFile = openFiles.remove(token);
                        openTargets.remove(token);
                    }
                }
                if (os != null) {
                    try { os.close(); } catch (Throwable ignored) {}
                }
                if (uri != null) {
                    try { getContext().getContentResolver().delete(uri, null, null); } catch (Throwable ignored) {}
                }
                if (privateFile != null && privateFile.exists()) {
                    try { privateFile.delete(); } catch (Throwable ignored) {}
                }
                JSObject r = new JSObject();
                r.put("ok", true);
                getBridge().executeOnMainThread(() -> call.resolve(r));
            } catch (Throwable t) {
                getBridge().executeOnMainThread(() -> call.reject("Abort failed"));
            }
        }).start();
    }

    // ==== 应用私有目录：自动备份 ====
    // 备份写在 getExternalFilesDir()/backups 下：
    // - 不需要任何存储权限，不会弹授权框；
    // - 升级 App 不会清掉，清除 WebView 数据也不会影响；
    // - 卸载 App 时系统会一起删除（这是应用私有目录的预期行为）。

    private File privateRoot() {
        File base = getContext().getExternalFilesDir(null);
        return base != null ? base : getContext().getFilesDir();
    }

    private File privateDir(String folder) throws Exception {
        String name = new File(folder == null || folder.isEmpty() ? "backups" : folder).getName();
        File dir = new File(privateRoot(), name);
        if (!dir.exists() && !dir.mkdirs()) {
            throw new Exception("Failed to create directory: " + dir.getAbsolutePath());
        }
        return dir;
    }

    private boolean isInsidePrivateRoot(File file) {
        try {
            String base = privateRoot().getCanonicalPath();
            String path = file.getCanonicalPath();
            return path.equals(base) || path.startsWith(base + File.separator);
        } catch (Throwable t) {
            return false;
        }
    }

    /** 打开应用私有目录里的文件，配合 writeChunk / finishSave / abortSave 使用。 */
    @PluginMethod
    public void openPrivateSave(PluginCall call) {
        final String fileName = call.getString("fileName", "kismet-auto-backup.json");
        final String folder = call.getString("folder", "backups");
        new Thread(() -> {
            try {
                File dir = privateDir(folder);
                File outFile = new File(dir, new File(fileName).getName());
                File partFile = new File(dir, outFile.getName() + ".part");
                OutputStream os = new FileOutputStream(partFile);
                String token = UUID.randomUUID().toString();
                synchronized (openStreams) {
                    openStreams.put(token, os);
                    openFiles.put(token, partFile);
                    openTargets.put(token, outFile);
                }
                JSObject result = new JSObject();
                result.put("token", token);
                result.put("success", true);
                result.put("path", outFile.getAbsolutePath());
                getBridge().executeOnMainThread(() -> call.resolve(result));
            } catch (Throwable t) {
                Log.e(TAG, "openPrivateSave failed: " + t.getMessage(), t);
                final String msg = "Open failed: " + t.getMessage();
                getBridge().executeOnMainThread(() -> call.reject(msg));
            }
        }).start();
    }

    /** 列出应用私有目录里的备份，按修改时间倒序。 */
    @PluginMethod
    public void listPrivateFiles(PluginCall call) {
        final String folder = call.getString("folder", "backups");
        new Thread(() -> {
            try {
                File dir = privateDir(folder);
                File[] files = dir.listFiles();
                if (files == null) files = new File[0];
                Arrays.sort(files, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
                JSArray arr = new JSArray();
                for (File f : files) {
                    if (!f.isFile()) continue;
                    JSObject o = new JSObject();
                    o.put("name", f.getName());
                    o.put("path", f.getAbsolutePath());
                    o.put("size", f.length());
                    o.put("mtime", f.lastModified());
                    arr.put(o);
                }
                JSObject result = new JSObject();
                result.put("files", arr);
                getBridge().executeOnMainThread(() -> call.resolve(result));
            } catch (Throwable t) {
                Log.e(TAG, "listPrivateFiles failed: " + t.getMessage(), t);
                final String msg = "List failed: " + t.getMessage();
                getBridge().executeOnMainThread(() -> call.reject(msg));
            }
        }).start();
    }

    /** 分块读取应用私有目录里的文件（恢复自动备份用，避免一次性把大文件读进内存）。 */
    @PluginMethod
    public void readPrivateChunk(PluginCall call) {
        final String path = call.getString("path");
        final int offset = call.getInt("offset", 0);
        final int length = call.getInt("length", 262144);
        new Thread(() -> {
            try {
                if (path == null) throw new Exception("path is required");
                File file = new File(path);
                if (!isInsidePrivateRoot(file)) throw new Exception("path outside app storage");
                if (!file.exists()) throw new Exception("file not found");
                long size = file.length();
                if (offset >= size) {
                    JSObject r = new JSObject();
                    r.put("data", "");
                    r.put("size", size);
                    r.put("eof", true);
                    getBridge().executeOnMainThread(() -> call.resolve(r));
                    return;
                }
                int n = (int) Math.min(Math.max(length, 1), size - offset);
                byte[] buf = new byte[n];
                try (RandomAccessFile raf = new RandomAccessFile(file, "r")) {
                    raf.seek(offset);
                    raf.readFully(buf);
                }
                JSObject r = new JSObject();
                r.put("data", Base64.encodeToString(buf, Base64.NO_WRAP));
                r.put("size", size);
                r.put("eof", offset + n >= size);
                getBridge().executeOnMainThread(() -> call.resolve(r));
            } catch (Throwable t) {
                Log.e(TAG, "readPrivateChunk failed: " + t.getMessage(), t);
                final String msg = "Read failed: " + t.getMessage();
                getBridge().executeOnMainThread(() -> call.reject(msg));
            }
        }).start();
    }

    /** 删除应用私有目录里的文件（只允许操作 App 私有目录）。 */
    @PluginMethod
    public void deletePrivateFile(PluginCall call) {
        final String path = call.getString("path");
        new Thread(() -> {
            try {
                if (path == null) throw new Exception("path is required");
                File file = new File(path);
                if (!isInsidePrivateRoot(file)) throw new Exception("path outside app storage");
                boolean deleted = !file.exists() || file.delete();
                JSObject r = new JSObject();
                r.put("deleted", deleted);
                getBridge().executeOnMainThread(() -> call.resolve(r));
            } catch (Throwable t) {
                Log.e(TAG, "deletePrivateFile failed: " + t.getMessage(), t);
                final String msg = "Delete failed: " + t.getMessage();
                getBridge().executeOnMainThread(() -> call.reject(msg));
            }
        }).start();
    }

    @PermissionCallback
    private void storagePermissionCallback(PluginCall call) {
        if (getContext().checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)
                == PackageManager.PERMISSION_GRANTED) {
            String data = call.getString("data");
            String fileName = call.getString("fileName", "kismet-backup.json");
            String mimeType = call.getString("mimeType", "application/octet-stream");
            saveToLegacyDownload(data, fileName, mimeType, call);
        } else {
            call.reject("WRITE_EXTERNAL_STORAGE permission denied");
        }
    }

    private void saveViaMediaStore(String data, String fileName, String mimeType, PluginCall call) {
        new Thread(() -> {
            try {
                byte[] bytes = Base64.decode(data, Base64.DEFAULT);
                ContentResolver resolver = getContext().getContentResolver();
                deleteExisting(resolver, fileName);
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
                values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
                values.put(MediaStore.MediaColumns.RELATIVE_PATH,
                        Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER);
                Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) {
                    throw new Exception("MediaStore insert returned null");
                }
                try (OutputStream os = resolver.openOutputStream(uri)) {
                    os.write(bytes);
                    os.flush();
                }
                JSObject result = new JSObject();
                result.put("success", true);
                result.put("uri", uri.toString());
                result.put("fileName", fileName);
                result.put("folder", "Download/" + FOLDER);
                getBridge().executeOnMainThread(() -> call.resolve(result));
            } catch (Throwable t) {
                Log.e(TAG, "MediaStore save failed: " + t.getMessage(), t);
                getBridge().executeOnMainThread(() -> call.reject("Save failed: " + t.getMessage()));
            }
        }).start();
    }

    private void deleteExisting(ContentResolver resolver, String fileName) {
        try {
            resolver.delete(
                MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                MediaStore.MediaColumns.DISPLAY_NAME + "=?",
                new String[]{fileName}
            );
        } catch (Exception ignored) {
            // 删除失败不阻塞导出
        }
    }

    private void saveToLegacyDownload(String data, String fileName, String mimeType, PluginCall call) {
        new Thread(() -> {
            try {
                byte[] bytes = Base64.decode(data, Base64.DEFAULT);
                File downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                File dir = new File(downloads, FOLDER);
                if (!dir.exists() && !dir.mkdirs()) {
                    throw new Exception("Failed to create directory: " + dir.getAbsolutePath());
                }
                File outFile = new File(dir, fileName);
                if (outFile.exists() && !outFile.delete()) {
                    // 无法删除旧文件时直接覆盖写入
                }
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                    fos.flush();
                }
                JSObject result = new JSObject();
                result.put("success", true);
                result.put("path", outFile.getAbsolutePath());
                result.put("fileName", fileName);
                result.put("folder", "Download/" + FOLDER);
                getBridge().executeOnMainThread(() -> call.resolve(result));
            } catch (Throwable t) {
                Log.e(TAG, "Legacy download save failed: " + t.getMessage(), t);
                getBridge().executeOnMainThread(() -> call.reject("Save failed: " + t.getMessage()));
            }
        }).start();
    }
}
