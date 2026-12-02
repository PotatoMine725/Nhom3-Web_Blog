require('dotenv').config();

const mongoose = require('mongoose');
const User = require('../src/models/User');
const Post = require('../src/models/Post');
const Category = require('../src/models/Category');
const Comment = require('../src/models/Comment');
const Like = require('../src/models/Like');
const Bookmark = require('../src/models/Bookmark');
const Thread = require('../src/models/Thread');
const ThreadMember = require('../src/models/ThreadMember');

// Chạy lại các truy vấn chính của app bằng explain('executionStats') để chứng minh index trong
// specs/03 thực sự được dùng: npm run explain [-- <mongodb-uri>]. Chỉ đọc, không ghi dữ liệu.
const DEFAULT_URI = 'mongodb://127.0.0.1:27017/nhom3_blog_demo';
const MODELS = [User, Post, Category, Comment, Like, Bookmark, Thread, ThreadMember];

const PAGE_SIZE = 10; // giống controller
const NEWEST = { createdAt: -1, _id: -1 };

// Chuỗi stage theo thứ tự dữ liệu đi (lá trước, gốc sau). Nhiều nhánh thì nối bằng " + "
function stageChain(node) {
  const children = node.inputStages || (node.inputStage ? [node.inputStage] : []);
  const before = children.map(stageChain).join(' + ');
  return before ? `${before} → ${node.stage}` : node.stage;
}

// Tên các index xuất hiện trong plan, không lặp
function indexNames(node, names = []) {
  if (node.indexName && !names.includes(node.indexName)) names.push(node.indexName);
  const children = node.inputStages || (node.inputStage ? [node.inputStage] : []);
  children.forEach((child) => indexNames(child, names));
  return names;
}

// Rút gọn kết quả explain thành một dòng của bảng.
// find: plan nằm ở queryPlanner.winningPlan; aggregate chạy bằng SBE thì ở winningPlan.queryPlan;
// aggregate không đẩy hết xuống engine thì nằm trong stages[0].$cursor
function summarizeExplain(explain) {
  const root = explain.stages ? explain.stages[0].$cursor : explain;
  const winning = root.queryPlanner.winningPlan;
  const plan = winning.queryPlan || winning;
  const stats = root.executionStats;
  return {
    stages: stageChain(plan),
    indexes: indexNames(plan).join(', '),
    keysExamined: stats.totalKeysExamined,
    docsExamined: stats.totalDocsExamined,
    nReturned: stats.nReturned,
    timeMs: stats.executionTimeMillis,
  };
}

// Lấy vài id có thật trong DB để truy vấn ra kết quả; thiếu thì dùng ObjectId mới (vẫn explain được)
async function pickSample() {
  const id = (doc, field) => (doc && doc[field]) || new mongoose.Types.ObjectId();
  const post =
    (await Post.findOne({ status: 'published', category: { $ne: null }, 'tags.0': { $exists: true } })) ||
    (await Post.findOne({ status: 'published' }));
  const like = await Like.findOne();
  const bookmark = await Bookmark.findOne();
  const member = await ThreadMember.findOne();
  const comment = await Comment.findOne();
  // Từ để tìm $text: từ dài nhất trong tiêu đề bài mẫu
  const word = post ? post.title.split(/\s+/).sort((a, b) => b.length - a.length)[0] : 'mongodb';
  return {
    postId: id(post, '_id'),
    authorId: id(post, 'author'),
    categoryId: id(post, 'category'),
    tag: (post && post.tags[0]) || 'mongodb',
    word,
    likeUser: id(like, 'user'),
    likePost: id(like, 'post'),
    bookmarkUser: id(bookmark, 'user'),
    threadId: id(member, 'thread'),
    memberUser: id(member, 'user'),
    commentPost: id(comment, 'post'),
  };
}

// Danh sách truy vấn, viết giống controller. Mỗi phần tử trả về promise của kết quả explain
function buildQueries(s) {
  const ES = 'executionStats';
  return [
    { id: 'home', name: 'Trang chủ, trang 2 (bài đã đăng, mới nhất)',
      run: () => Post.find({ status: 'published' }).sort(NEWEST).skip(PAGE_SIZE).limit(PAGE_SIZE).explain(ES) },
    { id: 'text', name: `Tìm kiếm $text "${s.word}"`,
      run: () => Post.find({ status: 'published', $text: { $search: s.word } }, { score: { $meta: 'textScore' } })
        .sort({ score: { $meta: 'textScore' }, ...NEWEST }).limit(PAGE_SIZE).explain(ES) },
    { id: 'tag', name: `Lọc tag "${s.tag}"`,
      run: () => Post.find({ status: 'published', tags: s.tag }).sort(NEWEST).limit(PAGE_SIZE).explain(ES) },
    { id: 'category', name: 'Lọc danh mục',
      run: () => Post.find({ status: 'published', category: s.categoryId }).sort(NEWEST).limit(PAGE_SIZE).explain(ES) },
    { id: 'mine', name: 'Bài của tôi (/me/posts)',
      run: () => Post.find({ author: s.authorId }).sort({ createdAt: -1 }).explain(ES) },
    { id: 'popular', name: 'Bài nổi bật (nhiều lượt xem)',
      run: () => Post.find({ status: 'published' }).sort({ views: -1, ...NEWEST }).limit(PAGE_SIZE).explain(ES) },
    { id: 'thread', name: 'Bài trong thread',
      run: () => Post.find({ thread: s.threadId, status: 'published' }).sort(NEWEST).limit(PAGE_SIZE).explain(ES) },
    { id: 'likeOfUser', name: 'Tôi đã like bài này chưa',
      run: () => Like.findOne({ user: s.likeUser, post: s.likePost }).explain(ES) },
    // countDocuments gửi đi đúng pipeline này
    { id: 'likeCount', name: 'Đếm like của bài',
      run: () => Like.aggregate([{ $match: { post: s.likePost } }, { $group: { _id: 1, n: { $sum: 1 } } }]).explain(ES) },
    { id: 'bookmarks', name: 'Trang "Đã lưu" của tôi',
      // Giống reactionController.bookmarks: chỉ bài đã lưu còn published
      run: async () => {
        const savedPostIds = await Bookmark.distinct('post', { user: s.bookmarkUser });
        const publishedIds = await Post.distinct('_id', { _id: { $in: savedPostIds }, status: 'published' });
        return Bookmark.find({ user: s.bookmarkUser, post: { $in: publishedIds } }).sort(NEWEST).limit(PAGE_SIZE).explain(ES);
      } },
    { id: 'threadMember', name: 'Tôi đã tham gia thread chưa',
      run: () => ThreadMember.findOne({ thread: s.threadId, user: s.memberUser }).explain(ES) },
    { id: 'comments', name: 'Bình luận của bài',
      run: () => Comment.find({ post: s.commentPost }).sort({ createdAt: 1, _id: 1 }).explain(ES) },
    { id: 'commentCounts', name: 'Đếm bình luận các bài trong trang',
      run: () => Comment.aggregate([
        { $match: { post: { $in: [s.commentPost, s.postId] } } },
        { $group: { _id: '$post', count: { $sum: 1 } } },
      ]).explain(ES) },
    // Đối chứng: ép quét toàn bộ collection, không dùng index
    { id: 'tagCollscan', name: `Lọc tag "${s.tag}" (ép COLLSCAN)`,
      run: () => Post.find({ status: 'published', tags: s.tag }).sort(NEWEST).limit(PAGE_SIZE).hint({ $natural: 1 }).explain(ES) },
    { id: 'mineCollscan', name: 'Bài của tôi (ép COLLSCAN)',
      run: () => Post.find({ author: s.authorId }).sort({ createdAt: -1 }).hint({ $natural: 1 }).explain(ES) },
  ];
}

// Chạy mọi truy vấn trên kết nối mongoose hiện tại, trả mảng dòng cho bảng
async function explainAll() {
  const sample = await pickSample();
  const rows = [];
  for (const q of buildQueries(sample)) {
    rows.push({ id: q.id, name: q.name, ...summarizeExplain(await q.run()) });
  }
  return rows;
}

// Bảng Markdown: in ra console đọc được, dán thẳng vào báo cáo
function formatTable(rows) {
  const header = ['Truy vấn', 'Các stage', 'Index', 'Keys đã xét', 'Docs đã xét', 'Trả về', 'Thời gian (ms)'];
  const lines = rows.map((r) => [r.name, r.stages, r.indexes || '(không)', r.keysExamined, r.docsExamined, r.nReturned, r.timeMs]);
  const toLine = (cells) => `| ${cells.join(' | ')} |`;
  return [toLine(header), toLine(header.map(() => '---')), ...lines.map(toLine)].join('\n');
}

async function main() {
  const uri = process.argv[2] || process.env.MONGODB_URI_EXPLAIN || DEFAULT_URI;
  // Tắt autoCreate/autoIndex để DB rỗng hoặc gõ nhầm tên không bị mongoose tự tạo collection, index (và tạo luôn DB)
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 3000, autoCreate: false, autoIndex: false });
  try {
    console.log(`DB: ${mongoose.connection.name}`);
    if ((await Post.estimatedDocumentCount()) === 0) {
      console.log('DB chưa có bài viết nào. Chạy `npm run seed` trước rồi chạy lại `npm run explain`.');
      return;
    }
    // Tạo index còn thiếu (không xoá index hay dữ liệu nào)
    await Promise.all(MODELS.map((m) => m.createIndexes()));
    console.log(formatTable(await explainAll()));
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

module.exports = { summarizeExplain, explainAll, formatTable, MODELS };
