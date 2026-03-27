const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { db } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { processImage, deleteProcessedImages } = require('../utils/imageProcessor');
const { broadcast } = require('../utils/sse');

const router = express.Router();

// Настройка multer для загрузки изображений
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(__dirname, '..', 'uploads');
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const name = `gallery-${Date.now()}${ext}`;
    cb(null, name);
  },
});

const fileFilter = (req, file, cb) => {
  const allowed = ['.jpg', '.jpeg', '.png', '.webp'];
  const ext = path.extname(file.originalname).toLowerCase();
  if (allowed.includes(ext)) {
    cb(null, true);
  } else {
    cb(new Error('Разрешены только изображения: jpg, jpeg, png, webp'), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 },
});

function handleUpload(req, res, next) {
  upload.single('image')(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Файл слишком большой. Максимум 5MB.' });
      }
      return res.status(400).json({ error: err.message });
    }
    next();
  });
}

// GET /api/gallery — список (публичный)
router.get('/', (req, res) => {
  const albumId = req.query.album_id;
  let items;
  if (albumId) {
    items = db.prepare('SELECT * FROM gallery WHERE album_id = ? ORDER BY sort_order, id').all(parseInt(albumId));
  } else if (req.query.unassigned === '1') {
    items = db.prepare('SELECT * FROM gallery WHERE album_id IS NULL ORDER BY created_at DESC').all();
  } else {
    items = db.prepare('SELECT * FROM gallery ORDER BY created_at DESC').all();
  }
  res.json(items);
});

// POST /api/gallery — добавить (админ)
router.post('/', requireAuth, handleUpload, async (req, res) => {
  try {
    const { title, category, color1, color2, height, album_id } = req.body;

    if (!title || !category) {
      return res.status(400).json({ error: 'Заполните обязательные поля: title, category' });
    }

    const validCategories = ['store', 'event', 'product'];
    if (!validCategories.includes(category)) {
      return res.status(400).json({ error: `Категория должна быть: ${validCategories.join(', ')}` });
    }

    let image_url = null;
    if (req.file) {
      const baseName = path.basename(req.file.filename, path.extname(req.file.filename));
      const result = await processImage(req.file.path, baseName);
      image_url = result.full;
    }

    const result = db.prepare(`
      INSERT INTO gallery (title, category, color1, color2, height, image_url, album_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      title, category,
      color1 || '#2d1f0e', color2 || '#4a3520',
      parseInt(height) || 280,
      image_url,
      album_id ? parseInt(album_id) : null
    );

    const item = db.prepare('SELECT * FROM gallery WHERE id = ?').get(result.lastInsertRowid);
    broadcast('gallery', 'created', item);
    res.status(201).json(item);
  } catch (err) {
    console.error('[Gallery Upload Error]', err);
    res.status(500).json({ error: 'Ошибка обработки изображения' });
  }
});

// DELETE /api/gallery/:id — удалить (админ)
router.delete('/:id', requireAuth, (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) {
    return res.status(400).json({ error: 'Некорректный ID' });
  }

  const item = db.prepare('SELECT * FROM gallery WHERE id = ?').get(id);
  if (!item) {
    return res.status(404).json({ error: 'Элемент не найден' });
  }

  // Удалить обработанные файлы (thumb + full)
  deleteProcessedImages(item.image_url);

  db.prepare('DELETE FROM gallery WHERE id = ?').run(id);
  broadcast('gallery', 'deleted', { id });
  res.json({ message: 'Элемент удалён' });
});

module.exports = router;
