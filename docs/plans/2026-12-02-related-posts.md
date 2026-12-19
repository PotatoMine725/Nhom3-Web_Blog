# Plan: Bài liên quan ở trang chi tiết bài

- Ngày: 2026-12-02
- Branch: `feature/related-posts`
- Spec liên quan: `specs/02-use-cases.md` (UC02), `specs/03-data-model.md` (mục "Bài liên quan"), `specs/04-routes-and-views.md` (`posts/show`)
- Đáp ứng: UC02, BR5, BR10

## Mục tiêu

Cuối trang `/posts/:slug` hiện mục "Bài liên quan": tối đa 5 bài đã đăng có tag chung hoặc cùng danh mục, bài nhiều tag chung hơn đứng trước. Không có bài nào thì ẩn cả mục.

## Ngoài phạm vi

- Không lưu điểm liên quan vào DB, không thêm index mới (đã có index `tags`, `category`).
- Không phân trang, không chọn số bài.
- Không thêm thư viện.

## Các bước

1. Hàm `findRelatedPosts(post)` trong `src/controllers/postController.js`:
   - Lấy `tags` của bài và `categoryId = post.category ? post.category._id : null` (category đã populate ở cả `show` và `commentController.create`).
   - Không có tag và không có danh mục thì trả `[]`, không truy vấn.
   - Aggregation theo spec 03: `$match` (published, `_id` khác bài hiện tại, `$or` tag / danh mục; chỉ thêm nhánh danh mục khi bài có danh mục) → `$addFields score` = số tag chung + 1 nếu cùng danh mục → `$sort { score: -1, createdAt: -1, _id: -1 }` → `$limit 5` → `$lookup` users lấy `username` → `$project` các field thẻ bài cần.
   - Gọi `addCommentCounts` có sẵn để thẻ bài có số bình luận.
2. Gọi hàm trong `renderShow` (không phải trong `show`) để trang lỗi bình luận (render lại qua `renderShow`) cũng có mục này; truyền `relatedPosts` cho view. Không đụng phần tăng lượt xem (BR10).
3. Partial `src/views/partials/related-posts.ejs`: `<section id="related-posts">` tiêu đề "Bài liên quan", mỗi bài dùng lại `partials/post-card`. Mảng rỗng thì không in gì.
4. `src/views/posts/show.ejs`: include partial giữa bài viết (và modal xoá bài) và phần bình luận.
5. CSS: dùng lại `.post-row`; chỉ thêm nếu thật cần.

## Kiểm thử

File `tests/related-posts.test.js` (node:test, gọi HTTP như các test khác, không có MongoDB thì skip). Chỉ kiểm phần HTML giữa `id="related-posts"` và `id="comments"`.

| # | Thao tác | Kết quả mong đợi |
| --- | --- | --- |
| 1 | Bài có tag a, b, c; bài khác chung 1, 2, 3 tag | Thứ tự: chung 3 tag → 2 → 1 |
| 2 | Hai bài cùng số tag chung, một bài cùng danh mục | Bài cùng danh mục đứng trước; bài chỉ cùng danh mục (không tag chung) vẫn hiện |
| 3 | Bài nháp có tag chung | Không hiện |
| 4 | Bài đang xem | Không có trong mục |
| 5 | 7 bài liên quan | Chỉ hiện 5 |
| 6 | Bài không tag, không danh mục; hoặc không bài nào khớp | Không có `id="related-posts"` |
| 7 | Tác giả mở bài nháp của mình | Thấy mục, chỉ gồm bài đã đăng |
| 8 | Hai bài "Chưa phân loại", không tag chung | Không coi là liên quan |
| 9 | Chạy cả bộ test | Lượt xem (BR10), trang bài, lỗi bình luận vẫn đúng |

## Rủi ro / câu hỏi mở

- Thẻ bài dùng lại `post-card` khá to (có đoạn trích); 5 thẻ làm trang dài thêm. Chấp nhận để không thêm markup/CSS mới.
- Mỗi lần mở bài thêm 2 truy vấn (aggregate + đếm bình luận). Dữ liệu đồ án nhỏ nên không đáng kể.
