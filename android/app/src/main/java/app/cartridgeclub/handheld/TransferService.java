package app.cartridgeclub.handheld;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

import org.json.JSONObject;
import java.io.IOException;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.CopyOnWriteArraySet;
import java.util.function.Consumer;

public final class TransferService extends Service {
    private static final String CHANNEL = "downloads";
    private static final int NOTICE = 42;
    private static final ExecutorService worker = Executors.newSingleThreadExecutor();
    private static final ConcurrentHashMap<String, Job> jobs = new ConcurrentHashMap<>();
    private static final java.util.Set<String> cancelled = ConcurrentHashMap.newKeySet();
    private static final CopyOnWriteArraySet<Consumer<String>> listeners = new CopyOnWriteArraySet<>();
    private static final record Job(String name, Work work, CompletableFuture<JSONObject> result) {}
    interface Work {JSONObject run(Storage storage) throws Exception;}
    private volatile Storage storage;
    private static volatile TransferService running;

    static JSONObject run(Context context, String id, String name, Work work) throws Exception {
        if (!id.equals(UUID.fromString(id).toString())) throw new IOException("Invalid download ID.");
        Job job = new Job(name,work,new CompletableFuture<>());
        if (jobs.putIfAbsent(id, job) != null) throw new IOException("This download is already running.");
        Intent start = new Intent(context,TransferService.class).putExtra("id",id);
        try {
            context.startForegroundService(start);
        } catch (RuntimeException error) {
            jobs.remove(id,job);
            throw new IOException("Open r Shop to start or resume this download.");
        }
        try {return job.result.get();}
        catch (ExecutionException error) {
            if (error.getCause() instanceof Exception cause) throw cause;
            throw new IOException("Transfer interrupted.");
        }
    }

    static void listen(Consumer<String> target) {listeners.add(target);}
    static void unlisten(Consumer<String> target) {listeners.remove(target);}
    static void cancel(String id) {
        if (!jobs.containsKey(id)) return;
        cancelled.add(id);
        var current=running;
        if(current!=null && current.storage!=null) current.storage.cancel(id);
    }
    static JSONObject status(Context context, String id) throws Exception {
        if (!id.equals(UUID.fromString(id).toString())) throw new IOException("Invalid download ID.");
        if (jobs.containsKey(id)) return new JSONObject().put("status","downloading");
        return new JSONObject(context.getSharedPreferences("transfer-results",MODE_PRIVATE).getString(id,"{}"));
    }
    static void acknowledge(Context context, String id) {
        context.getSharedPreferences("transfer-results",MODE_PRIVATE).edit().remove(id).apply();
    }

    @Override public IBinder onBind(Intent intent) {return null;}
    @Override public void onCreate() {
        super.onCreate();
        storage = new Storage(getApplicationContext(), this::progress);
        running = this;
        getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel(CHANNEL,"r Shop downloads",NotificationManager.IMPORTANCE_LOW));
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String id = intent == null ? "" : intent.getStringExtra("id");
        Job job = id == null ? null : jobs.get(id);
        Notification notification = notice(job == null ? "r Shop download" : job.name,-1,"Downloading");
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTICE,notification,ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        else startForeground(NOTICE,notification);
        if (job == null) {stopSelf(startId);return START_NOT_STICKY;}
        worker.execute(()->{
            try {
                if (cancelled.contains(id)) storage.cancel(id);
                JSONObject result = job.work.run(storage);
                remember(id,"complete",result);
                job.result.complete(result);
            } catch (Exception error) {
                try {remember(id,"failed",new JSONObject());} catch (Exception ignored) {}
                job.result.completeExceptionally(error);
            } finally {
                cancelled.remove(id);
                jobs.remove(id,job);
                if (jobs.isEmpty()) stopSelf(startId);
            }
        });
        return START_NOT_STICKY;
    }

    private void remember(String id,String state,JSONObject result) throws Exception {
        var prefs = getSharedPreferences("transfer-results",MODE_PRIVATE);
        var edit = prefs.edit();
        if (prefs.getAll().size()>150) edit.clear();
        edit.putString(id,new JSONObject().put("status",state).put("result",result).toString()).commit();
    }

    private void progress(String data) {
        for (var listener : listeners) listener.accept(data);
        try {
            var event = new JSONObject(data);
            var job = jobs.get(event.getString("id"));
            if (job==null) return;
            var phase = event.optString("status").equals("extracting") ? "Extracting" : "Downloading";
            getSystemService(NotificationManager.class).notify(NOTICE,notice(job.name,event.optDouble("progress",-1),phase));
        } catch (Exception ignored) {}
    }

    private Notification notice(String title,double progress,String phase) {
        Intent open = new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return new Notification.Builder(this,CHANNEL).setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle(title).setContentText(phase).setOngoing(true).setOnlyAlertOnce(true)
            .setContentIntent(PendingIntent.getActivity(this,0,open,PendingIntent.FLAG_IMMUTABLE))
            .setProgress(100,progress<0 ? 0 : (int)(Math.min(1,progress)*100),progress<0).build();
    }

    @Override public void onTimeout(int startId,int type) {storage.close();stopSelf();}
    @Override public void onDestroy() {
        if (running==this) running=null;
        storage.close();
        super.onDestroy();
    }
}
