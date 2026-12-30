package cn.tsuki.studyflow;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.webkit.*;
import android.view.View;
import android.widget.Toast;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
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
                    return new WebResourceResponse("text/html", "utf-8", getAssets().open("StudyFlow.html"));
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
        c.setRequestProperty("Authorization", auth);
        if (method.equals("PUT")) {
            c.setRequestProperty(tag.equals("*") ? "If-None-Match" : "If-Match", tag);
        }
        if (!method.equals("GET")) {
            c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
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

    public class Device {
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

        @JavascriptInterface public void printPage() {
            runOnUiThread(() -> {
                PrintManager pm = (PrintManager)getSystemService(PRINT_SERVICE);
                pm.print("StudyFlow", view.createPrintDocumentAdapter("StudyFlow"), new PrintAttributes.Builder().build());
            });
        }
    }
}
