# RAG 引擎：检索 + 生成
from typing import List, Optional
from server.knowledge import search as knowledge_search


def retrieve(query: str, project_uuids: Optional[List[str]] = None, top_k: int = 5) -> List[dict]:
    return knowledge_search(project_uuids, query, top_k)


def build_rag_prompt(query: str, refs: List[dict]) -> str:
    if not refs:
        return query
    parts = ["以下为知识库检索到的参考内容：\n"]
    for i, r in enumerate(refs, 1):
        parts.append(f"[{i}] 《{r.get('document_title', '')}》({r.get('project_name', '')})\n{r.get('content_snippet', '')}\n")
    parts.append("\n请基于以上参考内容回答用户问题，并在回答中标注引用来源。\n\n用户问题：")
    parts.append(query)
    return "\n".join(parts)
