package app.cartridgeclub.handheld;

import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import org.json.JSONArray;
import org.json.JSONObject;
import javax.net.ssl.HttpsURLConnection;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.regex.Pattern;

final class AppUpdater {
    private static final String RELEASES = "https://api.github.com/repositories/1476484232/releases?per_page=24";
    private static final long DAILY = 24 * 60 * 60 * 1000L;
    private static final long MAX_APK = 128L * 1024 * 1024;
    private static final Pattern TAG = Pattern.compile("alpha-(\\d{1,4})\\.(\\d{2})");
    private static final Pattern RELEASE_PATH = Pattern.compile("/[A-Za-z0-9-]{1,39}/[A-Za-z0-9_.-]{1,100}");
    private final MainActivity activity;
    private final SharedPreferences cache;

    AppUpdater(MainActivity activity) {
        this.activity = activity;
        cache = activity.getSharedPreferences("app-updates",0);
    }

    private static long number(String label) {
        var parsed = TAG.matcher(label);
        return parsed.matches() ? Long.parseLong(parsed.group(1))*100 + Long.parseLong(parsed.group(2)) : -1;
    }

    synchronized JSONObject check(boolean force) throws Exception {
        PackageInfo installed = activity.getPackageManager().getPackageInfo(activity.getPackageName(),0);
        String version = installed.versionName;
        long current = number("alpha-"+version.replaceFirst("-alpha$", ""));
        long now = System.currentTimeMillis();
        if (force || !cache.contains("last-check") || now-cache.getLong("last-check",0) >= DAILY || now < cache.getLong("last-check",0)) {
            HttpsURLConnection http = NativeBridge.connect(new URL(RELEASES));
            http.setConnectTimeout(7000);
            http.setReadTimeout(9000);
            http.setRequestProperty("Accept","application/vnd.github+json");
            JSONObject found = new JSONObject();
            try {
                if (http.getResponseCode() != 200) throw new IOException("GitHub update check failed. Try again later.");
                try (InputStream input = http.getInputStream()) {
                    JSONArray releases = new JSONArray(new String(NativeBridge.readLimited(input,2*1024*1024),StandardCharsets.UTF_8));
                    long newest = current;
                    for (int i=0;i<releases.length();i++) {
                        JSONObject release = releases.getJSONObject(i);
                        String tag = release.optString("tag_name");
                        long candidate = number(tag);
                        if (release.optBoolean("draft") || candidate <= newest) continue;
                        String filename = "r-Shop-Alpha-"+tag.substring(6)+".apk";
                        JSONArray assets = release.optJSONArray("assets");
                        if (assets == null) continue;
                        for (int j=0;j<assets.length();j++) {
                            JSONObject asset = assets.getJSONObject(j);
                            String url = asset.optString("browser_download_url");
                            String digest = asset.optString("digest");
                            long size = asset.optLong("size");
                            if (!filename.equals(asset.optString("name")) || !matchesAsset(url,tag,filename) ||
                                !digest.matches("sha256:[a-f0-9]{64}") || size <= 0 || size > MAX_APK) continue;
                            newest = candidate;
                            found = new JSONObject().put("tag",tag).put("url",url).put("size",size).put("digest",digest.substring(7));
                            break;
                        }
                    }
                }
            } finally { http.disconnect(); }
            cache.edit().putLong("last-check",now).putString("release",found.toString()).apply();
        }
        JSONObject candidate = new JSONObject(cache.getString("release","{}"));
        JSONObject result = new JSONObject().put("installed",version);
        if (number(candidate.optString("tag")) > current) result.put("available",candidate.getString("tag").substring(6));
        return result;
    }

    private static boolean matchesAsset(String url,String tag,String filename) {
        String origin = "https://github.com";
        String suffix = "/releases/download/"+tag+"/"+filename;
        if (!url.startsWith(origin+"/") || !url.endsWith(suffix)) return false;
        return RELEASE_PATH.matcher(url.substring(origin.length(),url.length()-suffix.length())).matches();
    }

    synchronized String install() throws Exception {
        if (!check(false).has("available")) throw new IOException("No update is available.");
        if (!activity.getPackageManager().canRequestPackageInstalls()) {
            activity.runOnUiThread(() -> activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES)
                .setData(Uri.parse("package:"+activity.getPackageName()))));
            return "permission";
        }
        JSONObject latest = new JSONObject(cache.getString("release","{}"));
        File directory = new File(activity.getCacheDir(),"updates");
        if (!directory.exists() && !directory.mkdirs()) throw new IOException("Could not prepare the update folder.");
        File apk = new File(directory,"update.apk");
        try {
            if (!apk.isFile() || !hash(apk).equals(latest.getString("digest"))) {
                try (FileOutputStream output = new FileOutputStream(apk)) {
                    download(new URL(latest.getString("url")),output,latest.getLong("size"));
                }
            }
            if (!hash(apk).equals(latest.getString("digest"))) throw new IOException("The update checksum did not match.");
            PackageManager manager = activity.getPackageManager();
            PackageInfo old = manager.getPackageInfo(activity.getPackageName(),PackageManager.GET_SIGNING_CERTIFICATES);
            PackageInfo update = manager.getPackageArchiveInfo(apk.getAbsolutePath(),PackageManager.GET_SIGNING_CERTIFICATES);
            if (update == null || !old.packageName.equals(update.packageName) ||
                update.getLongVersionCode() <= old.getLongVersionCode() || update.signingInfo == null || old.signingInfo == null ||
                !Arrays.equals(old.signingInfo.getApkContentsSigners(),update.signingInfo.getApkContentsSigners()))
                throw new IOException("This APK does not match the installed app or signing certificate.");
            Uri uri = FileProvider.getUriForFile(activity,activity.getPackageName()+".updates",apk);
            Intent open = new Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            activity.runOnUiThread(() -> activity.startActivity(open));
            return "installer";
        } catch (Exception failure) {
            apk.delete();
            throw failure;
        }
    }

    private static void download(URL url,FileOutputStream output,long size) throws Exception {
        for (int redirect=0;redirect<5;redirect++) {
            String host=url.getHost();
            if (!"https".equals(url.getProtocol()) || url.getUserInfo() != null || (url.getPort()!=-1 && url.getPort()!=443) ||
                !("github.com".equals(host) || "release-assets.githubusercontent.com".equals(host) || "objects.githubusercontent.com".equals(host)))
                throw new IOException("The update URL is outside GitHub.");
            HttpsURLConnection http = NativeBridge.connect(url);
            http.setConnectTimeout(10000);
            http.setReadTimeout(15000);
            try {
                int status=http.getResponseCode();
                if (status>=300 && status<400) {
                    String target=http.getHeaderField("Location");
                    if (target==null) break;
                    url=new URL(url,target);
                    continue;
                }
                if (status != 200) throw new IOException("GitHub could not deliver the update.");
                try (InputStream input=http.getInputStream()) {
                    byte[] buffer=new byte[32768];
                    long total=0;
                    int count;
                    while ((count=input.read(buffer))!=-1) {
                        total+=count;
                        if (total>size) throw new IOException("The update is larger than expected.");
                        output.write(buffer,0,count);
                    }
                    if (total!=size) throw new IOException("The update download was incomplete.");
                    return;
                }
            } finally { http.disconnect(); }
        }
        throw new IOException("GitHub redirected the update too many times.");
    }

    private static String hash(File apk) throws Exception {
        MessageDigest sha=MessageDigest.getInstance("SHA-256");
        try (FileInputStream input=new FileInputStream(apk)) {
            byte[] data=new byte[32768];
            int count;
            while ((count=input.read(data))!=-1) sha.update(data,0,count);
        }
        StringBuilder text=new StringBuilder(64);
        for (byte value:sha.digest()) text.append(Character.forDigit((value>>4)&15,16)).append(Character.forDigit(value&15,16));
        return text.toString();
    }
}
