# 数据处理：解析 CSV/Excel、验证、标准化与特征工程
import io
import numpy as np
import pandas as pd
from pathlib import Path
from typing import List, Tuple, Optional
from sklearn.preprocessing import StandardScaler
from sklearn.ensemble import RandomForestRegressor

ALLOWED_DATA_SUFFIX = {".csv", ".xlsx", ".xls"}


def load_data(file_path: Path) -> pd.DataFrame:
    suffix = file_path.suffix.lower()
    if suffix == ".csv":
        df = pd.read_csv(file_path, encoding="utf-8-sig")
    elif suffix in (".xlsx", ".xls"):
        df = pd.read_excel(file_path)
    else:
        raise ValueError(f"不支持的文件格式: {suffix}")
    return df


def load_data_from_bytes(content: bytes, filename: str) -> pd.DataFrame:
    suffix = Path(filename).suffix.lower()
    if suffix == ".csv":
        df = pd.read_csv(io.BytesIO(content), encoding="utf-8-sig")
    elif suffix in (".xlsx", ".xls"):
        df = pd.read_excel(io.BytesIO(content))
    else:
        raise ValueError(f"不支持的文件格式: {suffix}")
    return df


def validate_data(df: pd.DataFrame) -> Tuple[bool, str]:
    if df.empty or len(df) < 2:
        return False, "数据行数过少，建议至少 100 条"
    if df.isnull().any().any():
        return False, "数据中存在空值，请先处理缺失值"
    for col in df.columns:
        try:
            pd.to_numeric(df[col], errors="raise")
        except (TypeError, ValueError):
            pass  # 可能是分类型，允许
    return True, ""


def get_column_types(df: pd.DataFrame) -> dict:
    types = {}
    for col in df.columns:
        try:
            pd.to_numeric(df[col], errors="raise")
            types[col] = "numeric"
        except (TypeError, ValueError):
            types[col] = "categorical"
    return types


def compute_feature_importance(
    X: pd.DataFrame, y: pd.DataFrame, n_estimators: int = 50
) -> List[Tuple[str, float]]:
    model = RandomForestRegressor(n_estimators=n_estimators, random_state=42)
    model.fit(X, y if y.shape[1] == 1 else y.iloc[:, 0])
    imp = model.feature_importances_
    names = list(X.columns)
    pairs = list(zip(names, imp.tolist()))
    pairs.sort(key=lambda x: -x[1])
    return pairs


def prepare_features_targets(
    df: pd.DataFrame,
    feature_columns: List[str],
    target_columns: List[str],
    scaler: Optional[StandardScaler] = None,
    fit_scaler: bool = True,
):
    X = df[feature_columns].copy()
    y = df[target_columns].copy()
    for col in X.columns:
        if X[col].dtype == object or X[col].dtype.name == "category":
            X[col] = pd.to_numeric(X[col], errors="coerce").fillna(0)
    X = X.astype(np.float64)
    if scaler is None:
        scaler = StandardScaler()
    if fit_scaler:
        X_scaled = scaler.fit_transform(X)
    else:
        X_scaled = scaler.transform(X)
    return np.asarray(X_scaled), y.values, scaler
