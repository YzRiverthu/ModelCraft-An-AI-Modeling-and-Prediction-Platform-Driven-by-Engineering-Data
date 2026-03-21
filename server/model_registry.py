# 模型注册表：保存训练好的模型、加载、单条/批量预测
import json
import pickle
import uuid
import io
from pathlib import Path
from datetime import datetime
from typing import List, Optional, Any
import pandas as pd
import numpy as np

from server.config import MODELS_DIR, TASKS_DIR, ensure_dirs


def _models_meta_path() -> Path:
    ensure_dirs()
    p = MODELS_DIR / "registry.json"
    if not p.exists():
        p.write_text("[]", encoding="utf-8")
    return p


def _load_registry() -> list:
    with open(_models_meta_path(), "r", encoding="utf-8") as f:
        return json.load(f)


def _save_registry(registry: list):
    with open(_models_meta_path(), "w", encoding="utf-8") as f:
        json.dump(registry, f, ensure_ascii=False, indent=2)


def save_model_from_training(training_id: str, display_name: str, task_uuid: str) -> str:
    ensure_dirs()
    task_d = TASKS_DIR / task_uuid
    if not task_d.exists():
        raise FileNotFoundError("任务目录不存在")
    model_dir = task_d / "model"
    config_dir = task_d / "config"
    results_dir = task_d / "results"
    if not (model_dir / "model.pkl").exists():
        raise FileNotFoundError("未找到训练好的模型文件")
    model_uuid = str(uuid.uuid4())
    dest = MODELS_DIR / model_uuid
    dest.mkdir(parents=True, exist_ok=True)
    (dest / "model").mkdir(exist_ok=True)
    (dest / "config").mkdir(exist_ok=True)
    (dest / "data").mkdir(exist_ok=True)
    (dest / "results").mkdir(exist_ok=True)
    (dest / "logs").mkdir(exist_ok=True)
    import shutil
    shutil.copy(model_dir / "model.pkl", dest / "model" / "model.pkl")
    shutil.copy(model_dir / "scaler.pkl", dest / "model" / "scaler.pkl")
    for f in config_dir.glob("*"):
        shutil.copy(f, dest / "config" / f.name)
    with open(dest / "config" / "features.json", "r", encoding="utf-8") as f:
        feats = json.load(f)
    metrics = {}
    if (results_dir / "metrics.json").exists():
        with open(results_dir / "metrics.json", "r", encoding="utf-8") as f:
            metrics = json.load(f)
    created = datetime.now().isoformat()
    meta = {
        "model_uuid": model_uuid,
        "name": display_name,
        "created_at": created,
        "metrics": metrics,
        "feature_columns": feats.get("feature_columns", []),
        "target_columns": feats.get("target_columns", []),
        "model_type": "sklearn",
    }
    with open(dest / "config" / "meta.json", "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
    registry = _load_registry()
    registry.append({
        "model_uuid": model_uuid,
        "name": display_name,
        "created_at": created,
        "metrics": metrics,
        "feature_columns": feats.get("feature_columns", []),
        "target_columns": feats.get("target_columns", []),
        "model_type": "sklearn",
    })
    _save_registry(registry)
    return model_uuid


def list_models() -> list:
    return _load_registry()


def get_model_meta(model_uuid: str) -> Optional[dict]:
    dest = MODELS_DIR / model_uuid
    meta_path = dest / "config" / "meta.json"
    if not meta_path.exists():
        return None
    with open(meta_path, "r", encoding="utf-8") as f:
        return json.load(f)


def load_model_and_scaler(model_uuid: str):
    dest = MODELS_DIR / model_uuid
    model_path = dest / "model" / "model.pkl"
    scaler_path = dest / "model" / "scaler.pkl"
    if not model_path.exists():
        raise FileNotFoundError("模型文件不存在")
    with open(model_path, "rb") as f:
        model = pickle.load(f)
    scaler = None
    if scaler_path.exists():
        with open(scaler_path, "rb") as f:
            scaler = pickle.load(f)
    return model, scaler


def predict_single(model_uuid: str, inputs: dict) -> dict:
    meta = get_model_meta(model_uuid)
    if not meta:
        raise FileNotFoundError("模型不存在")
    features = meta["feature_columns"]
    targets = meta["target_columns"]
    for f in features:
        if f not in inputs:
            raise ValueError(f"缺少输入特征: {f}")
    row = [float(inputs.get(f, 0)) for f in features]
    X = np.array([row])
    model, scaler = load_model_and_scaler(model_uuid)
    if scaler is not None:
        X = scaler.transform(X)
    pred = model.predict(X)
    if np.isscalar(pred):
        pred = [float(pred)]
    elif pred.ndim == 1:
        pred = [float(x) for x in pred]
    else:
        pred = pred[0].tolist()
    if len(pred) != len(targets):
        raise ValueError(
            f"模型输出维度({len(pred)})与输出列数({len(targets)})不一致，请使用多输出配置重新训练并保存模型。"
        )
    return {t: pred[i] for i, t in enumerate(targets)}


def predict_batch(model_uuid: str, df: pd.DataFrame) -> pd.DataFrame:
    meta = get_model_meta(model_uuid)
    if not meta:
        raise FileNotFoundError("模型不存在")
    features = meta["feature_columns"]
    targets = meta["target_columns"]
    for f in features:
        if f not in df.columns:
            raise ValueError(f"缺少列: {f}")
    X = df[features].copy()
    for c in X.columns:
        X[c] = pd.to_numeric(X[c], errors="coerce").fillna(0)
    X = X.astype(np.float64)
    model, scaler = load_model_and_scaler(model_uuid)
    if scaler is not None:
        X = scaler.transform(X)
    pred = model.predict(X)
    out = df.copy()
    if len(targets) == 1:
        out[targets[0]] = pred
    else:
        for i, t in enumerate(targets):
            out[t] = pred[:, i] if pred.ndim > 1 else pred
    return out


def delete_model(model_uuid: str) -> bool:
    dest = MODELS_DIR / model_uuid
    if not dest.exists():
        return False
    import shutil
    shutil.rmtree(dest)
    registry = _load_registry()
    registry = [r for r in registry if r["model_uuid"] != model_uuid]
    _save_registry(registry)
    return True
