package app.cartridgeclub.handheld;

import android.content.ContentResolver;
import android.content.Context;
import java.util.function.Consumer;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import org.apache.commons.compress.archivers.sevenz.SevenZArchiveEntry;
import org.apache.commons.compress.archivers.sevenz.SevenZFile;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Arrays;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import javax.net.ssl.HttpsURLConnection;

final class Storage {
    private static final String DIRECTORY = DocumentsContract.Document.MIME_TYPE_DIR;
    private static final long MAX_EXTRACTED = 32L * 1024 * 1024 * 1024;
    private static final Pattern RANGE = Pattern.compile("bytes (\\d+)-(\\d+)/(\\d+)");
    private final Context context;
    private final Consumer<String> events;
    private final ContentResolver resolver;
    private final Set<String> cancelled = ConcurrentHashMap.newKeySet();
    private final Map<String,HttpsURLConnection> transfers = new ConcurrentHashMap<>();
    private volatile boolean closed;

    Storage(Context context, Consumer<String> events) {
        this.context = context;
        this.events = events;
        resolver = context.getContentResolver();
    }

    void cancel(String id) {
        cancelled.add(id);
        HttpsURLConnection connection = transfers.get(id);
        if (connection != null) connection.disconnect();
    }
    void close() {
        closed = true;
        for (HttpsURLConnection connection : transfers.values()) connection.disconnect();
    }
    private void check(String id) throws IOException {
        if (closed || cancelled.contains(id) || Thread.currentThread().isInterrupted()) throw new IOException("Download cancelled.");
    }

    JSONObject download(JSONObject input, URL url, Uri tree, boolean archive, boolean customFolder) throws Exception {
        return download(input,url,tree,archive,customFolder,null);
    }

    JSONObject download(JSONObject input, URL url, Uri tree, boolean archive, boolean customFolder, String libraryToken) throws Exception {
        String id = input.getString("id");
        if (!id.equals(UUID.fromString(id).toString())) throw new IOException("Invalid download ID.");
        String folder = libraryToken != null ? (input.optBoolean("backup") ? "save-backups" : "library") :
            archive ? "archive" : input.getString("folder");
        String name = safeName(input.getString("name"));
        if (libraryToken == null && !archive && !Arrays.asList("nes","snes","n64","gc","wii","gba","nds","3ds","switch").contains(folder)) throw new IOException("Invalid console folder.");
        long expected = input.optLong("size", -1);
        File staging = new File(context.getNoBackupFilesDir(), "transfers");
        if (!staging.isDirectory() && !staging.mkdirs()) throw new IOException("Could not open the download staging folder.");
        File staged = new File(staging, id + ".part");
        File validator = new File(staging, id + ".etag");
        Uri created = null;
        boolean complete = false;
        try {
            check(id);
            downloadFile(id, url, staged, validator, expected, archive,libraryToken);
            check(id);
            Uri root = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
            Uri console = root;
            if (!customFolder) {
                console = findChild(tree, root, folder);
                if (console == null) console = create(root, DIRECTORY, folder);
                if (input.optBoolean("backup")) {
                    String version = input.getString("entry");
                    if (!version.matches("[a-f0-9]{32}")) throw new IOException("Invalid backup ID.");
                    Uri parent = console;
                    console = findChild(tree,parent,version);
                    if (console == null) console = create(parent,DIRECTORY,version);
                }
            }
            String extension = extension(name);
            if (input.optBoolean("extract") && (extension.equals("zip") || extension.equals("7z"))) {
                progress(id, "extracting", -1, -1);
                Set<String> allowed = new HashSet<>();
                JSONArray extensions = input.getJSONArray("extensions");
                for (int i = 0; i < extensions.length(); i++) allowed.add(extensions.getString(i));
                String title = name.substring(0, name.length() - extension.length() - 1);
                created = create(console, DIRECTORY, title.substring(0, Math.min(title.length(), 110)) + "-" + UUID.randomUUID().toString().substring(0, 8));
                if (extension.equals("zip")) unzip(id, staged, created, allowed);
                else unpackSeven(id, staged, created, allowed);
            } else {
                if (findChild(tree, console, name) != null) throw new IOException("A file with this name already exists.");
                created = create(console, "application/octet-stream", name);
                try (InputStream in = new java.io.FileInputStream(staged); OutputStream out = output(created)) {
                    copy(id, in::read, out, staged.length());
                }
            }
            check(id);
            complete = true;
            return new JSONObject().put("uri",created.toString()).put("tree",tree.toString()).put("name",name).put("folder",input.optBoolean("extract") && (extension.equals("zip") || extension.equals("7z")));
        } finally {
            if (!complete && created != null) {
                try { DocumentsContract.deleteDocument(resolver, created); }
                catch (Exception ignored) {}
            }
            if (complete || cancelled.contains(id)) {
                staged.delete();
                validator.delete();
            }
            cancelled.remove(id);
        }
    }

    private void downloadFile(String id, URL url, File staged, File validator, long expected, boolean archive, String libraryToken) throws Exception {
        String tag = "";
        if (validator.isFile() && validator.length() <= 1024) {
            try (FileInputStream in = new FileInputStream(validator)) {
                byte[] content = new byte[(int) validator.length()];
                new java.io.DataInputStream(in).readFully(content);
                tag = new String(content, StandardCharsets.UTF_8);
            }
        }
        long offset = tag.startsWith("\"") && tag.endsWith("\"") ? staged.length() : 0;
        for (int redirect = 0; redirect < 6; redirect++) {
            if (!"https".equals(url.getProtocol()) || url.getUserInfo() != null) throw new IOException("Invalid HTTPS download.");
            String host = url.getHost().toLowerCase(Locale.ROOT);
            if (archive && ((!host.equals("archive.org") && !host.endsWith(".archive.org")) ||
                (url.getPort() != -1 && url.getPort() != 443))) throw new IOException("Internet Archive sent an unsupported redirect.");
            HttpsURLConnection connection = NativeBridge.connect(url);
            if (libraryToken != null) connection.setRequestProperty("Authorization","Bearer " + libraryToken);
            connection.setRequestProperty("Accept-Encoding", "identity");
            if (offset > 0) {
                connection.setRequestProperty("Range", "bytes=" + offset + "-");
                connection.setRequestProperty("If-Range", tag);
            }
            transfers.put(id, connection);
            try {
                check(id);
                int status = connection.getResponseCode();
                String location = connection.getHeaderField("Location");
                if (archive && status >= 300 && status < 400 && location != null) {
                    url = new URL(url, location);
                    continue;
                }
                if (status == 416 && offset > 0) {
                    offset = 0;
                    continue;
                }
                if (status != 200 && status != 206) throw new IOException("The download server returned HTTP " + status + ".");
                long declared = connection.getContentLengthLong();
                long total;
                String responseTag = connection.getHeaderField("ETag");
                if (status == 206) {
                    String header = connection.getHeaderField("Content-Range");
                    var range = RANGE.matcher(header == null ? "" : header);
                    if (offset > 0 && !tag.equals(responseTag)) {
                        offset = 0;
                        continue;
                    }
                    if (offset <= 0 || !range.matches() || Long.parseLong(range.group(1)) != offset)
                        throw new IOException("The server returned an invalid resume range.");
                    total = Long.parseLong(range.group(3));
                    if (total <= offset || Long.parseLong(range.group(2)) != total - 1 ||
                        (declared >= 0 && declared != total - offset)) throw new IOException("The server returned an incomplete resume range.");
                } else {
                    offset = 0;
                    total = declared >= 0 ? declared : expected;
                }
                if (total > MAX_EXTRACTED || (expected >= 0 && total >= 0 && expected != total))
                    throw new IOException("The payload size differs from the file listing.");
                long time = android.os.SystemClock.elapsedRealtime();
                long lastBytes = offset;
                long bytes = offset;
                if (offset > 0) progress(id, "downloading", (double) offset / total, -1);
                try (RandomAccessFile out = new RandomAccessFile(staged, "rw")) {
                    if (offset == 0) {
                        out.setLength(0);
                        try (FileOutputStream marker = new FileOutputStream(validator)) {
                            if (responseTag != null) marker.write(responseTag.getBytes(StandardCharsets.UTF_8));
                        }
                    }
                    out.seek(offset);
                    try (InputStream in = connection.getInputStream()) {
                        byte[] buffer = new byte[64 * 1024];
                        int read;
                        while ((read = in.read(buffer)) != -1) {
                            check(id);
                            bytes += read;
                            if ((total >= 0 && bytes > total) || bytes > MAX_EXTRACTED) throw new IOException("The transfer exceeds the expected size.");
                            out.write(buffer, 0, read);
                            long now = android.os.SystemClock.elapsedRealtime();
                            if (now - time >= 300) {
                                progress(id, "downloading", total > 0 ? (double)bytes / total : -1, (bytes - lastBytes) * 1000 / (now - time));
                                time = now;
                                lastBytes = bytes;
                            }
                        }
                    }
                }
                if ((!archive && bytes == 0) || (total >= 0 && bytes != total) || (expected >= 0 && bytes != expected)) throw new IOException("The payload size differs from the file listing.");
                return;
            } finally {
                connection.disconnect();
                transfers.remove(id);
            }
        }
        throw new IOException("Internet Archive returned too many redirects.");
    }

    private void progress(String id, String state, double progress, long speed) throws Exception {
        JSONObject event = new JSONObject().put("id", id).put("status", state);
        if (progress >= 0) event.put("progress", progress);
        if (speed >= 0) event.put("speed", speed);
        events.accept(event.toString());
    }

    private void unzip(String id, File file, Uri folder, Set<String> allowed) throws Exception {
        Set<String> names = new HashSet<>();
        long total = 0;
        try (ZipFile zip = new ZipFile(file)) {
            var entries = zip.entries();
            while (entries.hasMoreElements()) {
                check(id);
                ZipEntry entry = entries.nextElement();
                if (entry.isDirectory() || !allowed.contains(extension(entry.getName()))) continue;
                total = checkEntry(names, total, entry.getName(), entry.getSize());
                Uri document = create(folder, "application/octet-stream", safeName(entry.getName()));
                try (InputStream in = zip.getInputStream(entry); OutputStream out = output(document)) {
                    copy(id, in::read, out, entry.getSize());
                }
            }
        }
        if (names.isEmpty()) throw new IOException("This ZIP has no supported ROM files.");
    }

    private void unpackSeven(String id, File file, Uri folder, Set<String> allowed) throws Exception {
        Set<String> names = new HashSet<>();
        long total = 0;
        try (SevenZFile archive = SevenZFile.builder().setFile(file).setMaxMemoryLimitKiB(256 * 1024).get()) {
            SevenZArchiveEntry entry;
            while ((entry = archive.getNextEntry()) != null) {
                check(id);
                if (entry.isDirectory() || !allowed.contains(extension(entry.getName()))) continue;
                total = checkEntry(names, total, entry.getName(), entry.getSize());
                Uri document = create(folder, "application/octet-stream", safeName(entry.getName()));
                try (OutputStream out = output(document)) {
                    copy(id, archive::read, out, entry.getSize());
                }
            }
        }
        if (names.isEmpty()) throw new IOException("This 7z archive has no supported ROM files.");
    }

    private static long checkEntry(Set<String> names, long total, String path, long size) throws IOException {
        String name = safeName(path).toLowerCase(Locale.ROOT);
        if (!names.add(name)) throw new IOException("The archive has conflicting ROM file names.");
        if (names.size() > 256 || size <= 0 || size > MAX_EXTRACTED - total) throw new IOException("The archive exceeds the supported extraction size.");
        return total + size;
    }

    @FunctionalInterface private interface Reader { int read(byte[] bytes, int offset, int length) throws IOException; }
    private void copy(String id, Reader in, OutputStream out, long length) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        long bytes = 0;
        int read;
        while ((read = in.read(buffer, 0, buffer.length)) != -1) {
            check(id);
            bytes += read;
            if (bytes > length) throw new IOException("The ROM exceeded its reported size.");
            out.write(buffer, 0, read);
        }
        if (bytes != length) throw new IOException("The ROM did not match its reported size.");
    }

    private Uri findChild(Uri tree, Uri parent, String name) throws IOException {
        String idKey = DocumentsContract.Document.COLUMN_DOCUMENT_ID;
        String nameKey = DocumentsContract.Document.COLUMN_DISPLAY_NAME;
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(parent));
        try (Cursor result = resolver.query(children, new String[]{idKey,nameKey}, null, null, null)) {
            if (result == null) throw new IOException("Android could not read your download folder.");
            while (result.moveToNext()) {
                if (name.equalsIgnoreCase(result.getString(1))) return DocumentsContract.buildDocumentUriUsingTree(tree,result.getString(0));
            }
        }
        return null;
    }

    private Uri create(Uri parent, String mime, String name) throws IOException {
        Uri uri = DocumentsContract.createDocument(resolver, parent, mime, name);
        if (uri == null) throw new IOException("Android could not create the destination.");
        return uri;
    }
    private OutputStream output(Uri file) throws IOException {
        OutputStream out = resolver.openOutputStream(file, "w");
        if (out == null) throw new IOException("Android could not write the ROM.");
        return out;
    }

    private static String extension(String file) {
        int dot = file.lastIndexOf('.');
        return dot < 0 ? "" : file.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    private static String safeName(String path) throws IOException {
        String normalized = path.replace('\\','/');
        String name = normalized.substring(normalized.lastIndexOf('/') + 1)
            .replaceAll("[<>:\"|?*\\p{Cntrl}]", "_").replaceAll("[. ]+$","");
        if (name.isEmpty() || name.length() > 180) throw new IOException("This file has an unsupported name.");
        return name;
    }
}
