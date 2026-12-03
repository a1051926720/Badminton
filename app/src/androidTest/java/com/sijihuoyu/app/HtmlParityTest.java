package com.sijihuoyu.app;

import android.app.Instrumentation;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.Assert.*;

/** Runs against the signed release APK, without enabling WebView debugging. */
@RunWith(AndroidJUnit4.class)
public final class HtmlParityTest {
    private final Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
    private WebView webView;
    private MainActivity activity;
    private File output;
    private final JSONArray checks = new JSONArray();

    private String asset(String name) throws Exception {
        try (InputStream input = instrumentation.getContext().getAssets().open(name)) {
            java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) bytes.write(buffer, 0, count);
            return bytes.toString("UTF-8");
        }
    }

    private WebView findWebView(View view) {
        if (view instanceof WebView) return (WebView) view;
        if (view instanceof ViewGroup) {
            ViewGroup group = (ViewGroup) view;
            for (int index = 0; index < group.getChildCount(); index++) {
                WebView result = findWebView(group.getChildAt(index));
                if (result != null) return result;
            }
        }
        return null;
    }

    private Object evaluate(String expression) throws Exception {
        CountDownLatch completed = new CountDownLatch(1);
        AtomicReference<String> value = new AtomicReference<>();
        instrumentation.runOnMainSync(() -> webView.evaluateJavascript(
            "(()=>{try{return {ok:true,value:(" + expression + ")};}catch(e){return {ok:false,error:String(e)}}})()",
            result -> { value.set(result); completed.countDown(); }));
        assertTrue("JavaScript evaluation timed out", completed.await(20, TimeUnit.SECONDS));
        JSONObject result = new JSONObject(value.get());
        assertTrue("JavaScript: " + result.optString("error"), result.getBoolean("ok"));
        return result.opt("value");
    }

    private void execute(String code) throws Exception { evaluate("(0,eval)(" + JSONObject.quote(code + "; true") + ")"); }

    private void until(String expression) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + 45000;
        do {
            if (Boolean.TRUE.equals(evaluate(expression))) return;
            SystemClock.sleep(100);
        } while (SystemClock.elapsedRealtime() < deadline);
        fail("Timed out: " + expression);
    }

    private void check(String expression, String label) throws Exception {
        assertEquals(label, Boolean.TRUE, evaluate(expression));
        checks.put(label);
    }

    private void save(String name, String text) throws Exception {
        try (FileOutputStream stream = new FileOutputStream(new File(output, name))) {
            stream.write(text.getBytes(StandardCharsets.UTF_8));
        }
    }

    private void awaitVisualState() throws Exception {
        CountDownLatch visualState = new CountDownLatch(1);
        instrumentation.runOnMainSync(() -> {
            if (webView.getVisibility() != View.VISIBLE) { visualState.countDown(); return; }
            webView.postVisualStateCallback(SystemClock.uptimeMillis(), new WebView.VisualStateCallback() {
                @Override
                public void onComplete(long requestId) { visualState.countDown(); }
            });
        });
        assertTrue("WebView compositor reached the current DOM", visualState.await(30, TimeUnit.SECONDS));
        instrumentation.runOnMainSync(webView::invalidate);
        instrumentation.waitForIdleSync();
    }

    private void capture(String name) throws Exception {
        awaitVisualState();
        SystemClock.sleep(500);
        JSONObject snapshot = (JSONObject) evaluate("layoutSnapshot()");
        assertTrue("Page overflow: " + name, snapshot.getInt("scrollWidth") <= snapshot.getInt("width") + 1);
        assertTrue("Table columns: " + name, snapshot.getBoolean("tableAlignment"));
        Bitmap screen = instrumentation.getUiAutomation().takeScreenshot();
        assertNotNull("Screenshot is available", screen);
        int[] location = new int[2];
        int[] size = new int[2];
        instrumentation.runOnMainSync(() -> {
            webView.getLocationOnScreen(location);
            size[0] = webView.getWidth(); size[1] = webView.getHeight();
        });
        snapshot.put("nativeBounds", new JSONObject().put("x", location[0]).put("y", location[1])
            .put("width", size[0]).put("height", size[1]));
        try (FileOutputStream stream = new FileOutputStream(new File(output, name + "-device.png"))) {
            screen.compress(Bitmap.CompressFormat.PNG, 100, stream);
        }
        if (location[0] >= 0 && location[1] >= 0 && location[0]+size[0] <= screen.getWidth() && location[1]+size[1] <= screen.getHeight()) {
            Bitmap page = Bitmap.createBitmap(screen, location[0], location[1], size[0], size[1]);
            try (FileOutputStream stream = new FileOutputStream(new File(output, name + "-android.png"))) {
                page.compress(Bitmap.CompressFormat.PNG, 100, stream);
            }
            page.recycle();
        }
        screen.recycle();
        save(name + ".json", snapshot.toString(2));
    }

    private void tap(String selector) throws Exception {
        execute("document.querySelector(" + JSONObject.quote(selector) + ").scrollIntoView({block:'center',behavior:'instant'})");
        awaitVisualState();
        SystemClock.sleep(400);
        JSONObject point = (JSONObject) evaluate("(()=>{const r=document.querySelector(" + JSONObject.quote(selector)
            + ").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,dpr:devicePixelRatio}})()");
        int[] offset = new int[2];
        instrumentation.runOnMainSync(() -> webView.getLocationOnScreen(offset));
        float x = offset[0] + (float)(point.getDouble("x") * point.getDouble("dpr"));
        float y = offset[1] + (float)(point.getDouble("y") * point.getDouble("dpr"));
        long now = SystemClock.uptimeMillis();
        for (int action : new int[]{MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP}) {
            MotionEvent event = MotionEvent.obtain(now, SystemClock.uptimeMillis(), action, x, y, 0);
            event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
            assertTrue("Touch injected", instrumentation.getUiAutomation().injectInputEvent(event, true));
            event.recycle();
            if (action == MotionEvent.ACTION_DOWN) SystemClock.sleep(120);
        }
    }

    @Test
    public void signedReleaseMatchesHtmlAndWorks() throws Exception {
        Context context = instrumentation.getTargetContext();
        String profile = InstrumentationRegistry.getArguments().getString("profile", "phone");
        output = new File(context.getExternalFilesDir(null), "verification/" + profile);
        assertTrue(output.mkdirs() || output.isDirectory());
        Intent launch = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        activity = (MainActivity) instrumentation.startActivitySync(launch);
        instrumentation.runOnMainSync(() -> webView = findWebView(activity.findViewById(android.R.id.content)));
        assertNotNull(webView);
        until("typeof currentRole!=='undefined' && document.querySelector('#total')?.textContent.length>0");

        // Every real network request is blocked during the fixture tests.
        instrumentation.runOnMainSync(() -> {
            WebViewClient local = webView.getWebViewClient();
            webView.setWebViewClient(new WebViewClient() {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    if ("appassets.androidplatform.net".equals(request.getUrl().getHost())) return local.shouldInterceptRequest(view, request);
                    HashMap<String,String> headers = new HashMap<>();
                    headers.put("Access-Control-Allow-Origin", "*");
                    return new WebResourceResponse("application/json", "UTF-8", 503, "Fixture network blocked", headers,
                        new ByteArrayInputStream("{}".getBytes(StandardCharsets.UTF_8)));
                }
            });
        });
        if ("true".equals(InstrumentationRegistry.getArguments().getString("smokeOnly"))) {
            execute(asset("snapshot.js"));
            check("isSecureContext && Boolean(crypto.subtle)", "Secure bundled HTML origin");
            capture("startup");
            save("smoke-result.json", new JSONObject().put("result", "PASS").put("checks", checks).toString(2));
            instrumentation.runOnMainSync(activity::finish);
            return;
        }
        execute(asset("mock-cloud.js"));
        execute(asset("snapshot.js"));
        check("isSecureContext && Boolean(crypto.subtle)", "Secure local origin supports cloud password hashing");
        check("!document.querySelector('#dataSource') && activeDataset==='real'", "Real data only");
        JSONArray scenes = new JSONArray(asset("scenes.json"));
        try {
            for (int index = 0; index < scenes.length(); index++) {
                JSONObject scene = scenes.getJSONObject(index);
                execute(scene.getString("code"));
                until(scene.getString("wait"));
                capture(scene.getString("name"));
            }
            check("$('manualAverage').textContent.includes('30.00')", "Manual 420 / 14 = 30.00");
            check("parseCourtLine('15号场 7.56-04.20').end==='04:20'", "Overnight parsing");
            execute("showTab('fees');window.nativeCopyClicked=false;$('copy').addEventListener('click',()=>window.nativeCopyClicked=true,{once:true})");
            tap("#copy");
            until("window.nativeCopyClicked===true");
            until("$('toast').textContent.includes('复制')");
            AtomicReference<String> clipboard = new AtomicReference<>("");
            instrumentation.runOnMainSync(() -> {
                ClipboardManager manager = (ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE);
                if (manager.hasPrimaryClip()) clipboard.set(manager.getPrimaryClip().getItemAt(0).coerceToText(context).toString());
            });
            save("clipboard-result.json", new JSONObject().put("clicked",evaluate("window.nativeCopyClicked"))
                .put("toast",evaluate("$('toast').textContent")).put("length",clipboard.get().length()).toString(2));
            assertTrue("Fee details copied to native Android clipboard", clipboard.get().startsWith("四季挥羽｜场地费用明细"));
            checks.put("Native Android clipboard");

            execute("showTab('calendar');$('arenaCard').scrollIntoView({block:'start'})");
            tap("#arenaFullscreen");
            until("document.fullscreenElement!==null || document.body.classList.contains('arena-expanded')");
            until("innerWidth>innerHeight");
            capture("18-stadium-fullscreen");
            checks.put("Stadium fullscreen and landscape");
            instrumentation.runOnMainSync(activity::onBackPressed);
            until("!document.fullscreenElement && !document.body.classList.contains('arena-expanded')");

            execute("showTab('fees');$('people').value='14';$('people').dispatchEvent(new Event('input'));$('manualTotal').value='420';$('manualTotal').dispatchEvent(new Event('input'));window.nativeReloadMarker=true");
            instrumentation.runOnMainSync(webView::reload);
            until("document.readyState==='complete' && !window.nativeReloadMarker && typeof currentRole!=='undefined' && document.querySelector('#people')?.value==='14'");
            check("$('manualTotal').value==='' && $('sessionDate').value==='2026-11-29' && $('courtList').children.length===4"
                + " && $('courtList').firstElementChild.querySelector('.start').value==='19:56'"
                + " && $('courtList').firstElementChild.querySelector('.end').value==='04:20'",
                "Dates and court times persist; the temporary manual total clears as in the original HTML");
            save("result.json", new JSONObject().put("result","PASS").put("profile",profile).put("checks",checks)
                .put("scenes",scenes.length()).put("releaseApk",true).put("realCloudWrites",0).toString(2));
        } catch (Throwable error) {
            save("failure.txt", error.toString());
            try { execute(asset("snapshot.js")); capture("failure"); }
            catch (Throwable captureError) { save("capture-error.txt", captureError.toString()); }
            throw error;
        } finally {
            instrumentation.runOnMainSync(activity::finish);
        }
    }
}
