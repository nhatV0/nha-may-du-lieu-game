# Nhà Máy Dữ Liệu (Data Factory — Python 10)

Ứng dụng Web Game học lập trình Python bám sát **Chủ đề F – Tin học 10 (Chương trình GDPT 2018 – Kết nối tri thức)**, gồm **13 bài học thực hành** (Bài 16 đến Bài 28, mỗi bài 3 chặng: Kéo thả → Sửa lỗi → Tự code, tối đa `9 ★`/bài, tổng `117 ★`) và **2 trạm chờ mở rộng** (Bài 29–30) trên **Bản đồ 2.5D Isometric** (có **Chế độ Giáo viên** mở khóa tự do khi dạy trên lớp).

## Thống kê thật từ mã nguồn & tài nguyên

- **Tổng số tệp trong gói dự án:** `51` tệp
- **Tổng số tệp mã nguồn (`src/`):** `16` tệp (`5,179` dòng mã TypeScript/CSS)
- **Tổng số tệp trong `public/assets/`:** `26` tệp (`25` tệp đồ họa gồm `1` tệp `.webp` `1920×1080` và `24` tệp `.svg` vector tách lớp + `1` tệp ghi chú `lessons/README_LEGACY_DROPIN.txt`)
- **Phiên bản Cache-Bust tài nguyên:** `?v=1.0.2` (`ASSET_VERSION = '1.0.2'`)
- **Khóa lưu tiến trình cục bộ:** `nmdl_factory_save_v1` (kèm chức năng **Chơi lại** đặt lại dữ liệu về trạng thái ban đầu)

## Hướng dẫn chạy thử cục bộ (Local Preview)

> **Lưu ý:** Không mở trực tiếp tệp `index.html` bằng giao thức `file://` vì module ES và Service Worker cần chạy qua máy chủ HTTP cục bộ.

### 1. Cài đặt & chạy chế độ phát triển
```bash
npm install
npm run dev
```

### 2. Chạy bản build sản phẩm & kiểm tra Offline / Base Path
**Trên PowerShell (Windows):**
```powershell
npm run build
$env:VITE_BASE_PATH="/nha-may-du-lieu-game/"; npm run build; npx vite preview --host 127.0.0.1 --port 4173
```

**Trên Git Bash / Linux / macOS (dùng `MSYS_NO_PATHCONV=1` chống viết đè đường dẫn):**
```bash
MSYS_NO_PATHCONV=1 VITE_BASE_PATH="/nha-may-du-lieu-game/" npm run build
npx vite preview --host 127.0.0.1 --port 4173
```

## Cấu hình GitHub Actions & GitHub Pages

1. Tệp workflow đã cấu hình sẵn tại `.github/workflows/deploy.yml` sử dụng **Node.js 22**, có nhánh dự phòng an toàn khi thiếu `package-lock.json` (`if [ -f package-lock.json ]; then npm ci; else npm install; fi`) và nạp `VITE_BASE_PATH="/${ github.event.repository.name }/"`.
2. Trên repository GitHub, vào **Settings → Pages → Build and deployment → Source** và chọn **GitHub Actions** (không chọn *Deploy from a branch* để tránh xung đột artifact).

## Smoke Test 6 điểm sau khi Deploy

1. **Tải trang & Bản đồ 2.5D:** Mở URL deploy, xác nhận ảnh nền bản đồ 2.5D, các bệ trạm Bài 16–30 và linh vật **PyBot-10** hiển thị đầy đủ, không báo lỗi `404` trong tab Console/Network.
2. **Chuyển động & `prefers-reduced-motion`:** Kiểm tra hoạt ảnh dây chuyền, chớp mắt của PyBot-10 và bật nút **Giảm chuyển động** để xác nhận hiệu ứng lặp/rung dừng gọn không kẹt khung.
3. **Luồng 3 chặng & Phím `Tab`:** Vào **Bài 16** (hoặc bật **Giáo viên** thử **Bài 21**), kiểm tra Chặng 1 (lắp khối), Chặng 2 (sửa lỗi trên dải ngang), Chặng 3 (phím `Tab` thụt 4 dấu cách, `Enter` sau `:` tự thụt lề) và bấm **Chạy / Từng bước**.
4. **Ngắt khẩn cấp vòng lặp vô hạn:** Ở **Bài 21**, kích hoạt vòng lặp vô hạn và bấm **NGẮT KHẨN CẤP (`Ctrl+C`)** hoặc phím `Esc` để xác nhận dừng an toàn.
5. **Lưu tiến độ & Chơi lại:** Đạt sao, tải lại trang (**F5**) để kiểm tra giữ nguyên tiến độ trong `nmdl_factory_save_v1`, sau đó thử nút **Chơi lại** để xác nhận đặt lại sạch sẽ.
6. **Chế độ Offline (PWA Workbox):** Mở DevTools → **Application / Network**, chuyển sang **Offline**, tải lại trang và xác nhận ứng dụng cùng các tệp ảnh/SVG/WebP vẫn mở được từ cache (và bản cập nhật mới thay đổi `?v=...` không bị dính ảnh cũ).

## Kế hoạch Rollback nhanh nếu gặp sự cố sau Deploy

- **Trên GitHub Actions / Pages:** Vào tab **Actions**, chọn lần chạy **Deploy** ổn định gần nhất trước đó và bấm **Re-run jobs** (hoặc revert commit mới nhất trên nhánh `main` rồi push lại).
- **Xóa cache phía trình duyệt người dùng khi cần:** Vào DevTools → **Application → Storage → Clear site data** (hoặc bỏ đăng ký Service Worker và tải lại trang) để buộc nạp lại bundle mới nhất.
