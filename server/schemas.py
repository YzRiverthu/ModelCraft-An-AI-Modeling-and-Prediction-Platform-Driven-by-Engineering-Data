# 智能模型预测平台 - 数据模型
from typing import Optional, List, Any
from pydantic import BaseModel, Field


# ---------- 数据分析 ----------
class AnalysisCard(BaseModel):
    id: str
    title: str
    caption: str = ""
    image_url: str = ""
    analysis: str = ""


class AnalysisCardCreate(BaseModel):
    title: str
    caption: str = ""
    image_url: str = ""
    analysis: str = ""


class AnalysisCardUpdate(BaseModel):
    title: Optional[str] = None
    caption: Optional[str] = None
    image_url: Optional[str] = None
    analysis: Optional[str] = None


# ---------- 训练 ----------
class UploadDataResponse(BaseModel):
    task_uuid: str
    columns: List[str]
    preview: List[dict]
    row_count: int


class ModelInfo(BaseModel):
    name: str
    type: str  # ml | dl
    description: str
    params: List[dict]


class TrainStartRequest(BaseModel):
    task_uuid: str
    model_name: str
    hyperparams: dict = {}
    feature_columns: List[str]
    target_columns: List[str]
    train_ratio: float = 0.8
    val_ratio: float = 0.1
    test_ratio: float = 0.1


class TrainStartResponse(BaseModel):
    training_id: str
    status: str


class TrainProgress(BaseModel):
    training_id: str
    status: str  # running | completed | failed
    progress: float = 0.0
    current_epoch: Optional[int] = None
    total_epochs: Optional[int] = None
    loss: Optional[float] = None
    metrics: Optional[dict] = None
    message: Optional[str] = None


class TrainResults(BaseModel):
    training_id: str
    status: str
    metrics: dict
    plot_urls: dict
    feature_importance: Optional[List[dict]] = None


class SaveModelRequest(BaseModel):
    training_id: str
    model_display_name: str


# ---------- 模型 ----------
class ModelCard(BaseModel):
    model_uuid: str
    name: str
    created_at: str
    metrics: dict
    feature_columns: List[str]
    target_columns: List[str]
    model_type: str


class PredictRequest(BaseModel):
    inputs: dict  # 特征名 -> 值


# ---------- 知识库 ----------
class ProjectCreate(BaseModel):
    name: str
    description: str = ""
    tags: List[str] = []


class ProjectInfo(BaseModel):
    project_uuid: str
    name: str
    description: str
    document_count: int
    created_at: str
    updated_at: str


class DocumentInfo(BaseModel):
    doc_id: str
    filename: str
    file_type: str
    size: int
    uploaded_at: str


class SearchRequest(BaseModel):
    query: str
    project_uuids: Optional[List[str]] = None
    top_k: int = 5


class SearchResult(BaseModel):
    document_title: str
    content_snippet: str
    score: float
    project_uuid: str
    project_name: str
    doc_id: str


# ---------- 智能助手 ----------
class ChatRequest(BaseModel):
    message: str
    session_id: Optional[str] = None  # 有则用会话历史并追加到该会话
    project_uuids: Optional[List[str]] = None  # 为空时检索全部知识库
    history: List[dict] = []  # 兼容：无 session_id 时使用


class TaskInfo(BaseModel):
    task_uuid: str
    status: str
    progress: float
    created_at: str
    training_id: Optional[str] = None
