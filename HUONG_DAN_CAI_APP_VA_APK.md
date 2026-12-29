# Hướng dẫn cài App Hóa Đơn Trọ lên Điện thoại & Đóng gói file `.apk`

Thư mục **`app_hoa_don_tro`** là ứng dụng **PWA (Progressive Web App)** độc lập — chạy mượt trên cả **Android & iPhone**, **dùng OFFLINE 100%**, không cần Excel/VBA, và đã đổ sẵn toàn bộ dữ liệu bạn vừa cập nhật trong `HoaDonTro_KimNguu_4Phong_v5.xlsm`.

---

## Bước 1 — Đưa app lên link HTTPS miễn phí (GitHub Pages, ~2 phút)
*(Cần có HTTPS để điện thoại cho phép cài làm app, dùng offline và để PWABuilder tạo file `.apk`.)*

1. Tạo tài khoản miễn phí tại https://github.com (nếu chưa có).
2. Bấm **New repository** → đặt tên ví dụ `hoa-don-tro-kim-nguu` → chọn **Public** → bấm **Create repository**.
3. Trong repo vừa tạo, bấm **uploading an existing file** → kéo **toàn bộ các file & thư mục BÊN TRONG `app_hoa_don_tro`** vào (gồm `index.html`, `styles.css`, `app.js`, `invoice-canvas.js`, `manifest.webmanifest`, `sw.js`, thư mục `icons/`, và `.github/`).
4. Bấm **Commit changes**.
5. Vào tab **Settings → Pages** → ở mục **Source**, chọn **GitHub Actions** (nếu đã upload thư mục `.github/workflows/deploy-pages.yml`), **hoặc** chọn **Deploy from a branch → `main` / `/ (root)` → Save**.
6. Đợi ~1 phút → bạn sẽ có đường link app riêng dạng:
   `https://<ten-tai-khoan>.github.io/hoa-don-tro-kim-nguu/`

---

## Bước 2 — Cài thẳng lên màn hình chính điện thoại (Dùng ngay như App thật!)

### Trên Android (Chrome):
1. Mở đường link ở Bước 1 bằng **Google Chrome**.
2. Bấm menu **`⋮`** (góc trên phải) → chọn **Cài đặt ứng dụng** *(hoặc **Thêm vào màn hình chính**)*.
3. Icon **HóaĐơnTrọ** sẽ nằm ngoài màn hình chính, mở toàn màn hình không thanh địa chỉ, **tắt mạng vẫn dùng bình thường**, và bấm **Chia sẻ Zalo** gửi thẳng ảnh hóa đơn JPG!

### Trên iPhone (Safari):
1. Mở đường link bằng **Safari**.
2. Bấm nút **Chia sẻ** (hình ô vuông có mũi tên lên) → chọn **Thêm vào MH chính (Add to Home Screen)** → **Thêm**.

---

## Bước 3 — Đóng gói thành file `.apk` cài trực tiếp (miễn phí, không cần Android Studio!)
Nếu bạn vẫn muốn có hẳn 1 file **`.apk`** để gửi cài trực tiếp trên Android:

1. Truy cập https://www.pwabuilder.com trên máy tính.
2. Dán đường link GitHub Pages ở Bước 1 → bấm **Start**.
3. Chờ kiểm tra xong (file `manifest.webmanifest`, `sw.js`, và bộ icon `192/512/maskable` đã chuẩn sẵn!) → bấm **Package for stores**.
4. Chọn thẻ **Android** → bấm **Download Package** (hoặc chọn tùy chọn **Generate** signed APK package).
5. Giải nén file tải về → lấy file **`.apk`** (thường là `app-release-unsigned.apk` hoặc bản **signed `.apk`** có sẵn trong gói tải về của PWABuilder) chép sang điện thoại Android để cài!

*(Lưu ý: nếu muốn giữ **file `.keystore`** ký app để sau này cập nhật đè lên app cũ, nhớ lưu lại file `.keystore` trong gói tải về từ PWABuilder.)*

---

## Mẹo sử dụng & An toàn dữ liệu
- **Dữ liệu lưu cục bộ trên chính điện thoại** (riêng tư, không gửi lên mạng). Nên vào tab **Quản lý → Sao lưu JSON** mỗi tháng 1 lần để gửi bản sao lưu vào "Cloud của tôi" trên Zalo / Google Drive.
- **Phòng trống / đổi đồng hồ điện mới:** Xóa tên thành viên phòng đó ở tab **Quản lý** → `Số TV` tự về `0`, phòng còn lại cùng tầng tự chịu `100%` điện VS. Khi có khách mới hoặc thay đồng hồ mới, chọn **tháng ngay trước** ở tab **Nhập điện** → sửa chỉ số bàn giao → bấm **CẬP NHẬT**.
- **Số điện T11/2026 và T12/2026** hiện đang là số `(MẪU)` từ Excel v5 — bạn vào tab **Nhập điện**, bấm vào từng dòng để nhập số thực tế rồi bấm **CẬP NHẬT**.
- **Ảnh JPG hóa đơn** được vẽ trực tiếp bằng Canvas độ phân giải cao (`1240 × 1620 px`), nét sắc sảo, không phụ thuộc mạng, giữ nguyên mã **VietQR MB Bank `300306789`**.
