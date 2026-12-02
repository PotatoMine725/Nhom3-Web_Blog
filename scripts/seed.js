// Đổ dữ liệu demo tiếng Việt vào một DB riêng để trang chủ, phân trang, /popular, /search,
// /threads và trang thống kê admin có số liệu khi demo.
//   npm run seed              -> seed vào nhom3_blog_demo (DB phải đang rỗng)
//   npm run seed -- --reset   -> xoá dữ liệu cũ (deleteMany, không drop) rồi seed lại
// Đổi DB bằng biến môi trường MONGODB_URI_SEED. Không bao giờ seed vào DB thật nhom3_blog.
require('dotenv').config();

const mongoose = require('mongoose');
const User = require('../src/models/User');
const Category = require('../src/models/Category');
const Post = require('../src/models/Post');
const Comment = require('../src/models/Comment');
const Like = require('../src/models/Like');
const Bookmark = require('../src/models/Bookmark');
const Thread = require('../src/models/Thread');
const ThreadMember = require('../src/models/ThreadMember');

const DEFAULT_URI = 'mongodb://127.0.0.1:27017/nhom3_blog_demo';
const DEMO_PASSWORD = 'matkhau123';
const DAY = 24 * 3600 * 1000;
const MODELS = [User, Category, Post, Comment, Like, Bookmark, Thread, ThreadMember];

const USERNAMES = [
  'an_nguyen', 'binh_tran', 'chi_le', 'dung_pham', 'giang_hoang', 'hanh_vu', 'huy_dang',
  'khanh_bui', 'lan_do', 'minh_ngo', 'nam_duong', 'oanh_ly', 'phuc_mai', 'quynh_dinh',
  'son_trinh', 'thao_cao', 'trang_luong', 'tuan_ha', 'vy_phan',
];

// Mỗi danh mục có vài chủ đề và tag hay đi kèm. Tiêu đề = tiền tố + chủ đề nên không trùng.
const CATEGORIES = [
  { name: 'Lập trình Web', tags: ['nodejs', 'javascript', 'express'],
    topics: ['Node.js và Express', 'JavaScript bất đồng bộ', 'template EJS', 'REST API', 'session và cookie', 'HTML CSS cơ bản'] },
  { name: 'Cơ sở dữ liệu', tags: ['mongodb', 'sql', 'database'],
    topics: ['MongoDB cho người mới', 'index trong MongoDB', 'thiết kế schema', 'truy vấn SQL', 'aggregation pipeline', 'chuẩn hoá dữ liệu'] },
  { name: 'Trí tuệ nhân tạo', tags: ['ai', 'python', 'machine-learning'],
    topics: ['học máy cơ bản', 'Python cho AI', 'mạng nơ-ron', 'xử lý ngôn ngữ tự nhiên', 'dữ liệu huấn luyện', 'mô hình ngôn ngữ lớn'] },
  { name: 'Đời sống sinh viên', tags: ['sinh-vien', 'hoc-tap', 'kinh-nghiem'],
    topics: ['ở ký túc xá', 'quản lý chi tiêu', 'làm thêm buổi tối', 'ôn thi cuối kỳ', 'làm đồ án nhóm', 'chọn chuyên ngành'] },
  { name: 'Kỹ năng mềm', tags: ['ky-nang', 'kinh-nghiem', 'hoc-tap'],
    topics: ['thuyết trình trước lớp', 'quản lý thời gian', 'viết CV xin thực tập', 'làm việc nhóm', 'phỏng vấn đầu tiên', 'ghi chú hiệu quả'] },
  { name: 'Du lịch', tags: ['du-lich', 'review', 'kinh-nghiem'],
    topics: ['Đà Lạt mùa mưa', 'phượt Hà Giang', 'biển Quy Nhơn', 'Hội An về đêm', 'du lịch tiết kiệm', 'ẩm thực Huế'] },
];
const PREFIXES = ['Hướng dẫn', 'Kinh nghiệm với', 'Ghi chú về', 'Tìm hiểu', '5 mẹo về', 'Bắt đầu với', 'Sai lầm thường gặp khi học', 'Góc nhìn mới về'];
const TAG_POOL = [...new Set(CATEGORIES.flatMap((c) => c.tags))];

const SENTENCES = [
  'Bài này mình ghi lại những gì đã học được trong mấy tuần vừa qua.',
  'Lúc đầu mình khá bối rối vì tài liệu tiếng Việt không nhiều.',
  'Sau vài lần thử sai, mình rút ra được một quy trình đơn giản hơn.',
  'Điều quan trọng nhất là bắt đầu từ ví dụ nhỏ rồi mở rộng dần.',
  'Bạn nên đọc tài liệu chính thức trước khi xem các video hướng dẫn.',
  'Nhóm mình đã áp dụng cách này cho đồ án và thấy hiệu quả rõ rệt.',
  'Nếu gặp lỗi, hãy đọc kỹ thông báo lỗi trước khi tìm trên mạng.',
  'Mình sẽ cập nhật thêm khi có kinh nghiệm mới.',
  'Phần khó nhất là giữ thói quen đều đặn mỗi ngày.',
  'Mong bài viết giúp ích cho các bạn mới bắt đầu.',
];
const COMMENTS = [
  'Bài viết rất hữu ích, cảm ơn bạn!', 'Mình cũng gặp vấn đề y hệt.', 'Bạn có thể viết thêm phần 2 không?',
  'Giải thích dễ hiểu quá.', 'Cho mình hỏi phần cuối thêm chút được không?', 'Đã lưu lại để đọc sau.',
  'Mình làm theo và chạy được rồi.', 'Hay, chia sẻ cho cả nhóm luôn.', 'Ý kiến của mình hơi khác một chút.',
  'Cảm ơn, đúng thứ mình đang tìm.',
];
const THREADS = [
  { name: 'Hỏi đáp Node.js', tag: 'nodejs', description: 'Nơi hỏi và chia sẻ kinh nghiệm làm web với Node.js, Express.' },
  { name: 'Góc MongoDB', tag: 'mongodb', description: 'Thiết kế schema, index, aggregation và các lỗi hay gặp.' },
  { name: 'Ôn thi cuối kỳ', tag: 'hoc-tap', description: 'Chia sẻ tài liệu, đề cương và mẹo ôn thi.' },
  { name: 'Phượt cùng sinh viên', tag: 'du-lich', description: 'Review chuyến đi tiết kiệm cho sinh viên.' },
  { name: 'Tìm hiểu AI', tag: 'ai', description: 'Cùng đọc và thảo luận về học máy, mô hình ngôn ngữ.' },
];

// PRNG có seed (mulberry32): lần nào chạy cũng ra cùng dữ liệu, test ổn định
function createRandom(seedValue) {
  let a = seedValue;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Chặn seed nhầm vào DB thật
function assertSafeDbName(dbName) {
  if (dbName === 'nhom3_blog') throw new Error('Không được seed vào DB thật nhom3_blog, hãy dùng DB demo');
}

// Seed vào DB của kết nối mongoose hiện tại. Trả về số lượng từng loại.
async function seed({ reset = false } = {}) {
  assertSafeDbName(mongoose.connection.name);
  const random = createRandom(2026);
  const pick = (arr) => arr[Math.floor(random() * arr.length)];
  const between = (from, to) => new Date(from + random() * (to - from));
  // Lấy k phần tử khác nhau trong arr
  const sample = (arr, k) => {
    const copy = [...arr];
    const out = [];
    while (out.length < k && copy.length) out.push(copy.splice(Math.floor(random() * copy.length), 1)[0]);
    return out;
  };
  const now = Date.now();
  const start = now - 180 * DAY;

  // Tạo index (kể cả index text cho tìm kiếm); createIndexes không xoá index nào
  for (const Model of MODELS) await Model.createIndexes();

  if (reset) {
    for (const Model of MODELS) await Model.deleteMany({});
  } else if ((await User.exists({})) || (await Post.exists({}))) {
    throw new Error(`DB "${mongoose.connection.name}" đã có dữ liệu. Chạy lại với --reset để xoá và seed lại.`);
  }

  // 1. User: 1 admin + member. Hash mật khẩu một lần rồi dùng chung (cùng mật khẩu demo)
  const hasher = new User();
  await hasher.setPassword(DEMO_PASSWORD);
  const userDocs = [{ username: 'admin', role: 'admin', createdAt: new Date(start - 10 * DAY) }];
  USERNAMES.forEach((username) => userDocs.push({ username, role: 'member', createdAt: between(start - 10 * DAY, now - 30 * DAY) }));
  const users = await User.insertMany(userDocs.map((u) => ({
    ...u, email: `${u.username.replace('_', '.')}@demo.local`, passwordHash: hasher.passwordHash,
  })));
  const members = users.filter((u) => u.role === 'member');

  // 2. Danh mục: save() để hook sinh slug như app
  const categories = [];
  for (const c of CATEGORIES) categories.push(await Category.create({ name: c.name }));

  // 3. Thread và thành viên. Người tạo tham gia ngay lúc tạo thread (giống controller tạo thread);
  // người khác tham gia sau khi thread có và sau khi họ đăng ký
  const threads = [];
  const joinedAt = new Map(); // "threadId-userId" -> thời điểm tham gia (ms)
  const memberDocs = [];
  for (const t of THREADS) {
    const creator = pick(members);
    const from = creator.createdAt.getTime();
    const createdAt = between(from, Math.max(from, start + 30 * DAY));
    const thread = await Thread.create({ ...t, author: creator._id, createdAt });
    threads.push(thread);
    const others = sample(members.filter((u) => u !== creator), 4 + Math.floor(random() * 5));
    for (const u of [creator, ...others]) {
      const at = u === creator ? createdAt : between(Math.max(createdAt, u.createdAt), now - DAY);
      joinedAt.set(`${thread._id}-${u._id}`, at.getTime());
      memberDocs.push({ user: u._id, thread: thread._id, createdAt: at });
    }
  }
  await ThreadMember.insertMany(memberDocs);

  // 4. Bài viết: tiêu đề theo chỉ số (tiền tố x chủ đề) nên không trùng; ~10% là nháp
  const topics = CATEGORIES.flatMap((c, ci) => c.topics.map((topic) => ({ topic, ci })));
  const posts = [];
  for (let i = 0; i < 200; i += 1) {
    const { topic, ci } = topics[i % topics.length];
    const author = pick(users);
    const createdAt = between(Math.max(start, author.createdAt.getTime()), now - DAY);
    const status = i % 10 === 9 ? 'draft' : 'published';
    // Gán thread khi tác giả là thành viên và bài viết sau lúc tác giả tham gia (BR12)
    const myThreads = threads.filter((th) => joinedAt.get(`${th._id}-${author._id}`) <= createdAt.getTime());
    const thread = status === 'published' && myThreads.length && random() < 0.4 ? pick(myThreads)._id : null;
    const paragraphs = [0, 1, 2].map(() => sample(SENTENCES, 3).join(' '));
    const post = new Post({
      title: `${PREFIXES[Math.floor(i / topics.length) % PREFIXES.length]} ${topic}`,
      content: paragraphs.join('\n\n'),
      status,
      tags: sample(CATEGORIES[ci].tags, 1 + Math.floor(random() * 3)),
      author: author._id,
      category: categories[ci]._id,
      thread,
      views: status === 'published' ? Math.floor(random() * random() * 3000) : 0,
      createdAt,
    });
    await post.save();
    posts.push(post);
  }
  const published = posts.filter((p) => p.status === 'published');

  // 5. Bình luận, like, bookmark chỉ trên bài đã đăng, sau khi có bài và sau khi user đăng ký.
  // Mỗi bài lấy tập user khác nhau nên không trùng cặp
  const commentDocs = [];
  const likeDocs = [];
  const bookmarkDocs = [];
  const afterBoth = (p, u) => between(Math.max(p.createdAt, u.createdAt), now);
  for (const p of published) {
    for (let k = Math.floor(random() * 5); k > 0; k -= 1) {
      const u = pick(users);
      commentDocs.push({ content: pick(COMMENTS), post: p._id, author: u._id, createdAt: afterBoth(p, u) });
    }
    const likeCount = Math.min(users.length, Math.floor(p.views / 150) + Math.floor(random() * 3));
    for (const u of sample(users, likeCount)) likeDocs.push({ user: u._id, post: p._id, createdAt: afterBoth(p, u) });
    for (const u of sample(users, Math.floor(random() * 3))) bookmarkDocs.push({ user: u._id, post: p._id, createdAt: afterBoth(p, u) });
  }
  await Comment.insertMany(commentDocs);
  await Like.insertMany(likeDocs);
  await Bookmark.insertMany(bookmarkDocs);

  return {
    users: users.length,
    categories: categories.length,
    posts: posts.length,
    drafts: posts.length - published.length,
    comments: commentDocs.length,
    likes: likeDocs.length,
    bookmarks: bookmarkDocs.length,
    threads: threads.length,
    threadMembers: memberDocs.length,
    threadPosts: posts.filter((p) => p.thread).length,
  };
}

async function main() {
  const uri = process.env.MONGODB_URI_SEED || DEFAULT_URI;
  const reset = process.argv.includes('--reset');
  await mongoose.connect(uri);
  try {
    console.log(`Seed vào ${mongoose.connection.name}${reset ? ' (reset)' : ''}...`);
    const counts = await seed({ reset });
    console.log('Xong:', counts);
    console.log(`Đăng nhập: admin@demo.local / ${DEMO_PASSWORD} (mọi user demo dùng cùng mật khẩu)`);
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
}

module.exports = { seed, assertSafeDbName, TAG_POOL };
