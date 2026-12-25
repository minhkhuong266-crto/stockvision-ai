"""Danh sách mã và ngành dùng cho chế độ DEMO.

Mã cổ phiếu là mã niêm yết thật trên thị trường Việt Nam để giao diện quen thuộc, nhưng TOÀN BỘ giá,
khối lượng, báo cáo tài chính và tin tức trong chế độ DEMO là dữ liệu MÔ PHỎNG được sinh bằng thuật toán,
không phản ánh diễn biến thật của các doanh nghiệp này.
"""

# (ticker, tên, sàn, ngành, số CP lưu hành (triệu), giá khởi điểm (nghìn đồng), beta ngành)
DEMO_UNIVERSE = [
    # Ngân hàng
    ("VCB", "Ngân hàng Ngoại thương", "HOSE", "Ngân hàng", 5589, 88, 0.9),
    ("BID", "Ngân hàng Đầu tư và Phát triển", "HOSE", "Ngân hàng", 5700, 45, 1.0),
    ("CTG", "Ngân hàng Công thương", "HOSE", "Ngân hàng", 5370, 32, 1.1),
    ("TCB", "Ngân hàng Kỹ thương", "HOSE", "Ngân hàng", 7050, 24, 1.2),
    ("MBB", "Ngân hàng Quân đội", "HOSE", "Ngân hàng", 5200, 21, 1.2),
    ("ACB", "Ngân hàng Á Châu", "HOSE", "Ngân hàng", 4470, 25, 1.0),
    ("STB", "Ngân hàng Sài Gòn Thương Tín", "HOSE", "Ngân hàng", 1885, 30, 1.4),
    # Chứng khoán
    ("SSI", "Chứng khoán SSI", "HOSE", "Chứng khoán", 1970, 30, 1.5),
    ("VND", "Chứng khoán VNDirect", "HOSE", "Chứng khoán", 1520, 17, 1.7),
    ("VCI", "Chứng khoán Vietcap", "HOSE", "Chứng khoán", 720, 38, 1.6),
    ("HCM", "Chứng khoán TP.HCM", "HOSE", "Chứng khoán", 760, 26, 1.5),
    ("SHS", "Chứng khoán Sài Gòn - Hà Nội", "HNX", "Chứng khoán", 813, 15, 1.8),
    # Bất động sản
    ("VHM", "Vinhomes", "HOSE", "Bất động sản", 4354, 42, 1.3),
    ("VIC", "Vingroup", "HOSE", "Bất động sản", 3820, 45, 1.4),
    ("NVL", "Novaland", "HOSE", "Bất động sản", 1950, 12, 1.9),
    ("DXG", "Đất Xanh", "HOSE", "Bất động sản", 720, 16, 1.8),
    ("NLG", "Nam Long", "HOSE", "Bất động sản", 385, 36, 1.3),
    # BĐS khu công nghiệp
    ("KBC", "Kinh Bắc", "HOSE", "BĐS khu công nghiệp", 768, 28, 1.5),
    ("IDC", "IDICO", "HNX", "BĐS khu công nghiệp", 330, 50, 1.2),
    ("SZC", "Sonadezi Châu Đức", "HOSE", "BĐS khu công nghiệp", 180, 38, 1.4),
    # Thép
    ("HPG", "Hòa Phát", "HOSE", "Thép", 6396, 26, 1.3),
    ("HSG", "Hoa Sen", "HOSE", "Thép", 616, 20, 1.6),
    ("NKG", "Nam Kim", "HOSE", "Thép", 263, 22, 1.7),
    # Dầu khí
    ("GAS", "PV GAS", "HOSE", "Dầu khí", 2296, 75, 0.9),
    ("PVD", "PV Drilling", "HOSE", "Dầu khí", 556, 26, 1.3),
    ("PVS", "PTSC", "HNX", "Dầu khí", 478, 34, 1.3),
    ("BSR", "Lọc hóa dầu Bình Sơn", "UPCOM", "Dầu khí", 3100, 19, 1.2),
    ("PLX", "Petrolimex", "HOSE", "Dầu khí", 1270, 37, 1.0),
    # Bán lẻ
    ("MWG", "Thế Giới Di Động", "HOSE", "Bán lẻ", 1463, 52, 1.2),
    ("PNJ", "Vàng bạc Phú Nhuận", "HOSE", "Bán lẻ", 334, 90, 0.9),
    ("FRT", "FPT Retail", "HOSE", "Bán lẻ", 136, 120, 1.3),
    ("DGW", "Digiworld", "HOSE", "Bán lẻ", 167, 45, 1.4),
    # Công nghệ
    ("FPT", "FPT", "HOSE", "Công nghệ", 1470, 110, 0.9),
    ("CMG", "CMC", "HOSE", "Công nghệ", 150, 48, 1.2),
    ("ELC", "Elcom", "HOSE", "Công nghệ", 83, 22, 1.3),
    # Điện, năng lượng
    ("POW", "PV Power", "HOSE", "Điện", 2342, 12, 1.0),
    ("REE", "Cơ điện lạnh", "HOSE", "Điện", 410, 65, 0.8),
    ("NT2", "Điện lực Dầu khí Nhơn Trạch 2", "HOSE", "Điện", 288, 24, 0.9),
    ("GEG", "Điện Gia Lai", "HOSE", "Năng lượng", 340, 13, 1.1),
    # Xây dựng, đầu tư công, VLXD
    ("VCG", "Vinaconex", "HOSE", "Xây dựng", 535, 20, 1.5),
    ("HHV", "Đèo Cả", "HOSE", "Đầu tư công", 411, 13, 1.4),
    ("LCG", "Lizen", "HOSE", "Đầu tư công", 192, 11, 1.6),
    ("HT1", "Xi măng Hà Tiên", "HOSE", "Vật liệu xây dựng", 381, 12, 1.1),
    ("BMP", "Nhựa Bình Minh", "HOSE", "Vật liệu xây dựng", 82, 100, 0.7),
    # Hóa chất, phân bón
    ("DGC", "Hóa chất Đức Giang", "HOSE", "Hóa chất", 380, 95, 1.2),
    ("DPM", "Đạm Phú Mỹ", "HOSE", "Phân bón", 391, 34, 1.0),
    ("DCM", "Đạm Cà Mau", "HOSE", "Phân bón", 529, 33, 1.1),
    # Dệt may, thủy sản
    ("TNG", "Dệt may TNG", "HNX", "Dệt may", 122, 22, 1.3),
    ("MSH", "May Sông Hồng", "HOSE", "Dệt may", 75, 42, 1.0),
    ("VHC", "Vĩnh Hoàn", "HOSE", "Thủy sản", 224, 68, 1.0),
    ("ANV", "Nam Việt", "HOSE", "Thủy sản", 133, 25, 1.4),
    # Logistics, cảng biển
    ("GMD", "Gemadept", "HOSE", "Cảng biển", 414, 70, 1.0),
    ("HAH", "Hải An", "HOSE", "Logistics", 130, 40, 1.5),
    ("VSC", "Viconship", "HOSE", "Cảng biển", 267, 18, 1.3),
    # Cao su, gỗ
    ("GVR", "Cao su Việt Nam", "HOSE", "Cao su", 4000, 28, 1.3),
    ("PHR", "Cao su Phước Hòa", "HOSE", "Cao su", 135, 52, 1.0),
    ("PTB", "Phú Tài", "HOSE", "Gỗ và lâm sản", 67, 60, 1.0),
    # Khác: thực phẩm, hàng không, bảo hiểm
    ("VNM", "Vinamilk", "HOSE", "Thực phẩm", 2090, 65, 0.6),
    ("MSN", "Masan", "HOSE", "Thực phẩm", 1430, 70, 1.2),
    ("SAB", "Sabeco", "HOSE", "Thực phẩm", 1283, 55, 0.7),
    ("HVN", "Vietnam Airlines", "HOSE", "Hàng không", 2214, 25, 1.6),
    ("BVH", "Bảo Việt", "HOSE", "Bảo hiểm", 742, 42, 0.9),
]

SECTOR_GROUPS = sorted({row[3] for row in DEMO_UNIVERSE})

# Chỉ số: (mã, tên, quy tắc chọn thành phần)
DEMO_INDICES = [
    ("VNINDEX", "VN-Index", "all_hose"),
    ("VN30", "VN30", "top30"),
    ("HNXINDEX", "HNX-Index", "hnx"),
    ("UPCOM", "UPCoM-Index", "upcom"),
    ("VN100", "VN100", "all_hose"),
    ("VNMID", "VNMidcap", "mid"),
    ("VNSML", "VNSmallcap", "small"),
    ("VN30F1M", "VN30F1M", "future"),
]

# Mã ưu tiên hiển thị trong chế độ người mới
POPULAR = ["VCB", "FPT", "HPG", "SSI", "MWG", "VHM", "GAS", "TCB", "MBB", "VNM"]
