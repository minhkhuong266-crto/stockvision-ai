"""News AI: khử trùng lặp, phân loại sắc thái bằng từ điển tiếng Việt, mức ảnh hưởng, tác động chính sách theo ngành."""
from __future__ import annotations

import hashlib
import re
from datetime import datetime

POSITIVE = ["tăng trưởng", "tăng", "vượt kế hoạch", "lãi", "lợi nhuận tăng", "mua ròng", "kỷ lục", "hưởng lợi", "phục hồi",
            "nâng hạng", "ổn định", "cổ tức", "mở rộng", "ký hợp đồng", "trúng thầu", "nới lỏng", "giảm lãi suất", "khơi thông"]
NEGATIVE = ["giảm", "lỗ", "thua lỗ", "xử phạt", "bán ròng", "đình chỉ", "hủy niêm yết", "nợ xấu", "áp lực", "thuế đối ứng",
            "bất lợi", "rủi ro", "cắt giảm", "khởi tố", "điều tra", "vi phạm", "chậm tiến độ", "giảm mạnh", "thắt chặt", "tăng lãi suất"]
HIGH_IMPACT = ["lãi suất", "thuế", "tín dụng", "đầu tư công", "luật đất đai", "nâng hạng", "khởi tố", "hủy niêm yết", "krx", "opec"]

POLICY_MAP = {
    "lãi suất": {"huong_loi": ["Ngân hàng", "Chứng khoán", "Bất động sản"], "bat_loi": [], "co_che": "Lãi suất thấp làm giảm chi phí vốn, tăng định giá tài sản rủi ro và cải thiện cầu tín dụng."},
    "tín dụng": {"huong_loi": ["Ngân hàng", "Bất động sản", "Xây dựng"], "bat_loi": [], "co_che": "Room tín dụng cao hơn giúp ngân hàng tăng thu nhập lãi và doanh nghiệp BĐS tiếp cận vốn."},
    "đầu tư công": {"huong_loi": ["Đầu tư công", "Xây dựng", "Vật liệu xây dựng", "Thép"], "bat_loi": [], "co_che": "Giải ngân hạ tầng tạo đơn hàng trực tiếp cho nhà thầu và vật liệu."},
    "thuế đối ứng": {"huong_loi": [], "bat_loi": ["Dệt may", "Gỗ và lâm sản", "Thủy sản", "BĐS khu công nghiệp"], "co_che": "Thuế nhập khẩu cao hơn làm giảm biên lợi nhuận xuất khẩu và dòng vốn FDI."},
    "thuế": {"huong_loi": [], "bat_loi": ["Dệt may", "Thủy sản", "Gỗ và lâm sản"], "co_che": "Thay đổi thuế ảnh hưởng chi phí đầu vào hoặc giá bán."},
    "đất đai": {"huong_loi": ["Bất động sản", "BĐS khu công nghiệp"], "bat_loi": [], "co_che": "Pháp lý rõ ràng giúp mở khóa nguồn cung dự án và dòng tiền bán hàng."},
    "giá dầu": {"huong_loi": ["Dầu khí"], "bat_loi": ["Hàng không", "Điện", "Phân bón"], "co_che": "Giá dầu tăng cải thiện doanh thu thượng nguồn nhưng tăng chi phí nhiên liệu."},
    "giá thép": {"huong_loi": ["Thép"], "bat_loi": ["Xây dựng"], "co_che": "Giá bán tăng cải thiện biên lợi nhuận nhà sản xuất thép, tăng chi phí nhà thầu."},
    "nâng hạng": {"huong_loi": ["Chứng khoán", "Ngân hàng"], "bat_loi": [], "co_che": "Dòng vốn ngoại thụ động vào thị trường làm tăng thanh khoản và phí môi giới."},
    "krx": {"huong_loi": ["Chứng khoán"], "bat_loi": [], "co_che": "Hệ thống mới mở đường cho sản phẩm mới và thanh khoản cao hơn."},
    "xuất khẩu": {"huong_loi": ["Thủy sản", "Dệt may", "Gỗ và lâm sản", "Cảng biển", "Logistics"], "bat_loi": [], "co_che": "Đơn hàng xuất khẩu tăng kéo theo sản lượng và hoạt động cảng, vận tải."},
}


def dedupe_hash(title: str, published_at: datetime) -> str:
    norm = re.sub(r"\W+", " ", title.lower()).strip()
    return hashlib.sha1(f"{norm}|{published_at:%Y-%m-%d}".encode()).hexdigest()


def analyze_news(title: str, summary: str, tickers: list[str], sectors: list[str]) -> dict:
    text = f"{title} {summary}".lower()
    pos = sum(text.count(w) for w in POSITIVE)
    neg = sum(text.count(w) for w in NEGATIVE)
    if pos > neg + 0:
        sentiment = "positive"
    elif neg > pos:
        sentiment = "negative"
    else:
        sentiment = "neutral"
    impact = 1 + min(4, (pos + neg) // 2 + sum(1 for k in HIGH_IMPACT if k in text))
    policy = []
    all_sectors = set(sectors)
    for k, v in POLICY_MAP.items():
        if k in text:
            policy.append({"chu_de": k, **v, "muc_chac_chan": "trung bình" if "demo" in text else "thấp"})
            all_sectors.update(v["huong_loi"])
    short = "Tích cực ngắn hạn: giá có thể phản ứng ngay trong 1–3 phiên." if sentiment == "positive" else (
        "Tiêu cực ngắn hạn: áp lực bán có thể xuất hiện ở phiên kế tiếp." if sentiment == "negative" else "Ảnh hưởng ngắn hạn không rõ ràng.")
    long = "Cần theo dõi KQKD các quý tới để xác nhận." if impact >= 3 else "Ít tác động dài hạn."
    return {"sentiment": sentiment, "impact": int(impact), "sectors": sorted(all_sectors), "tickers": tickers,
            "policy_impact": policy, "short_term": short, "long_term": long,
            "loai": "du_kien" if "demo" in text else "cong_bo",
            "ghi_chu": "Phân loại bằng từ điển quy tắc; kết quả là nhận định tự động, không phải khuyến nghị."}
