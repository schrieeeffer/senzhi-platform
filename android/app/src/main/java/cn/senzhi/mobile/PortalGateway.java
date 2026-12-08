package cn.senzhi.mobile;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;

/** Loopback origin for browser sensors. Upstream TLS uses the system trust store. */
public final class PortalGateway implements Closeable {
  private final String upstream;
  private final ServerSocket listener;
  private final ExecutorService workers = Executors.newFixedThreadPool(12);
  private final int port;

  public PortalGateway(int port, String upstreamUrl) throws IOException {
    this.port = port;
    URI uri = URI.create(upstreamUrl);
    boolean local = "127.0.0.1".equals(uri.getHost()) || "localhost".equals(uri.getHost());
    if (uri.getHost() == null || uri.getUserInfo() != null || uri.getQuery() != null
        || uri.getFragment() != null || !Arrays.asList("", "/").contains(uri.getPath())
        || !("https".equals(uri.getScheme()) || local && "http".equals(uri.getScheme())))
      throw new IOException("请选择 HTTPS 站点或本机回环地址");
    upstream = uri.getScheme() + "://" + uri.getRawAuthority();
    listener = new ServerSocket();
    listener.setReuseAddress(true);
    listener.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), port));
  }

  public void serve() {
    while (!listener.isClosed())
      try {
        Socket socket = listener.accept();
        workers.execute(() -> handle(socket));
      } catch (IOException e) {
        if (listener.isClosed()) return;
      }
  }

  private static String line(InputStream in) throws IOException {
    ByteArrayOutputStream buf = new ByteArrayOutputStream();
    for (int n = 0; n < 16384; n++) {
      int c = in.read();
      if (c < 0) throw new EOFException();
      if (c == '\n') return buf.toString("ISO-8859-1");
      if (c != '\r') buf.write(c);
    }
    throw new IOException("Header too long");
  }

  private static void write(OutputStream out, String text) throws IOException {
    out.write(text.getBytes(StandardCharsets.ISO_8859_1));
  }

  private static void fail(OutputStream out, int code) throws IOException {
    write(
        out,
        "HTTP/1.1 " + code + " Request failed\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    out.flush();
  }

  private void handle(Socket socket) {
    HttpURLConnection conn = null;
    try (Socket client = socket;
        InputStream input = new BufferedInputStream(client.getInputStream());
        OutputStream output = new BufferedOutputStream(client.getOutputStream())) {
      client.setSoTimeout(20000);
      String[] req = line(input).split(" ", 3);
      if (req.length != 3
          || !Arrays.asList("GET", "HEAD", "POST").contains(req[0])
          || !req[1].startsWith("/")
          || req[1].startsWith("//")
          || req[1].contains("\\")) {
        fail(output, 400);
        return;
      }
      Map<String, String> headers = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
      for (int i = 0; i < 128; i++) {
        String h = line(input);
        if (h.isEmpty()) break;
        int sep = h.indexOf(':');
        if (sep < 1 || i == 127) {
          fail(output, 400);
          return;
        }
        headers.put(h.substring(0, sep), h.substring(sep + 1).trim());
      }
      String host = headers.get("Host");
      if (!("127.0.0.1:" + port).equals(host) && !("localhost:" + port).equals(host)) {
        fail(output, 403);
        return;
      }
      String origin = headers.get("Origin");
      if (origin != null && !origin.equals("http://" + host)) {
        fail(output, 403);
        return;
      }
      if ("cross-site".equals(headers.get("Sec-Fetch-Site")) && req[0].equals("POST")) {
        fail(output, 403);
        return;
      }
      conn =
          // 保留请求路径和查询串转发到服务端，后端仍由对应的 Spring 方法处理。状态码、响应头和内容再返回 WebView。
          (HttpURLConnection) URI.create(upstream + req[1]).toURL().openConnection(Proxy.NO_PROXY);
      conn.setInstanceFollowRedirects(false);
      conn.setConnectTimeout(4500);
      // An attached-photo question can perform a visual lookup followed by a grounded answer.
      boolean inference =
          req[1].equals("/api/create/message") || req[1].equals("/api/create/identify");
      conn.setReadTimeout(inference ? 390000 : 115000);
      conn.setRequestMethod(req[0]);
      for (String h :
          Arrays.asList(
              "Cookie",
              "Content-Type",
              "X-Senzhi",
              "Accept",
              "Range",
              "If-Range",
              "If-None-Match",
              "If-Modified-Since",
              "User-Agent",
              "Sec-Fetch-Site"))
        if (headers.containsKey(h)) conn.setRequestProperty(h, headers.get(h));
      if (origin != null) conn.setRequestProperty("Origin", upstream);
      if (req[0].equals("POST")) {
        if (headers.containsKey("Transfer-Encoding")) {
          fail(output, 411);
          return;
        }
        long len = Long.parseLong(headers.getOrDefault("Content-Length", "0"));
        if (len < 0 || len > 13L * 1024 * 1024) {
          fail(output, 413);
          return;
        }
        conn.setDoOutput(true);
        conn.setFixedLengthStreamingMode(len);
        try (OutputStream upstream = conn.getOutputStream()) {
          byte[] b = new byte[32768];
          while (len > 0) {
            int n = input.read(b, 0, (int) Math.min(b.length, len));
            if (n < 0) throw new EOFException();
            upstream.write(b, 0, n);
            len -= n;
          }
        }
      }
      int code = conn.getResponseCode();
      write(output, "HTTP/1.1 " + code + " " + conn.getResponseMessage() + "\r\n");
      for (Map.Entry<String, List<String>> h : conn.getHeaderFields().entrySet()) {
        String key = h.getKey();
        if (key == null
            || Arrays.asList("transfer-encoding", "connection", "keep-alive")
                .contains(key.toLowerCase(Locale.ROOT))) continue;
        for (String value : h.getValue()) {
          // The browser sees HTTP on loopback. The session cookie is scoped to this gateway origin.
          String v = key.equalsIgnoreCase("Set-Cookie") && value.startsWith("SENZHI_SESSION=")
              ? value.replaceAll("(?i);\\s*Secure(?=\\s*(?:;|$))", "")
              : value;
          write(
              output,
              key
                  + ": "
                  + (key.equalsIgnoreCase("Location") && v.startsWith(upstream + "/")
                      ? v.substring(upstream.length())
                      : v)
                  + "\r\n");
        }
      }
      write(output, "Connection: close\r\n\r\n");
      output.flush();
      if (!req[0].equals("HEAD") && code != 204 && code != 304) {
        try (InputStream src = code >= 400 ? conn.getErrorStream() : conn.getInputStream()) {
          if (src != null) {
            byte[] buf = new byte[65536];
            for (int n; (n = src.read(buf)) != -1; ) output.write(buf, 0, n);
          }
        }
      }
    } catch (Exception ignored) {
      /* A closed upstream produces a network failure; the service worker can use its cached shell. */
    } finally {
      if (conn != null) conn.disconnect();
    }
  }

  public void close() throws IOException {
    listener.close();
    workers.shutdownNow();
  }

  public static void main(String[] args) throws Exception {
    try (PortalGateway portal = new PortalGateway(18691, args.length == 0 ? "http://127.0.0.1:18690" : args[0])) {
      System.out.println("http://127.0.0.1:18691/");
      portal.serve();
    }
  }
}
