# Plan: Script explain minh hoạ index

- Ngày: 2026-12-02
- Branch: `chore/explain-index`
- Spec liên quan: `specs/03-data-model.md` (bảng Index), `specs/05-architecture.md`
- Đáp ứng: phần "Index" của báo cáo môn CSDL (không thêm UC/BR)

## Mục tiêu

Có lệnh `npm run explain` chạy lại các truy vấn chính của app bằng `explain('executionStats')` và in một bảng cho thấy index trong spec 03 thực sự được dùng (IXSCAN), so với quét toàn bộ collection (COLLSCAN) khi ép `hint({ $natural: 1 })`. Bảng in ra dán thẳng được vào báo cáo.

## Ngoài phạm vi

- Không đổi model, spec 03 hay controller. Index nào spec có mà model thiếu (hoặc ngược lại) thì ghi vào "Rủi ro / câu hỏi mở" và report, không tự sửa.
- Không sinh dữ liệu: DB mẫu `nhom3_blog_demo` do script `npm run seed` (làm song song, plan riêng) điền. DB rỗng thì chỉ in gợi ý chạy seed.
- Không explain các truy vấn thống kê UC20 (gom cả collection, không lọc theo khoá nên không cần index) và các truy vấn theo `slug` unique (hiển nhiên dùng index unique).
- Không thêm thư viện. Không vẽ biểu đồ.

## Các bước

1. Hàm thuần `summarizeExplain(explain)`: từ kết quả explain lấy chuỗi stage theo thứ tự dữ liệu đi (vd `IXSCAN → FETCH → SORT`), tên index đã dùng, `totalKeysExamined`, `totalDocsExamined`, `nReturned`, `executionTimeMillis`. Xử lý được các dạng mà MongoDB 8.x trả về: plan classic (`winningPlan.stage` + `inputStage`), plan SBE của aggregate (`winningPlan.queryPlan`), plan có nhiều nhánh (`inputStages`), và dạng aggregate cũ `stages[0].$cursor` — file: `scripts/explain.js`.
2. Hàm `explainAll()`: dùng kết nối mongoose hiện tại, lấy vài id mẫu có thật trong DB (bài đã đăng có tag/danh mục, một like, bookmark, thành viên thread, bình luận; thiếu thì dùng ObjectId mới, vẫn explain được), chạy danh sách truy vấn giống controller rồi trả mảng dòng `{ id, name, stages, indexes, keysExamined, docsExamined, nReturned, timeMs }`:
   - Trang chủ trang 2: `posts` `{ status: 'published' }` sort `{ createdAt: -1, _id: -1 }` skip 10 limit 10 (postController.index)
   - Tìm kiếm `$text` theo một từ trong tiêu đề, sort theo `textScore` (searchController.search)
   - Lọc tag, lọc danh mục: `{ status: 'published', tags }`, `{ status: 'published', category }` (searchController.byTag/byCategory)
   - Bài của tôi: `{ author }` sort `{ createdAt: -1 }` (postController.mine)
   - Bài nổi bật: `{ status: 'published' }` sort `{ views: -1, createdAt: -1, _id: -1 }` limit 10
   - Trang thread: `{ thread, status: 'published' }` sort mới nhất
   - Like của tôi với bài: `likes.findOne({ user, post })`; đếm like của bài: pipeline `$match { post }` → `$group` (đúng pipeline `countDocuments` gửi đi)
   - Trang "Đã lưu": `bookmarks` `{ user }` sort `{ createdAt: -1, _id: -1 }` limit 10
   - Kiểm thành viên thread: `threadmembers.findOne({ thread, user })`
   - Bình luận của bài `{ post }` sort `{ createdAt: 1, _id: 1 }`; đếm bình luận các bài trong trang (aggregate `$match post $in` → `$group`)
   - Đối chứng: tag và bài của tôi chạy lại với `.hint({ $natural: 1 })` → COLLSCAN
3. Hàm `formatTable(rows)`: bảng dạng Markdown (cột tiếng Việt: Truy vấn, Các stage, Index, Keys đã xét, Docs đã xét, Trả về, Thời gian (ms)) để in ra console và dán vào báo cáo.
4. CLI mỏng `main()`: URI lấy theo thứ tự tham số dòng lệnh → `MONGODB_URI_EXPLAIN` → `mongodb://127.0.0.1:27017/nhom3_blog_demo`. Kết nối, `createIndexes()` cho mọi model (chỉ tạo index còn thiếu, không xoá index hay dữ liệu). `posts` rỗng thì in "DB chưa có dữ liệu, chạy `npm run seed` trước" và thoát. Chỉ đọc, không ghi dữ liệu. Thêm `"explain": "node scripts/explain.js"` vào `package.json`.
5. Test `tests/explain.test.js` (node:test, theo `helpers.js`, không có MongoDB thì skip):
   - Unit cho `summarizeExplain` với dữ liệu explain thật chụp từ MongoDB 8.3 (rút gọn): IXSCAN lồng nhiều tầng, COLLSCAN, `$text` (TEXT_MATCH → TEXT_OR → IXSCAN), aggregate SBE (`queryPlan`), dạng `$cursor`, nhánh `inputStages`.
   - Tích hợp: tạo dữ liệu nhỏ trong DB test (2 user, ~60 bài có tag/danh mục/thread, like, bookmark, bình luận), chạy `explainAll()`, kiểm các truy vấn có index báo IXSCAN/TEXT với đúng tên index, các dòng `$natural` báo COLLSCAN và không có index.
6. Docs: thêm `npm run explain` vào danh sách lệnh trong `CLAUDE.md` và một dòng ở `docs/specs/05-architecture.md` (mục `scripts/`).
7. Report `docs/reports/2026-12-02-explain-index.md` kèm bảng in thật.

## Kiểm thử

| # | Thao tác | Kết quả mong đợi |
| --- | --- | --- |
| 1 | `npm test -- tests/explain.test.js` (DB test riêng) | Pass; không có MongoDB thì phần tích hợp skip, phần unit vẫn chạy |
| 2 | `npm run explain` trên `nhom3_blog_demo` đã seed | Bảng in ra; các truy vấn có index là IXSCAN/TEXT, hai dòng đối chứng là COLLSCAN với Docs đã xét = số bài |
| 3 | `npm run explain -- mongodb://127.0.0.1:27017/db_rong` | In gợi ý chạy `npm run seed`, không lỗi |
| 4 | `npm test` toàn bộ | Pass |

## Rủi ro / câu hỏi mở

- Planner tự chọn index giữa các ứng viên (vd lọc tag có thể chọn `tags_1` hoặc `status_1_createdAt_-1`) tuỳ dữ liệu. Script in đúng plan thắng, không ép; test dùng dữ liệu có tag hiếm để kết quả ổn định.
- Sắp xếp có thêm `_id` để phân trang ổn định nên index `{ status: 1, createdAt: -1 }` không trả sẵn thứ tự, còn stage SORT trong bộ nhớ (đã thấy khi chụp explain thật). Chỉ ghi nhận trong report, không sửa trong plan này.
- Đối chiếu bảng Index của spec 03 với model: hiện khớp nhau; kết quả kiểm lại ghi trong report.
