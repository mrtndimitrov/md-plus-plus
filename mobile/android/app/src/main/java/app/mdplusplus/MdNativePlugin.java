package app.mdplusplus;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ProviderInfo;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.core.content.IntentCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.ConnectException;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * The system side of MD++ on Android, for mobile/web/mobile-api.js:
 * files through the system's picker (the phone's storage, Google Drive and
 * any other documents provider), files sent from other apps, drafts kept in
 * the app's own storage, Read aloud keys sealed with a key in the Android
 * Keystore, and the Read aloud services' HTTP requests.
 *
 * File results are { uri, name, location, writable, text } or, when a file
 * can't be used, { uri, name, error } with a message for the user.
 */
@CapacitorPlugin(name = "MdNative")
public class MdNativePlugin extends Plugin {

    private static final long MAX_FILE_BYTES = 50L * 1024 * 1024;
    private static final int GRANTS = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    private static final String KEY_ALIAS = "md-plus-plus-settings";
    private static final Pattern DRAFT_KEY = Pattern.compile("[A-Za-z0-9-]{1,64}");

    // Plugin calls share one thread; files (Drive may download) and requests
    // (up to two minutes) get threads of their own.
    private final ExecutorService work = Executors.newCachedThreadPool();
    private final List<String> launchUris = new ArrayList<>();

    @Override
    public void load() {
        launchUris.addAll(sentFiles(getActivity().getIntent()));
    }

    // ------------------------------------------------------------------ intents

    /** Files another app sent: "Open with MD++" (VIEW, EDIT) or "Share" (SEND). */
    private List<String> sentFiles(Intent intent) {
        List<String> uris = new ArrayList<>();
        if (intent == null || intent.getAction() == null) return uris;
        List<Uri> found = new ArrayList<>();
        switch (intent.getAction()) {
            case Intent.ACTION_VIEW:
            case Intent.ACTION_EDIT:
                if (intent.getData() != null) found.add(intent.getData());
                break;
            case Intent.ACTION_SEND:
                Uri stream = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class);
                if (stream != null) found.add(stream);
                break;
            default:
                break;
        }
        for (Uri uri : found) {
            if (!ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) continue;
            // Kept across restarts when the sender allows it; else for as long
            // as the app runs.
            if ((intent.getFlags() & Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION) != 0) keep(uri, intent.getFlags());
            uris.add(uri.toString());
        }
        return uris;
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        List<String> uris = sentFiles(intent);
        if (uris.isEmpty()) return;
        JSObject data = new JSObject();
        data.put("uris", new JSArray(uris));
        notifyListeners("openFiles", data, true);
    }

    /** The files MD++ was started with, once. */
    @PluginMethod
    public void takeIntent(PluginCall call) {
        JSObject out = new JSObject();
        out.put("uris", new JSArray(launchUris));
        launchUris.clear();
        call.resolve(out);
    }

    // -------------------------------------------------------------------- files

    private ContentResolver resolver() {
        return getContext().getContentResolver();
    }

    /** Keeps the permission to the file after a restart, writing too if granted. */
    private void keep(Uri uri, int flags) {
        int mode = flags & GRANTS;
        if (mode == 0) mode = Intent.FLAG_GRANT_READ_URI_PERMISSION;
        try {
            resolver().takePersistableUriPermission(uri, mode);
        } catch (SecurityException e) {
            try {
                resolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (SecurityException ignored) {
                // only for as long as the app runs
            }
        }
    }

    /** Where the file is, for people: "Phone/Documents/notes.md", "Drive/notes.md". */
    private String location(Uri uri, String name) {
        String authority = uri.getAuthority();
        if ("com.android.externalstorage.documents".equals(authority) && DocumentsContract.isDocumentUri(getContext(), uri)) {
            String id = DocumentsContract.getDocumentId(uri); // primary:Documents/notes.md
            int colon = id.indexOf(':');
            String volume = colon > 0 ? id.substring(0, colon) : "";
            String path = id.substring(colon + 1);
            return ("primary".equals(volume) ? "Phone" : "SD card") + "/" + path;
        }
        String label = null;
        try {
            PackageManager packages = getContext().getPackageManager();
            ProviderInfo provider = packages.resolveContentProvider(authority, 0);
            if (provider != null) label = provider.loadLabel(packages).toString();
        } catch (Exception ignored) {
            // the authority, then
        }
        return (label != null && !label.isEmpty() ? label : authority) + "/" + name;
    }

    private JSObject describe(Uri uri) {
        String name = null;
        long flags = -1;
        try (Cursor cursor = resolver().query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int nameColumn = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (nameColumn >= 0) name = cursor.getString(nameColumn);
                int flagsColumn = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_FLAGS);
                if (flagsColumn >= 0 && !cursor.isNull(flagsColumn)) flags = cursor.getLong(flagsColumn);
            }
        } catch (Exception ignored) {
            // not every provider answers; the name from the URI, then
        }
        if (name == null || name.isEmpty()) name = uri.getLastPathSegment();
        boolean granted =
            getContext().checkCallingOrSelfUriPermission(uri, Intent.FLAG_GRANT_WRITE_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED;
        boolean supported = flags < 0 || (flags & DocumentsContract.Document.FLAG_SUPPORTS_WRITE) != 0;
        JSObject out = new JSObject();
        out.put("uri", uri.toString());
        out.put("name", name);
        out.put("location", location(uri, name));
        out.put("writable", granted && supported);
        return out;
    }

    private static String message(Exception e) {
        String text = e.getMessage();
        return text == null || text.isEmpty() ? e.getClass().getSimpleName() : text;
    }

    private JSObject read(Uri uri) {
        JSObject out;
        try {
            out = describe(uri);
        } catch (Exception e) {
            out = new JSObject();
            out.put("uri", uri.toString());
            out.put("name", uri.getLastPathSegment());
        }
        try (InputStream in = resolver().openInputStream(uri)) {
            if (in == null) throw new IOException("Android couldn't open it.");
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[65536];
            long total = 0;
            int count;
            while ((count = in.read(chunk)) != -1) {
                total += count;
                if (total > MAX_FILE_BYTES) throw new IOException("It is larger than 50 MB.");
                buffer.write(chunk, 0, count);
            }
            byte[] bytes = buffer.toByteArray();
            for (byte b : bytes) {
                if (b == 0) throw new IOException("It isn't a text file.");
            }
            out.put("text", new String(bytes, StandardCharsets.UTF_8));
        } catch (SecurityException e) {
            out.put("error", "MD++ may not open it any more. Open it again from where it is.");
        } catch (FileNotFoundException e) {
            out.put("error", "It doesn't exist any more, or MD++ may not open it.");
        } catch (Exception e) {
            out.put("error", message(e));
        }
        return out;
    }

    /** The system's file picker; several files at once. { files: [...] } */
    @PluginMethod
    public void pickFiles(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*"); // Markdown files have no MIME type everywhere (Drive: often none)
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        intent.addFlags(GRANTS | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "picked");
    }

    @ActivityCallback
    private void picked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        List<Uri> uris = new ArrayList<>();
        if (result.getResultCode() == Activity.RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) {
                for (int i = 0; i < clip.getItemCount(); i++) uris.add(clip.getItemAt(i).getUri());
            } else if (data.getData() != null) {
                uris.add(data.getData());
            }
        }
        int flags = data != null ? data.getFlags() : 0;
        work.execute(() -> {
            JSArray files = new JSArray();
            for (Uri uri : uris) {
                keep(uri, flags);
                files.put(read(uri));
            }
            JSObject out = new JSObject();
            out.put("files", files);
            call.resolve(out);
        });
    }

    @PluginMethod
    public void readFile(PluginCall call) {
        String uri = call.getString("uri");
        if (uri == null) {
            call.reject("No file given.");
            return;
        }
        work.execute(() -> call.resolve(read(Uri.parse(uri))));
    }

    /** Save As: the system's "save to" picker. { uri, name, location, writable } or { cancelled }. */
    @PluginMethod
    public void createFile(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("text/markdown");
        intent.putExtra(Intent.EXTRA_TITLE, call.getString("name", "Untitled.md"));
        intent.addFlags(GRANTS | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "created");
    }

    @ActivityCallback
    private void created(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            JSObject out = new JSObject();
            out.put("cancelled", true);
            call.resolve(out);
            return;
        }
        Uri uri = data.getData();
        int flags = data.getFlags();
        work.execute(() -> {
            keep(uri, flags);
            call.resolve(describe(uri));
        });
    }

    /** Replaces the file's contents. { name, location, writable } or { error }. */
    @PluginMethod
    public void writeFile(PluginCall call) {
        String uriText = call.getString("uri");
        String text = call.getString("text");
        if (uriText == null || text == null) {
            call.reject("No file or text given.");
            return;
        }
        Uri uri = Uri.parse(uriText);
        work.execute(() -> {
            JSObject out;
            try {
                byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
                OutputStream stream;
                try {
                    stream = resolver().openOutputStream(uri, "wt"); // write, truncating
                } catch (IllegalArgumentException | UnsupportedOperationException | FileNotFoundException e) {
                    stream = resolver().openOutputStream(uri, "w"); // providers without "wt" truncate on "w"
                }
                if (stream == null) throw new IOException("Android couldn't open it for writing.");
                try (OutputStream out2 = stream) {
                    out2.write(bytes);
                }
                out = describe(uri);
            } catch (SecurityException e) {
                out = new JSObject();
                out.put("error", "MD++ may not change this file. Use Save as to save a copy.");
            } catch (Exception e) {
                out = new JSObject();
                out.put("error", message(e));
            }
            call.resolve(out);
        });
    }

    /** The file's tab closed: MD++ no longer needs it after a restart. */
    @PluginMethod
    public void releaseFile(PluginCall call) {
        String uri = call.getString("uri");
        if (uri != null) {
            for (int mode : new int[] { GRANTS, Intent.FLAG_GRANT_READ_URI_PERMISSION }) {
                try {
                    resolver().releasePersistableUriPermission(Uri.parse(uri), mode);
                    break;
                } catch (SecurityException ignored) {
                    // not held in this mode
                }
            }
        }
        call.resolve();
    }

    // ------------------------------------------------------------------- drafts

    private File draftFile(PluginCall call) {
        String key = call.getString("key", "");
        if (!DRAFT_KEY.matcher(key).matches()) return null;
        File dir = new File(getContext().getFilesDir(), "drafts");
        if (!dir.isDirectory() && !dir.mkdirs()) return null;
        return new File(dir, key + ".md");
    }

    @PluginMethod
    public void saveDraft(PluginCall call) {
        File file = draftFile(call);
        String text = call.getString("text");
        if (file == null || text == null) {
            call.reject("No draft given.");
            return;
        }
        work.execute(() -> {
            File temp = new File(file.getPath() + ".tmp");
            try (FileOutputStream out = new FileOutputStream(temp)) {
                out.write(text.getBytes(StandardCharsets.UTF_8));
                out.getFD().sync();
            } catch (IOException e) {
                call.reject(message(e));
                return;
            }
            if (!temp.renameTo(file)) {
                call.reject("The draft couldn't be kept.");
                return;
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void loadDraft(PluginCall call) {
        File file = draftFile(call);
        JSObject out = new JSObject();
        if (file != null && file.isFile()) {
            try (InputStream in = new FileInputStream(file)) {
                ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                byte[] chunk = new byte[65536];
                int count;
                while ((count = in.read(chunk)) != -1) buffer.write(chunk, 0, count);
                out.put("text", new String(buffer.toByteArray(), StandardCharsets.UTF_8));
            } catch (IOException ignored) {
                // no draft, then
            }
        }
        call.resolve(out);
    }

    @PluginMethod
    public void deleteDraft(PluginCall call) {
        File file = draftFile(call);
        if (file != null && file.isFile() && !file.delete()) file.deleteOnExit();
        call.resolve();
    }

    // --------------------------------------------------------------------- keys

    /** The app's AES key, made in the Android Keystore the first time; it never leaves it. */
    private SecretKey settingsKey() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(KEY_ALIAS)) return ((KeyStore.SecretKeyEntry) store.getEntry(KEY_ALIAS, null)).getSecretKey();
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(
            new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        );
        return generator.generateKey();
    }

    @PluginMethod
    public void seal(PluginCall call) {
        String text = call.getString("text");
        if (text == null) {
            call.reject("Nothing to seal.");
            return;
        }
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, settingsKey());
            byte[] sealed = cipher.doFinal(text.getBytes(StandardCharsets.UTF_8));
            JSObject out = new JSObject();
            out.put("data", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(sealed, Base64.NO_WRAP));
            call.resolve(out);
        } catch (Exception e) {
            call.reject(message(e));
        }
    }

    @PluginMethod
    public void unseal(PluginCall call) {
        String data = call.getString("data", "");
        String[] parts = data.split(":", 2);
        if (parts.length != 2) {
            call.reject("Not sealed here.");
            return;
        }
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, settingsKey(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
            JSObject out = new JSObject();
            out.put("text", new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8));
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Sealed with another key (a backup from another phone?).");
        }
    }

    // ---------------------------------------------------------------- requests

    /**
     * An HTTP request for Read aloud, made here so the page's CORS rules don't
     * apply. { status, headers, body (base64) }, or { error, code } when there
     * is no answer (code: ECONNREFUSED, ENOTFOUND, ETIMEDOUT, as Node names them).
     */
    @PluginMethod
    public void http(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !(url.startsWith("http://") || url.startsWith("https://"))) {
            call.reject("Only http and https addresses.");
            return;
        }
        String method = call.getString("method", "GET").toUpperCase(Locale.ROOT);
        JSObject headers = call.getObject("headers", new JSObject());
        String body = call.getString("body");
        work.execute(() -> {
            JSObject out = new JSObject();
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(url).openConnection();
                connection.setRequestMethod(method);
                connection.setConnectTimeout(15_000);
                connection.setReadTimeout(120_000);
                for (Iterator<String> names = headers.keys(); names.hasNext();) {
                    String name = names.next();
                    connection.setRequestProperty(name, headers.getString(name));
                }
                if (body != null) {
                    byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                    connection.setDoOutput(true);
                    connection.setFixedLengthStreamingMode(bytes.length);
                    try (OutputStream stream = connection.getOutputStream()) {
                        stream.write(bytes);
                    }
                }
                int status = connection.getResponseCode();
                InputStream stream = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
                ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                if (stream != null) {
                    try (InputStream in = stream) {
                        byte[] chunk = new byte[65536];
                        int count;
                        while ((count = in.read(chunk)) != -1) buffer.write(chunk, 0, count);
                    }
                }
                JSObject answerHeaders = new JSObject();
                for (Map.Entry<String, List<String>> header : connection.getHeaderFields().entrySet()) {
                    if (header.getKey() != null) answerHeaders.put(header.getKey().toLowerCase(Locale.ROOT), String.join(", ", header.getValue()));
                }
                out.put("status", status);
                out.put("headers", answerHeaders);
                out.put("body", Base64.encodeToString(buffer.toByteArray(), Base64.NO_WRAP));
            } catch (ConnectException e) {
                out.put("error", message(e));
                out.put("code", "ECONNREFUSED");
            } catch (UnknownHostException e) {
                out.put("error", message(e));
                out.put("code", "ENOTFOUND");
            } catch (SocketTimeoutException e) {
                out.put("error", "No answer in time.");
                out.put("code", "ETIMEDOUT");
            } catch (Exception e) {
                out.put("error", message(e));
                out.put("code", "");
            } finally {
                if (connection != null) connection.disconnect();
            }
            call.resolve(out);
        });
    }

    /** A web link from the preview, in the browser. */
    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url", "");
        if (!(url.startsWith("http://") || url.startsWith("https://") || url.startsWith("mailto:"))) {
            call.reject("Not a web link.");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("No app on this phone opens it.");
        }
    }
}
