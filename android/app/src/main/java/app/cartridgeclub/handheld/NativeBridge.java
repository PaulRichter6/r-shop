package app.cartridgeclub.handheld;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLException;

public final class NativeBridge {
    private static final String PROFILE = "cartridge-key";
    private static final String TORBOX = "https://api.torbox.app/v1/api/";
    private static final int MAX_MANIFEST = 16 * 1024 * 1024;
    private final MainActivity activity;
    private final SharedPreferences prefs;
    private final ExecutorService io = Executors.newFixedThreadPool(4);
    private final ExecutorService archiveIo = Executors.newFixedThreadPool(4);
    private final Map<String, String> links = new ConcurrentHashMap<>();
    private final Storage storage;
    private String pickRequest;
    private boolean pickDownload;
    private String addonRequest;
    private Uri pendingTree;
    private String pendingName;

    NativeBridge(MainActivity activity) {
        this.activity = activity;
        prefs = activity.getSharedPreferences("settings", Context.MODE_PRIVATE);
        storage = new Storage(activity);
    }

    @JavascriptInterface public void call(String id, String operation, String data) {
        if (id.length() > 64 || data.length() > 24_000_000) return;
        if ("cancel".equals(operation)) {
            io.execute(() -> storage.cancel(data));
            activity.reply(id, true, null);
            return;
        }
        ("archive".equals(operation) || "artwork-steam".equals(operation) ? archiveIo : io).execute(() -> {
            try {
                JSONObject input = new JSONObject(data);
                if ("pick".equals(operation) || "pick-download".equals(operation)) {
                    beginPick(id,"pick-download".equals(operation));
                    return;
                }
                if ("pick-addon".equals(operation)) {
                    beginAddonPick(id);
                    return;
                }
                Object output = switch (operation) {
                    case "get" -> profile();
                    case "save" -> save(input);
                    case "test" -> torboxTest(input);
                    case "archive" -> archiveJson(input.getString("url"));
                    case "artwork-key-saved" -> !key("artwork-steam-secret").isEmpty();
                    case "artwork-key-save" -> saveArtworkKey(input.getString("key"));
                    case "artwork-steam" -> steamArtwork(input.getString("path"), key("artwork-steam-secret"));
                    case "torbox" -> torbox(input);
                    case "transfer" -> transfer(input);
                    case "transfer-archive" -> transferArchive(input);
                    default -> throw new IllegalArgumentException("Unknown Android operation.");
                };
                activity.reply(id, output, null);
            } catch (Exception error) {
                activity.reply(id, null, error instanceof IllegalArgumentException || error instanceof IOException
                    ? readableError(error) : "Android could not complete the operation.");
            }
        });
    }

    private String readableError(Exception error) {
        String text = error.getMessage();
        if (text == null || text.length() > 250 || text.contains("http") || text.contains("content:")) return "Android could not complete the operation.";
        return text;
    }

    @JavascriptInterface public void preview(String data) {
        if (data.length() > 16_384) return;
        try { activity.updatePreview(new JSONObject(data).toString()); }
        catch (Exception ignored) {}
    }

    boolean dualEnabled() { return prefs.getBoolean("dual", true); }
    void close() { storage.close(); io.shutdownNow(); archiveIo.shutdownNow(); }

    private JSONObject profile() throws Exception {
        JSONObject current = new JSONObject(prefs.getString("settings", "{}"));
        current.put("keySaved", !key().isEmpty());
        current.put("dualDisplay", dualEnabled());
        return current;
    }

    private synchronized JSONObject save(JSONObject input) throws Exception {
        JSONObject settings = input.getJSONObject("settings");
        SharedPreferences.Editor edit = prefs.edit();
        String directory = settings.optString("directory");
        String existing = new JSONObject(prefs.getString("settings","{}")).optString("directory");
        if (!directory.equals(existing) || (pendingTree != null && directory.equals(pendingName))) {
            if (pendingTree == null || !directory.equals(pendingName)) throw new IOException("Choose your download folder with the Android picker.");
            edit.putString("tree", pendingTree.toString());
        }
        if (input.has("key")) {
            String value = input.getString("key").trim();
            if (value.length() > 512) throw new IOException("The API key is too long.");
            if (value.isEmpty()) edit.remove("secret");
            else edit.putString("secret", encrypt(value));
            links.clear();
        }
        settings.remove("keySaved");
        if (!edit.putString("settings", settings.toString()).putBoolean("dual", settings.optBoolean("dualDisplay", true)).commit())
            throw new IOException("Android could not save settings.");
        pendingTree = null;
        pendingName = null;
        activity.ui.post(activity::refreshDisplay);
        return profile();
    }

    private synchronized void beginPick(String id, boolean download) throws IOException {
        if (pickRequest != null) throw new IOException("A folder picker is already open.");
        pickRequest = id;
        pickDownload = download;
        activity.pickFolder(id);
    }

    private synchronized void beginAddonPick(String id) throws IOException {
        if (addonRequest != null) throw new IOException("A JSON picker is already open.");
        addonRequest = id;
        activity.pickAddon();
    }

    synchronized void finishAddon(Uri uri, String error) {
        String request = addonRequest;
        addonRequest = null;
        if (request == null) return;
        if (uri == null || error != null) {
            activity.reply(request,null,error);
            return;
        }
        io.execute(() -> {
            try (InputStream in = activity.getContentResolver().openInputStream(uri)) {
                if (in == null) throw new IOException();
                activity.reply(request,new String(readLimited(in,64 * 1024),StandardCharsets.UTF_8),null);
            } catch (Exception failure) {
                activity.reply(request,null,"Could not read this JSON file. The limit is 64 KB.");
            }
        });
    }

    synchronized void finishPick(Uri tree, int flags, Exception exception) {
        String request = pickRequest;
        boolean download = pickDownload;
        pickRequest = null;
        pickDownload = false;
        if (request == null) return;
        if (exception != null) { activity.reply(request, null, "Android folder selection is unavailable."); return; }
        if (tree == null) { activity.reply(request, null, null); return; }
        try {
            int granted = flags & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            if ((granted & Intent.FLAG_GRANT_WRITE_URI_PERMISSION) == 0) throw new IOException();
            activity.getContentResolver().takePersistableUriPermission(tree, granted);
            if (download) {
                activity.reply(request, tree.toString(), null);
                return;
            }
            pendingTree = tree;
            pendingName = DocumentsContract.getTreeDocumentId(tree);
            activity.reply(request, pendingName, null);
        } catch (Exception error) { activity.reply(request, null, "The selected folder did not grant write access."); }
    }

    private SecretKey secret() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(PROFILE)) return (SecretKey) store.getKey(PROFILE, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(PROFILE, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }

    private String encrypt(String text) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, secret());
        return Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + ":" +
            Base64.encodeToString(cipher.doFinal(text.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
    }

    private String key() {
        return key("secret");
    }

    private String key(String preference) {
        String value = prefs.getString(preference, "");
        if (value.isEmpty()) return "";
        try {
            String[] parts = value.split(":", 2);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, secret(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
            return new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
        } catch (Exception ignored) { return ""; }
    }

    private boolean saveArtworkKey(String input) throws Exception {
        String value = input.trim();
        SharedPreferences.Editor edit = prefs.edit();
        if (value.isEmpty()) {
            if (!edit.remove("artwork-steam-secret").commit()) throw new IOException("Could not remove the SteamGridDB key.");
            return false;
        }
        if (!value.matches("[A-Za-z0-9_-]{16,128}")) throw new IOException("Enter a valid SteamGridDB API key.");
        steamArtwork("search/autocomplete/Tetris", value);
        if (!edit.putString("artwork-steam-secret", encrypt(value)).commit()) throw new IOException("Could not save the SteamGridDB key.");
        return true;
    }

    private JSONObject steamArtwork(String path, String apiKey) throws Exception {
        if (apiKey.isEmpty()) return null;
        if (path.matches("grids/game/[0-9]{1,16}")) path += "?dimensions=600x900,342x482,660x930&types=static&nsfw=false&humor=false&epilepsy=false";
        else if (!path.startsWith("search/autocomplete/") || path.length() > 1500 ||
            !Uri.decode(path.substring("search/autocomplete/".length())).matches("[\\p{L}\\p{M}\\p{N} ]{1,120}") ||
            !path.matches("search/autocomplete/(?:[A-Za-z0-9]|%[A-Fa-f0-9]{2}){1,1440}"))
            throw new IOException("Invalid artwork request.");
        HttpsURLConnection connection = connect(new URL("https://www.steamgriddb.com/api/v2/" + path));
        connection.setConnectTimeout(4500);
        connection.setReadTimeout(5000);
        connection.setRequestProperty("Authorization", "Bearer " + apiKey);
        connection.setRequestProperty("Accept", "application/json");
        try {
            int status = connection.getResponseCode();
            if (status == 401 || status == 403) throw new IOException("SteamGridDB rejected the API key.");
            if (status != 200) throw new IOException("SteamGridDB returned status " + status + ".");
            try (InputStream in = connection.getInputStream()) {
                JSONObject response = new JSONObject(new String(readLimited(in, 512 * 1024), StandardCharsets.UTF_8));
                if (!response.optBoolean("success")) throw new IOException("SteamGridDB did not confirm the request.");
                return response;
            }
        } finally {connection.disconnect();}
    }

    private boolean torboxTest(JSONObject input) throws Exception {
        String apiKey = input.optString("key").trim();
        if (apiKey.isEmpty()) apiKey = key();
        JSONObject result = endpoint("user/me", apiKey, null);
        int status = result.getInt("status");
        if (status == 401) throw new IOException("TorBox rejected the API key. Check it in Settings.");
        if (status != 200) throw new IOException("TorBox connection check returned HTTP " + status + ".");
        if (!new JSONObject(result.getString("text")).optBoolean("success"))
            throw new IOException("TorBox did not confirm the account.");
        return true;
    }

    private JSONObject torbox(JSONObject input) throws Exception {
        String path = input.getString("path");
        if (!path.equals("torrents/createtorrent") && !path.matches("torrents/mylist\\?id=[0-9]+&bypass_cache=true&files=true") &&
            !path.matches("torrents/requestdl\\?token=android&(?:torrent_id=[0-9]+&file_id=[0-9]+&zip_link=false&redirect=false)"))
            throw new IOException("Unsupported TorBox operation.");
        JSONObject response = endpoint(path, key(), input.optJSONObject("form"));
        if (path.startsWith("torrents/requestdl") && response.getInt("status") == 200) {
            JSONObject body = new JSONObject(response.getString("text"));
            String link = body.optString("data");
            if (body.optBoolean("success") && link.startsWith("https://")) {
                String ticket = UUID.randomUUID().toString();
                if (links.size() > 32) links.clear();
                links.put(ticket, link);
                body.put("data", "https://transfer.cartridge.invalid/" + ticket);
                response.put("text", body.toString());
            }
        }
        return response;
    }

    private JSONObject endpoint(String path, String apiKey, JSONObject form) throws Exception {
        if (apiKey.isEmpty()) throw new IOException("Enter your TorBox API key in Settings.");
        boolean creating = path.equals("torrents/createtorrent");
        if (creating && (form == null || form.has("magnet") == form.has("archiveUrl")))
            throw new IOException("Choose one torrent source.");
        boolean uploadFile = creating && form.has("archiveUrl");
        byte[] payload = null;
        if (uploadFile) {
            payload = manifest(form.getString("archiveUrl"));
            if (payload.length == 0) throw new IOException("Internet Archive supplied an empty torrent manifest.");
        } else if (creating) {
            String magnet = form.getString("magnet");
            if (!magnet.matches("(?i)^magnet:\\?xt=urn:btih:[a-z0-9]{32,40}(?:&[^\\r\\n]*)?$"))
                throw new IOException("Invalid magnet link.");
            payload = magnet.getBytes(StandardCharsets.UTF_8);
        }
        boolean token = path.startsWith("torrents/requestdl");
        URL address = new URL(TORBOX + (token ? path.replace("token=android&", "token=" + URLEncoder.encode(apiKey, "UTF-8") + "&") : path));
        HttpsURLConnection connection = connect(address);
        if (!token) connection.setRequestProperty("Authorization", "Bearer " + apiKey);
        try {
            if (payload != null) {
                String boundary = "Cartridge" + UUID.randomUUID();
                ByteArrayOutputStream prefix = new ByteArrayOutputStream();
                prefix.write(partHeader(boundary, "seed", false));
                prefix.write("3\r\n".getBytes(StandardCharsets.UTF_8));
                prefix.write(partHeader(boundary, "allow_zip", false));
                prefix.write("false\r\n".getBytes(StandardCharsets.UTF_8));
                prefix.write(partHeader(boundary, uploadFile ? "file" : "magnet", uploadFile));
                byte[] suffix = ("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8);
                connection.setRequestMethod("POST");
                connection.setDoOutput(true);
                connection.setFixedLengthStreamingMode(prefix.size() + payload.length + suffix.length);
                connection.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);
                try (OutputStream out = connection.getOutputStream()) {
                    prefix.writeTo(out);
                    out.write(payload);
                    out.write(suffix);
                }
            }
            int status = connection.getResponseCode();
            if (status >= 300 && status < 400) return new JSONObject().put("status",status).put("text","{}");
            try (InputStream in = status >= 400 ? connection.getErrorStream() : connection.getInputStream()) {
                return new JSONObject().put("status", status).put("text", in == null ? "{}" :
                    new String(readLimited(in, MAX_MANIFEST), StandardCharsets.UTF_8));
            }
        } catch (IOException error) {
            throw networkError(error,"TorBox");
        } finally { connection.disconnect(); }
    }

    private static byte[] partHeader(String boundary, String name, boolean file) {
        String end = file ? "\"; filename=\"archive.torrent\"\r\nContent-Type: application/x-bittorrent" : "\"";
        return ("--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + name + end + "\r\n\r\n").getBytes(StandardCharsets.UTF_8);
    }

    private static IOException networkError(IOException error, String service) {
        if (error instanceof UnknownHostException) return new IOException("Android could not resolve " + service + " (DNS).");
        if (error instanceof SocketTimeoutException) return new IOException(service + " did not respond in time.");
        if (error instanceof SSLException) return new IOException("Android could not establish a secure connection to " + service + ".");
        return new IOException("The connection to " + service + " ended before the response was complete.");
    }

    private JSONObject archiveJson(String input) throws Exception {
        URL url = new URL(input);
        boolean search = "/advancedsearch.php".equals(url.getPath()) && url.getQuery() != null && url.getQuery().length() < 4096;
        boolean detail = url.getPath().matches("/metadata/[A-Za-z0-9._-]{1,200}") && url.getQuery() == null;
        if (!"https".equals(url.getProtocol()) || !"archive.org".equals(url.getHost()) || url.getUserInfo() != null ||
            (url.getPort() != -1 && url.getPort() != 443) || (!search && !detail)) throw new IOException("Invalid Internet Archive request.");
        HttpsURLConnection connection = connect(url);
        connection.setConnectTimeout(15_000);
        connection.setReadTimeout(16_000);
        try {
            int status = connection.getResponseCode();
            if (status != 200) return new JSONObject().put("status", status).put("text", "{}");
            try (InputStream in = connection.getInputStream()) {
                String text = new String(readLimited(in, MAX_MANIFEST), StandardCharsets.UTF_8);
                return new JSONObject().put("status", status).put("text", detail ? compactArchiveListing(text) : text);
            }
        } finally { connection.disconnect(); }
    }

    private static String compactArchiveListing(String text) throws Exception {
        Object value = new JSONTokener(text).nextValue();
        if (!(value instanceof JSONObject listing)) return text;
        JSONArray files = listing.optJSONArray("files");
        if (files == null) return text;
        JSONArray compact = new JSONArray();
        String[] fields = {"name", "size", "source", "private", "licenseurl"};
        for (int i = 0; i < files.length(); i++) {
            JSONObject file = files.optJSONObject(i);
            if (file == null || !file.has("name")) continue;
            JSONObject entry = new JSONObject();
            for (String field : fields) {
                if (file.has(field)) entry.put(field,file.opt(field));
            }
            compact.put(entry);
        }
        return listing.put("files",compact).toString();
    }

    private byte[] manifest(String input) throws IOException {
        URL url = new URL(input);
        for (int attempt = 0; attempt < 5; attempt++) {
            String host = url.getHost().toLowerCase(Locale.ROOT);
            if (!url.getProtocol().equals("https") || url.getUserInfo() != null || (url.getPort() != -1 && url.getPort() != 443) ||
                (!host.equals("archive.org") && !host.endsWith(".archive.org")) || !url.getPath().endsWith(".torrent"))
                throw new IOException("Invalid Internet Archive torrent.");
            HttpsURLConnection connection = connect(url);
            int status;
            try {
                status = connection.getResponseCode();
                if (status >= 300 && status < 400 && connection.getHeaderField("Location") != null) {
                    url = new URL(url, connection.getHeaderField("Location"));
                    continue;
                }
                if (status == 200) {
                    try (InputStream in = connection.getInputStream()) { return readLimited(in, MAX_MANIFEST); }
                }
            } catch (IOException error) {
                throw networkError(error,"Internet Archive");
            } finally { connection.disconnect(); }
            throw new IOException("Internet Archive could not supply the torrent (HTTP " + status + ").");
        }
        throw new IOException("Internet Archive returned too many redirects.");
    }

    private JSONObject transfer(JSONObject input) throws Exception {
        String ticket = input.getString("ticket");
        String url = links.remove(ticket);
        if (url == null) throw new IOException("The TorBox transfer ticket expired.");
        boolean custom = input.has("destination");
        storage.download(input, new URL(url), downloadTree(input), false, custom);
        return new JSONObject();
    }

    private JSONObject transferArchive(JSONObject input) throws Exception {
        String identifier = input.getString("identifier");
        String path = input.getString("path");
        if (!identifier.matches("[A-Za-z0-9][A-Za-z0-9._-]{0,199}") ||
            path.length() > 4096 || path.indexOf('\\') >= 0 ||
            path.codePoints().anyMatch(Character::isISOControl)) throw new IOException("Invalid Archive file path.");
        Uri.Builder url = new Uri.Builder().scheme("https").authority("archive.org").appendPath("download").appendPath(identifier);
        for (String segment : path.split("/", -1)) {
            if (segment.isEmpty() || segment.equals(".") || segment.equals("..")) throw new IOException("Invalid Archive file path.");
            url.appendPath(segment);
        }
        JSONObject transfer = new JSONObject().put("id", input.getString("id")).put("name", path)
            .put("size", input.optLong("size", -1));
        storage.download(transfer, new URL(url.build().toString()), downloadTree(input), true, input.has("destination"));
        return new JSONObject();
    }

    private Uri downloadTree(JSONObject input) throws IOException {
        String value = input.optString("destination", prefs.getString("tree", ""));
        if (value.isEmpty()) throw new IOException("Choose a download folder in Settings.");
        Uri tree = Uri.parse(value);
        if (!"content".equals(tree.getScheme()) || !DocumentsContract.isTreeUri(tree) ||
            activity.getContentResolver().getPersistedUriPermissions().stream().noneMatch(permission ->
                permission.isReadPermission() && permission.isWritePermission() && permission.getUri().equals(tree)))
            throw new IOException("Android no longer grants access to the selected download folder.");
        return tree;
    }

    static HttpsURLConnection connect(URL address) throws IOException {
        HttpsURLConnection connection = (HttpsURLConnection)address.openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(20_000);
        connection.setReadTimeout(30_000);
        return connection;
    }

    private static byte[] readLimited(InputStream source, int limit) throws IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[64 * 1024];
        int count;
        while ((count = source.read(buffer)) != -1) {
            if (output.size() + count > limit) throw new IOException("The response exceeds the supported size.");
            output.write(buffer, 0, count);
        }
        return output.toByteArray();
    }
}
