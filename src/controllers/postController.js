const mongoose = require('mongoose');
const Post = require('../models/Post');
const Comment = require('../models/Comment');
const Like = require('../models/Like');
const Bookmark = require('../models/Bookmark');
const Category = require('../models/Category');
const Thread = require('../models/Thread');
const ThreadMember = require('../models/ThreadMember');
const { removeCover } = require('../middlewares/uploadCover');

const PAGE_SIZE = 10;

// Trường lặp trong form (a=1&a=2) thành mảng; coi như rỗng để ra lỗi validate thay vì 500
const str = (v) => (typeof v === 'string' ? v : '');

// "NodeJS, backend, nodejs" -> ['nodejs', 'backend']. Không cắt bớt: quá 10 tag để schema báo lỗi
function parseTags(input) {
  const tags = str(input)
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(tags)];
}

// Chỉ đọc 4 field này từ form; author, slug không bao giờ lấy từ form. category đọc riêng (readCategory)
function readForm(body) {
  return {
    title: str(body.title).trim(),
    content: str(body.content).trim(),
    tags: parseTags(body.tags),
    status: body.status === 'published' ? 'published' : 'draft',
  };
}

// Ô chọn danh mục: "" = Chưa phân loại (null). Trả về id, null, hoặc undefined nếu id sai / danh mục không tồn tại
async function readCategory(value) {
  const id = str(value);
  if (!id) return null;
  if (!mongoose.isValidObjectId(id)) return undefined;
  return (await Category.exists({ _id: id })) ? id : undefined;
}

// Ô chọn thread (BR12): "" = không thuộc thread (null). Giữ nguyên thread đang lưu thì không kiểm lại
// (bài vẫn sửa được sau khi tác giả rời thread, hoặc khi admin sửa). Thread khác thì phải tồn tại và
// tác giả bài phải là thành viên. Trả về id, null, hoặc undefined nếu không hợp lệ
async function readThread(value, authorId, currentThreadId) {
  const id = str(value);
  if (!id) return null;
  if (currentThreadId && String(currentThreadId) === id) return currentThreadId;
  if (!mongoose.isValidObjectId(id)) return undefined;
  if (!(await Thread.exists({ _id: id }))) return undefined;
  return (await ThreadMember.exists({ thread: id, user: authorId })) ? id : undefined;
}

// Option cho ô chọn thread: các thread tác giả bài đã tham gia, cộng thread hiện tại của bài nếu thiếu
async function threadOptions(authorId, currentThreadId) {
  const rows = await ThreadMember.find({ user: authorId }).populate('thread', 'name').lean();
  // Thread vừa bị xoá thì populate ra null, bỏ đi
  const threads = rows.map((r) => r.thread).filter(Boolean);
  if (currentThreadId && !threads.some((t) => t._id.equals(currentThreadId))) {
    const current = await Thread.findById(currentThreadId, 'name').lean();
    if (current) threads.push(current);
  }
  return threads.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
}

// coverImage: ảnh bìa đang lưu của bài (form sửa hiện ảnh này + ô "Xoá ảnh bìa")
// authorId: tác giả bài (nạp danh sách thread); currentThread: thread đang lưu của bài (form sửa)
async function renderForm(
  res,
  status,
  { data, errors, action, isEdit, coverImage = null, removeChecked = false, authorId, currentThread = null }
) {
  const threads = await threadOptions(authorId, currentThread);
  res.status(status).render('posts/form', {
    title: isEdit ? 'Sửa bài' : 'Viết bài',
    errors,
    action,
    isEdit,
    coverImage,
    removeChecked,
    threads,
    // category, thread luôn là chuỗi id ('' = Chưa phân loại / không thuộc thread) để view so với option
    values: {
      ...data,
      tags: data.tags.join(', '),
      category: data.category ? String(data.category) : '',
      thread: data.thread ? String(data.thread) : '',
    },
  });
}

// Trả về mảng message nếu là lỗi người dùng sửa được, null nếu là lỗi khác (ném tiếp)
function validationMessages(err) {
  if (err.name === 'ValidationError') {
    // Bỏ lỗi của slug: tiêu đề rỗng thì hook không sinh slug, lỗi tiêu đề đã đủ
    return Object.values(err.errors)
      .filter((e) => e.path !== 'slug')
      .map((e) => e.message);
  }
  // Hai request cùng tiêu đề cùng lúc va unique index của slug
  if (err.code === 11000 && err.keyPattern && err.keyPattern.slug) {
    return ['Đường dẫn bài bị trùng, bấm Lưu lại lần nữa'];
  }
  return null;
}

function isOwnerOrAdmin(post, user) {
  if (!user) return false;
  return Boolean((post.author && post.author._id.equals(user._id)) || user.role === 'admin');
}

// Gắn commentCount cho các bài (object lean) bằng một truy vấn; dùng cho mọi danh sách bài
async function addCommentCounts(posts) {
  const counts = await Comment.aggregate([
    { $match: { post: { $in: posts.map((p) => p._id) } } },
    { $group: { _id: '$post', count: { $sum: 1 } } },
  ]);
  const countByPost = new Map(counts.map((c) => [String(c._id), c.count]));
  posts.forEach((p) => {
    p.commentCount = countByPost.get(String(p._id)) || 0;
  });
}

// UC02: tối đa 5 bài đã đăng liên quan tới bài đang xem (spec 03, mục "Bài liên quan").
// Điểm = số tag chung, cùng danh mục thì +1. Bài "Chưa phân loại" (category null) chỉ xét tag,
// để các bài chưa phân loại không bị coi là cùng danh mục với nhau.
async function findRelatedPosts(post) {
  const tags = [...post.tags]; // mảng thường, aggregate không nhận mảng của mongoose
  const categoryId = post.category ? post.category._id : null; // category đã populate
  if (!tags.length && !categoryId) return [];

  const or = [];
  if (tags.length) or.push({ tags: { $in: tags } });
  if (categoryId) or.push({ category: categoryId });

  // aggregate không tự ép kiểu nên truyền thẳng ObjectId
  const posts = await Post.aggregate([
    { $match: { status: 'published', _id: { $ne: post._id }, $or: or } },
    {
      $addFields: {
        score: {
          $add: [
            { $size: { $setIntersection: [{ $ifNull: ['$tags', []] }, tags] } },
            categoryId ? { $cond: [{ $eq: ['$category', categoryId] }, 1, 0] } : 0,
          ],
        },
      },
    },
    { $sort: { score: -1, createdAt: -1, _id: -1 } },
    { $limit: 5 },
    // Lấy username tác giả; $lookup trả mảng nên lấy phần tử đầu
    { $lookup: { from: 'users', localField: 'author', foreignField: '_id', as: 'author', pipeline: [{ $project: { username: 1 } }] } },
    { $set: { author: { $arrayElemAt: ['$author', 0] } } },
    // Chỉ giữ field thẻ bài (partials/post-card) cần
    { $project: { title: 1, slug: 1, content: 1, tags: 1, views: 1, coverImage: 1, createdAt: 1, author: 1 } },
  ]);
  await addCommentCounts(posts);
  return posts;
}

// Render trang bài kèm bình luận; commentController dùng lại để hiện lỗi form bình luận
async function renderShow(res, post, { status = 200, errors = [], commentContent = '' } = {}) {
  const user = res.locals.currentUser;
  const relatedPosts = await findRelatedPosts(post);
  // Số like và trạng thái nút Like / Lưu của người đang xem (UC17, UC18)
  const likeCount = await Like.countDocuments({ post: post._id });
  const liked = user ? Boolean(await Like.exists({ user: user._id, post: post._id })) : false;
  const bookmarked = user ? Boolean(await Bookmark.exists({ user: user._id, post: post._id })) : false;
  // lean() để gắn thêm canDelete lên object thường
  const comments = await Comment.find({ post: post._id })
    .sort({ createdAt: 1, _id: 1 })
    .populate('author', 'username')
    .lean();
  comments.forEach((c) => {
    c.canDelete = isOwnerOrAdmin(c, user);
  });
  res.status(status).render('posts/show', {
    title: post.title,
    post,
    canEdit: isOwnerOrAdmin(post, user),
    comments,
    errors,
    commentContent,
    likeCount,
    liked,
    bookmarked,
    relatedPosts,
  });
}

// UC01, BR5, BR7
async function index(req, res, next) {
  try {
    let page = parseInt(req.query.page, 10);
    if (!(page >= 1)) page = 1;

    // ?tab=unanswered chỉ lọc thêm: bài đã đăng chưa có bình luận nào (giá trị khác -> tab mới nhất)
    const tab = req.query.tab === 'unanswered' ? 'unanswered' : 'new';
    const filter = { status: 'published' };
    if (tab === 'unanswered') {
      filter._id = { $nin: await Comment.distinct('post') };
    }

    // Đếm trước để kẹp page, tránh skip quá lớn làm MongoDB báo lỗi
    const total = await Post.countDocuments(filter);
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    page = Math.min(page, totalPages);

    // lean() để gắn thêm commentCount lên object thường
    const posts = await Post.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .populate('author', 'username')
      .populate('category', 'name slug')
      .populate('thread', 'name slug')
      .lean();

    await addCommentCounts(posts);

    res.render('posts/index', {
      title: 'Bài viết',
      posts,
      page,
      totalPages,
      basePath: '/',
      tab,
      // pagination giữ tab khi chuyển trang
      query: tab === 'unanswered' ? { tab } : {},
    });
  } catch (err) {
    next(err);
  }
}

// UC02, BR5, BR10
async function show(req, res, next) {
  try {
    const user = res.locals.currentUser;
    const post = await Post.findOne({ slug: req.params.slug })
      .populate('author', 'username')
      .populate('category', 'name slug')
      .populate('thread', 'name slug');
    const canEdit = post ? isOwnerOrAdmin(post, user) : false;

    // Bài nháp người khác mở cũng trả 404 để không lộ việc bài tồn tại
    if (!post || (post.status === 'draft' && !canEdit)) {
      return res.status(404).render('errors/404', { title: 'Không tìm thấy trang' });
    }

    // BR10: bài đã đăng, người mở không phải tác giả thì tăng lượt xem.
    // $inc để không mất lượt khi nhiều người mở cùng lúc; timestamps: false để không đổi updatedAt
    const isAuthor = Boolean(user && post.author && post.author._id.equals(user._id));
    if (post.status === 'published' && !isAuthor) {
      await Post.updateOne({ _id: post._id }, { $inc: { views: 1 } }, { timestamps: false });
      post.views += 1; // chỉ để hiển thị, không save
    }
    await renderShow(res, post);
  } catch (err) {
    next(err);
  }
}

// UC08. ?thread=<slug> chọn sẵn thread nếu user đã tham gia; không thì bỏ qua tham số
async function showNew(req, res, next) {
  try {
    const userId = res.locals.currentUser._id;
    let thread = '';
    const slug = str(req.query.thread).trim().toLowerCase();
    if (slug) {
      const found = await Thread.findOne({ slug });
      if (found && (await ThreadMember.exists({ thread: found._id, user: userId }))) thread = found._id;
    }
    await renderForm(res, 200, {
      data: { title: '', content: '', tags: [], status: 'draft', category: '', thread },
      errors: [],
      action: '/posts',
      isEdit: false,
      authorId: userId,
    });
  } catch (err) {
    next(err);
  }
}

// UC08, BR1, BR4, BR11
async function create(req, res, next) {
  // Tên file ảnh vừa upload (uploadCover đặt), không có thì null
  const newCover = req.file ? req.file.filename : null;
  try {
    const authorId = res.locals.currentUser._id;
    const data = readForm(req.body);
    data.category = await readCategory(req.body.category);
    data.thread = await readThread(req.body.thread, authorId, null);
    // Lỗi nào cũng hiện lại form; đã lưu file thì xoá đi (bài không được tạo).
    // Gọi bằng "return await reject(...)": renderForm có truy vấn DB, thiếu await thì lỗi không tới catch / next(err)
    const reject = async (errors) => {
      await removeCover(newCover);
      // Giá trị không hợp lệ thì đưa về rỗng để form hiện lại
      if (data.category === undefined) data.category = null;
      if (data.thread === undefined) data.thread = null;
      await renderForm(res, 400, { data, errors, action: '/posts', isEdit: false, authorId });
    };
    // 4b: ảnh sai loại / quá 2 MB, uploadCover không lưu file
    if (req.uploadError) return await reject([req.uploadError]);
    if (data.category === undefined) return await reject(['Danh mục không tồn tại']);
    // 4c (BR12)
    if (data.thread === undefined) return await reject(['Bạn chưa tham gia thread này']);
    // author lấy từ session, coverImage lấy từ file server đã lưu; cả hai không lấy từ form
    const post = new Post({ ...data, author: authorId, coverImage: newCover });
    try {
      await post.save();
    } catch (err) {
      const errors = validationMessages(err);
      if (!errors) throw err;
      return await reject(errors);
    }
    req.session.flash = { type: 'success', message: 'Đã tạo bài viết' };
    res.redirect(`/posts/${post.slug}`);
  } catch (err) {
    await removeCover(newCover);
    next(err);
  }
}

// UC09 (req.doc do requireOwnerOrAdmin nạp)
async function showEdit(req, res, next) {
  try {
    const post = req.doc;
    await renderForm(res, 200, {
      data: {
        title: post.title,
        content: post.content,
        tags: post.tags,
        status: post.status,
        category: post.category,
        thread: post.thread,
      },
      errors: [],
      action: `/posts/${post.slug}/edit`,
      isEdit: true,
      coverImage: post.coverImage,
      // Danh sách thread theo tác giả bài (admin sửa bài người khác cũng vậy)
      authorId: post.author,
      currentThread: post.thread,
    });
  } catch (err) {
    next(err);
  }
}

// UC09, BR2, BR4, BR11
async function update(req, res, next) {
  const newCover = req.file ? req.file.filename : null;
  try {
    const post = req.doc;
    // Giữ slug, ảnh cũ trước khi save vì hook có thể đổi post.slug trong bộ nhớ dù validate lỗi
    const oldSlug = post.slug;
    const oldCover = post.coverImage;
    const oldThread = post.thread;
    const wantRemove = req.body.removeCover === '1';
    const data = readForm(req.body);
    data.category = await readCategory(req.body.category);
    // BR12: kiểm theo tác giả bài, không theo người đang sửa (admin)
    data.thread = await readThread(req.body.thread, post.author, oldThread);
    // Lưu lỗi: xoá file vừa upload, giữ ảnh cũ, hiện lại form
    const reject = async (errors) => {
      await removeCover(newCover);
      if (data.category === undefined) data.category = null;
      if (data.thread === undefined) data.thread = null;
      await renderForm(res, 400, {
        data,
        errors,
        action: `/posts/${oldSlug}/edit`,
        isEdit: true,
        coverImage: oldCover,
        removeChecked: wantRemove,
        authorId: post.author,
        currentThread: oldThread,
      });
    };
    if (req.uploadError) return await reject([req.uploadError]);
    if (data.category === undefined) return await reject(['Danh mục không tồn tại']);
    if (data.thread === undefined) return await reject(['Bạn chưa tham gia thread này']);
    Object.assign(post, data); // không đụng author
    // Chọn ảnh mới thì thay ảnh (kể cả khi tick "Xoá ảnh bìa"); chỉ tick thì bỏ ảnh
    if (newCover) post.coverImage = newCover;
    else if (wantRemove) post.coverImage = null;
    try {
      await post.save();
    } catch (err) {
      const errors = validationMessages(err);
      if (!errors) throw err;
      return await reject(errors);
    }
    // Lưu bài thành công rồi mới xoá file ảnh cũ (spec 03)
    if (oldCover && oldCover !== post.coverImage) await removeCover(oldCover);
    req.session.flash = { type: 'success', message: 'Đã cập nhật bài viết' };
    res.redirect(`/posts/${post.slug}`);
  } catch (err) {
    await removeCover(newCover);
    next(err);
  }
}

// UC10, BR2, BR6
async function remove(req, res, next) {
  try {
    await req.doc.deleteOne();
    // BR6: xoá cả bình luận, like, bookmark của bài
    await Comment.deleteMany({ post: req.doc._id });
    await Like.deleteMany({ post: req.doc._id });
    await Bookmark.deleteMany({ post: req.doc._id });
    // BR6: xoá file ảnh bìa (sau khi đã xoá bài trong DB)
    await removeCover(req.doc.coverImage);
    req.session.flash = { type: 'success', message: 'Đã xoá bài viết' };
    // Admin xoá bài người khác (UC16, từ trang kiểm duyệt) thì quay lại /admin/posts
    const isAuthor = req.doc.author.equals(res.locals.currentUser._id);
    res.redirect(isAuthor ? '/me/posts' : '/admin/posts');
  } catch (err) {
    next(err);
  }
}

// UC11, BR5
async function mine(req, res, next) {
  try {
    const posts = await Post.find({ author: res.locals.currentUser._id }).sort({ createdAt: -1 });
    res.render('posts/mine', { title: 'Bài của tôi', posts });
  } catch (err) {
    next(err);
  }
}

// UC19, BR5: 10 bài đã đăng nhiều lượt xem nhất, không phân trang
async function popular(req, res, next) {
  try {
    const posts = await Post.find({ status: 'published' })
      .sort({ views: -1, createdAt: -1, _id: -1 })
      .limit(PAGE_SIZE)
      .populate('author', 'username')
      .populate('category', 'name slug')
      .populate('thread', 'name slug')
      .lean();
    await addCommentCounts(posts);
    res.render('posts/index', {
      title: 'Bài nổi bật',
      posts,
      page: 1,
      totalPages: 1,
      basePath: '/popular',
      emptyText: 'Chưa có bài nào được đăng.',
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  PAGE_SIZE,
  addCommentCounts,
  renderShow,
  index,
  show,
  popular,
  showNew,
  create,
  showEdit,
  update,
  remove,
  mine,
};
