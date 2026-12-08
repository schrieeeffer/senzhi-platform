// 路径以 /api/ 为起点，对应 Java 控制器上的 @GetMapping 或 @PostMapping。
// 调用页面已把筛选条件放进 URL。request 随请求带上会话 Cookie，Java 的 @GetMapping 从路径和查询串取值。
// 这里是前端共用的 HTTP 入口。要查“哪个按钮发出了请求”，先在 pages/ 下搜接口路径。
// 要查“Java 接到了哪里”，在浏览器网络面板点开该请求，响应标头 X-Senzhi-Handler 给出具体类名和方法名。
export function apiGet(path, options = {}) {
  return request(path, { credentials: "same-origin", ...options });
}

// 普通表单的字段序列化为 JSON，由 Java 的 @RequestBody 接收。FormData 保留文件二进制，
// 由 MediaController.upload 接收。
export function apiPost(path, fields, options = {}) {
  const headers = { ...options.headers, "X-Senzhi": "1" };
  const isUpload = fields instanceof FormData;
  if (!isUpload) headers["Content-Type"] = "application/json";
  return request(path, {
    credentials: "same-origin",
    ...options,
    method: "POST",
    headers,
    body: isUpload ? fields : JSON.stringify(fields),
  });
}

async function request(path, options) {
  // 这里才发出 HTTP 请求。成功时把响应 JSON 原样返回给调用它的页面。
  // 失败时把状态码和服务端错误交给页面的 catch。
  const response = await fetch(path, options);
  let data;
  try {
    data = await response.json();
  } catch {
    throw Error("服务暂时没有返回有效数据（" + response.status + "）");
  }
  // ErrorHandling 将 Java 的业务异常转成带 error 的响应。保留 status 和完整 details，
  // 例如分区表单从 details 取得冲突区域及确认码。
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event("senzhi:session-expired"));
    throw Object.assign(Error(data.error || "请求失败（" + response.status + "）"), {
      details: data,
      status: response.status,
    });
  }
  return data;
}
