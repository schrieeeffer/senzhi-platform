"""文字问答。供应商在 model-config/text.json 中选择。"""
import json
import time
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from model_provider import call_provider, render, result_at, settings

router = APIRouter()


class Message(BaseModel):
    # 拒绝带 images 等附件字段的消息，避免把图片传给文字服务。
    model_config = ConfigDict(extra="forbid")
    role: Literal["system", "user", "assistant"]
    content: str


class ChatOptions(BaseModel):
    num_predict: int = Field(default=420, gt=0)
    temperature: float = Field(default=0.2, ge=0, le=2)
    num_ctx: int | None = Field(default=None, gt=0)
    num_thread: int | None = Field(default=None, gt=0)


class Question(BaseModel):
    model: str
    messages: list[Message] = Field(min_length=1)
    stream: Literal[False] = False
    options: ChatOptions = Field(default_factory=ChatOptions)
    format: dict | None = None


# OllamaClient 查询模型列表时读取 models[].name，并用它决定前端是否能选择文字模型。
@router.get("/api/tags", summary="Java 查询已配置的文字模型")
async def models():
    provider = settings("CHAT")
    return {"models": [{"name": provider.model}] if provider.configured else []}


# OllamaClient 查询设备状态时读取 models。本适配器连接云服务，返回空列表。
@router.get("/api/ps", summary="云服务不报告本机显卡占用")
async def devices():
    return {"models": []}


# Java 的 OllamaClient 把 model、messages 和 options 交到这里。
# 按文字供应商协议转换后交 model_provider.call_provider，回答封装在 message.content 返回给 Java。
@router.post("/api/chat", summary="文字问答")
async def chat(question: Question):
    provider = settings("CHAT")
    if not provider.configured:
        raise HTTPException(503, "请填写问答服务地址和模型名")
    if provider.model != question.model:
        raise HTTPException(404, "请求的模型名与配置的问答模型不一致")

    protocol = provider.protocol
    if protocol == "ollama":
        payload = question.model_dump(exclude_none=True)
        payload["think"] = False
        result = await call_provider(provider, payload)
        if not result.get("done") or result.get("model") != provider.model:
            raise HTTPException(502, "Ollama 未返回完整的问答结果")
        message = result.get("message")
        if not isinstance(message, dict) or not isinstance(message.get("content"), str) or not message["content"].strip():
            raise HTTPException(502, "Ollama 未返回文字回答")
        return result
    # 保留 Java 组装的图鉴资料、多轮对话和生成参数。
    messages = [message.model_dump() for message in question.messages]
    payload = {
        "model": provider.model,
        "messages": messages,
        "max_tokens": question.options.num_predict,
        "temperature": question.options.temperature,
        "stream": False,
    }
    if question.format is not None:
        schema = json.dumps(question.format, ensure_ascii=False)
        instruction = f"仅输出符合以下结构的 JSON 对象：{schema}"
        if messages[0]["role"] == "system":
            messages[0]["content"] += "\n" + instruction
        else:
            messages.insert(0, {"role": "system", "content": instruction})
        payload["response_format"] = {"type": "json_object"}

    started = time.monotonic_ns()
    if protocol == "anthropic-messages":
        payload = {"model": provider.model, "max_tokens": question.options.num_predict,
                   "messages": [m for m in messages if m["role"] != "system"]}
        system = "\n".join(m["content"] for m in messages if m["role"] == "system")
        if system:
            payload["system"] = system
    elif protocol == "responses":
        payload = {"model": provider.model, "input": messages, "max_output_tokens": question.options.num_predict}
        if question.format:
            payload["text"] = {"format": {"type": "json_object"}}
    elif protocol == "gemini":
        payload = {"contents": [{"role": "model" if m["role"] == "assistant" else "user",
                                 "parts": [{"text": m["content"]}]}
                                for m in messages if m["role"] != "system"],
                   "generationConfig": {"maxOutputTokens": question.options.num_predict}}
        system = [{"text": m["content"]} for m in messages if m["role"] == "system"]
        if system:
            payload["systemInstruction"] = {"parts": system}
        if question.format:
            payload["generationConfig"]["responseMimeType"] = "application/json"
    elif protocol == "custom-json":
        if not provider.body:
            raise HTTPException(503, "自定义供应商需要填写 body")
        payload = render(provider.body, {"$model": provider.model, "$messages": messages,
                                         "$prompt": question.messages[-1].content, "$schema": question.format,
                                         "$maxTokens": question.options.num_predict})
    elif protocol != "chat-completions":
        raise HTTPException(503, "请检查 text.json 中的问答协议")

    result = await call_provider(provider, payload)
    try:
        if protocol == "anthropic-messages":
            answer = "".join(part["text"] for part in result["content"] if part["type"] == "text")
        elif protocol == "gemini":
            parts = result["candidates"][0]["content"]["parts"]
            answer = "".join(p.get("text", "") for p in parts if not p.get("thought"))
        elif protocol == "responses":
            answer = "".join(part["text"] for item in result["output"] if item.get("type") == "message"
                             for part in item["content"] if part.get("type") == "output_text")
        elif protocol == "custom-json":
            answer = result_at(result, provider.result_path)
            if question.format and isinstance(answer, (dict, list)):
                answer = json.dumps(answer, ensure_ascii=False)
        else:
            answer = result["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError, AttributeError):
        answer = None
    if not isinstance(answer, str) or not answer.strip():
        raise HTTPException(502, "云模型未返回文字回答")
    usage = result.get("usage") or result.get("usageMetadata")
    if not isinstance(usage, dict):
        usage = {}
    return {
        "model": provider.model,
        "message": {"role": "assistant", "content": answer},
        "done": True,
        "total_duration": time.monotonic_ns() - started,
        "prompt_eval_count": usage.get("prompt_tokens") or usage.get("input_tokens") or usage.get("promptTokenCount", 0),
        "eval_count": usage.get("completion_tokens") or usage.get("output_tokens") or usage.get("candidatesTokenCount", 0),
    }
