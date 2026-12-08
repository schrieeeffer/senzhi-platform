"""从 model-config 读取当前供应商，给模型发送 JSON 请求。"""

from dataclasses import dataclass, field
import json
import os
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from fastapi import HTTPException

CONFIG = Path(os.getenv("SENZHI_MODEL_CONFIG") or Path(__file__).resolve().parents[2] / "model-config")


@dataclass
class Provider:
    url: str
    key: str
    model: str
    protocol: str
    headers: dict = field(default_factory=dict)
    options: dict = field(default_factory=dict)
    size_field: str = "size"
    body: dict = field(default_factory=dict)
    result_path: str = ""

    @property
    def configured(self):
        return bool(self.url and self.model)

    def request_headers(self):
        headers = {}
        if self.protocol == "anthropic-messages":
            headers["anthropic-version"] = "2023-06-01"
            if self.key:
                headers["x-api-key"] = self.key
        elif self.protocol == "gemini":
            if self.key:
                headers["x-goog-api-key"] = self.key
        elif self.key:
            headers["Authorization"] = "Bearer " + self.key
        return {**headers, **self.headers}


def settings(task):
    """老部署仍可通过 SENZHI_CLOUD_* 环境变量启动。"""
    filename = "text.json" if task == "CHAT" else "image-generation.json"
    file = CONFIG / filename
    if file.is_file():
        try:
            doc = json.loads(file.read_text(encoding="utf-8-sig"))
            if doc["active"]:
                item = doc["providers"][doc["active"]]
                provider = Provider(
                    url=item["url"], key=item.get("apiKey", ""), model=item["model"],
                    protocol=item["protocol"], headers=item.get("headers", {}),
                    options=item.get("options", {}), size_field=item.get("sizeField", "size"),
                    body=item.get("body", {}), result_path=item.get("resultPath", ""),
                )
                if not all(isinstance(x, str) and x.strip() for x in (provider.url, provider.model, provider.protocol)):
                    raise ValueError()
                if not all(isinstance(x, dict) for x in (provider.options, provider.body, provider.headers)):
                    raise ValueError()
                if not all(isinstance(x, str) for x in (provider.key, provider.result_path, *provider.headers.values())):
                    raise ValueError()
                return provider
        except (ValueError, TypeError, KeyError, AttributeError):
            raise HTTPException(503, f"请检查 {filename} 的 active、供应商名称、地址和模型名") from None
    prefix = f"SENZHI_CLOUD_{task}_"
    default = "chat-completions" if task == "CHAT" else "images"
    return Provider(os.getenv(prefix + "URL", ""), os.getenv(prefix + "KEY", ""),
                    os.getenv(prefix + "MODEL", ""), os.getenv(prefix + "PROTOCOL") or default,
                    size_field=os.getenv(prefix + "SIZE_FIELD") or "size")


def render(template, values):
    """整项占位，例如 "$messages" 会保留原消息数组的类型。"""
    if isinstance(template, dict):
        return {key: render(value, values) for key, value in template.items()}
    if isinstance(template, list):
        return [render(item, values) for item in template]
    return values.get(template, template) if isinstance(template, str) else template


def result_at(data, pointer):
    if not pointer.startswith("/"):
        raise HTTPException(503, "自定义供应商需要填写 resultPath，例如 /result/text")
    try:
        for part in pointer[1:].split("/"):
            key = part.replace("~1", "/").replace("~0", "~")
            data = data[int(key)] if isinstance(data, list) else data[key]
        return data
    except (KeyError, TypeError, IndexError, ValueError):
        raise HTTPException(502, "模型响应中找不到 resultPath 指定的字段") from None


async def call_provider(provider: Provider, payload: dict) -> dict:
    try:
        url = urlsplit(provider.url)
        local_http = url.scheme == "http" and url.hostname in {"127.0.0.1", "localhost", "::1"}
        if not url.hostname or (url.scheme != "https" and not local_http):
            raise ValueError()
    except ValueError:
        raise HTTPException(503, "模型 URL 需为 HTTPS 或本机回环 HTTP 地址") from None
    headers = provider.request_headers()
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(105, connect=5)) as client:
            # 文字问答或文生图的处理函数交来业务请求体。目标地址、请求头和可选参数取自该任务配置，
            # 返回的供应商 JSON 交还原调用函数解析。
            response = await client.post(provider.url, headers=headers, json={**payload, **provider.options})
    except httpx.TimeoutException:
        raise HTTPException(504, "模型响应超时") from None
    except (httpx.RequestError, httpx.InvalidURL):
        raise HTTPException(502, "无法连接已配置的模型地址") from None
    if not response.is_success:
        status = response.status_code
        raise HTTPException(429 if status == 429 else 502, f"模型服务返回 HTTP {status}")
    try:
        result = response.json()
    except ValueError:
        result = None
    if not isinstance(result, dict):
        raise HTTPException(502, "模型响应应为 JSON 对象")
    return result
