# 智能模型预测平台 - 配置
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

# 数据目录
TASKS_DIR = BASE_DIR / "tasks"
MODELS_DIR = BASE_DIR / "models"
KNOWLEDGE_DIR = BASE_DIR / "knowledge"
UPLOADS_DIR = BASE_DIR / "uploads"
STATIC_DIR = BASE_DIR / "static"
ASSETS_ANALYSIS = STATIC_DIR / "assets" / "analysis"

# 知识库子目录
KNOWLEDGE_PROJECTS = KNOWLEDGE_DIR / "projects"
KNOWLEDGE_BUILTIN = KNOWLEDGE_DIR / "builtin"

# 文件限制
MAX_UPLOAD_SIZE = 100 * 1024 * 1024  # 100MB
ALLOWED_IMAGE_EXT = {".png", ".jpg", ".jpeg", ".webp"}
ALLOWED_DATA_EXT = {".csv", ".xlsx", ".xls"}
ALLOWED_DOC_EXT = {".pdf", ".txt"}

# LLM 配置
LLM_API_KEY = os.getenv("LLM_API_KEY", "")
LLM_BASE_URL = os.getenv("LLM_BASE_URL", "https://api.openai.com/v1")
LLM_MODEL = os.getenv("LLM_MODEL", "gpt-3.5-turbo")


DATA_DIR = BASE_DIR / "data"


def ensure_dirs():
    for d in (TASKS_DIR, MODELS_DIR, KNOWLEDGE_DIR, UPLOADS_DIR, ASSETS_ANALYSIS,
              KNOWLEDGE_PROJECTS, KNOWLEDGE_BUILTIN, DATA_DIR):
        d.mkdir(parents=True, exist_ok=True)
