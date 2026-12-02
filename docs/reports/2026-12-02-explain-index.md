# Report: Script explain minh hoạ index

- Ngày: 2026-12-02
- Branch: `chore/explain-index`
- Plan: `plans/2026-12-02-explain-index.md`

## Đã làm

- `scripts/explain.js` + `"explain": "node scripts/explain.js"` trong `package.json`. Lệnh `npm run explain [-- <uri>]`, URI theo thứ tự: tham số → `MONGODB_URI_EXPLAIN` → `mongodb://127.0.0.1:27017/nhom3_blog_demo`.
  - `summarizeExplain(explain)`: hàm thuần, rút gọn kết quả explain thành chuỗi stage (theo thứ tự dữ liệu đi, lá trước), tên index, `totalKeysExamined`, `totalDocsExamined`, `nReturned`, `executionTimeMillis`. Đọc được plan classic, plan SBE của aggregate (`winningPlan.queryPlan`), nhánh `inputStages` và dạng `stages[0].$cursor`.
  - `explainAll()`: lấy id mẫu có thật trong DB, chạy 15 truy vấn viết giống controller (13 truy vấn có index + 2 truy vấn đối chứng ép `hint({ $natural: 1 })`), trả mảng dòng.
  - `formatTable(rows)`: bảng Markdown tiêu đề tiếng Việt, dán thẳng vào báo cáo.
  - CLI: kết nối với `autoCreate: false, autoIndex: false` (DB rỗng hoặc gõ nhầm tên thì không bị tạo ra), `posts` rỗng thì in gợi ý chạy `npm run seed` rồi thoát; còn lại `createIndexes()` cho mọi model (chỉ tạo index còn thiếu, không xoá gì) rồi in bảng. Không ghi dữ liệu.
- `tests/explain.test.js`: 7 test unit (không cần DB) cho `summarizeExplain`/`formatTable` với dữ liệu explain thật chụp từ MongoDB 8.3.8 (rút gọn), 1 test tích hợp: tạo 2 user, 60 bài, like, bookmark, bình luận, thread trong DB test rồi kiểm từng truy vấn dùng đúng index, hai dòng `$natural` là `COLLSCAN → SORT` và xét đủ 60 document.
- Docs: thêm `npm run explain` vào danh sách lệnh trong `CLAUDE.md`, thêm `scripts/explain.js` vào cây thư mục ở `specs/05-architecture.md`.

## Kết quả kiểm thử

| # | Thao tác | Kết quả |
| --- | --- | --- |
| 1 | `npm test -- tests/explain.test.js` (DB `nhom3_blog_explain_test`), chạy 3 lần liên tiếp | 8/8 pass cả 3 lần |
| 2 | `npm run explain` trên `nhom3_blog_demo` | In bảng bên dưới |
| 3 | `npm run explain -- mongodb://127.0.0.1:27017/<db rỗng>` | In "DB chưa có bài viết nào. Chạy `npm run seed` trước…", không tạo DB mới |
| 4 | `npm test` toàn bộ (DB `nhom3_blog_explain_test`) | 139 test, 139 pass, 0 fail, 0 skip |

## Bảng in thật

Chạy lúc 2026-12-02 21:05 trên `nhom3_blog_demo` (MongoDB 8.3.8) khi DB có: 20 user, 200 bài (180 đã đăng), 6 danh mục, 952 like, 194 bookmark, 317 bình luận, 5 thread, 33 thành viên thread. Seed chạy lại thì số liệu đổi theo, không phải lỗi.

| Truy vấn | Các stage | Index | Keys đã xét | Docs đã xét | Trả về | Thời gian (ms) |
| --- | --- | --- | --- | --- | --- | --- |
| Trang chủ, trang 2 (bài đã đăng, mới nhất) | IXSCAN → FETCH → SORT → SKIP | status_1_createdAt_-1 | 180 | 180 | 10 | 1 |
| Tìm kiếm $text "session" | IXSCAN → TEXT_OR → TEXT_MATCH → FETCH → SORT → PROJECTION_DEFAULT | title_text | 6 | 12 | 6 | 0 |
| Lọc tag "nodejs" | IXSCAN → FETCH → SORT | tags_1 | 23 | 23 | 10 | 0 |
| Lọc danh mục | IXSCAN → FETCH → SORT | category_1 | 36 | 36 | 10 | 0 |
| Bài của tôi (/me/posts) | IXSCAN → FETCH → SORT | author_1 | 16 | 16 | 16 | 0 |
| Bài nổi bật (nhiều lượt xem) | IXSCAN → FETCH → SORT | status_1_createdAt_-1 | 180 | 180 | 10 | 1 |
| Bài trong thread | IXSCAN → FETCH → SORT | thread_1_status_1_createdAt_-1 | 7 | 7 | 7 | 0 |
| Tôi đã like bài này chưa | IXSCAN → FETCH → LIMIT | user_1_post_1 | 1 | 1 | 1 | 0 |
| Đếm like của bài | COUNT_SCAN → GROUP | post_1 | 1 | 0 | 1 | 0 |
| Trang "Đã lưu" của tôi | IXSCAN → FETCH → SORT | user_1_post_1 | 16 | 15 | 10 | 0 |
| Tôi đã tham gia thread chưa | IXSCAN → FETCH → LIMIT | thread_1_user_1 | 1 | 1 | 1 | 0 |
| Bình luận của bài | IXSCAN → FETCH → SORT | post_1_createdAt_1 | 1 | 1 | 1 | 0 |
| Đếm bình luận các bài trong trang | IXSCAN → PROJECTION_COVERED → GROUP | post_1_createdAt_1 | 1 | 0 | 1 | 0 |
| Lọc tag "nodejs" (ép COLLSCAN) | COLLSCAN → SORT | (không) | 0 | 200 | 10 | 0 |
| Bài của tôi (ép COLLSCAN) | COLLSCAN → SORT | (không) | 0 | 200 | 16 | 0 |

Đọc bảng:

- Mọi truy vấn của app đều dùng index (IXSCAN, COUNT_SCAN), không có COLLSCAN.
- Đối chứng: cùng truy vấn lọc tag, có index chỉ xét 23 document; ép COLLSCAN phải đọc cả 200 bài. Bài của tôi: 16 so với 200.
- `Đếm like của bài` là COUNT_SCAN, `Đếm bình luận…` là PROJECTION_COVERED: đếm thẳng trên index, Docs đã xét = 0 (không đọc document).
- Thời gian đều 0–1 ms vì dữ liệu nhỏ; số Keys/Docs đã xét mới là thước đo nên dùng trong báo cáo.

## Vấn đề mở (chờ người dùng quyết định, chưa sửa)

1. **Sort có `_id` làm index không trả sẵn thứ tự.** Controller sắp `{ createdAt: -1, _id: -1 }` (và `{ views: -1, createdAt: -1, _id: -1 }`) để phân trang ổn định, nhưng không index nào chứa `_id` ở cuối, nên mọi danh sách đều có stage SORT trong bộ nhớ. Trang chủ trang 2 xét 180 key/180 document để trả 10 bài, thay vì khoảng 20.
2. **Hai index trong spec 03 không được dùng cho đúng mục đích đã ghi**, cũng vì lý do trên:
   - `posts { status: 1, views: -1 }` (Bài nổi bật, UC19): planner chọn `status_1_createdAt_-1`, không chọn index này.
   - `bookmarks { user: 1, createdAt: -1 }` (trang "Đã lưu"): planner chọn `user_1_post_1`. Truy vấn trong script viết giống `reactionController.bookmarks` (lọc thêm `post: { $in: publishedIds }`).
   Hai index này vẫn tồn tại nhưng hiện không giúp truy vấn thật. Cách sửa có thể là thêm `_id` vào cuối index (vd `{ status: 1, createdAt: -1, _id: -1 }`) hoặc bỏ `_id` khỏi sort; cả hai đều đổi spec 03/model nên cần duyệt riêng. Test tích hợp chấp nhận cả hai index cho hai dòng này để không phụ thuộc lựa chọn của planner.
3. **Đối chiếu bảng Index của spec 03 với model:** mọi index trong bảng đều có trong model. Ngược lại, `categories.name` và `threads.name` có `unique: true` trong model (nên MongoDB có index `name_1`) nhưng không có dòng trong bảng Index (chỉ ghi ở bảng field). Lệch nhỏ, chưa sửa.
4. Trong lúc thử trường hợp DB rỗng (trước khi thêm `autoCreate: false`), mongoose đã tự tạo hai DB rỗng chỉ có collection/index: `nhom3_blog_explain_empty_test`, `nhom3_blog_explain_empty2_test`. Không drop theo quy định; người dùng có thể tự xoá. DB test riêng `nhom3_blog_explain_test` cũng còn lại (rỗng sau khi test chạy xong).
