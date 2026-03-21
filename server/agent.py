# 智能助手：统一 RAG 多轮对话，按会话管理历史
from typing import List, Optional, AsyncGenerator, Dict, Any
import json
import uuid
from datetime import datetime
from pathlib import Path

from server.config import LLM_API_KEY, LLM_BASE_URL, LLM_MODEL, DATA_DIR, ensure_dirs
from server.rag_engine import retrieve, build_rag_prompt

# 会话存储：session_id -> { title, messages, updated_at }；持久化到 data/agent_sessions.json
AGENT_SESSIONS_FILE: Path = DATA_DIR / "agent_sessions.json"
_sessions: Dict[str, dict] = {}


def _persist_sessions() -> None:
    ensure_dirs()
    tmp = AGENT_SESSIONS_FILE.with_suffix(".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump({"sessions": _sessions}, f, ensure_ascii=False, indent=2)
    tmp.replace(AGENT_SESSIONS_FILE)


def _load_sessions() -> None:
    global _sessions
    ensure_dirs()
    if not AGENT_SESSIONS_FILE.exists():
        return
    try:
        with open(AGENT_SESSIONS_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        raw = data.get("sessions", {})
        now = datetime.now().isoformat()
        _sessions = {}
        for sid, sess in raw.items():
            if not isinstance(sess, dict):
                continue
            msgs = sess.get("messages", [])
            if not isinstance(msgs, list):
                msgs = []
            _sessions[sid] = {
                "title": sess.get("title", "新会话"),
                "messages": msgs,
                "updated_at": sess.get("updated_at") or now,
            }
    except Exception:
        _sessions = {}


_load_sessions()


def _ensure_session(session_id: Optional[str]) -> Optional[str]:
    if not session_id:
        return None
    if session_id in _sessions:
        return session_id
    now = datetime.now().isoformat()
    _sessions[session_id] = {"title": "新会话", "messages": [], "updated_at": now}
    _persist_sessions()
    return session_id


def list_sessions() -> List[dict]:
    """返回所有会话，按最近活动时间倒序。"""
    items = [
        {
            "session_id": sid,
            "title": data.get("title", "新会话"),
            "message_count": len(data.get("messages", [])),
            "updated_at": data.get("updated_at", ""),
        }
        for sid, data in _sessions.items()
    ]
    items.sort(key=lambda x: x.get("updated_at") or "", reverse=True)
    return items


def create_session() -> dict:
    sid = str(uuid.uuid4())
    now = datetime.now().isoformat()
    _sessions[sid] = {"title": "新会话", "messages": [], "updated_at": now}
    _persist_sessions()
    return {"session_id": sid, "title": _sessions[sid]["title"]}


def get_session(session_id: str) -> Optional[dict]:
    return _sessions.get(session_id)


def delete_session(session_id: str) -> bool:
    if session_id in _sessions:
        del _sessions[session_id]
        _persist_sessions()
        return True
    return False


def get_history(session_id: Optional[str] = None) -> List[dict]:
    """获取某会话的历史消息（用于兼容旧接口：无 session_id 时返回空）"""
    if not session_id or session_id not in _sessions:
        return []
    return _sessions[session_id]["messages"].copy()


def _append_to_session(session_id: str, role: str, content: str, sources: Optional[List[dict]] = None):
    if session_id not in _sessions:
        _ensure_session(session_id)
    _sessions[session_id]["messages"].append({
        "role": role,
        "content": content,
        "sources": sources or []
    })
    _sessions[session_id]["updated_at"] = datetime.now().isoformat()
    # 用首条用户消息作为会话标题
    if role == "user" and len(_sessions[session_id]["messages"]) == 1:
        _sessions[session_id]["title"] = (content[:30] + "…") if len(content) > 30 else content
    _persist_sessions()


async def chat_stream(
    message: str,
    session_id: Optional[str] = None,
    project_uuids: Optional[List[str]] = None,
    history: Optional[List[dict]] = None,
) -> AsyncGenerator[str, None]:
    """
    统一 RAG：始终使用知识库检索。project_uuids 为空时检索全部知识库。
    session_id 优先：有则用会话历史并写入该会话；否则用传入的 history（兼容旧前端）。
    """
    sid = _ensure_session(session_id)
    if sid:
        hist = get_history(sid)
    else:
        hist = history or []

    if not message or not message.strip():
        yield json.dumps({"type": "error", "content": "消息不能为空"}) + "\n"
        return

    # 始终 RAG：不传 project_uuids 时检索所有知识库
    refs = retrieve(message, project_uuids, top_k=5)
    prompt = build_rag_prompt(message, refs)
    sources = [
        {
            "document_title": r.get("document_title", ""),
            "content_snippet": r.get("content_snippet", ""),
            "project_name": r.get("project_name", ""),
            "doc_id": r.get("doc_id", ""),
            "project_uuid": r.get("project_uuid", ""),
        }
        for r in refs
    ]

    messages = [{"role": "system", "content": "你是一个专业的技术助手，负责解答工程与数据分析相关问题。请严格依据提供的参考资料作答，并在回答中标注引用来源（如 [1][2]）。"}]
    for h in hist[-10:]:
        messages.append({"role": h["role"], "content": h["content"]})
    messages.append({"role": "user", "content": prompt})

    if not LLM_API_KEY:
        reply = "[未配置 LLM_API_KEY，请设置环境变量后使用。] 当前问题：" + message
        if sid:
            _append_to_session(sid, "user", message)
            _append_to_session(sid, "assistant", reply, sources)
        yield json.dumps({"type": "token", "content": reply}) + "\n"
        yield json.dumps({"type": "done", "sources": sources, "session_id": sid}) + "\n"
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
        if sid:
            _append_to_session(sid, "user", message)
            _append_to_session(sid, "assistant", full, sources)
        yield json.dumps({"type": "done", "sources": sources, "session_id": sid}) + "\n"
    except Exception as e:
        err = str(e)
        yield json.dumps({"type": "error", "content": err}) + "\n"


# 兼容旧接口
def clear_history():
    """已弃用：请按会话删除。无 session 时无操作。"""
    pass
