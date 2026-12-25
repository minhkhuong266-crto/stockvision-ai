"""Dự báo xu hướng 1/2/3/5/10/20 phiên: mô hình phân lớp 3 kịch bản, huấn luyện walk-forward, báo cáo độ chính xác
ngoài mẫu và hiệu chỉnh. Chỉ hiển thị xác suất khi kiểm định ngoài mẫu đạt ngưỡng tối thiểu.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

HORIZONS = [1, 2, 3, 5, 10, 20]
MIN_OOS_SAMPLES = 120
MIN_ACCURACY_GAIN = 0.02  # phải tốt hơn dự đoán lớp phổ biến ít nhất 2 điểm %


def _features(idx: pd.DataFrame) -> pd.DataFrame:
    f = pd.DataFrame(index=idx.index)
    f["ret1"] = idx["ret1"]
    f["ret5"] = idx["ret5"]
    f["ret20"] = idx["ret20"]
    f["ma20_dist"] = idx["close"] / idx["ma20"] - 1
    f["ma50_dist"] = idx["close"] / idx["ma50"] - 1
    f["rsi"] = idx["rsi"] / 100
    f["macd_hist"] = idx["macd_hist"] / idx["close"]
    f["adx"] = idx["adx"] / 100
    f["vol_ratio"] = idx["vol_ratio"]
    f["atr_pct"] = idx["atr_pct"]
    f["cmf"] = idx["cmf"]
    f["dd"] = idx["dd_from_high"]
    return f


def _labels(close: pd.Series, h: int, thr: float) -> pd.Series:
    fwd = close.shift(-h) / close - 1
    return pd.Series(np.where(fwd > thr, 2, np.where(fwd < -thr, 0, 1)), index=close.index).where(fwd.notna())


def run_forecast(idx: pd.DataFrame) -> dict:
    try:
        from sklearn.linear_model import LogisticRegression
        from sklearn.preprocessing import StandardScaler
        from sklearn.pipeline import make_pipeline
    except Exception:  # pragma: no cover
        return {"available": False, "reason": "Chưa cài scikit-learn"}
    X_all = _features(idx)
    results = []
    last_close = float(idx["close"].iloc[-1])
    atr = float(idx["atr"].iloc[-1])
    sr_sup = float(idx["lo20"].iloc[-1])
    sr_res = float(idx["hi20"].iloc[-1])
    for h in HORIZONS:
        # Ngưỡng = phân vị 1/3 của |lợi suất h phiên| trên 70% dữ liệu đầu (phần huấn luyện) -> ba lớp cân bằng
        fwd_abs = (idx["close"].shift(-h) / idx["close"] - 1).abs().dropna()
        thr = float(np.quantile(fwd_abs.iloc[: int(len(fwd_abs) * 0.7)], 1 / 3))
        y_all = _labels(idx["close"], h, thr)
        data = pd.concat([X_all, y_all.rename("y")], axis=1).dropna()
        if len(data) < 300:
            results.append({"horizon": h, "calibrated": False, "reason": "Không đủ dữ liệu"})
            continue
        X, y = data.drop(columns="y").values, data["y"].astype(int).values
        # Walk-forward: huấn luyện cửa sổ mở rộng, dự báo khối 60 phiên tiếp theo
        preds, probs, trues = [], [], []
        start = 250
        step = 60
        for s in range(start, len(X) - 1, step):
            tr_end = s - h  # chừa khoảng trống để không rò rỉ nhãn tương lai
            if tr_end < 150:
                continue
            model = make_pipeline(StandardScaler(), LogisticRegression(max_iter=500))
            model.fit(X[:tr_end], y[:tr_end])
            te = slice(s, min(s + step, len(X)))
            p = model.predict_proba(X[te])
            # sắp xếp cột theo lớp 0,1,2
            full = np.zeros((p.shape[0], 3))
            for ci, cls in enumerate(model.classes_):
                full[:, cls] = p[:, ci]
            probs.append(full)
            preds.append(full.argmax(1))
            trues.append(y[te])
        if not preds:
            results.append({"horizon": h, "calibrated": False, "reason": "Không đủ dữ liệu ngoài mẫu"})
            continue
        P = np.vstack(probs)
        yp = np.concatenate(preds)
        yt = np.concatenate(trues)
        acc = float((yp == yt).mean())
        base = float(np.bincount(yt, minlength=3).max() / len(yt))
        # độ tin cậy (reliability) theo xác suất lớp dự đoán
        conf = P.max(1)
        bins = np.linspace(0.3, 1.0, 8)
        rel = []
        for b0, b1 in zip(bins[:-1], bins[1:]):
            m = (conf >= b0) & (conf < b1)
            if m.sum() >= 10:
                rel.append({"conf_from": round(float(b0), 2), "conf_to": round(float(b1), 2), "n": int(m.sum()), "accuracy": round(float((yp[m] == yt[m]).mean()), 3)})
        calibrated = len(yt) >= MIN_OOS_SAMPLES and acc >= base + MIN_ACCURACY_GAIN
        # mô hình cuối cùng trên toàn bộ dữ liệu để dự báo hiện tại
        model = make_pipeline(StandardScaler(), LogisticRegression(max_iter=500))
        model.fit(X, y)
        x_now = X_all.iloc[[-1]].values
        p_now = np.zeros(3)
        if not np.isnan(x_now).any():
            pr = model.predict_proba(x_now)[0]
            for ci, cls in enumerate(model.classes_):
                p_now[cls] = pr[ci]
        move = thr * last_close
        scen = [
            {"name": "Tăng điểm", "prob": round(float(p_now[2]) * 100, 1) if calibrated else None, "key": "up",
             "condition": f"Giữ trên hỗ trợ {sr_sup:,.0f} và thanh khoản duy trì trên trung bình 20 phiên",
             "range": [round(last_close + move, 1), round(last_close + move + atr * np.sqrt(h), 1)],
             "confirm": f"Đóng cửa trên {sr_res:,.0f} với khối lượng tăng", "invalidate": f"Đóng cửa dưới {sr_sup:,.0f}"},
            {"name": "Đi ngang", "prob": round(float(p_now[1]) * 100, 1) if calibrated else None, "key": "flat",
             "condition": f"Dao động trong biên ±{thr * 100:.1f}% quanh {last_close:,.0f}",
             "range": [round(last_close - move, 1), round(last_close + move, 1)],
             "confirm": "Biên độ phiên thu hẹp, khối lượng giảm", "invalidate": "Phá vỡ một trong hai biên với khối lượng lớn"},
            {"name": "Giảm điểm", "prob": round(float(p_now[0]) * 100, 1) if calibrated else None, "key": "down",
             "condition": f"Thủng hỗ trợ {sr_sup:,.0f}, số mã giảm áp đảo",
             "range": [round(last_close - move - atr * np.sqrt(h), 1), round(last_close - move, 1)],
             "confirm": f"Đóng cửa dưới {sr_sup:,.0f} với khối lượng tăng", "invalidate": f"Lấy lại {last_close:,.0f} trong 2 phiên"},
        ]
        results.append({"horizon": h, "threshold_pct": round(thr * 100, 2), "calibrated": bool(calibrated), "scenarios": scen,
                        "support": round(sr_sup, 1), "resistance": round(sr_res, 1),
                        "oos": {"samples": int(len(yt)), "accuracy": round(acc, 3), "baseline_accuracy": round(base, 3),
                                "gain": round(acc - base, 3), "reliability": rel},
                        "reason": None if calibrated else f"Độ chính xác ngoài mẫu {acc * 100:.1f}% chưa vượt mức cơ sở {base * 100:.1f}% + {MIN_ACCURACY_GAIN * 100:.0f} điểm, nên không hiển thị xác suất."})
    return {"available": True, "model": "LogisticRegression (walk-forward, cửa sổ mở rộng, bước 60 phiên)", "horizons": results,
            "note": "Xác suất chỉ hiển thị cho kỳ hạn đã vượt kiểm định ngoài mẫu. Dự báo là kết quả thống kê, không phải khuyến nghị."}
