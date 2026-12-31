package cn.tsuki.studyflow;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.Settings;
import android.webkit.*;
import android.view.View;
import android.widget.Toast;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

// 只加载随包安装的页面。系统文档选择器按用户选择授权，不申请全盘读写权限。
public class Main extends Activity {
    private static final String HOME = "https://appassets.androidplatform.net/StudyFlow.html";
    private static final int OPEN = 1;
    private static final int SAVE = 2;
    private WebView view;
    private ValueCallback<Uri[]> picker;
    private String export;
    private final AtomicBoolean updating = new AtomicBoolean(false);
    private static final long MAX_APK_BYTES = 100L * 1024L * 1024L;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        view = new WebView(this);
        setContentView(view);
        view.setOnApplyWindowInsetsListener((v, insets) -> {
            v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        view.addJavascriptInterface(new Device(), "StudyDevice");
        view.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
                if (!HOME.equals(request.getUrl().toString())) {
                    return new WebResourceResponse("text/plain", "utf-8", null);
                }
                try {
                    Map<String, String> headers = new HashMap<>();
                    headers.put("Cache-Control", "no-store");
                    return new WebResourceResponse("text/html", "utf-8", 200, "OK", headers, getAssets().open("StudyFlow.html"));
                } catch (IOException e) {
                    throw new IllegalStateException(e);
                }
            }
        });
        view.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                picker = cb;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*");
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                startActivityForResult(intent, OPEN);
                return true;
            }
        });
        view.loadUrl(HOME);
    }

    @Override protected void onResume() {
        super.onResume();
        if (view != null) view.evaluateJavascript(
            "window.dispatchEvent(new Event('studyflow:github-check'))", null);
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == OPEN) {
            if (result != RESULT_OK) {
                picker.onReceiveValue(null);
            } else if (data.getClipData() == null) {
                picker.onReceiveValue(new Uri[]{data.getData()});
            } else {
                Uri[] files = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < files.length; i++) {
                    files[i] = data.getClipData().getItemAt(i).getUri();
                }
                picker.onReceiveValue(files);
            }
            picker = null;
        }
        if (code == SAVE && result == RESULT_OK) {
            try (OutputStream out = getContentResolver().openOutputStream(data.getData(),"wt")) {
                out.write(export.getBytes(StandardCharsets.UTF_8));
                Toast.makeText(this, "已保存", Toast.LENGTH_SHORT).show();
            } catch (IOException e) {
                Toast.makeText(this, "导出失败，请重新选择保存位置", Toast.LENGTH_LONG).show();
            }
        }
        export = null;
    }

    @Override public void onBackPressed() {
        view.evaluateJavascript("window.studyBack && window.studyBack()", result -> {
            if (!"true".equals(result)) moveTaskToBack(true);
        });
    }

    // 与页面共用 HTTP 状态和条件写入语义。禁用重定向，避免把授权信息带到其他站点。
    private String send(String url, String method, String auth, String body, String tag) throws Exception {
        HttpsURLConnection c = (HttpsURLConnection)new URL(url).openConnection();
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(15000);
        c.setReadTimeout(90000);
        c.setRequestMethod(method);
        boolean oauth = url.equals("https://github.com/login/device/code")
            || url.equals("https://github.com/login/oauth/access_token");
        boolean githubApi = url.startsWith("https://api.github.com/");
        if (oauth || githubApi) {
            c.setRequestProperty("Accept", githubApi ? "application/vnd.github+json" : "application/json");
            c.setRequestProperty("User-Agent", "StudyFlow-Android");
        }
        if (!auth.isEmpty()) c.setRequestProperty("Authorization", auth);
        if (method.equals("PUT")) {
            c.setRequestProperty(tag.equals("*") ? "If-None-Match" : "If-Match", tag);
        }
        if (!method.equals("GET")) {
            c.setRequestProperty("Content-Type", oauth ? "application/x-www-form-urlencoded" : "application/json; charset=utf-8");
            c.setDoOutput(true);
            try (OutputStream out = c.getOutputStream()) {
                out.write(body.getBytes(StandardCharsets.UTF_8));
            }
        }
        int status = c.getResponseCode();
        StringBuilder text = new StringBuilder();
        if (status >= 200 && status < 300) {
            try (Reader in = new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8)) {
                char[] buf = new char[8192];
                int n;
                while ((n = in.read(buf)) != -1) {
                    text.append(buf, 0, n);
                }
            }
        }
        String response = new JSONObject().put("status",status).put("text",text.toString())
            .put("tag",c.getHeaderField("ETag")).toString();
        c.disconnect();
        return response;
    }

    private void emitUpdate(String phase, long received, long total, String message) {
        try {
            String json = new JSONObject()
                .put("phase", phase)
                .put("received", received)
                .put("total", total)
                .put("message", message == null ? "" : message)
                .toString();
            String script = "window.studyUpdateProgress && window.studyUpdateProgress(" + json + ")";
            runOnUiThread(() -> view.evaluateJavascript(script, null));
        } catch (Exception ignored) {
        }
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(Character.forDigit((b >>> 4) & 0xF, 16));
            sb.append(Character.forDigit(b & 0xF, 16));
        }
        return sb.toString();
    }

    private HttpsURLConnection openHttpsFollow(String startUrl, String accept) throws IOException {
        String current = startUrl;
        for (int hop = 0; hop < 6; hop++) {
            URL parsed = new URL(current);
            if (!"https".equalsIgnoreCase(parsed.getProtocol()) || parsed.getUserInfo() != null) {
                throw new IOException("只允许使用无凭据的 HTTPS 下载地址");
            }
            HttpsURLConnection c = (HttpsURLConnection) parsed.openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(60000);
            c.setRequestProperty("User-Agent", "StudyFlow-Android");
            if (accept != null) c.setRequestProperty("Accept", accept);
            int code = c.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String loc = c.getHeaderField("Location");
                c.disconnect();
                if (loc == null || loc.isEmpty()) throw new IOException("重定向缺少目标地址");
                current = new URL(parsed, loc).toString();
                continue;
            }
            if (code < 200 || code >= 300) {
                c.disconnect();
                throw new IOException("下载失败，状态码 " + code);
            }
            return c;
        }
        throw new IOException("重定向次数过多");
    }

    private String fetchExpectedHash(String url) throws Exception {
        HttpsURLConnection c = openHttpsFollow(url, "text/plain");
        try (Reader in = new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8)) {
            char[] buf = new char[256];
            int n = in.read(buf);
            if (n <= 0) return "";
            String token = new String(buf, 0, n).trim().split("\\s+")[0].toLowerCase(Locale.ROOT);
            return token.matches("[0-9a-f]{64}") ? token : "";
        } finally {
            c.disconnect();
        }
    }

    private Set<String> signerDigests(PackageInfo info) throws Exception {
        Signature[] sigs = Build.VERSION.SDK_INT >= 28
            ? (info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners())
            : info.signatures;
        if (sigs == null || sigs.length == 0) {
            throw new SecurityException("无法读取安装包签名");
        }
        Set<String> set = new HashSet<>();
        for (Signature s : sigs) {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            set.add(toHex(md.digest(s.toByteArray())));
        }
        return set;
    }

    private long versionCodeOf(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
    }

    private void verifyApk(File apk) throws Exception {
        PackageManager pm = getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28
            ? PackageManager.GET_SIGNING_CERTIFICATES
            : PackageManager.GET_SIGNATURES;
        PackageInfo current = pm.getPackageInfo(getPackageName(), flags);
        PackageInfo archive = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
        if (archive == null) {
            throw new SecurityException("安装包损坏，无法解析");
        }
        if (!getPackageName().equals(archive.packageName)) {
            throw new SecurityException("包名不匹配，已拒绝安装");
        }
        if (versionCodeOf(archive) <= versionCodeOf(current)) {
            throw new SecurityException("安装包版本不高于当前版本");
        }
        if (!signerDigests(current).equals(signerDigests(archive))) {
            throw new SecurityException("安装包签名不一致，已拒绝安装");
        }
    }

    private void launchInstaller() {
        runOnUiThread(() -> {
            if (!getPackageManager().canRequestPackageInstalls()) {
                emitUpdate("permission", 0, 0, "请先允许 StudyFlow「安装未知应用」，返回后再点「安装更新」。");
                try {
                    Intent perm = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()));
                    startActivity(perm);
                } catch (Exception e) {
                    Toast.makeText(this, "请在系统设置中允许 StudyFlow 安装未知应用", Toast.LENGTH_LONG).show();
                }
                return;
            }
            try {
                Intent install = new Intent(Intent.ACTION_VIEW);
                install.setDataAndType(UpdateProvider.APK_URI, "application/vnd.android.package-archive");
                install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(install);
                emitUpdate("ready", 0, 0, "已打开系统安装器，请在弹窗中确认升级。");
            } catch (Exception e) {
                emitUpdate("error", 0, 0, "无法打开系统安装器：" + e.getMessage());
            }
        });
    }

    public class Device {
        // 用系统邮件应用展示草稿，由用户检查并发送。
        @JavascriptInterface public void compose(String subject, String body) {
            runOnUiThread(() -> {
                Uri mail = Uri.parse("mailto:guo.bin.ee@outlook.com?subject=" + Uri.encode(subject)
                    + "&body=" + Uri.encode(body));
                Intent intent = new Intent(Intent.ACTION_SENDTO, mail);
                intent.putExtra(Intent.EXTRA_SUBJECT, subject);
                intent.putExtra(Intent.EXTRA_TEXT, body);
                try {
                    startActivity(intent);
                } catch (android.content.ActivityNotFoundException e) {
                    Toast.makeText(Main.this, "请安装邮件应用，或手动发送至页面上的邮箱", Toast.LENGTH_LONG).show();
                }
            });
        }

        @JavascriptInterface public void github() {
            openUrl("https://github.com/login/device");
        }

        @JavascriptInterface public void openUrl(String url) {
            runOnUiThread(() -> {
                try {
                    Uri uri = Uri.parse(url);
                    if (!"https".equalsIgnoreCase(uri.getScheme())) return;
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception e) {
                    Toast.makeText(Main.this, "无法打开外部链接", Toast.LENGTH_LONG).show();
                }
            });
        }

        @JavascriptInterface public String appVersion() {
            try {
                PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
                return new JSONObject()
                    .put("versionName", info.versionName == null ? "" : info.versionName)
                    .put("versionCode", versionCodeOf(info))
                    .toString();
            } catch (Exception e) {
                return "{}";
            }
        }

        @JavascriptInterface public void downloadUpdate(String url, String expectedSha256, String sha256Url) {
            if (!updating.compareAndSet(false, true)) return;
            new Thread(() -> {
                File dir = new File(getCacheDir(), "updates");
                File part = new File(dir, "StudyFlow.apk.part");
                File target = UpdateProvider.updateFile(Main.this);
                try {
                    if (!dir.exists() && !dir.mkdirs()) {
                        throw new IOException("无法创建缓存目录");
                    }
                    String expected = expectedSha256 == null ? "" : expectedSha256.trim().toLowerCase(Locale.ROOT);
                    if (expected.isEmpty() && sha256Url != null && !sha256Url.isEmpty()) {
                        emitUpdate("checking", 0, 0, "正在获取校验信息…");
                        expected = fetchExpectedHash(sha256Url);
                    }
                    if (!expected.isEmpty() && !expected.matches("[0-9a-f]{64}")) {
                        throw new SecurityException("校验值格式无效");
                    }
                    emitUpdate("downloading", 0, 0, "正在连接下载服务器…");
                    HttpsURLConnection c = openHttpsFollow(url, "application/octet-stream");
                    long total = c.getContentLengthLong();
                    if (total > MAX_APK_BYTES) {
                        c.disconnect();
                        throw new IOException("安装包体积超出限制");
                    }
                    MessageDigest md = MessageDigest.getInstance("SHA-256");
                    long received = 0;
                    long lastEmit = 0;
                    try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(part)) {
                        byte[] buf = new byte[16384];
                        int n;
                        while ((n = in.read(buf)) != -1) {
                            received += n;
                            if (received > MAX_APK_BYTES) {
                                throw new IOException("安装包体积超出限制");
                            }
                            md.update(buf, 0, n);
                            out.write(buf, 0, n);
                            long now = System.currentTimeMillis();
                            if (now - lastEmit >= 120 || (total > 0 && received == total)) {
                                lastEmit = now;
                                emitUpdate("downloading", received, total, "正在下载安装包…");
                            }
                        }
                    } finally {
                        c.disconnect();
                    }
                    emitUpdate("verifying", received, total, "正在校验安装包与签名…");
                    String actual = toHex(md.digest());
                    if (!expected.isEmpty() && !expected.equals(actual)) {
                        throw new SecurityException("安装包 SHA-256 校验失败，已删除文件");
                    }
                    verifyApk(part);
                    if (target.exists() && !target.delete()) {
                        throw new IOException("无法替换旧的缓存安装包");
                    }
                    if (!part.renameTo(target)) {
                        throw new IOException("保存更新包失败");
                    }
                    launchInstaller();
                } catch (Exception e) {
                    if (part.exists()) part.delete();
                    emitUpdate("error", 0, 0, e.getMessage() == null ? "更新失败，请稍后重试。" : e.getMessage());
                } finally {
                    updating.set(false);
                }
            }).start();
        }

        @JavascriptInterface public void installCachedUpdate() {
            File target = UpdateProvider.updateFile(Main.this);
            if (!target.isFile()) {
                emitUpdate("error", 0, 0, "未找到已下载的安装包，请重新下载。");
                return;
            }
            try {
                verifyApk(target);
                launchInstaller();
            } catch (Exception e) {
                target.delete();
                emitUpdate("error", 0, 0, e.getMessage() == null ? "安装包校验失败，请重新下载。" : e.getMessage());
            }
        }

        @JavascriptInterface public void request(int id, String url, String method, String auth, String body, String tag) {
            new Thread(() -> {
                String result;
                try {
                    result = send(url, method, auth, body, tag);
                } catch (Exception e) {
                    result = "{\"status\":0}";
                }
                String script = "window.studyReply(" + id + "," + result + ")";
                runOnUiThread(() -> view.evaluateJavascript(script, null));
            }).start();
        }

        @JavascriptInterface public void save(String name, String json) {
            export = json;
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/json");
            intent.putExtra(Intent.EXTRA_TITLE, name);
            runOnUiThread(() -> startActivityForResult(intent, SAVE));
        }

        @JavascriptInterface public void immersive(boolean on) {
            int flags = View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION;
            runOnUiThread(() -> view.setSystemUiVisibility(on ? flags : View.SYSTEM_UI_FLAG_VISIBLE));
        }

        @JavascriptInterface public void orientation(int mode) {
            int target = mode == 1
                ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                : mode == 2
                    ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
                    : ActivityInfo.SCREEN_ORIENTATION_FULL_USER;
            runOnUiThread(() -> setRequestedOrientation(target));
        }

        @JavascriptInterface public void printPage() {
            runOnUiThread(() -> {
                PrintManager pm = (PrintManager)getSystemService(PRINT_SERVICE);
                pm.print("StudyFlow", view.createPrintDocumentAdapter("StudyFlow"), new PrintAttributes.Builder().build());
            });
        }
    }
}
