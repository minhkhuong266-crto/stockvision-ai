"""Kiểm thử bộ lọc: logic AND/OR/NOT và phân tích câu lệnh tiếng Việt."""
import pandas as pd
import pytest

from app.analysis.screener import evaluate, describe, parse_natural, PRESETS


@pytest.fixture
def feats():
    return pd.DataFrame({
        "sector": ["Ngân hàng", "Thép", "Ngân hàng", "Bán lẻ"],
        "pe": [8.0, 15.0, 12.0, 25.0],
        "roe": [20.0, 10.0, 18.0, 30.0],
        "above_ma20": [True, False, True, True],
    }, index=["A", "B", "C", "D"])


def test_and_or_not(feats):
    node = {"op": "and", "children": [{"field": "sector", "op": "==", "value": "Ngân hàng"}, {"field": "pe", "op": "<", "value": 10}]}
    assert list(feats[evaluate(feats, node)].index) == ["A"]
    node = {"op": "or", "children": [{"field": "pe", "op": "<", "value": 9}, {"field": "roe", "op": ">", "value": 25}]}
    assert list(feats[evaluate(feats, node)].index) == ["A", "D"]
    node = {"op": "not", "children": [{"field": "above_ma20", "op": "==", "value": True}]}
    assert list(feats[evaluate(feats, node)].index) == ["B"]


def test_invalid_field_raises(feats):
    with pytest.raises(ValueError):
        evaluate(feats, {"field": "khong_ton_tai", "op": ">", "value": 1})


def test_describe_is_readable():
    s = describe({"op": "and", "children": [{"field": "pe", "op": "<", "value": 10}, {"field": "roe", "op": ">", "value": 15}]})
    assert "VÀ" in s and "P/E" in s


def test_parse_natural_spec_sentence():
    q = "Tìm cổ phiếu ngân hàng có P/E dưới 10, ROE trên 15%, đang tích lũy ít nhất 20 phiên và chưa tăng quá 5% trong 1 tháng"
    node = parse_natural(q)
    fields = {(c["field"], c["op"]) for c in node["conditions"]["children"]} if "conditions" in node else {(c["field"], c["op"]) for c in node["children"]}
    assert ("sector", "==") in fields
    assert ("pe", "<") in fields
    assert ("roe", ">") in fields
    assert ("consolidation_days", ">=") in fields
    assert ("ret20", "<") in fields


def test_presets_count():
    assert len(PRESETS) == 30
