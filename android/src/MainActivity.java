package app.positionsync.client;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.GeolocationPermissions;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.net.URI;
import java.util.Locale;

public final class MainActivity extends Activity {
    private static final String DEFAULT_SERVER = "https://position-sync-mwinpk6d.lingchicita2006.chatgpt.site";
    private static final String LOCATION_MESSAGE = "仅在点击「开始共享」并允许定位后上传位置。";
    private static final int LOCATION_REQUEST = 101;
    private static final int NAVY = Color.rgb(16, 28, 45);
    private static final int GREEN = Color.rgb(20, 88, 72);
    private static final int MINT = Color.rgb(184, 242, 164);
    private LinearLayout main;
    private String server;
    private WebView web;
    private boolean resumed;
    private String pendingOrigin;
    private GeolocationPermissions.Callback pendingLocation;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().setStatusBarColor(NAVY);
        getWindow().setNavigationBarColor(NAVY);
        server = getPreferences(MODE_PRIVATE).getString("server", DEFAULT_SERVER);
        setUp();
    }

    private void setUp() {
        clearWeb();
        main = new LinearLayout(this);
        main.setOrientation(LinearLayout.VERTICAL);
        main.setBackgroundColor(Color.rgb(237, 241, 245));
        LinearLayout toolbar = new LinearLayout(this);
        toolbar.setPadding(dp(14), dp(3), dp(8), dp(3));
        toolbar.setGravity(Gravity.CENTER_VERTICAL);
        toolbar.setBackgroundColor(NAVY);
        TextView title = new TextView(this);
        title.setText("位置同步");
        title.setTextColor(Color.WHITE);
        title.setTextSize(19);
        toolbar.addView(title, new LinearLayout.LayoutParams(0, dp(52), 1));
        title.setGravity(Gravity.CENTER_VERTICAL);
        toolbar.addView(button("服务器", v -> editServer()));
        main.addView(toolbar, new LinearLayout.LayoutParams(-1, -2));
        setContentView(main);

        if (Uri.parse(server).getHost().endsWith(".chatgpt.site")) {
            showHosted();
        } else {
            openEmbedded();
        }
    }

    private Button button(String label, android.view.View.OnClickListener action) {
        Button button = new Button(this);
        button.setText(label);
        button.setAllCaps(false);
        button.setOnClickListener(action);
        return button;
    }

    private void showHosted() {
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(24), dp(25), dp(24), dp(18));
        main.addView(panel, new LinearLayout.LayoutParams(-1, -2));
        TextView heading = new TextView(this);
        heading.setText("设备地图");
        heading.setTextColor(NAVY);
        heading.setTextSize(27);
        panel.addView(heading);
        TextView description = new TextView(this);
        description.setText("使用浏览器中的 ChatGPT 登录打开私有空间。\n" + LOCATION_MESSAGE);
        description.setTextColor(GREEN);
        description.setTextSize(16);
        description.setPadding(0, dp(11), 0, dp(15));
        panel.addView(description);
        Button open = button("打开地图", v -> openExternal(Uri.parse(pageUrl()), true));
        open.setBackgroundTintList(android.content.res.ColorStateList.valueOf(MINT));
        open.setTextColor(NAVY);
        panel.addView(open, new LinearLayout.LayoutParams(-1, -2));
    }

    private void openEmbedded() {
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setGeolocationEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!request.isForMainFrame() || sameOrigin(url.toString())) return false;
                if ("https".equalsIgnoreCase(url.getScheme())) openExternal(url, false);
                return true;
            }
            @Override public void onPageFinished(WebView view, String url) {
                setPageForeground();
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                if (!resumed || !sameOrigin(origin)) {
                    callback.invoke(origin, false, false);
                } else if (hasLocation()) {
                    callback.invoke(origin, true, false);
                } else {
                    finishPermission(false);
                    pendingOrigin = origin;
                    pendingLocation = callback;
                    requestPermissions(new String[] { Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION }, LOCATION_REQUEST);
                }
            }
        });
        main.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        web.loadUrl(pageUrl());
    }

    private boolean hasLocation() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void finishPermission(boolean allowed) {
        if (pendingLocation != null) pendingLocation.invoke(pendingOrigin, allowed, false);
        pendingOrigin = null;
        pendingLocation = null;
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == LOCATION_REQUEST) finishPermission(hasLocation());
    }

    private String pageUrl() { return server + "/?client=android"; }

    private static String normalize(String text) {
        try {
            URI url = new URI(text.trim());
            String path = url.getPath();
            if (!"https".equalsIgnoreCase(url.getScheme()) || url.getHost() == null
                    || url.getUserInfo() != null || url.getQuery() != null || url.getFragment() != null
                    || (path != null && !path.isEmpty() && !"/".equals(path))
                    || url.getPort() > 65535) return null;
            int port = url.getPort();
            return "https://" + url.getHost().toLowerCase(Locale.ROOT) + (port < 0 || port == 443 ? "" : ":" + port);
        } catch (Exception invalid) {
            return null;
        }
    }

    private boolean sameOrigin(String value) {
        if (value == null) return false;
        Uri url = Uri.parse(value);
        return server.equals(normalize(url.getScheme() + "://" + url.getEncodedAuthority()));
    }

    private void openExternal(Uri url, boolean customTab) {
        Intent intent = new Intent(Intent.ACTION_VIEW, url);
        if (customTab) {
            Bundle options = new Bundle();
            options.putBinder("android.support.customtabs.extra.SESSION", null);
            options.putInt("android.support.customtabs.extra.TOOLBAR_COLOR", NAVY);
            intent.putExtras(options);
        }
        try { startActivity(intent); }
        catch (ActivityNotFoundException error) {
            new AlertDialog.Builder(this).setMessage("请先安装可访问 HTTPS 的浏览器。")
                .setPositiveButton("确定", null).show();
        }
    }

    private void editServer() {
        final EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_URI);
        input.setText(server);
        AlertDialog dialog = new AlertDialog.Builder(this).setTitle("服务器地址")
            .setView(input).setNegativeButton("取消", null).setPositiveButton("保存", null).create();
        dialog.setOnShowListener(unused -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String address = normalize(input.getText().toString());
            if (address == null) {
                input.setError("请输入 HTTPS 服务器地址，例如 https://example.com");
                return;
            }
            server = address;
            getPreferences(MODE_PRIVATE).edit().putString("server", server).apply();
            dialog.dismiss();
            setUp();
        }));
        dialog.show();
    }

    private void setPageForeground() {
        if (web != null && sameOrigin(web.getUrl())) {
            web.evaluateJavascript("window.positionSyncForeground = " + resumed
                + ";document.dispatchEvent(new Event('position-sync-foreground'));", null);
        }
    }

    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        if (web != null) web.onResume();
        setPageForeground();
    }

    @Override protected void onPause() {
        resumed = false;
        setPageForeground();
        if (web != null) web.onPause();
        super.onPause();
    }

    private void clearWeb() {
        finishPermission(false);
        if (web != null) {
            if (web.getParent() instanceof ViewGroup) ((ViewGroup) web.getParent()).removeView(web);
            web.destroy();
            web = null;
        }
    }

    @Override protected void onDestroy() {
        clearWeb();
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
