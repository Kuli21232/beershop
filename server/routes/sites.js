const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// ==================== ПУТИ К САЙТАМ ====================

const BOILERSTORE_PATH = path.resolve(
  process.env.BOILERSTORE_PATH ||
  path.join(__dirname, '..', '..', '..', 'boilerstore')
);
const FRANCHISE_PATH = path.resolve(
  process.env.FRANCHISE_PATH ||
  path.join(__dirname, '..', '..', '..', 'boiler-store-franchaise')
);

// Папки для категорий Boiler Store
const BS_FOLDER_MAP = {
  photos: 'фото',
  products: 'сайт',
  videos: 'видео',
  logos: 'лого',
};

// Категории галереи Franchise
const FR_CATEGORIES = ['main', 'oktyabrskaya', 'beershop2020'];

// Допустимые расширения файлов
const ALLOWED_IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
const ALLOWED_VIDEO_EXT = ['.mp4', '.webm', '.mov'];

// ==================== БЕЗОПАСНОСТЬ ====================

/**
 * Санитизация имени файла:
 * - убирает path traversal (../, ..\, /, \)
 * - убирает null bytes
 * - оставляет только безопасные символы
 */
function sanitizeFilename(name) {
  if (!name || typeof name !== 'string') return null;
  // Убираем null bytes
  let clean = name.replace(/\0/g, '');
  // Берём только basename (убираем любые пути)
  clean = path.basename(clean);
  // Убираем ведущие точки (скрытые файлы, ..)
  clean = clean.replace(/^\.+/, '');
  if (!clean || clean.length > 200) return null;
  return clean;
}

/**
 * Проверка, что итоговый путь файла не выходит за пределы разрешённой директории.
 */
function isPathSafe(filePath, allowedRoot) {
  const resolved = path.resolve(filePath);
  const root = path.resolve(allowedRoot);
  return resolved.startsWith(root + path.sep) || resolved === root;
}

/**
 * Проверка расширения файла.
 */
function isAllowedExtension(filename, category) {
  const ext = path.extname(filename).toLowerCase();
  if (category === 'videos') return ALLOWED_VIDEO_EXT.includes(ext);
  return ALLOWED_IMAGE_EXT.includes(ext);
}

// ==================== УТИЛИТЫ ====================

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function readJson(filePath, defaultValue) {
  try {
    if (!fs.existsSync(filePath)) return defaultValue;
    const content = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(content);
    // Защита от prototype pollution
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return defaultValue;
    }
    return parsed;
  } catch {
    return defaultValue;
  }
}

function writeJson(filePath, data) {
  const dir = path.dirname(filePath);
  ensureDir(dir);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

/**
 * Генерация безопасного имени файла: timestamp + случайный суффикс + оригинальное расширение.
 */
function safeFilename(originalName) {
  const ext = path.extname(originalName).toLowerCase();
  const suffix = crypto.randomBytes(6).toString('hex');
  return `${Date.now()}-${suffix}${ext}`;
}

// ==================== BOILER STORE ====================

// GET /api/sites/boilerstore/media
router.get('/boilerstore/media', requireAuth, (req, res) => {
  const mediaPath = path.join(BOILERSTORE_PATH, 'media.json');
  const media = readJson(mediaPath, { products: [], photos: [], videos: [], logos: [] });
  res.json(media);
});

// POST /api/sites/boilerstore/media/:category — загрузить файл
router.post('/boilerstore/media/:category', requireAuth, (req, res) => {
  const category = req.params.category;
  if (!BS_FOLDER_MAP[category]) {
    return res.status(400).json({ error: `Неверная категория. Допустимые: ${Object.keys(BS_FOLDER_MAP).join(', ')}` });
  }

  const dir = path.join(BOILERSTORE_PATH, 'source', BS_FOLDER_MAP[category]);
  ensureDir(dir);

  const upload = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => cb(null, dir),
      filename: (req, file, cb) => {
        const name = sanitizeFilename(file.originalname);
        if (!name) return cb(new Error('Недопустимое имя файла'));
        cb(null, name);
      },
    }),
    limits: { fileSize: 50 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
      const name = sanitizeFilename(file.originalname);
      if (!name || !isAllowedExtension(name, category)) {
        return cb(new Error('Недопустимый тип файла'));
      }
      cb(null, true);
    },
  }).single('file');

  upload(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'Файл не получен' });

    // Проверяем, что файл записался внутри разрешённой директории
    if (!isPathSafe(req.file.path, dir)) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({ error: 'Ошибка безопасности: недопустимый путь файла' });
    }

    const mediaPath = path.join(BOILERSTORE_PATH, 'media.json');
    const media = readJson(mediaPath, { products: [], photos: [], videos: [], logos: [] });
    if (!media[category]) media[category] = [];
    if (!media[category].includes(req.file.filename)) {
      media[category].push(req.file.filename);
    }
    writeJson(mediaPath, media);
    res.json({ filename: req.file.filename, media });
  });
});

// DELETE /api/sites/boilerstore/media/:category/:filename
router.delete('/boilerstore/media/:category/:filename', requireAuth, (req, res) => {
  const { category } = req.params;
  const filename = sanitizeFilename(req.params.filename);
  if (!filename) return res.status(400).json({ error: 'Недопустимое имя файла' });
  if (!BS_FOLDER_MAP[category]) return res.status(400).json({ error: 'Неверная категория' });

  const mediaPath = path.join(BOILERSTORE_PATH, 'media.json');
  const media = readJson(mediaPath, { products: [], photos: [], videos: [], logos: [] });

  if (media[category]) {
    media[category] = media[category].filter(f => f !== filename);
    writeJson(mediaPath, media);
  }

  if (req.query.deleteFile === 'true') {
    const filePath = path.join(BOILERSTORE_PATH, 'source', BS_FOLDER_MAP[category], filename);
    if (isPathSafe(filePath, path.join(BOILERSTORE_PATH, 'source')) && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }

  res.json({ ok: true, media });
});

// ==================== FRANCHISE ====================

// GET /api/sites/franchise/gallery
router.get('/franchise/gallery', requireAuth, (req, res) => {
  const galleryPath = path.join(FRANCHISE_PATH, 'gallery.json');
  const gallery = readJson(galleryPath, { main: [], oktyabrskaya: [], beershop2020: [] });
  res.json(gallery);
});

// POST /api/sites/franchise/gallery/:category — загрузить фото
router.post('/franchise/gallery/:category', requireAuth, (req, res) => {
  const category = req.params.category;
  if (!FR_CATEGORIES.includes(category)) {
    return res.status(400).json({ error: `Неверная категория. Допустимые: ${FR_CATEGORIES.join(', ')}` });
  }

  const dir = path.join(FRANCHISE_PATH, 'source');
  ensureDir(dir);

  const upload = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => cb(null, dir),
      filename: (req, file, cb) => {
        const name = sanitizeFilename(file.originalname);
        if (!name) return cb(new Error('Недопустимое имя файла'));
        cb(null, name);
      },
    }),
    limits: { fileSize: 50 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
      const name = sanitizeFilename(file.originalname);
      if (!name || !isAllowedExtension(name, 'photos')) {
        return cb(new Error('Разрешены только изображения: jpg, jpeg, png, webp, gif'));
      }
      cb(null, true);
    },
  }).single('file');

  upload(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'Файл не получен' });

    if (!isPathSafe(req.file.path, dir)) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({ error: 'Ошибка безопасности: недопустимый путь файла' });
    }

    // Санитизация alt-текста
    const alt = typeof req.body.alt === 'string'
      ? req.body.alt.replace(/[<>"]/g, '').slice(0, 300)
      : '';

    const galleryPath = path.join(FRANCHISE_PATH, 'gallery.json');
    const gallery = readJson(galleryPath, { main: [], oktyabrskaya: [], beershop2020: [] });
    if (!gallery[category]) gallery[category] = [];
    const entry = { file: req.file.filename, alt };
    if (!gallery[category].find(e => e.file === req.file.filename)) {
      gallery[category].push(entry);
    }
    writeJson(galleryPath, gallery);
    res.json({ filename: req.file.filename, gallery });
  });
});

// DELETE /api/sites/franchise/gallery/:category/:filename
router.delete('/franchise/gallery/:category/:filename', requireAuth, (req, res) => {
  const { category } = req.params;
  const filename = sanitizeFilename(req.params.filename);
  if (!filename) return res.status(400).json({ error: 'Недопустимое имя файла' });
  if (!FR_CATEGORIES.includes(category)) return res.status(400).json({ error: 'Неверная категория' });

  const galleryPath = path.join(FRANCHISE_PATH, 'gallery.json');
  const gallery = readJson(galleryPath, { main: [], oktyabrskaya: [], beershop2020: [] });

  if (gallery[category]) {
    gallery[category] = gallery[category].filter(e => e.file !== filename);
    writeJson(galleryPath, gallery);
  }

  if (req.query.deleteFile === 'true') {
    const filePath = path.join(FRANCHISE_PATH, 'source', filename);
    if (isPathSafe(filePath, path.join(FRANCHISE_PATH, 'source')) && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }

  res.json({ ok: true, gallery });
});

// PUT /api/sites/franchise/gallery/:category/:filename — обновить alt
router.put('/franchise/gallery/:category/:filename', requireAuth, (req, res) => {
  const { category } = req.params;
  const filename = sanitizeFilename(req.params.filename);
  if (!filename) return res.status(400).json({ error: 'Недопустимое имя файла' });
  if (!FR_CATEGORIES.includes(category)) return res.status(400).json({ error: 'Неверная категория' });

  const alt = typeof req.body.alt === 'string'
    ? req.body.alt.replace(/[<>"]/g, '').slice(0, 300)
    : '';

  const galleryPath = path.join(FRANCHISE_PATH, 'gallery.json');
  const gallery = readJson(galleryPath, { main: [], oktyabrskaya: [], beershop2020: [] });

  if (gallery[category]) {
    const item = gallery[category].find(e => e.file === filename);
    if (item) item.alt = alt;
    writeJson(galleryPath, gallery);
  }

  res.json({ ok: true });
});

module.exports = router;
