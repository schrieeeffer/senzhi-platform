"""文生图。供应商在 model-config/image-generation.json 中选择。"""
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from model_provider import call_provider, render, result_at, settings

router = APIRouter()


class Drawing(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    prompt: str = Field(min_length=1)
    size: str | None = Field(default=None, pattern=r"^[1-9]\d{1,4}x[1-9]\d{1,4}$")


# 这是供 API 客户端调用的文生图入口。prompt 和可选 size 交 model_provider.call_provider，
# 客户端从 data 中读取 url 或 b64_json。
@router.post("/v1/images/generations", summary="根据文字描述生成图片")
async def generate_image(drawing: Drawing):
    provider = settings("IMAGE")
    if not provider.configured:
        raise HTTPException(503, "请填写文生图服务地址和模型名")
    payload = {"model": provider.model, "prompt": drawing.prompt}
    if drawing.size:
        # 部分供应商把 size 命名为 image_size。
        size_field = provider.size_field
        if size_field not in {"size", "image_size"}:
            raise HTTPException(503, "生图尺寸字段应为 size 或 image_size")
        payload[size_field] = drawing.size

    if provider.protocol == "custom-json":
        if not provider.body:
            raise HTTPException(503, "自定义供应商需要填写 body")
        payload = render(provider.body, {"$model": provider.model, "$prompt": drawing.prompt,
                                         "$size": drawing.size})
    elif provider.protocol != "images":
        raise HTTPException(503, "请选择 images 或 custom-json 生图协议")
    result = await call_provider(provider, payload)
    if provider.protocol == "custom-json":
        image = result_at(result, provider.result_path)
        if isinstance(image, str):
            image = {"url": image} if image.startswith(("https://", "http://")) else {"b64_json": image}
        images = image if isinstance(image, list) else [image]
    else:
        images = result.get("data") or result.get("images")
    if not isinstance(images, list) or not images:
        raise HTTPException(502, "模型服务未返回图片")
    for image in images:
        if not isinstance(image, dict) or not any(
            isinstance(image.get(field), str) and image[field].strip()
            for field in ("url", "b64_json")
        ):
            raise HTTPException(502, "生图结果缺少图片地址或 Base64 数据")
    return {"model": provider.model, "data": images}
