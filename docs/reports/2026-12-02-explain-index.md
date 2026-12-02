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
| 5 | Sau khi sửa index (mục "Sửa index"): `npm test` toàn bộ, cùng DB test | 139 test, 139 pass, 0 fail, 0 skip |

## Bảng in thật (lần 1, trước khi sửa index)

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

## Sửa index: thêm `_id` cho khớp sort (người dùng duyệt 2026-12-02)

### Vấn đề thấy ở lần 1

Controller sắp `{ createdAt: -1, _id: -1 }` (bài nổi bật: `{ views: -1, createdAt: -1, _id: -1 }`) để phân trang ổn định khi trùng thời gian. Không index nào có `_id` ở cuối nên index không trả sẵn đúng thứ tự: MongoDB đọc hết các bài khớp điều kiện rồi SORT trong bộ nhớ. Trang chủ trang 2 xét 180 key/180 document để trả 10 bài. Hai index trong spec 03 còn không được planner chọn cho đúng việc của chúng: `status_1_views_-1` (bài nổi bật, planner chọn `status_1_createdAt_-1`) và `user_1_createdAt_-1` (trang "Đã lưu", planner chọn `user_1_post_1`).

### Đã sửa

- Model (không đổi controller, giữ `_id` trong sort vì cần cho phân trang):
  - `posts { status: 1, createdAt: -1 }` → `{ status: 1, createdAt: -1, _id: -1 }`
  - `posts { status: 1, views: -1 }` → `{ status: 1, views: -1, createdAt: -1, _id: -1 }` (sort bài nổi bật có cả `createdAt`)
  - `bookmarks { user: 1, createdAt: -1 }` → `{ user: 1, createdAt: -1, _id: -1 }`
- Spec 03 bảng Index cập nhật khoá mới kèm lý do; spec 01 thêm dòng lịch sử 2026-12-02.
- Test (TDD, chạy đỏ trước: `home` vẫn dùng `status_1_createdAt_-1` với `IXSCAN → FETCH → SORT → SKIP`): 3 truy vấn trang chủ, bài nổi bật, "Đã lưu" phải dùng đúng index mới và không có stage SORT; trang chủ trang 2 chỉ xét ≤ 21 key/document (skip 10 + limit 10) trên 48 bài đã đăng.
- Thống kê "Top 5 bài nhiều lượt xem" (`sort({ views: -1 })`) vẫn dùng được index mới vì `{ status, views }` là tiền tố.

### Trước / sau trên cùng dữ liệu

Cùng `nhom3_blog_demo` lúc 2026-12-02 21:14 (sau khi seed chạy lại: 200 bài, 180 đã đăng, 901 like, 176 bookmark, 350 bình luận). DB này vẫn còn index cũ nên dòng "trước" được chạy lại bằng `hint()` ép đúng index mà planner đã chọn ở lần 1; dòng "sau" là `npm run explain` không ép gì.

| Truy vấn | | Các stage | Index | Keys đã xét | Docs đã xét | Trả về |
| --- | --- | --- | --- | --- | --- | --- |
| Trang chủ, trang 2 | Trước | IXSCAN → FETCH → SORT → SKIP | status_1_createdAt_-1 | 180 | 180 | 10 |
| Trang chủ, trang 2 | Sau | IXSCAN → SKIP → FETCH → LIMIT | status_1_createdAt_-1__id_-1 | 20 | 10 | 10 |
| Bài nổi bật | Trước | IXSCAN → FETCH → SORT | status_1_createdAt_-1 | 180 | 180 | 10 |
| Bài nổi bật | Trước (ép `status_1_views_-1`) | IXSCAN → FETCH → SORT | status_1_views_-1 | 180 | 180 | 10 |
| Bài nổi bật | Sau | IXSCAN → FETCH → LIMIT | status_1_views_-1_createdAt_-1__id_-1 | 10 | 10 | 10 |
| Trang "Đã lưu" | Trước | IXSCAN → FETCH → SORT | user_1_post_1 | 9 | 8 | 8 |
| Trang "Đã lưu" | Sau | IXSCAN → FETCH → LIMIT | user_1_createdAt_-1__id_-1 | 8 | 8 | 8 |

Đọc bảng: trang chủ và bài nổi bật đi từ đọc toàn bộ 180 bài đã đăng xuống đúng số bài cần (trang chủ còn bỏ qua 10 bài đầu ngay trên index, chỉ FETCH 10 document). Trang "Đã lưu" mỗi user chỉ có vài bookmark nên số liệu gần như không đổi; cái được là bỏ stage SORT, và lợi ích tăng khi một user lưu nhiều bài.

### Bảng đầy đủ sau khi sửa

| Truy vấn | Các stage | Index | Keys đã xét | Docs đã xét | Trả về | Thời gian (ms) |
| --- | --- | --- | --- | --- | --- | --- |
| Trang chủ, trang 2 (bài đã đăng, mới nhất) | IXSCAN → SKIP → FETCH → LIMIT | status_1_createdAt_-1__id_-1 | 20 | 10 | 10 | 0 |
| Tìm kiếm $text "lịch" | IXSCAN → TEXT_OR → TEXT_MATCH → FETCH → SORT → PROJECTION_DEFAULT | title_text | 5 | 10 | 5 | 0 |
| Lọc tag "review" | IXSCAN → FETCH → SORT | tags_1 | 17 | 17 | 10 | 1 |
| Lọc danh mục | IXSCAN → FETCH → SORT | category_1 | 30 | 30 | 10 | 1 |
| Bài của tôi (/me/posts) | IXSCAN → FETCH → SORT | author_1 | 6 | 6 | 6 | 0 |
| Bài nổi bật (nhiều lượt xem) | IXSCAN → FETCH → LIMIT | status_1_views_-1_createdAt_-1__id_-1 | 10 | 10 | 10 | 0 |
| Bài trong thread | IXSCAN → FETCH → SORT | thread_1_status_1_createdAt_-1 | 1 | 1 | 1 | 0 |
| Tôi đã like bài này chưa | IXSCAN → FETCH → LIMIT | user_1_post_1 | 1 | 1 | 1 | 0 |
| Đếm like của bài | COUNT_SCAN → GROUP | post_1 | 11 | 0 | 1 | 0 |
| Trang "Đã lưu" của tôi | IXSCAN → FETCH → LIMIT | user_1_createdAt_-1__id_-1 | 8 | 8 | 8 | 1 |
| Tôi đã tham gia thread chưa | IXSCAN → FETCH → LIMIT | thread_1_user_1 | 1 | 1 | 1 | 0 |
| Bình luận của bài | IXSCAN → FETCH → SORT | post_1_createdAt_1 | 4 | 4 | 4 | 0 |
| Đếm bình luận các bài trong trang | IXSCAN → PROJECTION_COVERED → GROUP | post_1_createdAt_1 | 8 | 0 | 2 | 0 |
| Lọc tag "review" (ép COLLSCAN) | COLLSCAN → SORT | (không) | 0 | 200 | 10 | 0 |
| Bài của tôi (ép COLLSCAN) | COLLSCAN → SORT | (không) | 0 | 200 | 6 | 0 |

### Giữ nguyên, có SORT trong bộ nhớ nhưng tập kết quả nhỏ

Lọc tag, lọc danh mục, bài của tôi (index một field `tags`, `category`, `author`), bài trong thread (`{ thread, status, createdAt }`, sort có thêm `_id`) và bình luận của bài (`{ post, createdAt }`, sort có thêm `_id`) vẫn SORT sau khi lọc. Tập phải sort chỉ là các bài/bình luận khớp điều kiện (vài chục) nên không sửa, theo yêu cầu không over-engineering. Tìm kiếm `$text` sort theo điểm `textScore`, không index nào trả sẵn được.

### Index cũ trên DB đã có

`createIndexes()` / `autoIndex` của mongoose chỉ **thêm** index còn thiếu, không xoá index cũ. Các DB đã chạy app trước đây (`nhom3_blog`, `nhom3_blog_demo`, DB test) vẫn còn `posts.status_1_createdAt_-1`, `posts.status_1_views_-1`, `bookmarks.user_1_createdAt_-1` bên cạnh index mới. Chúng không làm sai kết quả (planner tự chọn index mới vì không cần SORT, bảng trên đã chứng minh) nhưng thừa: mỗi index cũ là tiền tố của index mới tương ứng nên mọi truy vấn dùng được chúng đều dùng được index mới, mà lại tốn chỗ và làm chậm ghi. Nên xoá bằng tay (không bắt buộc), sau khi đã chạy app/`npm run explain` một lần để index mới được tạo. Trong `mongosh` (hoặc Compass, tab Indexes, nút xoá):

```js
use nhom3_blog   // lặp lại cho nhom3_blog_demo nếu muốn
db.posts.dropIndex('status_1_createdAt_-1')
db.posts.dropIndex('status_1_views_-1')
db.bookmarks.dropIndex('user_1_createdAt_-1')
```

Không dùng `Model.syncIndexes()` cho việc này: nó xoá **mọi** index không khai báo trong schema, khó kiểm soát hơn. Agent không tự xoá index nào. Lưu ý: script seed nếu dựng lại DB từ code chưa có commit này thì sẽ tạo index cũ; chạy `npm run explain` sau khi merge sẽ thêm index mới.

## Vấn đề mở

1. Đã sửa: sort có `_id` làm SORT trong bộ nhớ (xem mục "Sửa index" ở trên).
2. Đã sửa: `status_1_views_-1` và `user_1_createdAt_-1` không được dùng (đã thay bằng index có `_id`).
3. **Đối chiếu bảng Index của spec 03 với model:** mọi index trong bảng đều có trong model. Ngược lại, `categories.name` và `threads.name` có `unique: true` trong model (nên MongoDB có index `name_1`) nhưng không có dòng trong bảng Index (chỉ ghi ở bảng field). Lệch nhỏ, chưa sửa.
4. Trong lúc thử trường hợp DB rỗng (trước khi thêm `autoCreate: false`), mongoose đã tự tạo hai DB rỗng chỉ có collection/index: `nhom3_blog_explain_empty_test`, `nhom3_blog_explain_empty2_test`. Không drop theo quy định; người dùng có thể tự xoá. DB test riêng `nhom3_blog_explain_test` cũng còn lại (rỗng sau khi test chạy xong).
