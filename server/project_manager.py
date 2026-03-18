# 知识库项目管理
import json
import uuid
from pathlib import Path
from datetime import datetime
from typing import List, Optional

from server.config import KNOWLEDGE_PROJECTS, ensure_dirs


def _project_dir(project_uuid: str) -> Path:
    ensure_dirs()
    return KNOWLEDGE_PROJECTS / project_uuid


def create_project(name: str, description: str = "", tags: Optional[List[str]] = None) -> str:
    ensure_dirs()
    project_uuid = str(uuid.uuid4())
    root = _project_dir(project_uuid)
    root.mkdir(parents=True, exist_ok=True)
    (root / "documents").mkdir(exist_ok=True)
    (root / "index").mkdir(exist_ok=True)
    now = datetime.now().isoformat()
    meta = {
        "project_uuid": project_uuid,
        "name": name,
        "description": description or "",
        "tags": tags or [],
        "document_count": 0,
        "created_at": now,
        "updated_at": now,
    }
    with open(root / "metadata.json", "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
    return project_uuid


def list_projects() -> List[dict]:
    ensure_dirs()
    if not KNOWLEDGE_PROJECTS.exists():
        return []
    result = []
    for d in KNOWLEDGE_PROJECTS.iterdir():
        if not d.is_dir():
            continue
        meta_path = d / "metadata.json"
        if not meta_path.exists():
            continue
        with open(meta_path, "r", encoding="utf-8") as f:
            meta = json.load(f)
        docs = list((d / "documents").glob("*"))
        meta["document_count"] = len([x for x in docs if x.is_file()])
        result.append(meta)
    result.sort(key=lambda x: x.get("updated_at", ""), reverse=True)
    return result


def get_project(project_uuid: str) -> Optional[dict]:
    root = _project_dir(project_uuid)
    meta_path = root / "metadata.json"
    if not meta_path.exists():
        return None
    with open(meta_path, "r", encoding="utf-8") as f:
        meta = json.load(f)
    docs = list((root / "documents").glob("*"))
    meta["document_count"] = len([x for x in docs if x.is_file()])
    return meta


def delete_project(project_uuid: str) -> bool:
    root = _project_dir(project_uuid)
    if not root.exists():
        return False
    import shutil
    shutil.rmtree(root)
    return True


def update_project_meta(project_uuid: str, **kwargs):
    root = _project_dir(project_uuid)
    meta_path = root / "metadata.json"
    if not meta_path.exists():
        return
    with open(meta_path, "r", encoding="utf-8") as f:
        meta = json.load(f)
    meta["updated_at"] = datetime.now().isoformat()
    for k, v in kwargs.items():
        if v is not None:
            meta[k] = v
    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
