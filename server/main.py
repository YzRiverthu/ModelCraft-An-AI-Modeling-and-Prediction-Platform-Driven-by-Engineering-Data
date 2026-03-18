# 智能模型预测平台 - FastAPI 入口
import uuid
from pathlib import Path
from fastapi import FastAPI, HTTPException, UploadFile, File, BackgroundTasks, Query
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
from sse_starlette.sse import EventSourceResponse
import json
import io

from server.config import (
    BASE_DIR,
    STATIC_DIR,
    ASSETS_ANALYSIS,
    TASKS_DIR,
    ensure_dirs,
    MAX_UPLOAD_SIZE,
    ALLOWED_IMAGE_EXT,
    ALLOWED_DATA_EXT,
    ALLOWED_DOC_EXT,
)
from server.schemas import (
    AnalysisCardCreate,
    AnalysisCardUpdate,
    TrainStartRequest,
    SaveModelRequest,
    PredictRequest,
    ProjectCreate,
    SearchRequest,
    ChatRequest,
)
from server import analysis as analysis_api
from server import training
from server import model_registry
from server import project_manager
from server import knowledge
from server import agent

app = FastAPI(title="智能模型预测平台", version="2.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

ensure_dirs()
if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")
if TASKS_DIR.exists():
    app.mount("/tasks", StaticFiles(directory=str(TASKS_DIR)), name="tasks")


def _allow_file(filename: str, allowed: set) -> bool:
    return Path(filename).suffix.lower() in allowed


# ---------- 首页 ----------
@app.get("/")
def index():
    index_path = STATIC_DIR / "index.html"
    if index_path.exists():
        return FileResponse(index_path)
    return {"message": "智能模型预测平台 API", "docs": "/docs"}


# ---------- 数据分析 ----------
@app.get("/api/analysis/cards")
def get_analysis_cards():
    return analysis_api.get_all_cards()


@app.post("/api/analysis/cards")
def create_analysis_card(data: AnalysisCardCreate):
    return analysis_api.create_card(data)


@app.put("/api/analysis/cards/{card_id}")
def update_analysis_card(card_id: str, data: AnalysisCardUpdate):
    card = analysis_api.update_card(card_id, data)
    if not card:
        raise HTTPException(404, "卡片不存在")
    return card


@app.delete("/api/analysis/cards/{card_id}")
def delete_analysis_card(card_id: str):
    if not analysis_api.delete_card(card_id):
        raise HTTPException(404, "卡片不存在")
    return {"ok": True}


@app.post("/api/analysis/upload-image")
async def upload_analysis_image(file: UploadFile = File(...)):
    if not _allow_file(file.filename or "", ALLOWED_IMAGE_EXT):
        raise HTTPException(400, "仅支持 PNG/JPG/JPEG/WEBP")
    content = await file.read()
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(400, "图片大小不能超过 5MB")
    ASSETS_ANALYSIS.mkdir(parents=True, exist_ok=True)
    ext = Path(file.filename or "img").suffix.lower()
    name = f"{uuid.uuid4().hex[:12]}{ext}"
    path = ASSETS_ANALYSIS / name
    path.write_bytes(content)
    return {"image_url": f"/static/assets/analysis/{name}"}


# ---------- 训练 ----------
@app.post("/api/training/upload-data")
async def upload_training_data(file: UploadFile = File(...)):
    if not _allow_file(file.filename or "", ALLOWED_DATA_EXT):
        raise HTTPException(400, "仅支持 CSV/Excel")
    content = await file.read()
    if len(content) > MAX_UPLOAD_SIZE:
        raise HTTPException(400, "文件过大")
    task_uuid = str(uuid.uuid4())
    result, err = training.save_uploaded_data(task_uuid, content, file.filename or "data.csv")
    if err:
        raise HTTPException(400, err)
    return result


@app.get("/api/training/models")
def get_training_models():
    return training.get_available_models()


@app.post("/api/training/start")
def start_training(req: TrainStartRequest, background_tasks: BackgroundTasks):
    import uuid as _uuid
    training_id = str(_uuid.uuid4())
    training._training_status[training_id] = {"status": "running", "progress": 0, "message": "排队中..."}
    def run():
        try:
            training.run_training(
                task_uuid=req.task_uuid,
                model_name=req.model_name,
                hyperparams=req.hyperparams,
                feature_columns=req.feature_columns,
                target_columns=req.target_columns,
                train_ratio=req.train_ratio,
                val_ratio=req.val_ratio,
                test_ratio=req.test_ratio,
                training_id=training_id,
            )
        except Exception as e:
            training._training_status[training_id]["status"] = "failed"
            training._training_status[training_id]["message"] = str(e)
    background_tasks.add_task(run)
    return {"training_id": training_id, "status": "running"}


@app.get("/api/training/progress/{training_id}")
def get_training_progress(training_id: str):
    p = training.get_training_progress(training_id)
    if not p:
        raise HTTPException(404, "任务不存在")
    return p


@app.get("/api/training/results/{training_id}")
def get_training_results(training_id: str):
    r = training.get_training_results(training_id)
    if not r:
        raise HTTPException(404, "结果不存在或训练未完成")
    return r


@app.post("/api/training/save-model")
def save_training_model(req: SaveModelRequest):
    info = training.get_task_info_for_save(req.training_id)
    if not info:
        raise HTTPException(404, "训练任务不存在")
    task_uuid = info.get("task_uuid")
    if not task_uuid:
        raise HTTPException(400, "无法获取任务信息")
    try:
        model_uuid = model_registry.save_model_from_training(
            req.training_id, req.model_display_name, task_uuid
        )
        return {"model_uuid": model_uuid}
    except FileNotFoundError as e:
        raise HTTPException(404, str(e))


@app.get("/api/tasks")
def list_tasks():
    return training.list_tasks()


@app.get("/api/tasks/{task_uuid}")
def get_task_detail(task_uuid: str):
    t = training.get_task_detail(task_uuid)
    if not t:
        raise HTTPException(404, "任务不存在")
    return t


# ---------- 模型 ----------
@app.get("/api/models")
def list_models():
    return model_registry.list_models()


@app.get("/api/models/{model_uuid}")
def get_model_detail(model_uuid: str):
    m = model_registry.get_model_meta(model_uuid)
    if not m:
        raise HTTPException(404, "模型不存在")
    return m


@app.delete("/api/models/{model_uuid}")
def delete_model(model_uuid: str):
    if not model_registry.delete_model(model_uuid):
        raise HTTPException(404, "模型不存在")
    return {"ok": True}


@app.post("/api/models/{model_uuid}/predict")
def predict(model_uuid: str, req: PredictRequest):
    try:
        return model_registry.predict_single(model_uuid, req.inputs)
    except FileNotFoundError:
        raise HTTPException(404, "模型不存在")
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.post("/api/models/{model_uuid}/batch-predict")
async def batch_predict(model_uuid: str, file: UploadFile = File(...)):
    if not _allow_file(file.filename or "", ALLOWED_DATA_EXT):
        raise HTTPException(400, "仅支持 CSV/Excel")
    content = await file.read()
    try:
        import pandas as pd
        if Path(file.filename or "").suffix.lower() == ".csv":
            df = pd.read_csv(io.BytesIO(content), encoding="utf-8-sig")
        else:
            df = pd.read_excel(io.BytesIO(content))
    except Exception as e:
        raise HTTPException(400, f"文件解析失败: {e}")
    try:
        out_df = model_registry.predict_batch(model_uuid, df)
    except FileNotFoundError:
        raise HTTPException(404, "模型不存在")
    except ValueError as e:
        raise HTTPException(400, str(e))
    buf = io.BytesIO()
    out_df.to_csv(buf, index=False, encoding="utf-8-sig")
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=predictions.csv"},
    )


# ---------- 知识库 ----------
@app.post("/api/knowledge/projects")
def create_project(data: ProjectCreate):
    pid = project_manager.create_project(data.name, data.description, data.tags)
    return {"project_uuid": pid}


@app.get("/api/knowledge/projects")
def list_projects():
    return project_manager.list_projects()


@app.get("/api/knowledge/projects/{project_uuid}")
def get_project(project_uuid: str):
    p = project_manager.get_project(project_uuid)
    if not p:
        raise HTTPException(404, "项目不存在")
    return p


@app.delete("/api/knowledge/projects/{project_uuid}")
def delete_project(project_uuid: str):
    if not project_manager.delete_project(project_uuid):
        raise HTTPException(404, "项目不存在")
    return {"ok": True}


@app.post("/api/knowledge/projects/{project_uuid}/documents")
async def upload_document(project_uuid: str, file: UploadFile = File(...)):
    if not _allow_file(file.filename or "", ALLOWED_DOC_EXT):
        raise HTTPException(400, "仅支持 PDF/TXT")
    content = await file.read()
    if len(content) > MAX_UPLOAD_SIZE:
        raise HTTPException(400, "文件过大")
    try:
        doc = knowledge.upload_document(project_uuid, content, file.filename or "doc.pdf")
        return doc
    except FileNotFoundError:
        raise HTTPException(404, "项目不存在")
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.get("/api/knowledge/projects/{project_uuid}/documents")
def list_documents(project_uuid: str):
    return knowledge.list_documents(project_uuid)


@app.delete("/api/knowledge/projects/{project_uuid}/documents/{doc_id}")
def delete_document(project_uuid: str, doc_id: str):
    knowledge.delete_document(project_uuid, doc_id)
    return {"ok": True}


@app.post("/api/knowledge/search")
def search_knowledge(req: SearchRequest):
    results = knowledge.search(req.project_uuids, req.query, req.top_k)
    return results


# ---------- 智能助手（统一 RAG + 会话） ----------
async def chat_sse_generator(message: str, session_id: str | None, project_uuids: list | None, history: list):
    try:
        async for chunk in agent.chat_stream(message, session_id=session_id, project_uuids=project_uuids, history=history):
            yield {"data": chunk}
    except Exception as e:
        yield {"data": json.dumps({"type": "error", "content": str(e)}) + "\n"}


@app.post("/api/agent/chat")
async def agent_chat(req: ChatRequest):
    return EventSourceResponse(
        chat_sse_generator(req.message, req.session_id, req.project_uuids, req.history)
    )


@app.get("/api/agent/sessions")
def list_agent_sessions():
    return agent.list_sessions()


@app.post("/api/agent/sessions")
def create_agent_session():
    return agent.create_session()


@app.get("/api/agent/sessions/{session_id}")
def get_agent_session(session_id: str):
    s = agent.get_session(session_id)
    if not s:
        raise HTTPException(404, "会话不存在")
    return s


@app.delete("/api/agent/sessions/{session_id}")
def delete_agent_session(session_id: str):
    if not agent.delete_session(session_id):
        raise HTTPException(404, "会话不存在")
    return {"ok": True}


@app.get("/api/agent/history")
def get_agent_history(session_id: str = Query(None)):
    return agent.get_history(session_id)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
