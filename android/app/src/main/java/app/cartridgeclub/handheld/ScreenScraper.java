package app.cartridgeclub.handheld;

import android.net.Uri;
import android.webkit.WebResourceResponse;
import org.json.JSONArray;
import org.json.JSONObject;
import javax.net.ssl.HttpsURLConnection;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Locale;

final class ScreenScraper {
    private static final String[] FIELDS = {"devid","devpassword","ssid","sspassword"};
    private static final java.util.List<String> MEDIA = Arrays.asList("box-2d","box-3d","ss","sstitle");
    private static final java.util.List<String> HOSTS = Arrays.asList("api.screenscraper.fr","www.screenscraper.fr","screenscraper.fr");
    private static final String PREFIX = "https://appassets.androidplatform.net/screen-art/";
    private long blockedUntil;

    static JSONObject credentials(JSONObject input) throws Exception {
        JSONObject result = new JSONObject();
        for (String field:FIELDS) {
            String value = input.getString(field).trim();
            if (value.isEmpty() || value.length()>160 || value.codePoints().anyMatch(Character::isISOControl))
                throw new IOException("Enter all four ScreenScraper credentials.");
            result.put(field,value);
        }
        return result;
    }

    synchronized void validate(JSONObject auth) throws Exception {
        blockedUntil=0;
        JSONObject account = json("ssuserInfos",auth,new String[0]).optJSONObject("ssuser");
        if (account == null || account.optString("id").trim().isEmpty()) throw new IOException("ScreenScraper did not recognize the account.");
    }

    synchronized JSONObject lookup(JSONObject auth,int system,String title) throws Exception {
        if (system<=0 || system>400 || title.trim().isEmpty() || title.length()>120) throw new IOException("Invalid artwork request.");
        JSONArray games=json("jeuRecherche",auth,new String[]{"systemeid",String.valueOf(system),"recherche",title}).optJSONArray("jeux");
        JSONObject match=null;
        String normalized=normalize(title);
        if (games!=null) for (int i=0;i<games.length();i++) {
            JSONObject game=games.optJSONObject(i);
            if (game==null || game.optJSONObject("systeme")==null || game.optJSONObject("systeme").optInt("id")!=system) continue;
            JSONArray names=game.optJSONArray("noms");
            if (names==null) continue;
            for (int j=0;j<names.length();j++) {
                JSONObject name=names.optJSONObject(j);
                if (name==null || !normalize(name.optString("text")).equals(normalized)) continue;
                if (match!=null && match.optLong("id")!=game.optLong("id")) return new JSONObject();
                match=game;
                break;
            }
        }
        if (match==null || match.optLong("id")<=0) return new JSONObject();
        String gameId=String.valueOf(match.getLong("id"));
        JSONArray rows=match.optJSONArray("medias");
        if (rows==null || rows.length()==0) {
            JSONObject details=json("jeuInfos",auth,new String[]{"systemeid",String.valueOf(system),"gameid",gameId}).optJSONObject("jeu");
            rows=details!=null ? details.optJSONArray("medias") : null;
        }
        JSONObject result=new JSONObject();
        if (rows==null) return result;
        var choices=new ArrayList<Media>();
        for (int i=0;i<rows.length();i++) {
            JSONObject row=rows.optJSONObject(i);
            if (row==null) continue;
            String type=row.optString("type").toLowerCase(Locale.ROOT);
            if (!MEDIA.contains(type)) continue;
            Uri uri=Uri.parse(row.optString("url"));
            String reference="https".equals(uri.getScheme()) && uri.getHost()!=null && HOSTS.contains(uri.getHost()) ? uri.getQueryParameter("media") : null;
            if (reference==null || !reference.matches("[a-z0-9_()-]{1,60}") || !reference.split("\\(",2)[0].equals(type)) reference=type;
            choices.add(new Media(type,reference,row.optString("region")));
        }
        choices.sort(java.util.Comparator.comparingInt((Media choice) -> switch(choice.type) {
            case "box-2d","ss" -> 0;
            default -> 1;
        }).thenComparingInt(choice -> "wor".equals(choice.region) ? 0 : "us".equals(choice.region) ? 1 : 2));
        for (Media choice:choices) {
            String variant=choice.type.startsWith("box-") ? "artwork" : "screenshot";
            if (!result.has(variant)) result.put(variant,PREFIX+system+"/"+gameId+"/"+choice.reference);
        }
        return result;
    }

    private record Media(String type,String reference,String region) {}

    synchronized WebResourceResponse image(JSONObject auth, String system, String game, String media) throws Exception {
        HttpsURLConnection http=open("mediaJeu",auth,new String[]{"systemeid",system,"jeuid",game,"media",media});
        try {
            if (status(http)!=200) return null;
            String mime=http.getContentType();
            if (!"image/png".equals(mime) && !"image/jpeg".equals(mime) && !"image/webp".equals(mime)) return null;
            try (InputStream input=http.getInputStream()) {
                return new WebResourceResponse(mime,null,200,"OK",Collections.singletonMap("Cache-Control","private, max-age=86400"),
                    new ByteArrayInputStream(NativeBridge.readLimited(input,4*1024*1024)));
            }
        } finally { http.disconnect(); }
    }

    private static String normalize(String title) {
        return java.text.Normalizer.normalize(title,java.text.Normalizer.Form.NFKD).replaceAll("\\p{M}","")
            .toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]+"," ").trim();
    }

    private JSONObject json(String method,JSONObject auth,String[] params) throws Exception {
        HttpsURLConnection http=open(method,auth,params);
        try {
            if (status(http)==404) return new JSONObject();
            try (InputStream input=http.getInputStream()) {
                JSONObject parsed=new JSONObject(new String(NativeBridge.readLimited(input,1024*1024),StandardCharsets.UTF_8));
                JSONObject response=parsed.optJSONObject("response");
                return response!=null ? response : new JSONObject();
            }
        } finally { http.disconnect(); }
    }

    private HttpsURLConnection open(String method,JSONObject auth,String[] params) throws Exception {
        if (System.currentTimeMillis()<blockedUntil) throw new IOException("ScreenScraper is rate limited. Try again later.");
        Uri.Builder url=new Uri.Builder().scheme("https").authority("api.screenscraper.fr").appendPath("api2").appendPath(method+".php")
            .appendQueryParameter("softname","rShop").appendQueryParameter("output","json");
        for (String field:FIELDS) url.appendQueryParameter(field,auth.getString(field));
        for (int i=0;i<params.length;i+=2) url.appendQueryParameter(params[i],params[i+1]);
        HttpsURLConnection http=NativeBridge.connect(new URL(url.build().toString()));
        http.setConnectTimeout(6000);
        http.setReadTimeout(7000);
        return http;
    }

    private int status(HttpsURLConnection http) throws Exception {
        int status=http.getResponseCode();
        if (status==429 || status==430 || status==431) {
            blockedUntil=System.currentTimeMillis()+(status==429 ? 60_000 : 3_600_000);
            throw new IOException("ScreenScraper is rate limited. Try again later.");
        }
        if (status==401 || status==403) throw new IOException("ScreenScraper rejected the credentials or account access.");
        if (status!=200 && status!=404) throw new IOException("ScreenScraper returned status "+status+".");
        return status;
    }
}
