package app.local.timetable;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;

/**
 * 本地课表：在 WebView 中加载内置网页和课表，不使用互联网权限。
 */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.timetable.invalid";
    private static final String START_URL = "https://" + HOST + "/index.html";

    private WebView webView;
    private volatile int insetTopDp = 0;
    private volatile int insetBottomDp = 0;
    private int imeBottomPx = 0;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }

        setupEdgeToEdge();

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#F1F4FA"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setSupportMultipleWindows(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setTextZoom(100);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.addJavascriptInterface(new NativeBridge(), "TimetableNative");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!isAppOrigin(uri)) return resourceError(403, "Forbidden");
                String path = uri.getPath();
                if (path == null || path.isEmpty() || "/".equals(path)) path = "/index.html";
                if (!(path.matches("/[a-zA-Z0-9_./-]+") && !path.contains(".."))) {
                    return resourceError(404, "Not Found");
                }
                try {
                    InputStream in = getAssets().open("www" + path);
                    String mime = mimeOf(path);
                    return new WebResourceResponse(mime, mime.startsWith("image/") ? null : "UTF-8", in);
                } catch (IOException e) {
                    return resourceError(404, "Not Found");
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !isAppOrigin(request.getUrl());
            }
        });

        webView.setWebChromeClient(new WebChromeClient());

        webView.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                handleInsets(insets);
                return insets;
            }
        });

        setContentView(webView);
        webView.loadUrl(START_URL);
    }

    private static boolean isAppOrigin(Uri uri) {
        return uri != null && "https".equals(uri.getScheme()) && HOST.equals(uri.getHost())
                && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    private static WebResourceResponse resourceError(int status, String reason) {
        return new WebResourceResponse("text/plain", "UTF-8", status, reason,
                java.util.Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    private void setupEdgeToEdge() {
        Window window = getWindow();
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= 29) {
            window.setNavigationBarContrastEnforced(false);
        }
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams lp = window.getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(lp);
        }
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
        } else {
            View decor = window.getDecorView();
            int flags = decor.getSystemUiVisibility();
            flags |= View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
            decor.setSystemUiVisibility(flags);
        }
    }

    private void handleInsets(WindowInsets insets) {
        int top;
        int bottom;
        int ime = 0;
        if (Build.VERSION.SDK_INT >= 30) {
            Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            top = bars.top;
            bottom = bars.bottom;
            ime = insets.getInsets(WindowInsets.Type.ime()).bottom;
        } else {
            top = insets.getSystemWindowInsetTop();
            bottom = insets.getSystemWindowInsetBottom();
        }
        float density = getResources().getDisplayMetrics().density;
        if (density <= 0) density = 1f;
        int topDp = Math.round(top / density);
        int bottomDp = Math.round(bottom / density);

        boolean changed = false;
        if (topDp != insetTopDp || bottomDp != insetBottomDp) {
            insetTopDp = topDp;
            insetBottomDp = bottomDp;
            changed = true;
        }
        if (ime != imeBottomPx && webView != null) {
            imeBottomPx = ime;
            // 键盘弹出时把 WebView 视口抬到键盘上方（页面自身不处理 IME inset）
            webView.setPadding(0, 0, 0, imeBottomPx);
        }
        if (changed && webView != null) {
            final String js = "window.__timetableApplyInsets && window.__timetableApplyInsets(" + insetTopDp + "," + insetBottomDp + ")";
            webView.post(new Runnable() {
                @Override
                public void run() {
                    if (webView != null) webView.evaluateJavascript(js, null);
                }
            });
        }
    }

    private class NativeBridge {
        /** 返回 "顶部,底部" 安全区（dp），对应页面 --safe-top / --safe-bottom */
        @JavascriptInterface
        public String getSafeAreaInsets() {
            return insetTopDp + "," + insetBottomDp;
        }

        /** darkIcons=true 表示背景偏亮，状态栏/导航栏图标应为深色 */
        @JavascriptInterface
        public void setStatusBarStyle(final boolean darkIcons) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    applyStatusBarStyle(darkIcons);
                }
            });
        }
    }

    private void applyStatusBarStyle(boolean darkIcons) {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                c.setSystemBarsAppearance(darkIcons ? mask : 0, mask);
            }
        } else {
            View decor = getWindow().getDecorView();
            int flags = decor.getSystemUiVisibility();
            int lightStatus = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            int lightNav = Build.VERSION.SDK_INT >= 26 ? View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0;
            if (darkIcons) flags |= (lightStatus | lightNav);
            else flags &= ~(lightStatus | lightNav);
            decor.setSystemUiVisibility(flags);
        }
    }

    private static String mimeOf(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html") || p.endsWith(".htm")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json") || p.endsWith(".webmanifest")) return "application/json";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".ico")) return "image/x-icon";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".woff")) return "font/woff";
        if (p.endsWith(".ttf")) return "font/ttf";
        return "application/octet-stream";
    }

    @Override
    public void onBackPressed() {
        // 软键盘弹出时，返回键先收起键盘
        if (imeBottomPx > 0) {
            android.view.inputmethod.InputMethodManager imm =
                    (android.view.inputmethod.InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
            if (imm != null && webView != null) {
                imm.hideSoftInputFromWindow(webView.getWindowToken(), 0);
            }
            return;
        }
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        // 先交给页面处理（关闭抽屉/弹层、设置返回首页等）；未消费时再退出
        webView.evaluateJavascript(
                "(function(){try{return !!(window.__timetableHandleBack&&window.__timetableHandleBack())}catch(e){return false}})()",
                new android.webkit.ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        if ("true".equals(value)) return;
                        if (webView != null && webView.canGoBack()) {
                            webView.goBack();
                        } else {
                            MainActivity.super.onBackPressed();
                        }
                    }
                });
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.removeJavascriptInterface("TimetableNative");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
