# 知识库：文档上传、解析、TF-IDF 检索
import json
import uuid
import re
from pathlib import Path
from datetime import datetime
from typing import List, Optional, Tuple
import numpy as np

from server.config import KNOWLEDGE_PROJECTS, ensure_dirs
from server.project_manager import get_project, update_project_meta

try:
    import jieba
    HAS_JIEBA = True
except ImportError:
    HAS_JIEBA = False

try:
    from PyPDF2 import PdfReader
    HAS_PDF = True
except ImportError:
    HAS_PDF = False

# 简单 TF-IDF（不依赖 sklearn，便于部署）
def _tokenize(text: str) -> List[str]:
    if HAS_JIEBA:
        return list(jieba.cut_for_search(text))
    return re.findall(r'[\u4e00-\u9fff\w]+', text)


def _extract_pdf_text(path: Path) -> str:
    if not HAS_PDF:
        return ""
    reader = PdfReader(str(path))
    parts = []
    for page in reader.pages:
        parts.append(page.extract_text() or "")
    return "\n".join(parts)


def _chunk_text(text: str, chunk_size: int = 500, overlap: int = 50) -> List[str]:
    if not text or not text.strip():
        return []
    text = text.replace("\r\n", "\n").strip()
    chunks = []
    start = 0
    while start < len(text):
        end = min(start + chunk_size, len(text))
        chunk = text[start:end]
        if chunk.strip():
            chunks.append(chunk)
        start = end - overlap if end < len(text) else len(text)
    return chunks if chunks else [text[:chunk_size]]


def upload_document(project_uuid: str, content: bytes, filename: str) -> dict:
    ensure_dirs()
    root = KNOWLEDGE_PROJECTS / project_uuid
    if not root.exists():
        raise FileNotFoundError("项目不存在")
    doc_id = str(uuid.uuid4())
    suffix = Path(filename).suffix.lower()
    if suffix == ".pdf":
        path = root / "documents" / f"{doc_id}.pdf"
        path.write_bytes(content)
        text = _extract_pdf_text(path)
    elif suffix == ".txt":
        path = root / "documents" / f"{doc_id}.txt"
        path.write_bytes(content)
        text = content.decode("utf-8", errors="ignore")
    else:
        raise ValueError("仅支持 PDF 与 TXT 文件")
    chunks = _chunk_text(text)
    chunks_path = root / "index" / f"{doc_id}_chunks.json"
    chunk_data = [{"id": i, "text": c} for i, c in enumerate(chunks)]
    with open(chunks_path, "w", encoding="utf-8") as f:
        json.dump({"filename": filename, "chunks": chunk_data}, f, ensure_ascii=False)
    update_project_meta(project_uuid)
    return {
        "doc_id": doc_id,
        "filename": filename,
        "file_type": suffix[1:],
        "size": len(content),
        "uploaded_at": datetime.now().isoformat(),
        "chunks": len(chunks),
    }


def list_documents(project_uuid: str) -> List[dict]:
    root = KNOWLEDGE_PROJECTS / project_uuid
    if not root.exists():
        return []
    docs_dir = root / "documents"
    index_dir = root / "index"
    result = []
    for path in docs_dir.iterdir():
        if not path.is_file():
            continue
        doc_id = path.stem
        chunks_path = index_dir / f"{doc_id}_chunks.json"
        meta = {"doc_id": doc_id, "filename": path.name, "file_type": path.suffix[1:], "size": path.stat().st_size}
        if chunks_path.exists():
            with open(chunks_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            meta["uploaded_at"] = datetime.fromtimestamp(path.stat().st_mtime).isoformat()
            meta["chunks"] = len(data.get("chunks", []))
        result.append(meta)
    result.sort(key=lambda x: x.get("uploaded_at", ""), reverse=True)
    return result


def delete_document(project_uuid: str, doc_id: str) -> bool:
    root = KNOWLEDGE_PROJECTS / project_uuid
    for name in ["documents", "index"]:
        for path in (root / name).glob(f"{doc_id}*"):
            path.unlink(missing_ok=True)
    update_project_meta(project_uuid)
    return True


def _build_tfidf_index(project_uuid: str) -> Tuple[dict, List[dict], List[str]]:
    """构建 TF-IDF：返回 (vocab_id, doc_chunks, doc_ids)."""
    root = KNOWLEDGE_PROJECTS / project_uuid
    index_dir = root / "index"
    all_chunks = []
    doc_ids = []
    for path in index_dir.glob("*_chunks.json"):
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        doc_id = path.stem.replace("_chunks", "")
        filename = data.get("filename", path.name)
        for ch in data.get("chunks", []):
            all_chunks.append({"doc_id": doc_id, "filename": filename, "text": ch.get("text", "")})
            doc_ids.append(doc_id)
    vocab = {}
    doc_vectors = []
    for item in all_chunks:
        tokens = _tokenize(item["text"])
        vec = {}
        for t in tokens:
            if t not in vocab:
                vocab[t] = len(vocab)
            idx = vocab[t]
            vec[idx] = vec.get(idx, 0) + 1
        doc_vectors.append({"doc_id": item["doc_id"], "filename": item["filename"], "text": item["text"], "vec": vec})
    N = len(doc_vectors)
    idf = {}
    for v in doc_vectors:
        for idx in v["vec"]:
            idf[idx] = idf.get(idx, 0) + 1
    for idx in idf:
        idf[idx] = np.log((N + 1) / (idf[idx] + 1)) + 1
    for v in doc_vectors:
        for idx in v["vec"]:
            v["vec"][idx] = v["vec"][idx] * idf.get(idx, 1)
    return vocab, doc_vectors, list(set(doc_ids))


def search(project_uuids: Optional[List[str]], query: str, top_k: int = 5) -> List[dict]:
    if not query or not query.strip():
        return []
    uuids = project_uuids or [p.name for p in KNOWLEDGE_PROJECTS.iterdir() if (KNOWLEDGE_PROJECTS / p.name / "metadata.json").exists()]
    results = []
    for project_uuid in uuids:
        root = KNOWLEDGE_PROJECTS / project_uuid
        if not root.exists():
            continue
        index_dir = root / "index"
        if not index_dir.exists():
            continue
        vocab, doc_vectors, _ = _build_tfidf_index(project_uuid)
        if not doc_vectors:
            continue
        q_tokens = _tokenize(query)
        q_vec = {}
        for t in q_tokens:
            if t in vocab:
                q_vec[vocab[t]] = q_vec.get(vocab[t], 0) + 1
        if not q_vec:
            continue
        project_meta = get_project(project_uuid) or {}
        project_name = project_meta.get("name", project_uuid)
        for v in doc_vectors:
            score = sum(v["vec"].get(idx, 0) * q_vec.get(idx, 0) for idx in q_vec)
            if score > 0:
                results.append({
                    "document_title": v["filename"],
                    "content_snippet": v["text"][:200] + ("..." if len(v["text"]) > 200 else ""),
                    "score": float(score),
                    "project_uuid": project_uuid,
                    "project_name": project_name,
                    "doc_id": v["doc_id"],
                })
    results.sort(key=lambda x: -x["score"])
    return results[:top_k]
