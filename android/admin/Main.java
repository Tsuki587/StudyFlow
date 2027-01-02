package cn.tsuki.studyflow.admin;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.webkit.*;
import android.widget.Toast;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Collections;

public class Main extends Activity {
    private static final String HOME = "https://appassets.androidplatform.net/admin.html";
    private static final int SAVE = 1;
    private WebView web;
    private byte[] pending;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        setContentView(web);
        web.setOnApplyWindowInsetsListener((v, insets) -> {
            v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        web.addJavascriptInterface(new Export(), "StudyAdmin");
        // 管理操作使用页面的原生 confirm，GitHub 授权交给系统浏览器。
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                if ("https://github.com/login/device".equals(req.getUrl().toString())) {
                    startActivity(new Intent(Intent.ACTION_VIEW, req.getUrl()));
                }
                return !HOME.equals(req.getUrl().toString());
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                // 只在随包签名的本地页面提供导出接口。HTTPS 请求沿用后台的 CORS 和鉴权。
                if (!HOME.equals(req.getUrl().toString())) return null;
                try {
                    return new WebResourceResponse("text/html", "utf-8", 200, "OK",
                        Collections.singletonMap("Content-Security-Policy",
                            "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src https:; form-action 'none'"),
                        getAssets().open("StudyFlow-Admin.html"));
                } catch (IOException error) {
                    throw new IllegalStateException(error);
                }
            }
        });
        web.loadUrl(HOME);
    }

    // 兑换码明文只交给管理员在系统面板选定的文档，不申请全盘读写权限。
    public class Export {
        @JavascriptInterface public void exportExcel(String name, String content) {
            byte[] bytes = Base64.decode(content, Base64.DEFAULT);
            runOnUiThread(() -> {
                pending = bytes;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
                    .putExtra(Intent.EXTRA_TITLE, name);
                startActivityForResult(intent, SAVE);
            });
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != SAVE) return;
        byte[] bytes = pending;
        pending = null;
        if (result != RESULT_OK) return;
        if (bytes == null) {
            notifyUser("导出已中断，文件未保存");
            return;
        }
        Uri uri = data.getData();
        new Thread(() -> {
            try (OutputStream file = getContentResolver().openOutputStream(uri, "wt")) {
                if (file == null) throw new IOException();
                file.write(bytes);
            } catch (IOException | SecurityException error) {
                notifyUser("保存失败，请重新选择保存位置");
                return;
            }
            notifyUser("兑换码 Excel 已保存");
        }).start();
    }

    private void notifyUser(String text) {
        runOnUiThread(() -> Toast.makeText(this, text, Toast.LENGTH_LONG).show());
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("(()=>{const dialog=document.querySelector('dialog[open]');if(!dialog)return false;dialog.close();return true})()",
            handled -> { if (!"true".equals(handled)) moveTaskToBack(true); });
    }

    @Override protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}
