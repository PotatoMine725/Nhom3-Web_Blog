# Report: Bài liên quan ở trang chi tiết bài

- Ngày: 2026-12-02
- Plan: `plans/2026-12-02-related-posts.md`
- Branch / PR: `feature/related-posts` → `dev` (chưa push, chưa mở PR)

## Đã làm

- Spec: `specs/01` (thêm dòng lịch sử thay đổi), `specs/02` (UC02 thêm "tối đa 5 bài liên quan"), `specs/03` (mục mới "Bài liên quan (UC02)": pipeline, lý do dùng aggregation, quy tắc bài "Chưa phân loại"), `specs/04` (view `posts/show` có "Bài liên quan", ẩn nếu không có bài).
- `src/controllers/postController.js`: hàm `findRelatedPosts(post)`:
  - `$match` bài `published`, khác bài đang xem, có tag chung hoặc cùng danh mục → `$addFields score` (số tag chung bằng `$setIntersection`, +1 nếu cùng danh mục) → `$sort { score: -1, createdAt: -1, _id: -1 }` → `$limit 5` → `$lookup` users lấy `username` → `$project` field thẻ bài cần. Sau đó dùng lại `addCommentCounts` để thẻ bài có số bình luận.
  - Bài không có danh mục: không thêm nhánh danh mục vào `$or` và không cộng điểm danh mục, nên các bài "Chưa phân loại" không được coi là cùng danh mục với nhau.
  - Bài không tag, không danh mục: trả `[]`, không truy vấn.
  - Gọi trong `renderShow` nên cả trang bài lẫn trang lỗi bình luận (400, render lại qua `renderShow`) đều có mục này. Phần tăng lượt xem (BR10) trong `show` không đổi.
- `src/views/partials/related-posts.ejs`: `<section id="related-posts">` tiêu đề "Bài liên quan", mỗi bài dùng lại `partials/post-card`; mảng rỗng thì không in gì.
- `src/views/posts/show.ejs`: include partial ngay sau bài viết (và modal xoá bài), trước phần bình luận.
- `tests/related-posts.test.js`: 8 test.

## Lệch so với plan (nếu có) và lý do

- Không thêm CSS: `.post-row` có sẵn đủ dùng.

## Kết quả kiểm thử

Chạy với DB test riêng `nhom3_blog_related_test` (`MONGODB_URI_TEST=...`).

- Khi chưa có mục (bỏ dòng include partial trong `show.ejs`): 7 fail, 1 pass. Cả 7 fail đúng lý do: thiếu `id="related-posts"` ("phải có mục Bài liên quan"). Test "ẩn cả mục" pass sẵn vì khi chưa có code thì mục đương nhiên không hiện; test này chỉ có ý nghĩa sau khi có code.
- Đã thử bỏ quy tắc "Chưa phân loại" (luôn thêm `{ category: categoryId }` vào `$or`, kể cả khi null): 3 test fail (thứ tự theo tag, ẩn mục, "Chưa phân loại") vì bài chưa phân loại không chung tag bị hiện ra. Vậy test bắt được lỗi này.

| # | Thao tác | Kết quả | Đạt? |
| --- | --- | --- | --- |
| 1 | Bài tag a, b, c; bài khác chung 3, 2, 1, 0 tag (bài ít tag chung tạo sau) | Thứ tự chung 3 → 2 → 1; bài không chung tag không hiện | Đạt |
| 2 | Chung tag + cùng danh mục / chung tag khác danh mục / chỉ cùng danh mục | Bài điểm 2 đứng đầu; bài chỉ cùng danh mục vẫn hiện | Đạt |
| 3 | Bài nháp có tag chung | Không hiện | Đạt |
| 4 | Bài đang xem | Không có trong mục | Đạt |
| 5 | 7 bài liên quan | Hiện 5 | Đạt |
| 6 | Bài không tag, không danh mục; bài có tag nhưng không bài nào khớp | Không có mục, không có tiêu đề "Bài liên quan" | Đạt |
| 7 | Tác giả mở bài nháp của mình | Thấy mục, chỉ có bài đã đăng | Đạt |
| 8 | Hai bài "Chưa phân loại", khác tag | Không coi là liên quan | Đạt |
| 9 | Mở bài: lượt xem tăng 1; gửi bình luận rỗng | `views = 1`; trang lỗi 400 vẫn có mục | Đạt |
| 10 | `npm test -- tests/related-posts.test.js` | 8/8 pass | Đạt |
| 11 | `npm test` (cả bộ) | 140/140 pass, 0 fail, 0 skip | Đạt |

## Việc còn lại

- Chưa xem thử trên trình duyệt (chỉ kiểm bằng test HTTP).
- Thẻ bài dùng lại `post-card` nên có cả đoạn trích; nếu thấy trang dài quá có thể làm thẻ gọn hơn sau.
