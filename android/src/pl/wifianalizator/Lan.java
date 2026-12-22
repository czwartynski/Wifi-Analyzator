package pl.wifianalizator;

import android.net.DhcpInfo;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.io.InputStreamReader;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Urządzenia w sieci lokalnej i pomiar opóźnień. Android nie udostępnia adresów MAC innych urządzeń. */
final class Lan {
    private static final Pattern TIME = Pattern.compile("ttl=.*time[=<]\\s*([0-9.]+)\\s*ms", Pattern.CASE_INSENSITIVE);

    private Lan() { }

    // DhcpInfo trzyma adres w odwrotnej kolejności bajtów.
    private static String ip(int v) { return (v & 255) + "." + ((v >> 8) & 255) + "." + ((v >> 16) & 255) + "." + ((v >> 24) & 255); }

    private static final Pattern LOCAL = Pattern.compile("(10|192\\.168|169\\.254|172\\.(1[6-9]|2\\d|3[01])|100\\.(6[4-9]|[7-9]\\d|1[01]\\d|12[0-7]))\\..*");

    static boolean isLocal(String ip) { return LOCAL.matcher(ip).matches(); }

    static String gateway(DhcpInfo d) { return d == null || d.gateway == 0 ? null : ip(d.gateway); }

    static JSONObject ping(String host, int count) throws Exception {
        JSONObject o = new JSONObject().put("host", host == null ? JSONObject.NULL : host).put("sent", host == null ? 0 : count);
        JSONArray times = new JSONArray();
        if (host != null) {
            Process p = new ProcessBuilder("/system/bin/ping", "-n", "-c", String.valueOf(count), "-i", "0.5", "-W", "1", "-w", String.valueOf(count / 2 + 4), host).redirectErrorStream(true).start();
            try {
                BufferedReader in = new BufferedReader(new InputStreamReader(p.getInputStream(), "UTF-8"));
                for (String line; (line = in.readLine()) != null;) {
                    Matcher m = TIME.matcher(line);
                    if (m.find() && times.length() < count) times.put(Double.parseDouble(m.group(1)));
                }
            } finally { p.destroy(); }
        }
        return o.put("times", times);
    }

    static JSONObject devices(DhcpInfo d, String ssid) throws Exception {
        JSONArray list = new JSONArray();
        JSONObject o = new JSONObject().put("devices", list);
        final String gw = gateway(d);
        if (gw == null || d.ipAddress == 0) return o.put("error", "Brak połączenia z siecią Wi-Fi.");
        final String self = ip(d.ipAddress), net = self.substring(0, self.lastIndexOf('.') + 1);
        if (!isLocal(self)) return o.put("error", "Telefon ma publiczny adres IP, więc nie sprawdzam sąsiednich adresów. To nie jest sieć domowa.");
        ExecutorService pool = Executors.newFixedThreadPool(48);
        List<Future<String[]>> jobs = new ArrayList<Future<String[]>>();
        for (int i = 1; i < 255; i++) {
            final String host = net + i;
            if (host.equals(self)) continue;
            jobs.add(pool.submit(new Callable<String[]>() { @Override public String[] call() {
                try {
                    if (!InetAddress.getByName(host).isReachable(900)) return null;
                } catch (Exception e) { return null; }
                String name = name(host, host, 5353);
                return new String[] {host, name != null ? name : name(host, gw, 53)};
            } }));
        }
        pool.shutdown();
        for (Future<String[]> j : jobs) {
            String[] r = j.get();
            if (r != null) list.put(new JSONObject().put("ip", r[0]).put("mac", JSONObject.NULL).put("name", r[1] == null ? JSONObject.NULL : r[1]).put("self", false));
        }
        list.put(new JSONObject().put("ip", self).put("mac", JSONObject.NULL).put("name", android.os.Build.MODEL).put("self", true));
        return o.put("error", JSONObject.NULL).put("gateway", gw).put("key", gw + "|" + ssid).put("partial", false);
    }

    /** Router i DNS z ustawień połączenia. MAC routera jest na Androidzie niedostępny. */
    static JSONObject info(DhcpInfo d) throws JSONException {
        String gw = gateway(d);
        JSONArray dns = new JSONArray();
        if (d != null) for (int v : new int[] {d.dns1, d.dns2}) if (v != 0) dns.put(ip(v));
        return new JSONObject().put("gateway", gw == null ? JSONObject.NULL : gw).put("gatewayMac", JSONObject.NULL).put("same", new JSONArray()).put("dns", dns);
    }

    private static final int[] PORTS = {21, 22, 23, 80, 139, 443, 445, 7547, 8080, 8443};

    static JSONObject routerCheck(DhcpInfo d) throws Exception {
        String gw = gateway(d);
        JSONObject o = new JSONObject();
        if (gw == null) return o.put("error", "Brak połączenia z siecią Wi-Fi.");
        if (!isLocal(gw)) return o.put("error", "Adres routera nie należy do sieci lokalnej, więc go nie sprawdzam.");
        return check(gw, PORTS);
    }

    static JSONObject check(final String gw, int[] ports) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(ports.length + 1);
        List<Future<String>> jobs = new ArrayList<Future<String>>();
        for (final int port : ports) jobs.add(pool.submit(new Callable<String>() { @Override public String call() { return probe(gw, port); } }));
        Future<Boolean> up = pool.submit(new Callable<Boolean>() { @Override public Boolean call() { return upnp(gw); } });
        pool.shutdown();
        JSONObject states = new JSONObject();
        String http = null;
        for (int i = 0; i < ports.length; i++) {
            String s = jobs.get(i).get();
            states.put(String.valueOf(ports[i]), s);
            if (!s.equals("open") || (ports[i] != 80 && ports[i] != 8080)) continue;
            String p = panel(gw, ports[i]);
            if ("plain".equals(p) || http == null) http = p;
        }
        return new JSONObject().put("error", JSONObject.NULL).put("gateway", gw).put("ports", states).put("http", http == null ? JSONObject.NULL : http).put("upnp", up.get().booleanValue());
    }

    private static String probe(String host, int port) {
        java.net.Socket s = new java.net.Socket();
        try {
            s.connect(new java.net.InetSocketAddress(host, port), 1500);
            return "open";
        } catch (java.net.ConnectException e) {
            return String.valueOf(e.getMessage()).contains("ECONNREFUSED") || String.valueOf(e.getMessage()).contains("refused") ? "closed" : "silent";
        } catch (Exception e) { return "silent";
        } finally { try { s.close(); } catch (Exception ignored) { } }
    }

    /** Jedno zapytanie zwykłym gniazdem, bo Android blokuje HTTP w bibliotekach systemowych. */
    static String panel(String host, int port) {
        java.net.Socket s = new java.net.Socket();
        String head = "";
        try {
            s.connect(new java.net.InetSocketAddress(host, port), 1500);
            s.setSoTimeout(3000);
            s.getOutputStream().write(("GET / HTTP/1.1\r\nHost: " + host + "\r\nConnection: close\r\n\r\n").getBytes("US-ASCII"));
            byte[] b = new byte[4096];
            int n = 0;
            for (int k; n < b.length && !BLANK.matcher(head).find() && (k = s.getInputStream().read(b, n, b.length - n)) > 0;) { n += k; head = new String(b, 0, n, "ISO-8859-1"); }
        } catch (Exception e) { // liczy się to, co zdążyło przyjść
        } finally { try { s.close(); } catch (Exception ignored) { } }
        if (!head.startsWith("HTTP/")) return null;
        return Pattern.compile("^HTTP/\\S+ 3\\d\\d.*^location:\\s*https:", Pattern.CASE_INSENSITIVE | Pattern.DOTALL | Pattern.MULTILINE).matcher(BLANK.split(head)[0]).find() ? "redirect" : "plain";
    }

    private static final Pattern BLANK = Pattern.compile("\\r?\\n\\r?\\n");

    private static boolean upnp(String host) {
        DatagramSocket s = null;
        try {
            byte[] q = "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 1\r\nST: urn:schemas-upnp-org:device:InternetGatewayDevice:1\r\n\r\n".getBytes("US-ASCII");
            s = new DatagramSocket();
            for (String to : new String[] {host, "239.255.255.250"}) {
                try { s.send(new DatagramPacket(q, q.length, InetAddress.getByName(to), 1900)); } catch (Exception ignored) { }
            }
            long end = System.currentTimeMillis() + 2500;
            for (long left; (left = end - System.currentTimeMillis()) > 0;) {
                s.setSoTimeout((int) left);
                DatagramPacket r = new DatagramPacket(new byte[2000], 2000);
                s.receive(r);
                if (host.equals(r.getAddress().getHostAddress()) && new String(r.getData(), 0, r.getLength(), "ISO-8859-1").contains("InternetGatewayDevice")) return true;
            }
        } catch (Exception ignored) {
        } finally { if (s != null) s.close(); }
        return false;
    }

    /** Pyta o nazwę samo urządzenie (mDNS) albo router; nigdy zewnętrzny serwer. */
    private static String name(String host, String server, int port) {
        DatagramSocket s = null;
        try {
            String[] p = host.split("\\.");
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            DataOutputStream q = new DataOutputStream(buf);
            int id = (int) (Math.random() * 65535);
            q.writeShort(id); q.writeShort(0x0100); q.writeShort(1); q.writeShort(0); q.writeShort(0); q.writeShort(0);
            for (String l : new String[] {p[3], p[2], p[1], p[0], "in-addr", "arpa"}) { q.writeByte(l.length()); q.writeBytes(l); }
            q.writeByte(0); q.writeShort(12); q.writeShort(1);
            s = new DatagramSocket();
            s.setSoTimeout(700);
            s.connect(InetAddress.getByName(server), port);
            s.send(new DatagramPacket(buf.toByteArray(), buf.size()));
            DatagramPacket r = new DatagramPacket(new byte[1500], 1500);
            s.receive(r);
            return ptr(r.getData(), r.getLength(), id);
        } catch (Exception e) {
            return null;
        } finally { if (s != null) s.close(); }
    }

    private static int u16(byte[] b, int o) { return (b[o] & 255) << 8 | (b[o + 1] & 255); }

    private static int skip(byte[] b, int o) {
        while (b[o] != 0) { if ((b[o] & 0xC0) == 0xC0) return o + 2; o += (b[o] & 255) + 1; }
        return o + 1;
    }

    /** Pierwszy człon nazwy z rekordu PTR; wyjście poza bufor łapie name(). */
    static String ptr(byte[] b, int len, int id) throws Exception {
        if (len < 12 || u16(b, 0) != id) return null;
        int o = 12, questions = u16(b, 4), answers = u16(b, 6);
        for (int i = 0; i < questions; i++) o = skip(b, o) + 4;
        for (int i = 0; i < answers && o < len; i++) {
            o = skip(b, o);
            int type = u16(b, o), size = u16(b, o + 8), at = o + 10;
            if (type == 12) {
                for (int hop = 0; (b[at] & 0xC0) == 0xC0 && hop < 10; hop++) at = u16(b, at) & 0x3FFF;
                int n = b[at] & 255;
                return n == 0 || n > 63 ? null : new String(b, at + 1, n, "UTF-8");
            }
            o = at + size;
        }
        return null;
    }
}
