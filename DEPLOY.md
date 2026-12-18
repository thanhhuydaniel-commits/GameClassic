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
   - Chạy `npm run dev`, mở 2 tab trình duyệt, chuyển sang tab **Online** $\rightarrow$ tạo phòng ở tab 1 và dán link vào tab 2 để chơi thử.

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
