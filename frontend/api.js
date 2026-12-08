// 路径以 /api/ 为起点，对应 Java 控制器上的 @GetMapping 或 @PostMapping。
export function apiGet(path, options = {}) {
  return request(path, { credentials: "same-origin", ...options });
}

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
  const response = await fetch(path, options);
  let data;
  try {
    data = await response.json();
  } catch {
    throw Error("服务暂时没有返回有效数据（" + response.status + "）");
  }
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event("senzhi:session-expired"));
    throw Object.assign(Error(data.error || "请求失败（" + response.status + "）"), {
      details: data,
      status: response.status,
    });
  }
  return data;
}
