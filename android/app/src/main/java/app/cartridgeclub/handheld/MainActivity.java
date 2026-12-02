package app.cartridgeclub.handheld;

import android.app.Activity;
import android.app.Presentation;
import android.content.Context;
import android.content.Intent;
import android.hardware.display.DisplayManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Display;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.webkit.WebViewAssetLoader;
import org.json.JSONObject;

public final class MainActivity extends Activity implements DisplayManager.DisplayListener {
    static final String LOCAL = "https://appassets.androidplatform.net/assets/index.html";
    static final int PICK_FOLDER = 31;
    static final int PICK_ADDON = 32;
    final Handler ui = new Handler(Looper.getMainLooper());
    private DisplayManager displays;
    private NativeBridge bridge;
    private WebView primary;
    private WebView preview;
    private Presentation presentation;
    private String previewData = "{}";
    private String stick = "";
    private boolean openingPreview = false;
    private boolean resumed = false;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        bridge = new NativeBridge(this);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        displays = getSystemService(DisplayManager.class);
        primary = createView(this, false);
        primary.addJavascriptInterface(bridge, "CartridgeNative");
        setContentView(primary);
        primary.loadUrl(LOCAL);
        displays.registerDisplayListener(this, ui);
    }

    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        immersive();
        refreshDisplay();
    }

    @Override protected void onPause() {
        resumed = false;
        stopStick();
        closePreview();
        super.onPause();
    }

    @Override protected void onDestroy() {
        displays.unregisterDisplayListener(this);
        closePreview();
        bridge.close();
        primary.removeJavascriptInterface("CartridgeNative");
        primary.destroy();
        primary = null;
        super.onDestroy();
    }

    private void immersive() {
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controls = getWindow().getInsetsController();
            if (controls != null) {
                controls.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                controls.hide(WindowInsets.Type.systemBars());
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(5894);
        }
    }

    private WebView createView(Context context, boolean secondary) {
        WebView web = new WebView(context);
        web.setBackgroundColor(context.getColor(R.color.cartridge_shell));
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setMediaPlaybackRequiresUserGesture(secondary);
        web.getSettings().setDomStorageEnabled(!secondary);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(context)).build();
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if ("https".equals(url.getScheme()) && "appassets.androidplatform.net".equals(url.getHost()) &&
                    "/steam-art".equals(url.getPath())) return bridge.steamImage(url.getQueryParameter("image"));
                if ("https".equals(url.getScheme()) && "appassets.androidplatform.net".equals(url.getHost()) &&
                    url.getPath()!=null && url.getPath().startsWith("/screen-art/")) {
                    WebResourceResponse image=bridge.screenMedia(url);
                    return image!=null ? image : new WebResourceResponse("text/plain","utf-8",404,"Not found",
                        java.util.Collections.emptyMap(),new java.io.ByteArrayInputStream(new byte[0]));
                }
                if ("https".equals(url.getScheme()) && "appassets.androidplatform.net".equals(url.getHost()) &&
                    url.getPath() != null && url.getPath().matches("/library-cover/[a-f0-9]{32}"))
                    return bridge.libraryCover(url.getLastPathSegment(),"1".equals(url.getQueryParameter("wide")));
                if ("https".equals(url.getScheme()) && "appassets.androidplatform.net".equals(url.getHost()) &&
                    url.getPath() != null && url.getPath().matches("/library-artwork-preview/ss:[1-9][0-9]{0,7}:[1-9][0-9]{0,9}:[A-Za-z0-9_()-]{1,60}"))
                    return bridge.libraryArtworkPreview(url.getLastPathSegment());
                return loader.shouldInterceptRequest(request.getUrl());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!secondary && request.isForMainFrame() &&
                    "https".equals(url.getScheme()) && "archive.org".equals(url.getHost()) &&
                    url.getPath() != null && url.getPath().matches("/details/[A-Za-z0-9._-]+")) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, url)); }
                    catch (android.content.ActivityNotFoundException ignored) {}
                }
                return true;
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (secondary && preview == view) fire(preview, "cartridge-preview", previewData);
                if (!secondary) refreshDisplay();
            }
        });
        return web;
    }

    void fire(WebView view, String name, String data) {
        if (view != null) view.evaluateJavascript(
            ("cartridge-preview".equals(name) ? "window.cartridgePreview=" + data + ";" :
                "cartridge-display".equals(name) ? "window.cartridgeSecondDisplay=" + data + ";" : "") +
            "window.dispatchEvent(new CustomEvent(" + JSONObject.quote(name) + ",{detail:" + data + "}))", null);
    }

    void reply(String id, Object value, String error) {
        ui.post(() -> {
            if (primary == null) return;
            primary.evaluateJavascript("window.cartridgeNativeReply?.(" + JSONObject.quote(id) + "," +
                (error == null ? "null" : JSONObject.quote(error)) + "," + (value instanceof String ? JSONObject.quote((String)value) : JSONObject.wrap(value)) + ")", null);
        });
    }
    void transferEvent(String data) { ui.post(() -> fire(primary, "cartridge-transfer", data)); }

    boolean enableNotifications() {
        if (getSystemService(android.app.NotificationManager.class).areNotificationsEnabled()) return true;
        ui.post(()-> {
            if (android.os.Build.VERSION.SDK_INT >= 33 &&
                checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},45);
            } else {
                startActivity(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,getPackageName()));
            }
        });
        return false;
    }
    void updatePreview(String data) {
        ui.post(() -> {
            previewData = data;
            fire(preview, "cartridge-preview", data);
        });
    }


    @Override public void onDisplayAdded(int id) { refreshDisplay(); }
    @Override public void onDisplayChanged(int id) { refreshDisplay(); }
    @Override public void onDisplayRemoved(int id) { refreshDisplay(); }

    void refreshDisplay() {
        if (!resumed || openingPreview) return;
        int ownId = getWindow().getDecorView().getDisplay() == null ? Display.DEFAULT_DISPLAY :
            getWindow().getDecorView().getDisplay().getDisplayId();
        Display next = null;
        if (bridge.dualEnabled()) {
            for (Display candidate : displays.getDisplays(DisplayManager.DISPLAY_CATEGORY_PRESENTATION)) {
                if (candidate.getDisplayId() != ownId && candidate.isValid() && candidate.getState() != Display.STATE_OFF) {
                    next = candidate;
                    break;
                }
            }
            if (next == null && android.os.Build.VERSION.SDK_INT >= 36) {
                for (Display candidate : displays.getDisplays("android.hardware.display.category.BUILT_IN_DISPLAYS")) {
                    if (candidate.getDisplayId() != ownId && candidate.isValid() && candidate.getState() != Display.STATE_OFF &&
                        (candidate.getFlags() & Display.FLAG_PRIVATE) == 0) {
                        next = candidate;
                        break;
                    }
                }
            }
        }
        if (presentation != null && (next == null || presentation.getDisplay().getDisplayId() != next.getDisplayId())) closePreview();
        if (presentation == null && next != null) {
            openingPreview = true;
            try {
                Presentation displayWindow = new Presentation(this, next);
                displayWindow.setCancelable(false);
                displayWindow.getWindow().addFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE |
                    WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                preview = createView(displayWindow.getContext(), true);
                displayWindow.setContentView(preview);
                displayWindow.show();
                presentation = displayWindow;
                preview.loadUrl(LOCAL + "?display=preview");
            } catch (WindowManager.InvalidDisplayException | SecurityException ignored) { closePreview(); }
            finally { openingPreview = false; }
        }
        fire(primary, "cartridge-display", status());
    }

    String status() {
        return presentation != null && presentation.isShowing() ? "true" : "false";
    }

    private void closePreview() {
        Presentation old = presentation;
        presentation = null;
        if (old != null) old.dismiss();
        if (preview != null) {
            preview.destroy();
            preview = null;
        }
    }

    void pickFolder(String request) {
        ui.post(() -> {
            try {
                Intent chooser = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION |
                    Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                startActivityForResult(chooser, PICK_FOLDER);
            } catch (Exception error) { bridge.finishPick(null, 0, error); }
        });
    }

    void pickAddon() {
        ui.post(() -> {
            try {
                Intent chooser = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                chooser.addCategory(Intent.CATEGORY_OPENABLE);
                chooser.setType("*/*");
                chooser.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"application/json","text/plain","application/octet-stream"});
                chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivityForResult(chooser,PICK_ADDON);
            } catch (Exception error) { bridge.finishAddon(null,"Android file selection is unavailable."); }
        });
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == PICK_FOLDER) bridge.finishPick(
            result == RESULT_OK && data != null ? data.getData() : null, data != null ? data.getFlags() : 0, null);
        else if (code == PICK_ADDON) bridge.finishAddon(
            result == RESULT_OK && data != null ? data.getData() : null,null);
    }

    private void control(String command) { fire(primary, "cartridge-controller", JSONObject.quote(command)); }
    private final Runnable repeat = new Runnable() {
        @Override public void run() { if (!stick.isEmpty()) { control(stick); ui.postDelayed(this, 130); } }
    };
    private void stopStick() { stick = ""; ui.removeCallbacks(repeat); }

    @Override public boolean dispatchKeyEvent(KeyEvent event) {
        if (!event.isFromSource(InputDevice.SOURCE_GAMEPAD) && !event.isFromSource(InputDevice.SOURCE_DPAD))
            return super.dispatchKeyEvent(event);
        String command = switch (event.getKeyCode()) {
            case KeyEvent.KEYCODE_DPAD_UP -> "ArrowUp";
            case KeyEvent.KEYCODE_DPAD_DOWN -> "ArrowDown";
            case KeyEvent.KEYCODE_DPAD_LEFT -> "ArrowLeft";
            case KeyEvent.KEYCODE_DPAD_RIGHT -> "ArrowRight";
            case KeyEvent.KEYCODE_BUTTON_A, KeyEvent.KEYCODE_DPAD_CENTER -> "accept";
            case KeyEvent.KEYCODE_BUTTON_B, KeyEvent.KEYCODE_BACK -> "back";
            case KeyEvent.KEYCODE_BUTTON_L1 -> "previous";
            case KeyEvent.KEYCODE_BUTTON_R1 -> "next";
            case KeyEvent.KEYCODE_BUTTON_Y -> "search";
            case KeyEvent.KEYCODE_BUTTON_START -> "menu";
            default -> "";
        };
        if (command.isEmpty()) return super.dispatchKeyEvent(event);
        if (event.getAction() == KeyEvent.ACTION_DOWN && (command.startsWith("Arrow") || event.getRepeatCount() == 0)) control(command);
        return true;
    }

    @Override public boolean dispatchGenericMotionEvent(MotionEvent event) {
        if (!event.isFromSource(InputDevice.SOURCE_JOYSTICK) || event.getAction() != MotionEvent.ACTION_MOVE)
            return super.dispatchGenericMotionEvent(event);
        float x = event.getAxisValue(MotionEvent.AXIS_HAT_X);
        float y = event.getAxisValue(MotionEvent.AXIS_HAT_Y);
        if (x == 0 && y == 0) { x = event.getAxisValue(MotionEvent.AXIS_X); y = event.getAxisValue(MotionEvent.AXIS_Y); }
        String direction = Math.max(Math.abs(x), Math.abs(y)) < .55f ? "" :
            Math.abs(x) > Math.abs(y) ? (x < 0 ? "ArrowLeft" : "ArrowRight") : (y < 0 ? "ArrowUp" : "ArrowDown");
        if (!stick.equals(direction)) {
            stopStick();
            stick = direction;
            if (!stick.isEmpty()) { control(stick); ui.postDelayed(repeat, 285); }
        }
        return true;
    }

    @Override public void onBackPressed() { control("back"); }
}
