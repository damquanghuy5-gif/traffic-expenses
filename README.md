# Chi phí đi lại (PWA)

Ghi từng chuyến đi (taxi, bus...) khi đi công tác rồi xuất file Excel theo mẫu **"Traffic Expenses description"**:
No. | Date | Means | From | To | Time (Start, Finish) | Distance | Expense (VNĐ, SAR..., USD) | Purpose, có dòng Total.

- Mỗi chuyến công tác: tên dự án, họ tên, phòng, các loại tiền trả (mỗi loại một cột; USD luôn có, nhập tay từng dòng).
- Nhập nhanh: **Chiều về** (đảo From/To, cùng ngày), **Nhân bản sang hôm sau**, gợi ý địa điểm / phương tiện đã dùng,
  "Lần trước" cùng tuyến (km, tiền), mục đích tự sinh "Go from hotel to site" (sửa tay thì thôi tự sinh).
- **Tuyến mẫu** (mỗi chuyến công tác): From/To, giờ đi 7:00 ± 10 phút, giờ đến 8:00 ± 10 phút, km 10 ± 2, giá/km (tiền nội địa
  và USD; tiền = km × giá, làm tròn như hóa đơn). Dùng mẫu để: **⚡ Hôm nay** (tạo các chuyến theo mẫu cho hôm nay),
  **Tạo nhiều ngày** (khoảng ngày, bỏ ngày nghỉ, ngày đã có chuyến cùng tuyến thì bỏ qua), hoặc nút mẫu trong form thêm chuyến.
  Khi tạo mẫu, app gợi ý giá/km từ các chuyến đã nhập cùng tuyến.
- Không cần mạng sau lần mở đầu tiên. Dữ liệu chỉ nằm trong trình duyệt (localStorage); dùng "Sao lưu" để giữ an toàn.

Không có thư viện ngoài, không có bước build: chỉ là các file tĩnh.

| File | Vai trò |
|---|---|
| `index.html`, `style.css`, `app.js` | Giao diện (điều hướng bằng `#/…`, nút Back của Android dùng được) |
| `rides.js` | Logic thuần: đọc số, sắp xếp, tổng, chiều về, nhân bản, gợi ý tuyến |
| `xlsx.js` | Tự tạo file `.xlsx` (XML + zip) đúng bố cục mẫu: header 2 tầng gộp ô, kẻ viền, công thức SUM |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA: cài lên màn hình chính, chạy offline |

## Chạy thử trên máy

```powershell
python -m http.server 8091
```

Mở http://localhost:8091. Test: `node --test tests/` (thêm biến `XLSX_OUT=<file.xlsx>` để ghi file mẫu ra xem).
Vẽ lại icon: `node tools/make-icons.mjs`.

**Khi sửa code:** tăng `VERSION` trong `sw.js`, nếu không máy đã cài vẫn dùng bản cũ trong cache.
