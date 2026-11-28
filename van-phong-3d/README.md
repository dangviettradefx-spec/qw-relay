# Xưởng An Bình 3D — xem AI làm việc như một xưởng thật

Một xưởng 3D chạy trên trình duyệt, vẽ theo sơ đồ: **Phòng điều hành** nhận lệnh rồi chia việc cho **Phòng CNC**, **Phòng QC**, **Sản xuất ngoài** và **Máy cắt laser ống**.
Khi bạn giao việc cho Claude Code, người phụ trách sẽ đứng dậy, đi lên phòng điều hành nhận giấy, quay về chỗ làm, và máy của họ sáng lên. Màn hình lớn trên tường phòng điều hành và bảng bên phải hiện việc đang chạy, việc đã xong và lúc Claude đang chờ bạn duyệt.

Ngoài ra bạn có thể **giao việc tay** cho từng người, dùng như bảng điều độ xưởng.

## Cài trên máy (chỉ làm 1 lần)

1. Cài **Node.js** (bản LTS) từ nodejs.org. Không cần cài thêm gì khác.
2. Tải thư mục `van-phong-3d` về máy, ví dụ bằng `git clone`, hoặc tải ZIP của repo trên GitHub rồi giải nén.
3. Gắn hook vào Claude Code: bấm đúp **`cai-dat.bat`**, hoặc mở terminal trong thư mục rồi chạy:
   ```bash
   node install.js
   ```
4. Tắt rồi mở lại Claude Code.

## Chạy hằng ngày

Bấm đúp **`chay-van-phong.bat`** (trình duyệt sẽ tự mở), hoặc chạy:
```bash
node server.js
```
rồi mở <http://localhost:4317>. Trong lúc dùng, để cửa sổ đen mở.

Nhấn **▶️ Chạy thử** để xem cả xưởng chạy một đơn hàng mẫu.

## Đổi sang máy tính mới

1. Cài Node.js và Claude Code.
2. Tải thư mục này về.
3. Chạy `node install.js`.

Nhật ký cũ nằm trong thư mục `data/` và **không** tự chuyển sang máy mới. Muốn giữ thì chép thư mục `data/` sang máy mới.

## Sửa theo xưởng của bạn

Mọi thứ nằm trong **`config/xuong.json`**:
- `names`: tên từng người, ví dụ `"names": ["Hùng", "Tuấn"]`.
- `count`: số người ở mỗi nhóm.
- `skills`: skill nào giao cho phòng nào.
- `keywords`: từ khoá trong câu lệnh, dùng để chọn phòng nhận việc. Ví dụ có chữ "phay" thì giao Phòng CNC.
- `rect` / `doors`: kích thước phòng và vị trí cửa, tính bằng mét.

Sửa xong thì tắt server rồi chạy lại, sau đó tải lại trang.

## Gỡ ra

```bash
node install.js --go
```
Lệnh này chỉ gỡ hook của văn phòng 3D, các cài đặt khác của Claude Code giữ nguyên. Lần đầu cài, file cài đặt cũ đã được sao lưu thành `~/.claude/settings.json.bak-van-phong-3d`.

## Các file

| File | Việc |
|---|---|
| `server.js` | Server nhỏ trên máy bạn: nhận sự kiện, chia việc, ghi nhật ký `data/nhat-ky-NGÀY.jsonl` |
| `hook.js` | Được Claude Code gọi mỗi lần làm gì đó, chuyển sự kiện sang server. Server tắt thì bỏ qua, không làm chậm Claude |
| `install.js` | Gắn hoặc gỡ hook trong `~/.claude/settings.json` |
| `public/` | Giao diện 3D (three.js có sẵn, không cần mạng) |
