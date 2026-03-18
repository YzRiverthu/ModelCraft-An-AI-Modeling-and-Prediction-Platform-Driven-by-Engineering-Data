# 数据分析模块 - 卡片存储与接口
import json
import uuid
from pathlib import Path
from server.config import ASSETS_ANALYSIS
from server.schemas import AnalysisCard, AnalysisCardCreate, AnalysisCardUpdate

CARDS_FILE = Path(__file__).resolve().parent.parent / "data" / "analysis_cards.json"


def _load_cards() -> list:
    CARDS_FILE.parent.mkdir(parents=True, exist_ok=True)
    if not CARDS_FILE.exists():
        # 预设示例卡片
        preset = [
            {"id": "card_preset_1", "title": "特征相关性热力图", "caption": "展示各特征之间的相关系数", "image_url": "", "analysis": "可用于特征筛选与多重共线性检查。"},
            {"id": "card_preset_2", "title": "数据分布概览", "caption": "数值型特征分布", "image_url": "", "analysis": "了解数据整体分布与异常值情况。"},
        ]
        _save_cards(preset)
        return preset
    with open(CARDS_FILE, "r", encoding="utf-8") as f:
        return json.load(f)


def _save_cards(cards: list):
    CARDS_FILE.parent.mkdir(parents=True, exist_ok=True)
    with open(CARDS_FILE, "w", encoding="utf-8") as f:
        json.dump(cards, f, ensure_ascii=False, indent=2)


def get_all_cards() -> list[AnalysisCard]:
    cards = _load_cards()
    return [AnalysisCard(**c) for c in cards]


def get_card(card_id: str) -> AnalysisCard | None:
    cards = _load_cards()
    for c in cards:
        if c["id"] == card_id:
            return AnalysisCard(**c)
    return None


def create_card(data: AnalysisCardCreate) -> AnalysisCard:
    cards = _load_cards()
    card = AnalysisCard(
        id=f"card_{uuid.uuid4().hex[:12]}",
        title=data.title,
        caption=data.caption or "",
        image_url=data.image_url or "",
        analysis=data.analysis or "",
    )
    cards.append(card.model_dump())
    _save_cards(cards)
    return card


def update_card(card_id: str, data: AnalysisCardUpdate) -> AnalysisCard | None:
    cards = _load_cards()
    for i, c in enumerate(cards):
        if c["id"] == card_id:
            updated = {**c, **data.model_dump(exclude_unset=True)}
            cards[i] = updated
            _save_cards(cards)
            return AnalysisCard(**updated)
    return None


def delete_card(card_id: str) -> bool:
    cards = _load_cards()
    for i, c in enumerate(cards):
        if c["id"] == card_id:
            cards.pop(i)
            _save_cards(cards)
            return True
    return False
