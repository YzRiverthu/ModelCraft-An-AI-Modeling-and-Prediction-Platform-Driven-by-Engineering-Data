# 智能助手：自由对话与 RAG，SSE 流式输出
from typing import List, Optional, AsyncGenerator
import json

from server.config import LLM_API_KEY, LLM_BASE_URL, LLM_MODEL
from server.rag_engine import retrieve, build_rag_prompt

# 内存历史（可改为 Redis/DB）
_chat_history: List[dict] = []


def get_history() -> List[dict]:
    return _chat_history.copy()


def clear_history():
    global _chat_history
    _chat_history = []


def _append_history(role: str, content: str, sources: Optional[List[dict]] = None):
    _chat_history.append({"role": role, "content": content, "sources": sources or []})


async def chat_stream(
    message: str,
    mode: str = "chat",
    project_uuids: Optional[List[str]] = None,
    history: Optional[List[dict]] = None,
) -> AsyncGenerator[str, None]:
    if history is not None:
        global _chat_history
        _chat_history = list(history)
    if not message or not message.strip():
        yield json.dumps({"type": "error", "content": "消息不能为空"}) + "\n"
        return
    if mode == "rag" and project_uuids:
        refs = retrieve(message, project_uuids, top_k=5)
        prompt = build_rag_prompt(message, refs)
        sources = [{"document_title": r["document_title"], "content_snippet": r["content_snippet"], "project_name": r["project_name"]} for r in refs]
    else:
        prompt = message
        sources = []
    messages = [{"role": "system", "content": "你是一个专业的技术助手，负责解答工程与数据分析相关问题。在 RAG 模式下请严格依据提供的参考资料作答并标注来源。"}]
    for h in _chat_history[-10:]:
        messages.append({"role": h["role"], "content": h["content"]})
    messages.append({"role": "user", "content": prompt})
    if not LLM_API_KEY:
        reply = "[未配置 LLM_API_KEY，请设置环境变量后使用。] 当前问题：" + message
        _append_history("user", message)
        _append_history("assistant", reply, sources)
        yield json.dumps({"type": "token", "content": reply}) + "\n"
        yield json.dumps({"type": "done", "sources": sources}) + "\n"
        return
    try:
        from openai import AsyncOpenAI
        client = AsyncOpenAI(api_key=LLM_API_KEY, base_url=LLM_BASE_URL)
        full = ""
        stream = await client.chat.completions.create(
            model=LLM_MODEL,
            messages=messages,
            stream=True,
        )
        async for chunk in stream:
            if chunk.choices and chunk.choices[0].delta.content:
                content = chunk.choices[0].delta.content
                full += content
                yield json.dumps({"type": "token", "content": content}) + "\n"
        _append_history("user", message)
        _append_history("assistant", full, sources)
        yield json.dumps({"type": "done", "sources": sources}) + "\n"
    except Exception as e:
        err = str(e)
        yield json.dumps({"type": "error", "content": err}) + "\n"
