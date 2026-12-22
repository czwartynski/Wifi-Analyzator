package pl.wifianalizator;

import android.Manifest;
import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.net.TrafficStats;
import android.net.Uri;
import android.net.wifi.ScanResult;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Okno z tym samym interfejsem co na komputerze; dane pochodzą z WifiManager. */
public class MainActivity extends Activity {
    private static final int REQUEST = 1;
    private static final int PICK = 2;
    private static final int SAVE = 3;
    private byte[] pendingFile;
    private ValueCallback<Uri[]> picker;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final List<Integer> waiting = new ArrayList<Integer>();
    private WebView web;
    private WifiManager wifi;
    private boolean asked;
    private boolean scanning;

    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) { finishScan(); }
    };
    private final Runnable timeout = new Runnable() {
        @Override public void run() { finishScan(); }
    };

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        wifi = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        registerReceiver(receiver, new IntentFilter(WifiManager.SCAN_RESULTS_AVAILABLE_ACTION));
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true); // zapis mapy zasięgu
        web.getSettings().setBlockNetworkLoads(true);
        web.setWebChromeClient(new Chrome());
        web.addJavascriptInterface(new Bridge(), "Android");
        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
    }

    @Override protected void onDestroy() {
        main.removeCallbacksAndMessages(null);
        unregisterReceiver(receiver);
        web.destroy();
        super.onDestroy();
    }

    @Override protected void onPause() { super.onPause(); web.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); }

    @Override public void onBackPressed() {
        web.evaluateJavascript("window.closeDetail && closeDetail()", new ValueCallback<String>() {
            @Override public void onReceiveValue(String closed) { if (!"true".equals(closed)) finish(); }
        });
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) { beginScan(); }

    private boolean allowed() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean locationOn() {
        LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 28) return lm.isLocationEnabled();
        return lm.isProviderEnabled(LocationManager.GPS_PROVIDER) || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
    }

    private void requestScan() {
        if (!allowed() && !asked) {
            asked = true;
            requestPermissions(new String[] {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQUEST);
            return; // ciąg dalszy w onRequestPermissionsResult
        }
        beginScan();
    }

    @SuppressWarnings("deprecation")
    private void beginScan() {
        if (scanning) return;
        if (!wifi.isWifiEnabled() && !wifi.isScanAlwaysAvailable()) { reply(null, "off", "Wi-Fi jest wyłączone. Włącz je i skanuj ponownie."); return; }
        if (!allowed()) { reply(null, "location", "Android pokazuje sieci Wi-Fi tylko po zgodzie na dokładną lokalizację. Nadaj ją w ustawieniach aplikacji."); return; }
        if (!locationOn()) { reply(null, "location", "Android ukrywa sieci Wi-Fi, gdy lokalizacja w telefonie jest wyłączona. Włącz ją i skanuj ponownie."); return; }
        scanning = true;
        // false = limit systemu (4 skany na 2 minuty); wtedy pokazujemy ostatnie wyniki.
        if (wifi.startScan()) main.postDelayed(timeout, 10000);
        else finishScan();
    }

    private void finishScan() {
        if (!scanning) return;
        scanning = false;
        main.removeCallbacks(timeout);
        try {
            JSONArray list = new JSONArray();
            for (ScanResult r : wifi.getScanResults()) list.put(toJson(r));
            reply(list, null, null);
        } catch (SecurityException e) {
            reply(null, "location", "Android odmówił dostępu do listy sieci. Sprawdź zgodę na lokalizację.");
        } catch (JSONException | RuntimeException e) {
            reply(null, "system", "Nie udało się odczytać listy sieci.");
        }
    }

    @SuppressWarnings("deprecation")
    private static JSONObject toJson(ScanResult r) throws JSONException {
        JSONObject o = new JSONObject();
        o.put("ssid", r.SSID == null ? "" : r.SSID);
        o.put("bssid", r.BSSID);
        o.put("rssi", r.level);
        o.put("freq", r.frequency);
        o.put("age", Math.max(0, SystemClock.elapsedRealtime() - r.timestamp / 1000)); // wiek pomiaru w ms
        int[] widths = {20, 40, 80, 160, 160, 320};
        if (r.channelWidth >= 0 && r.channelWidth < widths.length) o.put("width", widths[r.channelWidth]);
        if (r.centerFreq0 > 0) o.put("centerFreq", r.channelWidth == ScanResult.CHANNEL_WIDTH_160MHZ && r.centerFreq1 > 0 ? r.centerFreq1 : r.centerFreq0);
        String caps = r.capabilities == null ? "" : r.capabilities;
        o.put("privacy", caps.contains("WEP") || caps.contains("WPA") || caps.contains("RSN") || caps.contains("SAE") || caps.contains("WAPI") || caps.contains("OSEN"));
        o.put("caps", caps);
        if (Build.VERSION.SDK_INT >= 30) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            for (ScanResult.InformationElement e : r.getInformationElements()) {
                ByteBuffer b = e.getBytes();
                byte[] data = new byte[b.remaining()];
                b.get(data);
                boolean ext = e.getId() == 255;
                int len = data.length + (ext ? 1 : 0);
                if (len > 255) continue;
                out.write(e.getId());
                out.write(len);
                if (ext) out.write(e.getIdExt());
                out.write(data, 0, data.length);
            }
            o.put("ie", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
        }
        return o;
    }

    private void reply(JSONArray networks, String code, String message) {
        try {
            JSONObject o = new JSONObject();
            o.put("networks", networks == null ? new JSONArray() : networks);
            o.put("error", code == null ? JSONObject.NULL : new JSONObject().put("code", code).put("message", message));
            for (int id : waiting) resolve(id, o);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        waiting.clear();
    }

    private void resolve(int id, JSONObject value) {
        web.evaluateJavascript("__reply(" + id + "," + JSONObject.quote(value.toString()) + ")", null);
    }

    @SuppressWarnings("deprecation")
    private JSONObject readTraffic() throws JSONException {
        JSONObject o = new JSONObject();
        long rx = TrafficStats.getTotalRxBytes() - Math.max(0, TrafficStats.getMobileRxBytes());
        long tx = TrafficStats.getTotalTxBytes() - Math.max(0, TrafficStats.getMobileTxBytes());
        o.put("iface", "wifi").put("rx", Math.max(0, rx)).put("tx", Math.max(0, tx)).put("link", JSONObject.NULL);
        WifiInfo info = wifi.getConnectionInfo();
        if (info != null && info.getNetworkId() != -1 && info.getBSSID() != null) {
            String ssid = info.getSSID();
            if (ssid == null || ssid.equals("<unknown ssid>")) ssid = "";
            else if (ssid.length() > 1 && ssid.startsWith("\"") && ssid.endsWith("\"")) ssid = ssid.substring(1, ssid.length() - 1);
            JSONObject link = new JSONObject().put("ssid", ssid).put("bssid", info.getBSSID()).put("txRate", Math.max(0, info.getLinkSpeed())).put("rssi", info.getRssi());
            if (Build.VERSION.SDK_INT >= 29 && info.getRxLinkSpeedMbps() > 0) link.put("rxRate", info.getRxLinkSpeedMbps());
            o.put("link", link);
        }
        return o;
    }

    private void openLocationSettings() {
        startActivity(allowed() ? new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)
            : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (code == SAVE) { writeFile(result == RESULT_OK && data != null ? data.getData() : null); return; }
        if (code != PICK) { super.onActivityResult(code, result, data); return; }
        if (picker != null) picker.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        picker = null;
    }

    private void toast(String text) { android.widget.Toast.makeText(this, text, android.widget.Toast.LENGTH_LONG).show(); }

    private void writeFile(Uri uri) {
        byte[] data = pendingFile;
        pendingFile = null;
        if (uri == null || data == null) return;
        try {
            java.io.OutputStream out = getContentResolver().openOutputStream(uri);
            try { out.write(data); } finally { out.close(); }
            toast("Plik zapisany.");
        } catch (Exception e) { toast("Nie udało się zapisać pliku."); }
    }

    private WebView printing; // trzymane, dopóki system składa dokument

    private void printHtml(final String name, String html) {
        printing = new WebView(this);
        printing.getSettings().setJavaScriptEnabled(false);
        printing.getSettings().setBlockNetworkLoads(true);
        printing.setWebViewClient(new android.webkit.WebViewClient() {
            private boolean done;
            @Override public void onPageFinished(WebView view, String url) {
                if (done) return;
                done = true;
                android.print.PrintManager pm = (android.print.PrintManager) getSystemService(Context.PRINT_SERVICE);
                if (pm == null) { toast("Ten telefon nie obsługuje zapisu do PDF."); return; }
                pm.print(name, view.createPrintDocumentAdapter(name), new android.print.PrintAttributes.Builder().setMediaSize(android.print.PrintAttributes.MediaSize.ISO_A4).build());
            }
        });
        printing.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
    }

    /** Test połączenia (target) albo lista urządzeń (target == null) w osobnym wątku. */
    @SuppressWarnings("deprecation")
    private void work(final int id, final String target, final int count) {
        final android.net.DhcpInfo dhcp = wifi.getDhcpInfo();
        final WifiInfo info = wifi.getConnectionInfo();
        final String ssid = info == null || info.getSSID() == null ? "" : info.getSSID();
        new Thread() { @Override public void run() {
            JSONObject o;
            try {
                o = "#info".equals(target) ? Lan.info(dhcp) : "#router".equals(target) ? Lan.routerCheck(dhcp) : target == null ? Lan.devices(dhcp, ssid) : Lan.ping("router".equals(target) ? Lan.gateway(dhcp) : "1.1.1.1", count);
            } catch (Exception e) {
                o = new JSONObject();
                try { o.put("error", "Nie udało się sprawdzić sieci.").put("devices", new JSONArray()).put("sent", 0).put("times", new JSONArray()); } catch (JSONException ignored) { }
            }
            final JSONObject result = o;
            main.post(new Runnable() { @Override public void run() { if (!isDestroyed()) resolve(id, result); } });
        } }.start();
    }

    /** Wybór obrazu z planem oraz okna potwierdzeń. */
    private final class Chrome extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (picker != null) picker.onReceiveValue(null);
            picker = callback;
            String[] types = params.getAcceptTypes();
            boolean images = types != null && types.length > 0 && types[0] != null && types[0].startsWith("image");
            Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(images ? "image/*" : "*/*");
            try {
                startActivityForResult(i, PICK);
                return true;
            } catch (android.content.ActivityNotFoundException e) {
                picker = null;
                return false;
            }
        }
    }

    /** Metody wołane z JavaScriptu w osobnym wątku, dlatego praca przechodzi na wątek główny. */
    private final class Bridge {
        @JavascriptInterface public void scan(final int id) {
            main.post(new Runnable() { @Override public void run() { waiting.add(id); requestScan(); } });
        }
        @JavascriptInterface public String traffic() {
            try { return readTraffic().toString(); } catch (JSONException e) { return "null"; }
        }
        @JavascriptInterface public void openSettings() {
            main.post(new Runnable() { @Override public void run() { openLocationSettings(); } });
        }
        @JavascriptInterface public void devices(int id) { work(id, null, 0); }
        @JavascriptInterface public void networkInfo(int id) { work(id, "#info", 0); }
        @JavascriptInterface public void routerCheck(int id) { work(id, "#router", 0); }
        @JavascriptInterface public void ping(int id, String target, int count) { work(id, target, Math.max(1, Math.min(30, count))); }
        @JavascriptInterface public void printReport(final String name, final String html) {
            main.post(new Runnable() { @Override public void run() { printHtml(name, html); } });
        }
        @JavascriptInterface public void saveFile(final String name, final String mime, String base64) {
            final byte[] data = Base64.decode(base64, Base64.DEFAULT);
            main.post(new Runnable() { @Override public void run() {
                pendingFile = data;
                try {
                    startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE, name), SAVE);
                } catch (android.content.ActivityNotFoundException e) { toast("Brak aplikacji do zapisywania plików."); }
            } });
        }
    }
}
