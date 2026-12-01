package app.cartridgeclub.handheld;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.LinkedHashMap;
import java.util.Collections;
import java.util.stream.Collectors;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;

final class DeviceLibrary {
    private static final String STORE = "local-library";
    private static final int LIMIT = 1500;
    private static final Map<String,String> SYSTEMS = new LinkedHashMap<>();
    static {
        String[][] formats = {
            {"nes","NES"},{"sfc","SNES"},{"smc","SNES"},{"z64","N64"},{"n64","N64"},{"v64","N64"},
            {"gba","GBA"},{"gb","Game Boy"},{"gbc","GBC"},{"nds","DS"},{"3ds","3DS"},{"cia","3DS"},
            {"gcm","GameCube"},{"wbfs","Wii"},{"rvz","GameCube / Wii"},{"chd","Disc"},{"cue","Disc"},
            {"iso","Disc"},{"m3u","Disc"},{"p8","PICO-8"},{"md","Mega Drive"},{"gen","Mega Drive"},
            {"cso","PSP"},{"pce","TurboGrafx-16"},{"xci","Switch"},{"nsp","Switch"},
        };
        for (String[] format : formats) SYSTEMS.put(format[0],format[1]);
    }
    private final MainActivity activity;
    private Map<String,JSONObject> entries = Collections.emptyMap();

    DeviceLibrary(MainActivity activity) {this.activity=activity;}

    static void record(Context context, JSONObject result, JSONObject source) {
        try {
            var record = new JSONObject(result.toString())
                .put("serverId",source.optString("entry")).put("system",source.optString("system"));
            context.getSharedPreferences(STORE,Context.MODE_PRIVATE).edit()
                .putString(result.getString("uri"),record.toString()).apply();
        } catch (Exception ignored) {}
    }
    private static String extension(String name) {
        int dot=name.lastIndexOf('.');
        return dot<0 ? "" : name.substring(dot+1).toLowerCase(Locale.ROOT);
    }

    synchronized JSONObject list(String root) throws Exception {
        Map<String,JSONObject> found = new LinkedHashMap<>();
        var resolver = activity.getContentResolver();
        var permitted = resolver.getPersistedUriPermissions().stream().filter(permission->permission.isReadPermission())
            .map(permission->permission.getUri().toString()).collect(Collectors.toList());
        var records = activity.getSharedPreferences(STORE,Context.MODE_PRIVATE).getAll();
        for (var raw : records.values()) {
            try {
                JSONObject recorded = new JSONObject((String)raw);
                String tree = recorded.getString("tree");
                if (!permitted.contains(tree)) continue;
                Uri uri=Uri.parse(recorded.getString("uri"));
                if (recorded.optBoolean("folder")) scan(Uri.parse(tree),uri,recorded.optString("serverId"),found,0);
                else {
                    try (Cursor cursor=resolver.query(uri,new String[]{DocumentsContract.Document.COLUMN_DISPLAY_NAME},null,null,null)) {
                        if (cursor!=null && cursor.moveToFirst()) insert(found,uri,cursor.getString(0),recorded.optString("serverId"),recorded.optString("system"));
                    }
                }
            } catch (Exception ignored) {}
        }
        if (!root.isEmpty() && permitted.contains(root)) {
            Uri tree=Uri.parse(root);
            scan(tree,DocumentsContract.buildDocumentUriUsingTree(tree,DocumentsContract.getTreeDocumentId(tree)),"",found,0);
        }
        entries=found;
        JSONArray items = new JSONArray();
        for (var entry : entries.values()) {
            JSONObject visible=new JSONObject(entry.toString());
            visible.remove("uri");
            items.put(visible);
        }
        return new JSONObject().put("items",items).put("limited",found.size()>=LIMIT);
    }
    private void scan(Uri tree,Uri parent,String serverId,Map<String,JSONObject> found,int depth) throws Exception {
        if (depth>10 || found.size()>=LIMIT) return;
        var children=DocumentsContract.buildChildDocumentsUriUsingTree(tree,DocumentsContract.getDocumentId(parent));
        String[] columns={DocumentsContract.Document.COLUMN_DOCUMENT_ID,DocumentsContract.Document.COLUMN_DISPLAY_NAME,DocumentsContract.Document.COLUMN_MIME_TYPE};
        try (Cursor cursor=activity.getContentResolver().query(children,columns,null,null,null)) {
            if (cursor==null) return;
            while(found.size()<LIMIT && cursor.moveToNext()) {
                Uri uri=DocumentsContract.buildDocumentUriUsingTree(tree,cursor.getString(0));
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(cursor.getString(2))) scan(tree,uri,serverId,found,depth+1);
                else insert(found,uri,cursor.getString(1),serverId,"");
            }
        }
    }
    private static void insert(Map<String,JSONObject> items,Uri uri,String name,String serverId,String label) throws Exception {
        if (name==null || name.startsWith(".") || items.size()>=LIMIT) return;
        String suffix=extension(name);
        String system=SYSTEMS.get(suffix);
        if (system==null && !serverId.isEmpty() && !label.isEmpty() && (suffix.equals("zip") || suffix.equals("7z"))) system=label;
        if (system==null && name.toLowerCase(Locale.ROOT).endsWith(".p8.png")) system="PICO-8";
        if (system==null) return;
        String id=UUID.nameUUIDFromBytes(uri.toString().getBytes(StandardCharsets.UTF_8)).toString();
        items.putIfAbsent(id,new JSONObject().put("id",id).put("name",name).put("system",system)
            .put("serverId",serverId).put("uri",uri.toString()));
    }

    void open(String id) throws Exception {
        JSONObject entry;
        synchronized(this) {entry=entries.get(id);}
        if (entry==null) throw new IOException("Refresh On this device and select the file again.");
        Uri uri=Uri.parse(entry.getString("uri"));
        Intent view=new Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/octet-stream");
        view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        view.setClipData(ClipData.newRawUri("Game file",uri));
        CompletableFuture<Void> opened = new CompletableFuture<>();
        activity.runOnUiThread(()->{
            try {
                if ("DS".equals(entry.optString("system"))) {
                    Intent melon = new Intent(view).setClassName("me.magnum.melonds","me.magnum.melonds.ui.emulator.EmulatorActivity");
                    try {activity.startActivity(melon);opened.complete(null);return;}
                    catch (ActivityNotFoundException | SecurityException ignored) {}
                }
                if (view.resolveActivity(activity.getPackageManager())==null) throw new ActivityNotFoundException();
                activity.startActivity(Intent.createChooser(view,"Open in emulator"));
                opened.complete(null);
            } catch (RuntimeException error) {opened.completeExceptionally(new IOException("Install a compatible emulator to open this file."));}
        });
        try {opened.get(10,TimeUnit.SECONDS);}
        catch (ExecutionException error) {
            if (error.getCause() instanceof IOException issue) throw issue;
            throw error;
        }
    }
}
