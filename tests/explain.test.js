// Script explain minh hoạ index (scripts/explain.js). Phần đọc kết quả explain không cần MongoDB;
// phần chạy truy vấn thật cần MongoDB, không có thì skip.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const User = require('../src/models/User');
const Post = require('../src/models/Post');
const Category = require('../src/models/Category');
const Comment = require('../src/models/Comment');
const Like = require('../src/models/Like');
const Bookmark = require('../src/models/Bookmark');
const Thread = require('../src/models/Thread');
const ThreadMember = require('../src/models/ThreadMember');
const { summarizeExplain, explainAll, formatTable, MODELS } = require('../scripts/explain');

// ---- summarizeExplain: dữ liệu rút gọn từ explain thật của MongoDB 8.3 ----

const STATS = { nReturned: 10, executionTimeMillis: 1, totalKeysExamined: 22, totalDocsExamined: 22 };

test('summarizeExplain: IXSCAN lồng nhiều tầng, in theo thứ tự dữ liệu đi', () => {
  const explain = {
    queryPlanner: {
      winningPlan: {
        stage: 'SKIP',
        inputStage: { stage: 'SORT', inputStage: { stage: 'FETCH', inputStage: { stage: 'IXSCAN', indexName: 'status_1_createdAt_-1' } } },
      },
    },
    executionStats: STATS,
  };
  assert.deepStrictEqual(summarizeExplain(explain), {
    stages: 'IXSCAN → FETCH → SORT → SKIP',
    indexes: 'status_1_createdAt_-1',
    keysExamined: 22,
    docsExamined: 22,
    nReturned: 10,
    timeMs: 1,
  });
});

test('summarizeExplain: COLLSCAN không có index', () => {
  const explain = {
    queryPlanner: { winningPlan: { stage: 'COLLSCAN' } },
    executionStats: { nReturned: 15, executionTimeMillis: 0, totalKeysExamined: 0, totalDocsExamined: 30 },
  };
  const s = summarizeExplain(explain);
  assert.strictEqual(s.stages, 'COLLSCAN');
  assert.strictEqual(s.indexes, '');
  assert.strictEqual(s.keysExamined, 0);
  assert.strictEqual(s.docsExamined, 30);
});

test('summarizeExplain: $text (TEXT_MATCH → TEXT_OR → IXSCAN), tên index không lặp', () => {
  const explain = {
    queryPlanner: {
      winningPlan: {
        stage: 'PROJECTION_DEFAULT',
        inputStage: {
          stage: 'SORT',
          inputStage: {
            stage: 'FETCH',
            inputStage: {
              stage: 'TEXT_MATCH',
              indexName: 'title_text',
              inputStage: { stage: 'TEXT_OR', inputStage: { stage: 'IXSCAN', indexName: 'title_text' } },
            },
          },
        },
      },
    },
    executionStats: STATS,
  };
  const s = summarizeExplain(explain);
  assert.strictEqual(s.stages, 'IXSCAN → TEXT_OR → TEXT_MATCH → FETCH → SORT → PROJECTION_DEFAULT');
  assert.strictEqual(s.indexes, 'title_text');
});

test('summarizeExplain: aggregate chạy bằng SBE (winningPlan.queryPlan)', () => {
  const explain = {
    queryPlanner: {
      winningPlan: {
        queryPlan: {
          stage: 'GROUP',
          inputStage: { stage: 'PROJECTION_COVERED', inputStage: { stage: 'IXSCAN', indexName: 'post_1_createdAt_1' } },
        },
        slotBasedPlan: { stages: '...' },
      },
    },
    executionStats: STATS,
  };
  const s = summarizeExplain(explain);
  assert.strictEqual(s.stages, 'IXSCAN → PROJECTION_COVERED → GROUP');
  assert.strictEqual(s.indexes, 'post_1_createdAt_1');
});

test('summarizeExplain: aggregate dạng stages[0].$cursor', () => {
  const explain = {
    stages: [
      {
        $cursor: {
          queryPlanner: { winningPlan: { stage: 'FETCH', inputStage: { stage: 'IXSCAN', indexName: 'post_1' } } },
          executionStats: { nReturned: 3, executionTimeMillis: 2, totalKeysExamined: 3, totalDocsExamined: 3 },
        },
      },
      { $group: {} },
    ],
  };
  const s = summarizeExplain(explain);
  assert.strictEqual(s.stages, 'IXSCAN → FETCH');
  assert.strictEqual(s.indexes, 'post_1');
  assert.strictEqual(s.nReturned, 3);
  assert.strictEqual(s.timeMs, 2);
});

test('summarizeExplain: nhiều nhánh (inputStages) và hai index khác nhau', () => {
  const explain = {
    queryPlanner: {
      winningPlan: {
        stage: 'FETCH',
        inputStage: {
          stage: 'OR',
          inputStages: [
            { stage: 'IXSCAN', indexName: 'tags_1' },
            { stage: 'IXSCAN', indexName: 'author_1' },
          ],
        },
      },
    },
    executionStats: STATS,
  };
  const s = summarizeExplain(explain);
  assert.strictEqual(s.stages, 'IXSCAN + IXSCAN → OR → FETCH');
  assert.strictEqual(s.indexes, 'tags_1, author_1');
});

test('formatTable: bảng Markdown có tiêu đề tiếng Việt và mỗi dòng một truy vấn', () => {
  const table = formatTable([
    { name: 'Lọc tag', stages: 'IXSCAN → FETCH', indexes: 'tags_1', keysExamined: 3, docsExamined: 3, nReturned: 3, timeMs: 0 },
  ]);
  const lines = table.split('\n');
  assert.match(lines[0], /Truy vấn.*Các stage.*Index.*Keys đã xét.*Docs đã xét.*Trả về.*Thời gian/);
  assert.match(lines[1], /^\|[- |]+\|$/);
  assert.match(lines[2], /Lọc tag.*IXSCAN → FETCH.*tags_1/);
  assert.strictEqual(lines.length, 3);
});

// ---- explainAll trên dữ liệu thật trong DB test ----

let ok = false;
before(async () => {
  ok = await h.startApp();
  if (!ok) return;
  await h.clearDb();
  // deleteMany không xoá index; tạo sẵn index còn thiếu như script làm
  await Promise.all(MODELS.map((m) => m.createIndexes()));
});
after(async () => { if (ok) await h.clearDb(); await h.stopApp(); });

// 2 user, 60 bài, like, bookmark, bình luận. Tag hiếm "hiem" chỉ ở 3 bài (bài mẫu đầu tiên có danh mục
// mang tag này nên lọc tag chọn tags_1), danh mục ở 4 bài, thread ở 5 bài
async function seedFixture() {
  const [an, binh] = await User.insertMany([
    { username: 'an_test', email: 'an@test.local', passwordHash: 'x' },
    { username: 'binh_test', email: 'binh@test.local', passwordHash: 'x' },
  ]);
  const category = await Category.create({ name: 'Cơ sở dữ liệu' });
  const thread = await Thread.create({ name: 'Nhóm MongoDB', author: an._id });
  await ThreadMember.create({ thread: thread._id, user: an._id });

  const docs = [];
  for (let i = 0; i < 60; i++) {
    docs.push({
      title: i % 10 === 0 ? `Tìm hiểu index MongoDB phần ${i}` : `Bài viết số ${i} về Node.js`,
      content: 'Nội dung bài viết đủ dài để qua validate.',
      status: i % 5 === 0 ? 'draft' : 'published',
      tags: i >= 11 && i < 14 ? ['hiem', 'chung'] : ['chung'],
      author: i % 2 ? an._id : binh._id,
      category: i >= 11 && i < 15 ? category._id : null,
      thread: i >= 20 && i < 25 ? thread._id : null,
      views: i,
      createdAt: new Date(2026, 0, 1 + i),
    });
  }
  const posts = await Post.insertMany(docs);
  await Like.insertMany(posts.slice(0, 10).map((p) => ({ user: an._id, post: p._id })));
  await Bookmark.insertMany(posts.slice(0, 10).map((p) => ({ user: an._id, post: p._id })));
  await Comment.insertMany(posts.slice(0, 5).map((p) => ({ post: p._id, author: binh._id, content: 'Bình luận thử' })));
}

test('explainAll: truy vấn có index báo IXSCAN/TEXT đúng index, dòng $natural báo COLLSCAN', async (t) => {
  if (!ok) return t.skip('Cần MongoDB');
  await seedFixture();
  const rows = await explainAll();
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));

  // Index mong đợi của từng truy vấn (spec 03, bảng Index)
  const expected = {
    // Index có _id ở cuối, khớp đúng sort của controller (có _id để phân trang ổn định)
    home: 'status_1_createdAt_-1__id_-1',
    popular: 'status_1_views_-1_createdAt_-1__id_-1',
    bookmarks: 'user_1_createdAt_-1__id_-1',
    text: 'title_text',
    tag: 'tags_1',
    category: 'category_1',
    mine: 'author_1',
    thread: 'thread_1_status_1_createdAt_-1',
    likeOfUser: 'user_1_post_1',
    likeCount: 'post_1',
    threadMember: 'thread_1_user_1',
    comments: 'post_1_createdAt_1',
    commentCounts: 'post_1_createdAt_1',
  };
  for (const [id, allowed] of Object.entries(expected)) {
    const row = byId[id];
    assert.ok(row, `thiếu dòng ${id}`);
    const used = row.indexes.split(', ');
    assert.ok([].concat(allowed).some((i) => used.includes(i)), `${id}: mong đợi index ${allowed}, có "${row.indexes}" (${row.stages})`);
    // COUNT_SCAN: đếm thẳng trên index, không đọc document
    assert.match(row.stages, /IXSCAN|COUNT_SCAN/, `${id}: ${row.stages}`);
    assert.doesNotMatch(row.stages, /COLLSCAN/, id);
    assert.ok(row.name, `${id}: thiếu tên`);
  }
  assert.match(byId.text.stages, /TEXT_MATCH/);

  // Index trả sẵn thứ tự: không còn stage SORT trong bộ nhớ
  for (const id of ['home', 'popular', 'bookmarks']) {
    assert.doesNotMatch(byId[id].stages, /SORT/, `${id}: ${byId[id].stages}`);
  }
  // Trang 2 (skip 10, limit 10) chỉ đọc khoảng 20 key/document, không phải cả 48 bài đã đăng
  assert.ok(byId.home.keysExamined <= 21, `home xét ${byId.home.keysExamined} key`);
  assert.ok(byId.home.docsExamined <= 21, `home xét ${byId.home.docsExamined} document`);
  assert.strictEqual(byId.home.nReturned, 10);

  for (const id of ['tagCollscan', 'mineCollscan']) {
    // Quét cả collection rồi mới sort trong bộ nhớ
    assert.match(byId[id].stages, /^COLLSCAN → SORT/, `${id}: ${byId[id].stages}`);
    assert.strictEqual(byId[id].indexes, '', id);
    assert.strictEqual(byId[id].docsExamined, 60, `${id} phải xét đủ 60 bài`);
  }
  // Cùng kết quả nhưng có index thì xét ít document hơn hẳn
  assert.strictEqual(byId.tag.nReturned, byId.tagCollscan.nReturned);
  assert.ok(byId.tag.docsExamined < byId.tagCollscan.docsExamined);
  assert.strictEqual(byId.mine.nReturned, byId.mineCollscan.nReturned);

  // Số liệu là số, bảng in đủ dòng
  for (const r of rows) {
    for (const k of ['keysExamined', 'docsExamined', 'nReturned', 'timeMs']) assert.strictEqual(typeof r[k], 'number', `${r.id}.${k}`);
  }
  assert.strictEqual(formatTable(rows).split('\n').length, rows.length + 2);
});
