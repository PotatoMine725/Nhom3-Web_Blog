// Bài liên quan ở trang chi tiết bài (UC02). Cần MongoDB, không có thì skip.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const Post = require('../src/models/Post');
const Category = require('../src/models/Category');

let ok = false;
before(async () => {
  ok = await h.startApp();
});
after(async () => { if (ok) { await h.clearDb(); } await h.stopApp(); });
beforeEach(async (t) => {
  if (!ok) return t.skip('Không kết nối được MongoDB test');
  await h.clearDb();
});

const CONTENT = 'Nội dung bài viết đủ dài để qua validate.';
let author;

function makePost(title, extra = {}) {
  return Post.create({ title, content: CONTENT, status: 'published', author: author._id, ...extra });
}

async function setup() {
  author = await h.createUser({ username: 'an_test', email: 'an@test.local' });
}

// Phần HTML của mục "Bài liên quan" (từ id="related-posts" tới phần bình luận); null nếu không có mục
async function relatedSection(slug, c = h.client()) {
  const res = await c.get(`/posts/${slug}`);
  assert.strictEqual(res.status, 200);
  const start = res.text.indexOf('id="related-posts"');
  if (start === -1) return null;
  return res.text.slice(start, res.text.indexOf('id="comments"'));
}

// Tiêu đề các bài trong mục, theo thứ tự hiện ra
function titles(section) {
  assert.ok(section, 'phải có mục Bài liên quan');
  return [...section.matchAll(/class="post-row__title"><a href="[^"]*">([^<]*)<\/a>/g)].map((m) => m[1]);
}

test('bài nhiều tag chung hơn đứng trước', async (t) => {
  if (!ok) return t.skip('Cần MongoDB');
  await setup();
  const current = await makePost('Bài đang xem', { tags: ['a', 'b', 'c'] });
  // Tạo bài ít tag chung sau cùng để mới hơn: thứ tự phải theo điểm, không theo ngày
  await makePost('Chung ba tag', { tags: ['a', 'b', 'c'] });
  await makePost('Chung hai tag', { tags: ['a', 'b', 'x'] });
  await makePost('Chung một tag', { tags: ['c'] });
  await makePost('Không chung tag', { tags: ['x', 'y'] });

  const section = await relatedSection(current.slug);
  assert.ok(section, 'phải có mục Bài liên quan');
  assert.match(section, /Bài liên quan/);
  assert.deepStrictEqual(titles(section), ['Chung ba tag', 'Chung hai tag', 'Chung một tag']);
});

test('cùng danh mục được cộng điểm; bài chỉ cùng danh mục vẫn hiện', async (t) => {
  if (!ok) return t.skip('Cần MongoDB');
  await setup();
  const cat = await Category.create({ name: 'Lập trình' });
  const other = await Category.create({ name: 'Đời sống' });
  const current = await makePost('Bài đang xem', { tags: ['a'], category: cat._id });
  await makePost('Chung tag cùng danh mục', { tags: ['a'], category: cat._id });
  await makePost('Chỉ cùng danh mục', { tags: [], category: cat._id });
  // Mới nhất, điểm 1: đứng trên "Chỉ cùng danh mục" (cùng điểm 1, cũ hơn) nhưng dưới bài điểm 2
  await makePost('Chung tag khác danh mục', { tags: ['a'], category: other._id });
  await makePost('Khác danh mục không tag', { tags: ['z'], category: other._id });

  const section = await relatedSection(current.slug);
  assert.deepStrictEqual(titles(section), ['Chung tag cùng danh mục', 'Chung tag khác danh mục', 'Chỉ cùng danh mục']);
});

test('không hiện bài nháp và chính bài đang xem', async (t) => {
  if (!ok) return t.skip('Cần MongoDB');
  await setup();
  const current = await makePost('Bài đang xem', { tags: ['a'] });
  await makePost('Bài nháp chung tag', { tags: ['a'], status: 'draft' });
  await makePost('Bài đã đăng chung tag', { tags: ['a'] });

  const section = await relatedSection(current.slug);
  assert.deepStrictEqual(titles(section), ['Bài đã đăng chung tag']);
  assert.doesNotMatch(section, /Bài nháp chung tag/);
  assert.doesNotMatch(section, /Bài đang xem/);
});

test('hiện tối đa 5 bài', async (t) => {
  if (!ok) return t.skip('Cần MongoDB');
  await setup();
  const current = await makePost('Bài đang xem', { tags: ['a'] });
  for (let i = 1; i <= 7; i++) await makePost(`Bài liên quan số ${i}`, { tags: ['a'] });

  const section = await relatedSection(current.slug);
  assert.strictEqual(titles(section).length, 5);
});

test('không có bài liên quan thì ẩn cả mục', async (t) => {
  if (!ok) return t.skip('Cần MongoDB');
  await setup();
  // Không tag, không danh mục: có bài khác cũng không liên quan
  const bare = await makePost('Bài không tag');
  await makePost('Bài khác không tag');
  assert.strictEqual(await relatedSection(bare.slug), null);

  // Có tag nhưng không bài nào khớp
  const lonely = await makePost('Bài tag riêng', { tags: ['duy-nhat'] });
  const page = await h.client().get(`/posts/${lonely.slug}`);
  assert.doesNotMatch(page.text, /Bài liên quan/);
});

test('bài "Chưa phân loại" không coi các bài chưa phân loại khác là cùng danh mục', async (t) => {
  if (!ok) return t.skip('Cần MongoDB');
  await setup();
  const current = await makePost('Bài đang xem', { tags: ['a'] });
  await makePost('Chưa phân loại khác tag', { tags: ['b'] });
  await makePost('Chưa phân loại chung tag', { tags: ['a'] });

  const section = await relatedSection(current.slug);
  assert.deepStrictEqual(titles(section), ['Chưa phân loại chung tag']);
});

test('tác giả xem bài nháp của mình vẫn thấy bài liên quan, chỉ bài đã đăng', async (t) => {
  if (!ok) return t.skip('Cần MongoDB');
  await setup();
  const draft = await makePost('Bài nháp đang viết', { tags: ['a'], status: 'draft' });
  await makePost('Nháp khác chung tag', { tags: ['a'], status: 'draft' });
  await makePost('Đã đăng chung tag', { tags: ['a'] });

  const c = await h.loginAs('an@test.local');
  const section = await relatedSection(draft.slug, c);
  assert.deepStrictEqual(titles(section), ['Đã đăng chung tag']);
});

test('lượt xem vẫn tăng (BR10) và trang lỗi bình luận vẫn có bài liên quan', async (t) => {
  if (!ok) return t.skip('Cần MongoDB');
  await setup();
  const current = await makePost('Bài đang xem', { tags: ['a'] });
  await makePost('Bài chung tag', { tags: ['a'] });
  await h.createUser({ username: 'binh_test', email: 'binh@test.local' });

  await relatedSection(current.slug);
  assert.strictEqual((await Post.findById(current._id)).views, 1);

  // Bình luận rỗng: render lại trang bài qua renderShow với lỗi 400
  const c = await h.loginAs('binh@test.local');
  const res = await c.post(`/posts/${current.slug}/comments`, { content: '' });
  assert.strictEqual(res.status, 400);
  assert.match(res.text, /id="related-posts"/);
});
