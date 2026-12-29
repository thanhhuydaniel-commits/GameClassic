# Hướng dẫn cấu hình Firebase & Deploy 24/7 lên Cloudflare Pages

## Phần 1: Cấu hình Firebase (0 đồng, ping thấp tại Việt Nam)

1. Truy cập [Firebase Console](https://console.firebase.google.com/) $\rightarrow$ **Add project** $\rightarrow$ đặt tên (ví dụ `gameclassic-vn`).
2. **Bật Anonymous Auth** (để tự định danh người chơi X/O mà không bắt đăng ký):
   - Vào **Build $\rightarrow$ Authentication $\rightarrow$ Get started**.
   - Chọn **Anonymous** $\rightarrow$ bật **Enable** $\rightarrow$ **Save**.
3. **Tạo Realtime Database (chọn server Singapore):**
   - Vào **Build $\rightarrow$ Realtime Database $\rightarrow$ Create Database**.
   - Mục **Location**: chọn **`Singapore (asia-southeast1)`** (bắt buộc để độ trễ tại Việt Nam dưới 100ms).
   - Chọn **Start in locked mode** $\rightarrow$ **Enable**.
4. **Áp dụng Security Rules (không bị khóa sau 30 ngày):**
   - Trong trang **Realtime Database**, mở tab **Rules**.
   - Copy toàn bộ nội dung file `database.rules.json` trong dự án này dán vào và bấm **Publish**.
5. **Lấy cấu hình Web App:**
   - Vào **Project Settings (biểu tượng bánh răng) $\rightarrow$ General $\rightarrow$ Your apps $\rightarrow$ biểu tượng Web (`</>`)**.
   - Đăng ký app (không cần tick Firebase Hosting) $\rightarrow$ copy các giá trị trong `firebaseConfig`.
6. **Chạy thử Online trên máy:**
   - Tạo file `.env` (copy từ `.env.example`) và điền 7 biến `VITE_FIREBASE_*`.
   - Chạy `npm run dev`, mở hai hồ sơ trình duyệt riêng để mỗi người chơi có một UID Firebase khác nhau, chuyển sang tab **Online** $\rightarrow$ tạo phòng ở hồ sơ thứ nhất và dán link vào hồ sơ thứ hai để chơi thử.

### Kiểm tra đồng bộ V2 của Bui Park và Đặt Bom

- Chạy `npm test` để kiểm tra vật lý, thứ tự gói tin, mất gói và phát lại thao tác trên máy. Các bài kiểm tra này không kết nối Firebase. Chạy `npm run build` để kiểm tra bản phát hành.
- Sau khi cập nhật, mọi người cần tải lại trang và tạo phòng mới. V1 và V2 dùng định dạng gói tin khác nhau. Giữ nguyên Firebase Auth, RTDB, quy tắc trong `database.rules.json` và Cloudflare Pages.
- Trên máy Guest, thêm `?netdebug=1` vào URL trước khi vào phòng. Nếu link mời đã có dấu `?` thì thêm `&netdebug=1`. Trong trận, mở Console để xem thống kê mỗi hai giây. `rttMs` là độ trễ khứ hồi WebRTC, `jitterMs` là độ dao động thời điểm nhận trạng thái, `fps` là tốc độ vẽ, `snapshotsHz` là số trạng thái được chấp nhận mỗi giây. `pending` đếm các bước chờ xác nhận. `maxCorrection` là độ lệch lớn nhất khi tính lại vị trí, theo pixel ở Bui Park và theo ô ở Đặt Bom.
- Thử giữ nút nhảy qua lúc tiếp đất, đặt bom khi đổi hướng, chơi lại và ngắt mạng ngắn trên Guest. Kiểm tra xem nhân vật có dừng sau khi nhả phím, bom có bị đặt lặp và trận có tiếp tục khi mạng trở lại hay không.
- Host vẫn chạy mô phỏng 60 bước/giây. Nhịp gửi thông thường tối đa 30 lần/giây qua WebRTC và khoảng 15 lần/giây qua Firebase dự phòng, tùy tốc độ máy Host. Máy Host đóng tab hoặc mất kết nối đến mức Firebase xóa phòng thì trận không thể tự khôi phục.

---

## Phần 2: Deploy 24/7 miễn phí lên Cloudflare Pages

### Cách 1: Tự động cập nhật qua GitHub (Khuyên dùng)
1. Đẩy thư mục `GameClassic` lên một repository trên **GitHub** (file `.env` đã nằm trong `.gitignore` nên sẽ không bị lộ lên GitHub).
2. Vào [Cloudflare Dashboard](https://dash.cloudflare.com/) $\rightarrow$ **Workers & Pages** $\rightarrow$ **Create** $\rightarrow$ **Pages** $\rightarrow$ **Connect to Git**.
3. Chọn repo GitHub của bạn và cấu hình build:
   - **Framework preset:** `Vite`
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
4. Mở mục **Environment variables (Production)** và thêm 7 biến `VITE_FIREBASE_*` giống hệt trong file `.env` của bạn.
5. Bấm **Save and Deploy**. Sau ~30 giây bạn sẽ nhận link `https://<ten-du-an>.pages.dev` chạy 24/7.

### Cách 2: Deploy nhanh bằng Wrangler CLI
```powershell
npm run build
npx wrangler pages deploy dist --project-name=game-classic
```

> **Lưu ý:** Sau khi có tên miền `.pages.dev` (hoặc tên miền riêng), vào **Firebase Console $\rightarrow$ Authentication $\rightarrow$ Settings $\rightarrow$ Authorized domains** và thêm tên miền đó nếu cần.
