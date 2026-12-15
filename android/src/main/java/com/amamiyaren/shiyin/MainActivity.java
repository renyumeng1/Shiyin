package com.amamiyaren.shiyin;

import android.app.Activity;
import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import android.os.*;
import android.provider.DocumentsContract;
import android.security.keystore.*;
import android.util.Log;
import android.webkit.*;
import android.widget.FrameLayout;
import android.view.WindowInsets;
import android.window.OnBackInvokedDispatcher;
import com.chaquo.python.Python;
import com.chaquo.python.android.AndroidPlatform;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.*;
import java.util.concurrent.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final int PICK = 10;
    private final BlockingQueue<String> messages = new LinkedBlockingQueue<>();
    private final Map<String, Uri> destinations = new ConcurrentHashMap<>();
    private WebView web;
    private int pickerId = -1;
    private volatile boolean failed, closed;
    private static final Object EXPORT_LOCK = new Object();

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        // WebView's fixed-position content ignores padding on the WebView itself.
        // Inset its viewport so system bars don't obscure controls or intercept taps.
        FrameLayout viewport = new FrameLayout(this);
        viewport.setBackgroundColor(0xff1b1b20);
        viewport.addView(web);
        setContentView(viewport);
        viewport.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : insets.consumeSystemWindowInsets();
        });
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                String host = u.getHost();
                if ("https".equals(u.getScheme()) && "appassets.androidplatform.net".equals(host)) {
                    String path = u.getPath();
                    if (path != null && path.matches("/[a-zA-Z0-9_./-]+") && !path.contains("..")) {
                        String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(
                                path.substring(path.lastIndexOf('.') + 1));
                        if (path.endsWith(".js")) type = "application/javascript";
                        try {
                            WebResourceResponse response = new WebResourceResponse(type, "utf-8",
                                getAssets().open(path.substring(1)));
                            response.setResponseHeaders(Collections.singletonMap("Content-Security-Policy",
                                "default-src 'self'; object-src 'none'; frame-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://*.qq.com https://*.gtimg.cn https://*.qlogo.cn https://*.qpic.cn; media-src https://*.qq.com https://*.gtimg.cn"));
                            return response;
                        } catch (IOException ignored) {}
                    }
                } else if ("https".equals(u.getScheme()) && host != null &&
                        (host.endsWith(".qq.com") || host.endsWith(".gtimg.cn") ||
                         host.endsWith(".qlogo.cn") || host.endsWith(".qpic.cn"))) {
                    return null;
                }
                return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
            }
        });
        web.addJavascriptInterface(new Bridge(), "ShiyinAndroid");
        new Thread(() -> {
            try {
                synchronized (Python.class) {
                    if (!Python.isStarted()) Python.start(new AndroidPlatform(getApplicationContext()));
                }
                Python.getInstance().getModule("mobile").callAttr("start", this);
            } catch (Throwable error) {
                failed = true;
                Log.e("Shiyin", "Startup error", error);
                for (String msg : messages) {
                    try { reject(new JSONObject(msg).getInt("id")); } catch (JSONException ignored) {}
                }
            }
        }, "shiyin-worker").start();
        web.loadUrl(ORIGIN + "/index.html");
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }
    }

    @Override protected void onResume() {
        super.onResume();
        if (web != null) web.evaluateJavascript("window.dispatchEvent(new Event('shiyin-resume'))", null);
    }

    private void handleBack() {
        web.evaluateJavascript("Boolean(window.__shiyinBack?.())", handled -> {
            if (!closed && !"true".equals(handled)) moveTaskToBack(true);
        });
    }

    @Override public void onBackPressed() { handleBack(); }

    private JSONObject destination(Uri tree) throws JSONException {
        String token = UUID.randomUUID().toString();
        destinations.put(token, tree);
        return new JSONObject().put("destinationId", token)
            .put("displayPath", DocumentsContract.getTreeDocumentId(tree));
    }

    private Object restoreDestination() throws JSONException {
        SharedPreferences prefs = getSharedPreferences("downloads", MODE_PRIVATE);
        String saved = prefs.getString("tree", null);
        // 1.0.1 already requested persistent grants but never recorded the selected URI.
        UriPermission latest = null;
        for (UriPermission grant : getContentResolver().getPersistedUriPermissions()) {
            if (!grant.isReadPermission() || !grant.isWritePermission() ||
                !DocumentsContract.isTreeUri(grant.getUri())) continue;
            if (saved != null && !saved.equals(grant.getUri().toString())) continue;
            if (latest == null || grant.getPersistedTime() > latest.getPersistedTime()) latest = grant;
        }
        if (latest == null) return JSONObject.NULL;
        Uri tree = latest.getUri();
        Uri root = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        try (Cursor c = getContentResolver().query(root,
                new String[]{DocumentsContract.Document.COLUMN_FLAGS}, null, null, null)) {
            if (c == null || !c.moveToFirst() ||
                (c.getInt(0) & DocumentsContract.Document.FLAG_DIR_SUPPORTS_CREATE) == 0) return JSONObject.NULL;
        } catch (RuntimeException revoked) {
            return JSONObject.NULL;
        }
        if (saved == null) prefs.edit().putString("tree", tree.toString()).apply();
        return destination(tree);
    }

    private final class Bridge {
        @JavascriptInterface public void postMessage(String json) {
            try {
                JSONObject request = new JSONObject(json);
                int id = request.getInt("id");
                if (failed) { reject(id); return; }
                if ("destination_restore".equals(request.getString("command"))) {
                    receive(new JSONObject().put("id", id).put("result", restoreDestination()).toString());
                } else if ("destination_choose".equals(request.getString("command"))) {
                    runOnUiThread(() -> {
                        if (pickerId != -1) { reject(id); return; }
                        pickerId = id;
                        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION |
                            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
                        startActivityForResult(intent, PICK);
                    });
                } else {
                    messages.offer(json);
                }
            } catch (JSONException ignored) {}
        }
    }

    public String take() throws InterruptedException { return messages.take(); }
    public void receive(String payload) {
        runOnUiThread(() -> {
            if (!closed) web.evaluateJavascript("window.__shiyinReceive?.(" + JSONObject.quote(payload) + ")", null);
        });
    }
    private void reject(int id) {
        receive("{\"id\":" + id + ",\"error\":{\"code\":\"IO\",\"retryable\":true}}");
    }

    @Override protected void onActivityResult(int request, int code, Intent data) {
        super.onActivityResult(request, code, data);
        if (request != PICK) return;
        int id = pickerId;
        pickerId = -1;
        try {
            JSONObject result = new JSONObject().put("id", id).put("result", JSONObject.NULL);
            if (code == RESULT_OK && data != null && data.getData() != null) {
                Uri tree = data.getData();
                getContentResolver().takePersistableUriPermission(tree, data.getFlags() &
                    (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION));
                getSharedPreferences("downloads", MODE_PRIVATE).edit().putString("tree", tree.toString()).apply();
                result.put("result", destination(tree));
            }
            receive(result.toString());
        } catch (Exception error) { reject(id); }
    }

    public boolean hasDestination(String token) { return destinations.containsKey(token); }

    public String publish(String token, String file, String relative) throws Exception {
        try {
            return writeDocument(token, file, relative);
        } catch (Exception e) {
            Log.e("Shiyin", "Document export: " + e.getClass().getSimpleName() + " at " + e.getStackTrace()[0]);
            throw e;
        }
    }

    private String writeDocument(String token, String file, String relative) throws Exception {
        Uri tree = Objects.requireNonNull(destinations.get(token));
        ContentResolver resolver = getContentResolver();
        String[] names = relative.split("/");
        Uri parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        Uri output;
        synchronized (EXPORT_LOCK) {
            for (int i = 0; i < names.length - 1; i++) {
                Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(parent));
                Uri next = null;
                try (Cursor cursor = resolver.query(children, new String[]{"document_id","_display_name","mime_type"}, null,null,null)) {
                    while (cursor != null && cursor.moveToNext()) {
                        if (names[i].equals(cursor.getString(1)) && DocumentsContract.Document.MIME_TYPE_DIR.equals(cursor.getString(2))) {
                            next = DocumentsContract.buildDocumentUriUsingTree(tree, cursor.getString(0));
                            break;
                        }
                    }
                }
                parent = next != null ? next : Objects.requireNonNull(DocumentsContract.createDocument(
                    resolver, parent, DocumentsContract.Document.MIME_TYPE_DIR, names[i]));
            }
            String name = names[names.length-1];
            String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(name.lastIndexOf('.')+1));
            output = Objects.requireNonNull(DocumentsContract.createDocument(resolver, parent,
                type == null ? "application/octet-stream" : type, name));
        }
        try (InputStream in = new FileInputStream(file); OutputStream out = resolver.openOutputStream(output, "w")) {
            byte[] buffer = new byte[65536];
            int count;
            long total = 0;
            while ((count = in.read(buffer)) != -1) {
                out.write(buffer,0,count);
                total += count;
            }
            if (total == 0 || total != new File(file).length()) throw new IOException("Incomplete copy");
        } catch (Exception problem) {
            DocumentsContract.deleteDocument(resolver, output);
            throw problem;
        }
        return DocumentsContract.getDocumentId(output);
    }

    public byte[] protect(byte[] input, boolean decrypt) throws Exception {
        String alias = "shiyin.account";
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (!store.containsAlias(alias)) {
            KeyGenerator generator = KeyGenerator.getInstance("AES", "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT |
                KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
            generator.generateKey();
        }
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        java.security.Key key = store.getKey(alias, null);
        if (decrypt) {
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128,input,0,12));
            return cipher.doFinal(input,12,input.length-12);
        }
        cipher.init(Cipher.ENCRYPT_MODE,key);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(cipher.getIV());
        out.write(cipher.doFinal(input));
        return out.toByteArray();
    }

    @Override protected void onDestroy() {
        closed = true;
        messages.clear();
        messages.offer("");
        web.destroy();
        super.onDestroy();
    }
}
