// Test script seed dữ liệu demo (scripts/seed.js). Chạy trên DB test, không đụng nhom3_blog_demo.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { startApp, stopApp, clearDb } = require('./helpers');
const { seed, TAG_POOL, assertSafeDbName } = require('../scripts/seed');
const slugify = require('../src/utils/slugify');
const User = require('../src/models/User');
const Post = require('../src/models/Post');
const Category = require('../src/models/Category');
const Comment = require('../src/models/Comment');
const Like = require('../src/models/Like');
const Bookmark = require('../src/models/Bookmark');
const Thread = require('../src/models/Thread');
const ThreadMember = require('../src/models/ThreadMember');

let hasDb = false;
let counts;

before(async () => {
  hasDb = await startApp();
  if (!hasDb) return;
  await clearDb();
  counts = await seed();
});
after(async () => {
  if (hasDb) await stopApp();
});

// Slug đúng như hook của model sinh: slugify(text) hoặc thêm -2, -3, ...
function isAppSlug(slug, text) {
  const base = slugify(text);
  return slug === base || new RegExp(`^${base}-\\d+$`).test(slug);
}

function assertNoDuplicatePairs(docs) {
  const keys = docs.map((d) => `${d.user}-${d.post}`);
  assert.strictEqual(new Set(keys).size, keys.length);
}

test('số lượng trong khoảng mong đợi và khớp với DB', async (t) => {
  if (!hasDb) return t.skip('không có MongoDB');
  assert.ok(counts.users >= 15 && counts.users <= 25, `users = ${counts.users}`);
  assert.ok(counts.categories >= 5 && counts.categories <= 8);
  assert.ok(counts.posts >= 180 && counts.posts <= 220);
  assert.ok(counts.drafts >= 5 && counts.drafts < counts.posts / 4);
  assert.ok(counts.comments >= 200);
  assert.ok(counts.likes >= 300);
  assert.ok(counts.bookmarks >= 50);
  assert.ok(counts.threads >= 4 && counts.threads <= 6);
  assert.ok(counts.threadPosts >= 10);

  assert.strictEqual(await User.countDocuments(), counts.users);
  assert.strictEqual(await User.countDocuments({ role: 'admin' }), 1);
  assert.strictEqual(await Post.countDocuments(), counts.posts);
  assert.strictEqual(await Post.countDocuments({ status: 'draft' }), counts.drafts);
  assert.strictEqual(await Comment.countDocuments(), counts.comments);
  assert.strictEqual(await Like.countDocuments(), counts.likes);
  assert.strictEqual(await Bookmark.countDocuments(), counts.bookmarks);
  assert.strictEqual(await ThreadMember.countDocuments(), counts.threadMembers);
});

test('user đăng nhập được bằng mật khẩu demo', async (t) => {
  if (!hasDb) return t.skip('không có MongoDB');
  const admin = await User.findOne({ role: 'admin' }).select('+passwordHash');
  assert.ok(await admin.comparePassword('matkhau123'));
});

test('bài có slug unique đúng cách app sinh, author, category và tag hợp lệ', async (t) => {
  if (!hasDb) return t.skip('không có MongoDB');
  const posts = await Post.find().lean();
  const userIds = new Set((await User.find().lean()).map((u) => String(u._id)));
  const catIds = new Set((await Category.find().lean()).map((c) => String(c._id)));

  assert.strictEqual(new Set(posts.map((p) => p.slug)).size, posts.length);
  for (const p of posts) {
    assert.ok(isAppSlug(p.slug, p.title), `slug ${p.slug}`);
    assert.ok(userIds.has(String(p.author)));
    assert.ok(catIds.has(String(p.category)));
    assert.ok(p.tags.length >= 1 && p.tags.every((tag) => TAG_POOL.includes(tag)));
  }

  for (const c of await Category.find().lean()) assert.ok(isAppSlug(c.slug, c.name));
  for (const th of await Thread.find().lean()) assert.ok(isAppSlug(th.slug, th.name));
});

test('createdAt của bài trải trong 6 tháng gần nhất, views khác nhau', async (t) => {
  if (!hasDb) return t.skip('không có MongoDB');
  const posts = await Post.find().lean();
  const sixMonthsAgo = Date.now() - 186 * 24 * 3600 * 1000;
  const months = new Set();
  for (const p of posts) {
    assert.ok(p.createdAt.getTime() >= sixMonthsAgo && p.createdAt.getTime() <= Date.now());
    months.add(`${p.createdAt.getFullYear()}-${p.createdAt.getMonth()}`);
  }
  assert.ok(months.size >= 5, `chỉ có ${months.size} tháng`);
  assert.ok(new Set(posts.map((p) => p.views)).size > 50);
});

test('like, bookmark không trùng cặp và chỉ trên bài đã đăng; bình luận cũng vậy', async (t) => {
  if (!hasDb) return t.skip('không có MongoDB');
  const likes = await Like.find().lean();
  const bookmarks = await Bookmark.find().lean();
  assertNoDuplicatePairs(likes);
  assertNoDuplicatePairs(bookmarks);

  const draftIds = new Set((await Post.find({ status: 'draft' }).lean()).map((p) => String(p._id)));
  const comments = await Comment.find().lean();
  for (const d of [...likes, ...bookmarks, ...comments]) assert.ok(!draftIds.has(String(d.post)));
});

test('người tạo thread là thành viên; bài trong thread có tác giả là thành viên', async (t) => {
  if (!hasDb) return t.skip('không có MongoDB');
  const members = new Set((await ThreadMember.find().lean()).map((m) => `${m.thread}-${m.user}`));
  for (const th of await Thread.find().lean()) {
    assert.ok(members.has(`${th._id}-${th.author}`), `thread ${th.name}`);
  }
  const threadPosts = await Post.find({ thread: { $ne: null } }).lean();
  assert.strictEqual(threadPosts.length, counts.threadPosts);
  for (const p of threadPosts) assert.ok(members.has(`${p.thread}-${p.author}`), `bài ${p.slug}`);
});

test('ngày tạo thread và ngày tham gia nhất quán', async (t) => {
  if (!hasDb) return t.skip('không có MongoDB');
  const userDates = new Map((await User.find().lean()).map((u) => [String(u._id), u.createdAt.getTime()]));
  const threads = new Map((await Thread.find().lean()).map((th) => [String(th._id), th]));
  const joinedAt = new Map();
  for (const m of await ThreadMember.find().lean()) {
    const th = threads.get(String(m.thread));
    const at = m.createdAt.getTime();
    joinedAt.set(`${m.thread}-${m.user}`, at);
    if (String(m.user) === String(th.author)) {
      // Người tạo tham gia đúng lúc tạo thread
      assert.strictEqual(at, th.createdAt.getTime(), `người tạo thread ${th.name}`);
    } else {
      assert.ok(at >= th.createdAt.getTime() && at >= userDates.get(String(m.user)), `thành viên thread ${th.name}`);
    }
  }
  for (const th of threads.values()) {
    assert.ok(th.createdAt.getTime() >= userDates.get(String(th.author)), `thread ${th.name} sớm hơn người tạo`);
  }
  for (const p of await Post.find({ thread: { $ne: null } }).lean()) {
    const at = p.createdAt.getTime();
    assert.ok(at >= threads.get(String(p.thread)).createdAt.getTime(), `bài ${p.slug} sớm hơn thread`);
    assert.ok(at >= joinedAt.get(`${p.thread}-${p.author}`), `bài ${p.slug} sớm hơn lúc tác giả tham gia`);
  }
});

test('không dữ liệu nào cũ hơn tài khoản của user hay bài nó thuộc về', async (t) => {
  if (!hasDb) return t.skip('không có MongoDB');
  const userDates = new Map((await User.find().lean()).map((u) => [String(u._id), u.createdAt.getTime()]));
  const postDates = new Map();
  for (const p of await Post.find().lean()) {
    postDates.set(String(p._id), p.createdAt.getTime());
    assert.ok(p.createdAt.getTime() >= userDates.get(String(p.author)), `bài ${p.slug}`);
  }
  const check = (docs, userField, label) => {
    for (const d of docs) {
      const at = d.createdAt.getTime();
      assert.ok(at >= userDates.get(String(d[userField])), `${label} cũ hơn tài khoản`);
      assert.ok(at >= postDates.get(String(d.post)), `${label} cũ hơn bài`);
    }
  };
  check(await Comment.find().lean(), 'author', 'bình luận');
  check(await Like.find().lean(), 'user', 'like');
  check(await Bookmark.find().lean(), 'user', 'bookmark');
});

test('index text có sẵn nên tìm kiếm theo tiêu đề có kết quả', async (t) => {
  if (!hasDb) return t.skip('không có MongoDB');
  const found = await Post.find({ $text: { $search: 'mongodb' } });
  assert.ok(found.length > 0);
});

test('DB đã có dữ liệu thì từ chối, không thêm gì', async (t) => {
  if (!hasDb) return t.skip('không có MongoDB');
  await assert.rejects(() => seed(), /đã có dữ liệu/);
  assert.strictEqual(await Post.countDocuments(), counts.posts);
  assert.strictEqual(await User.countDocuments(), counts.users);
});

test('reset: xoá rồi seed lại, số lượng như lần đầu', async (t) => {
  if (!hasDb) return t.skip('không có MongoDB');
  const again = await seed({ reset: true });
  assert.deepStrictEqual(again, counts);
  assert.strictEqual(await Post.countDocuments(), counts.posts);
  assert.strictEqual(await User.countDocuments(), counts.users);
  assert.strictEqual(await Thread.countDocuments(), counts.threads);
});

test('không cho seed vào DB thật nhom3_blog', () => {
  assert.throws(() => assertSafeDbName('nhom3_blog'), /nhom3_blog/);
  assert.doesNotThrow(() => assertSafeDbName('nhom3_blog_demo'));
});
