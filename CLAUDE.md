# CLAUDE.md

Hướng dẫn cho Claude Code khi làm việc trong repo này.

## Dự án

Web blog đơn giản: Node.js + Express + EJS + MongoDB (Mongoose), chạy **localhost**, chưa deploy. Yêu cầu quan trọng nhất: **không over-engineering**. Đây là đồ án sinh viên, ưu tiên code dễ đọc, dễ giải thích.

## Spec Driven Development

- `docs/specs/` là **contract đã chốt**. Code phải khớp spec. Không tự ý đổi spec; nếu spec sai/thiếu thì dừng lại, đề xuất sửa và chờ duyệt.
- Trước khi code một phần: viết plan vào `docs/plans/` (dùng `_template.md`) và chờ người dùng duyệt.
- Code xong: viết report vào `docs/reports/`. Review ghi vào `docs/reviews/`.
- Prompt giao việc được lưu ở `docs/prompts/`.
- Quy ước chi tiết: `docs/README.md`.

Spec nên đọc trước: `docs/specs/03-data-model.md` (schema) và `docs/specs/04-routes-and-views.md` (route, quyền, view).

## MongoDB

- MongoDB chạy local tại `mongodb://127.0.0.1:27017/nhom3_blog` (cấu hình trong `.env`).
- **Người dùng tự bật MongoDB bằng tay.** Trước khi chạy bất cứ thứ gì cần DB (`npm run dev`, `npm start`, script seed, test có DB), phải **hỏi người dùng trước** và chờ họ xác nhận đã bật `mongod`.
- Không xoá hay drop database/collection khi chưa được đồng ý.

## Lệnh

```bash
npm install          # cài thư viện
cp .env.example .env # tạo file cấu hình (lần đầu)
npm run dev          # chạy với nodemon (cần MongoDB đã bật)
npm start            # chạy thường
npm run create-admin -- <email>  # nâng user lên admin (cần MongoDB, có từ plan auth)
npm run seed         # đổ dữ liệu demo vào nhom3_blog_demo (cần MongoDB; DB phải rỗng, thêm -- --reset để xoá và seed lại)
npm run explain      # explain các truy vấn chính trên nhom3_blog_demo (đổi bằng MONGODB_URI_EXPLAIN hoặc tham số), chứng minh index được dùng
npm test             # chạy test (node:test). Test cần DB dùng nhom3_blog_test, không có MongoDB thì tự skip
```

## Cấu trúc

```text
src/server.js        # đọc .env, kết nối DB, listen
src/app.js           # tạo Express app (không kết nối DB ở đây)
src/config/db.js     # kết nối MongoDB
src/models/          # Mongoose models: User, Post, Category, Comment
src/routes/          # router theo nhóm: auth, posts, comments, admin
src/controllers/     # xử lý từng use case
src/middlewares/     # loadUser, requireLogin, requireOwnerOrAdmin, requireAdmin
src/utils/           # hàm dùng chung (slugify, ...)
src/views/           # EJS; mỗi view tự include partials/header và partials/footer
src/public/          # file tĩnh
docs/                # specs, plans, reports, reviews, prompts
```

## Quy ước code

- CommonJS (`require`), không TypeScript, không bundler, không framework frontend.
- Tên biến/hàm/file tiếng Anh; comment, nội dung giao diện và tài liệu tiếng Việt.
- Controller dùng `async/await`, lỗi chuyển cho error handler bằng `next(err)`.
- Sửa/xoá dùng `POST .../edit`, `POST .../delete` (không dùng method-override).
- `author` luôn lấy từ session, không lấy từ form.
- Mật khẩu: `bcryptjs`, field `passwordHash` có `select: false`.
- Đăng nhập thành công thì gọi `req.session.regenerate()` trước khi gán `userId` (chống session fixation).
- Không thêm thư viện mới khi chưa cần; nếu cần, nêu lý do trong plan.
- Không commit `.env` hay `node_modules`.

## Git

Chi tiết: `docs/GIT_CONVENTION.md`. Tóm tắt:

- Tạo nhánh từ `dev`: `feature/...`, `fix/...`, `docs/...`, `chore/...` (chữ thường, không dấu, nối `-`).
- PR luôn vào **`dev`**, không bao giờ vào `main`. Không push trực tiếp lên `dev` hay `main`.
- `dev` → `main` chỉ khi feature chạy ổn định trên giao diện web, và người dùng quyết định.
- Commit và title PR: `<loại>: <mô tả>` với loại là `feat`, `fix`, `docs`, `refactor`, `style`, `chore`. Ví dụ `feat: CRUD bài viết (UC08–UC11)`.
