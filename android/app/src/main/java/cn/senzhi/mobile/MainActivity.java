package cn.senzhi.mobile;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.location.*;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.time.Instant;
import java.util.*;
import org.json.*;

public class MainActivity extends Activity {
  static final String ORIGIN = "http://127.0.0.1:18691";
  private PortalGateway portal;
  private PermissionRequest microphone;
  private WebView web;
  private ValueCallback<Uri[]> files;
  private LocationManager gps;
  private LocationListener listener;
  private final Handler timer = new Handler(Looper.getMainLooper());

  @Override
  public void onCreate(Bundle state) {
    super.onCreate(state);
    WebView.setWebContentsDebuggingEnabled(
        (getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);
    try {
      portal = new PortalGateway(18691, getString(R.string.backend_url));
      new Thread(portal::serve, "senzhi-loopback").start();
    } catch (IOException e) {
      TextView error = new TextView(this);
      error.setText("无法连接森知服务，请关闭应用后重试。");
      setContentView(error);
      return;
    }
    web = new WebView(this);
    setContentView(web);
    SharedPreferences preferences = getSharedPreferences("portal", MODE_PRIVATE);
    if (preferences.getInt("assetCacheVersion", 0) < 6) {
      web.clearCache(true);
      preferences.edit().putInt("assetCacheVersion", 6).apply();
    }
    web.setOnApplyWindowInsetsListener(
        (v, insets) -> {
          v.setPadding(
              insets.getSystemWindowInsetLeft(),
              insets.getSystemWindowInsetTop(),
              insets.getSystemWindowInsetRight(),
              insets.getSystemWindowInsetBottom());
          return insets;
        });
    web.getSettings().setJavaScriptEnabled(true);
    web.getSettings().setDomStorageEnabled(true);
    web.getSettings().setAllowFileAccess(false);
    web.getSettings().setAllowContentAccess(true);
    CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
    // 在网页注册 SenzhiDevice，供 map-controls.js 的 locate 调用 Device.locate。
    web.addJavascriptInterface(new Device(), "SenzhiDevice");
    web.setWebViewClient(
        new WebViewClient() {
          @Override
          public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (trusted(u)) return false;
            if (req.isForMainFrame()
                && ("http".equals(u.getScheme()) || "https".equals(u.getScheme())))
              try {
                startActivity(new Intent(Intent.ACTION_VIEW, u));
              } catch (ActivityNotFoundException ignored) {
              }
            return true;
          }
        });
    // WebView 把下载 URL、文件名等交给这里，DownloadManager 携带当前会话取文件。
    // CatalogExchange.download 返回的图鉴以 .zip 保存。
    web.setDownloadListener(
        (url, agent, disp, type, len) -> {
          Uri u = Uri.parse(url);
          if (!trusted(u)) return;
          DownloadManager.Request d = new DownloadManager.Request(u);
          String cookie = CookieManager.getInstance().getCookie(url);
          if (cookie != null) d.addRequestHeader("Cookie", cookie);
          String mime = type == null || type.isEmpty() ? "application/octet-stream" : type.split(";")[0];
          // The trusted server supplies ASCII attachment names for ZIP, CSV and APK exports.
          String filename = new File(URLUtil.guessFileName(url, disp, mime)).getName();
          filename = filename.replaceAll("[^A-Za-z0-9._-]", "_");
          if ("application/zip".equalsIgnoreCase(mime) || "/api/catalog.zip".equals(u.getPath())) {
            filename = "senzhi-species.zip";
            mime = "application/zip";
          }
          int dot = filename.lastIndexOf('.');
          String stamp = "-" + System.currentTimeMillis();
          String destination = dot > 0 ? filename.substring(0, dot) + stamp + filename.substring(dot) : filename + stamp;
          d.setTitle(filename);
          d.setMimeType(mime);
          d.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
          d.setDestinationInExternalFilesDir(
              this, Environment.DIRECTORY_DOWNLOADS, destination);
          ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(d);
          Toast.makeText(this, "正在下载 " + filename, Toast.LENGTH_SHORT).show();
        });
    web.setWebChromeClient(
        new WebChromeClient() {
          @Override
          public void onPermissionRequest(PermissionRequest request) {
            if (!trusted(request.getOrigin())
                || !Arrays.asList(request.getResources())
                    .contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
              request.deny();
              return;
            }
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED)
              request.grant(new String[] {PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            else {
              microphone = request;
              requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, 17);
            }
          }

          @Override
          public void onPermissionRequestCanceled(PermissionRequest request) {
            if (microphone == request) microphone = null;
          }

          @Override
          // 网页文件控件把允许的类型和多选选项交给安卓文件选择器。选中的 URI 交回 WebView，
          // 由页面的上传处理函数将文件作为 file 字段提交。
          public boolean onShowFileChooser(
              WebView view, ValueCallback<Uri[]> result, FileChooserParams p) {
            if (files != null) files.onReceiveValue(null);
            files = result;
            Intent pick =
                new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*");
            String[] accept = p.getAcceptTypes();
            if (accept.length > 0 && !accept[0].isEmpty())
              pick.putExtra(Intent.EXTRA_MIME_TYPES, accept);
            pick.putExtra(
                Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            Intent chooser = Intent.createChooser(pick, "选择现场材料");
            if (Arrays.stream(accept).anyMatch(s -> s.contains("image"))) {
              Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
              chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new android.os.Parcelable[] {camera});
            }
            try {
              startActivityForResult(chooser, 16);
            } catch (ActivityNotFoundException e) {
              files.onReceiveValue(null);
              files = null;
            }
            return true;
          }
        });
    gps = (LocationManager) getSystemService(LOCATION_SERVICE);
    if (state == null || web.restoreState(state) == null) web.loadUrl(ORIGIN + "/");
  }

  static boolean trusted(Uri u) {
    return u != null
        && "http".equals(u.getScheme())
        && "127.0.0.1".equals(u.getHost())
        && u.getPort() == 18691;
  }

  public class Device {
    @JavascriptInterface
    public void locate() {
      runOnUiThread(
          () -> {
            if (!trusted(Uri.parse(web.getUrl()))) return;
            if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
                    != PackageManager.PERMISSION_GRANTED
                && checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
                    != PackageManager.PERMISSION_GRANTED) {
              requestPermissions(
                  new String[] {
                    Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION
                  },
                  15);
              return;
            }
            fix();
          });
    }
  }

  @Override
  public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
    super.onRequestPermissionsResult(request, permissions, results);
    if (request == 17 && microphone != null) {
      if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)
          == PackageManager.PERMISSION_GRANTED)
        microphone.grant(new String[] {PermissionRequest.RESOURCE_AUDIO_CAPTURE});
      else microphone.deny();
      microphone = null;
    }
    if (request == 15) {
      if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
              == PackageManager.PERMISSION_GRANTED
          || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
              == PackageManager.PERMISSION_GRANTED) fix();
      else fail("用户拒绝定位，可手工补位并填写原因");
    }
  }

  private void fix() {
    stopFix();
    listener =
        new LocationListener() {
          @Override
          public void onLocationChanged(Location l) {
            stopFix();
            try {
              JSONObject obj = new JSONObject();
              obj.put("longitude", l.getLongitude());
              obj.put("latitude", l.getLatitude());
              obj.put("accuracy", l.getAccuracy());
              obj.put("time", Instant.ofEpochMilli(l.getTime()).toString());
              obj.put("crs", "WGS84");
              boolean simulated =
                  l.isFromMockProvider()
                      || Build.FINGERPRINT.contains("generic")
                      || Build.HARDWARE.contains("ranchu");
              obj.put("source", simulated ? "测试模拟" : "GPS");
              deliver(obj);
            } catch (JSONException e) {
              fail("定位数据无效");
            }
          }

          public void onProviderDisabled(String p) {}

          public void onProviderEnabled(String p) {}

          public void onStatusChanged(String p, int s, Bundle b) {}
        };
    boolean registered = false;
    for (String provider :
        new String[] {LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER})
      try {
        if (gps.isProviderEnabled(provider)) {
          gps.requestLocationUpdates(provider, 0, 0, listener, Looper.getMainLooper());
          registered = true;
        }
      } catch (SecurityException ignored) {
      }
    if (!registered) {
      fail("系统定位未开启或权限不足");
      return;
    }
    timer.postDelayed(() -> fail("定位超时，请重试或使用地图补位"), 15000);
  }

  private void stopFix() {
    timer.removeCallbacksAndMessages(null);
    if (listener != null) {
      gps.removeUpdates(listener);
      listener = null;
    }
  }

  private void deliver(JSONObject v) {
    if (web.getUrl() != null && trusted(Uri.parse(web.getUrl())))
      // 把定位结果或 error 回调给 map-controls.js 的 window.senzhiLocation。采集页读取坐标并随观察或轨迹保存。
      web.evaluateJavascript(
          "window.senzhiLocation && window.senzhiLocation(" + v.toString() + ")", null);
  }

  private void fail(String reason) {
    stopFix();
    JSONObject v = new JSONObject();
    try {
      v.put("error", reason);
    } catch (JSONException ignored) {
    }
    deliver(v);
  }

  @Override
  public void onActivityResult(int request, int result, Intent data) {
    super.onActivityResult(request, result, data);
    if (request != 16 || files == null) return;
    List<Uri> out = new ArrayList<>();
    if (result == RESULT_OK && data != null) {
      if (data.getClipData() != null) {
        for (int i = 0; i < data.getClipData().getItemCount(); i++)
          out.add(data.getClipData().getItemAt(i).getUri());
      } else if (data.getData() != null) out.add(data.getData());
      else if (data.getExtras() != null && data.getExtras().get("data") instanceof Bitmap) {
        String key = UUID.randomUUID() + ".jpg";
        try (FileOutputStream f = openFileOutput(key, MODE_PRIVATE)) {
          ((Bitmap) data.getExtras().get("data")).compress(Bitmap.CompressFormat.JPEG, 92, f);
          out.add(Uri.parse("content://cn.senzhi.mobile.shots/" + key));
        } catch (IOException ignored) {
        }
      }
    }
    files.onReceiveValue(out.isEmpty() ? null : out.toArray(new Uri[0]));
    files = null;
  }

  @Override
  public void onSaveInstanceState(Bundle b) {
    super.onSaveInstanceState(b);
    web.saveState(b);
  }

  @Override
  public void onBackPressed() {
    if (web.canGoBack()) web.goBack();
    else super.onBackPressed();
  }

  @Override
  public void onDestroy() {
    stopFix();
    if (web != null) {
      web.removeJavascriptInterface("SenzhiDevice");
      web.destroy();
    }
    try {
      if (portal != null) portal.close();
    } catch (IOException ignored) {
    }
    super.onDestroy();
  }
}
