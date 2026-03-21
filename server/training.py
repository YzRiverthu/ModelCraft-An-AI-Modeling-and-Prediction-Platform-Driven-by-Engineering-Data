# 模型训练：任务管理、训练执行、进度存储
import json
import uuid
import shutil
from pathlib import Path
from typing import List, Optional, Any
import numpy as np
import pandas as pd
from sklearn.linear_model import LinearRegression, Ridge, Lasso
from sklearn.tree import DecisionTreeRegressor
from sklearn.ensemble import RandomForestRegressor, GradientBoostingRegressor
from sklearn.svm import SVR
from sklearn.neighbors import KNeighborsRegressor
from sklearn.neural_network import MLPRegressor
from sklearn.model_selection import train_test_split
from sklearn.metrics import r2_score, mean_absolute_error, mean_squared_error
from sklearn.multioutput import MultiOutputRegressor

from server.config import TASKS_DIR, ensure_dirs
from server.data_processor import (
    load_data_from_bytes,
    validate_data,
    get_column_types,
    compute_feature_importance,
    prepare_features_targets,
)

try:
    import xgboost as xgb
    HAS_XGB = True
except ImportError:
    HAS_XGB = False
try:
    import lightgbm as lgb
    HAS_LGB = True
except ImportError:
    HAS_LGB = False

# 训练状态存储 {training_id: {status, progress, metrics, ...}}
_training_status: dict = {}

# 任务与 training_id 映射 {task_uuid: training_id}
_task_to_training: dict = {}

# 可用模型及默认参数
MODEL_REGISTRY = {
    "linear_regression": {"type": "ml", "model": LinearRegression, "params": {}},
    "ridge": {"type": "ml", "model": Ridge, "params": {"alpha": 1.0}},
    "lasso": {"type": "ml", "model": Lasso, "params": {"alpha": 1.0}},
    "decision_tree": {"type": "ml", "model": DecisionTreeRegressor, "params": {"max_depth": 10}},
    "random_forest": {"type": "ml", "model": RandomForestRegressor, "params": {"n_estimators": 100}},
    "gradient_boosting": {"type": "ml", "model": GradientBoostingRegressor, "params": {"n_estimators": 100}},
    "xgboost": {"type": "ml", "model": xgb.XGBRegressor if HAS_XGB else None, "params": {"n_estimators": 100}},
    "lightgbm": {"type": "ml", "model": lgb.LGBMRegressor if HAS_LGB else None, "params": {"n_estimators": 100}},
    "svr": {"type": "ml", "model": SVR, "params": {"kernel": "rbf"}},
    "knn": {"type": "ml", "model": KNeighborsRegressor, "params": {"n_neighbors": 5}},
    "mlp": {"type": "dl", "model": MLPRegressor, "params": {"hidden_layer_sizes": (64, 32), "max_iter": 500}},
}


def _task_dir(task_uuid: str) -> Path:
    ensure_dirs()
    d = TASKS_DIR / task_uuid
    d.mkdir(parents=True, exist_ok=True)
    return d


def save_uploaded_data(task_uuid: str, content: bytes, filename: str) -> tuple:
    ensure_dirs()
    task_d = _task_dir(task_uuid)
    data_dir = task_d / "data"
    data_dir.mkdir(exist_ok=True)
    path = data_dir / "original"
    path = path.with_suffix(Path(filename).suffix)
    path.write_bytes(content)
    df = load_data_from_bytes(content, filename)
    ok, msg = validate_data(df)
    if not ok:
        return None, msg
    columns = list(df.columns)
    preview = df.head(5).to_dict(orient="records")
    for row in preview:
        for k, v in row.items():
            if isinstance(v, (np.integer, np.floating)):
                row[k] = float(v) if np.isfinite(v) else None
    from datetime import datetime
    meta = {"task_uuid": task_uuid, "columns": columns, "row_count": len(df), "created_at": datetime.now().isoformat()}
    with open(task_d / "meta.json", "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False)
    return {
        "task_uuid": task_uuid,
        "columns": columns,
        "preview": preview,
        "row_count": len(df),
    }, None


def get_available_models() -> list:
    result = []
    for name, meta in MODEL_REGISTRY.items():
        if meta["model"] is None:
            continue
        result.append({
            "name": name,
            "type": meta["type"],
            "description": name.replace("_", " ").title(),
            "params": list(meta["params"].keys()),
        })
    return result


def run_training(
    task_uuid: str,
    model_name: str,
    hyperparams: dict,
    feature_columns: List[str],
    target_columns: List[str],
    train_ratio: float = 0.8,
    val_ratio: float = 0.1,
    test_ratio: float = 0.1,
    training_id: Optional[str] = None,
) -> str:
    ensure_dirs()
    if training_id is None:
        training_id = str(uuid.uuid4())
    _training_status[training_id] = {"status": "running", "progress": 0, "message": "训练中..."}
    _task_to_training[task_uuid] = training_id
    task_d = _task_dir(task_uuid)
    data_dir = task_d / "data"
    data_path = next(data_dir.glob("original*"), None)
    if not data_path or not data_path.exists():
        raise FileNotFoundError("未找到上传的数据文件")
    df = pd.read_csv(data_path) if data_path.suffix == ".csv" else pd.read_excel(data_path)
    for col in feature_columns + target_columns:
        if col not in df.columns:
            raise ValueError(f"列不存在: {col}")
    X = df[feature_columns].copy()
    y = df[target_columns].copy()
    for c in X.columns:
        X[c] = pd.to_numeric(X[c], errors="coerce").fillna(0)
    X = X.astype(np.float64)
    for c in y.columns:
        y[c] = pd.to_numeric(y[c], errors="coerce").fillna(0)
    y = y.astype(np.float64)
    n_targets = len(target_columns)
    train_ix, test_ix = train_test_split(np.arange(len(df)), test_size=1 - train_ratio, random_state=42)
    val_size = val_ratio / (train_ratio + val_ratio)
    train_ix, val_ix = train_test_split(train_ix, test_size=val_size, random_state=42)
    X_train, X_val, X_test = X.iloc[train_ix], X.iloc[val_ix], X.iloc[test_ix]
    y_train = y.iloc[train_ix]
    y_val = y.iloc[val_ix]
    y_test = y.iloc[test_ix]
    if n_targets == 1:
        y_train_arr = y_train.iloc[:, 0].values
        y_val_arr = y_val.iloc[:, 0].values
        y_test_arr = y_test.iloc[:, 0].values
    else:
        y_train_arr = y_train.values
        y_val_arr = y_val.values
        y_test_arr = y_test.values
    from sklearn.preprocessing import StandardScaler
    scaler = StandardScaler()
    X_train_s = scaler.fit_transform(X_train)
    X_val_s = scaler.transform(X_val)
    X_test_s = scaler.transform(X_test)
    meta = MODEL_REGISTRY.get(model_name)
    if not meta or meta["model"] is None:
        raise ValueError(f"未知模型: {model_name}")
    params = {**meta["params"], **hyperparams}
    base_estimator = meta["model"](**params)
    if n_targets > 1:
        model = MultiOutputRegressor(base_estimator)
    else:
        model = base_estimator
    try:
        model.fit(X_train_s, y_train_arr)
        _training_status[training_id]["progress"] = 0.9
        y_pred = model.predict(X_test_s)
        r2 = r2_score(y_test_arr, y_pred, multioutput="uniform_average")
        mae = mean_absolute_error(y_test_arr, y_pred, multioutput="uniform_average")
        mse = mean_squared_error(y_test_arr, y_pred, multioutput="uniform_average")
        rmse = np.sqrt(mse)
        metrics = {"r2": r2, "mae": mae, "mse": mse, "rmse": rmse}
        _training_status[training_id].update({
            "status": "completed",
            "progress": 1.0,
            "metrics": metrics,
            "message": "完成",
        })
        results_dir = task_d / "results"
        results_dir.mkdir(exist_ok=True)
        config_dir = task_d / "config"
        config_dir.mkdir(exist_ok=True)
        model_dir = task_d / "model"
        model_dir.mkdir(exist_ok=True)
        import pickle
        with open(model_dir / "model.pkl", "wb") as f:
            pickle.dump(model, f)
        with open(model_dir / "scaler.pkl", "wb") as f:
            pickle.dump(scaler, f)
        with open(config_dir / "features.json", "w", encoding="utf-8") as f:
            json.dump({"feature_columns": feature_columns, "target_columns": target_columns}, f, ensure_ascii=False)
        with open(config_dir / "hyperparams.json", "w", encoding="utf-8") as f:
            json.dump({"model_name": model_name, "hyperparams": params}, f, ensure_ascii=False)
        with open(results_dir / "metrics.json", "w", encoding="utf-8") as f:
            json.dump(metrics, f, ensure_ascii=False)
        if y_pred.ndim == 1:
            pred_df = pd.DataFrame({"actual": y_test_arr, "predicted": y_pred})
        else:
            pred_cols = {}
            for i, t in enumerate(target_columns):
                pred_cols[f"actual_{t}"] = y_test_arr[:, i]
                pred_cols[f"pred_{t}"] = y_pred[:, i]
            pred_df = pd.DataFrame(pred_cols)
        pred_df.to_csv(results_dir / "predictions.csv", index=False)
        _training_status[training_id]["task_uuid"] = task_uuid
        _training_status[training_id]["feature_columns"] = feature_columns
        _training_status[training_id]["target_columns"] = target_columns
        _training_status[training_id]["model_name"] = model_name
    except Exception as e:
        _training_status[training_id]["status"] = "failed"
        _training_status[training_id]["message"] = str(e)
        raise
    return training_id


def get_training_progress(training_id: str) -> Optional[dict]:
    return _training_status.get(training_id)


def get_training_results(training_id: str) -> Optional[dict]:
    info = _training_status.get(training_id)
    if not info or info.get("status") != "completed":
        return None
    task_uuid = info.get("task_uuid")
    if not task_uuid:
        return None
    task_d = TASKS_DIR / task_uuid
    results_dir = task_d / "results"
    plot_urls = {}
    if (results_dir / "loss_curve.png").exists():
        plot_urls["loss_curve"] = f"/static/tasks/{task_uuid}/results/loss_curve.png"
    return {
        "training_id": training_id,
        "status": info["status"],
        "metrics": info.get("metrics", {}),
        "plot_urls": plot_urls,
        "feature_importance": [],
        "task_uuid": task_uuid,
    }


def get_task_info_for_save(training_id: str) -> Optional[dict]:
    return _training_status.get(training_id)


def list_tasks() -> List[dict]:
    ensure_dirs()
    if not TASKS_DIR.exists():
        return []
    result = []
    for d in TASKS_DIR.iterdir():
        if not d.is_dir():
            continue
        task_uuid = d.name
        meta_path = d / "meta.json"
        created_at = ""
        row_count = 0
        if meta_path.exists():
            with open(meta_path, "r", encoding="utf-8") as f:
                meta = json.load(f)
            created_at = meta.get("created_at", "")
            row_count = meta.get("row_count", 0)
        training_id = _task_to_training.get(task_uuid)
        status = "pending"
        progress = 0.0
        if training_id and training_id in _training_status:
            st = _training_status[training_id]
            status = st.get("status", "pending")
            progress = st.get("progress", 0.0)
        result.append({
            "task_uuid": task_uuid,
            "status": status,
            "progress": progress,
            "created_at": created_at,
            "training_id": training_id,
            "row_count": row_count,
        })
    result.sort(key=lambda x: x.get("created_at", ""), reverse=True)
    return result


def get_task_detail(task_uuid: str) -> Optional[dict]:
    task_d = TASKS_DIR / task_uuid
    if not task_d.exists():
        return None
    meta_path = task_d / "meta.json"
    out = {"task_uuid": task_uuid, "status": "pending", "progress": 0.0, "created_at": ""}
    if meta_path.exists():
        with open(meta_path, "r", encoding="utf-8") as f:
            out.update(json.load(f))
    training_id = _task_to_training.get(task_uuid)
    if training_id and training_id in _training_status:
        st = _training_status[training_id]
        out["status"] = st.get("status", "pending")
        out["progress"] = st.get("progress", 0.0)
        out["training_id"] = training_id
        out["metrics"] = st.get("metrics")
    return out
