const express = require('express');
const multer = require('multer');
const path = require('path');
const { db } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { processImage, deleteProcessedImages } = require('../utils/imageProcessor');
const { broadcast } = require('../utils/sse');

const router = express.Router();

// Настройка multer для фото магазинов
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, path.join(__dirname, '..', 'uploads'));
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `store-${Date.now()}${ext}`);
  },
});

const fileFilter = (req, file, cb) => {
  const allowed = ['.jpg', '.jpeg', '.png', '.webp'];
  const ext = path.extname(file.originalname).toLowerCase();
  cb(allowed.includes(ext) ? null : new Error('Разрешены только изображения: jpg, jpeg, png, webp'), allowed.includes(ext));
};

const upload = multer({ storage, fileFilter, limits: { fileSize: 5 * 1024 * 1024 } });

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

// GET /api/stores — список магазинов (публичный)
router.get('/', (req, res) => {
  const stores = db.prepare('SELECT * FROM stores ORDER BY city ASC, id ASC').all();
  res.json(stores);
});

// POST /api/stores — добавить магазин (админ)
router.post('/', requireAuth, handleUpload, async (req, res) => {
  try {
    const { name, address, city, phone, hours, metro, lat, lng } = req.body;
    if (!name || !address || !city) {
      return res.status(400).json({ error: 'Название, адрес и город обязательны' });
    }

    let image_url = null;
    if (req.file) {
      const baseName = path.basename(req.file.filename, path.extname(req.file.filename));
      const result = await processImage(req.file.path, baseName);
      image_url = result.full;
    }

    const result = db.prepare(
      'INSERT INTO stores (name, address, city, phone, hours, metro, lat, lng, image_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(name, address, city, phone || '', hours || '', metro || '', lat || null, lng || null, image_url);
    const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(result.lastInsertRowid);
    broadcast('stores', 'created', store);
    res.status(201).json(store);
  } catch (err) {
    console.error('[Store Create Error]', err);
    res.status(500).json({ error: 'Ошибка создания магазина' });
  }
});

// PUT /api/stores/:id — обновить магазин (админ)
router.put('/:id', requireAuth, handleUpload, async (req, res) => {
  try {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM stores WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Магазин не найден' });

    const { name, address, city, phone, hours, metro, lat, lng } = req.body;
    if (!name || !address || !city) {
      return res.status(400).json({ error: 'Название, адрес и город обязательны' });
    }

    let image_url = existing.image_url;
    if (req.file) {
      if (existing.image_url) deleteProcessedImages(existing.image_url);
      const baseName = path.basename(req.file.filename, path.extname(req.file.filename));
      const result = await processImage(req.file.path, baseName);
      image_url = result.full;
    }

    db.prepare(
      'UPDATE stores SET name = ?, address = ?, city = ?, phone = ?, hours = ?, metro = ?, lat = ?, lng = ?, image_url = ? WHERE id = ?'
    ).run(name, address, city, phone || '', hours || '', metro || '', lat || null, lng || null, image_url, id);
    const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(id);
    broadcast('stores', 'updated', store);
    res.json(store);
  } catch (err) {
    console.error('[Store Update Error]', err);
    res.status(500).json({ error: 'Ошибка обновления магазина' });
  }
});

// DELETE /api/stores/:id — удалить магазин (админ)
router.delete('/:id', requireAuth, (req, res) => {
  const { id } = req.params;
  const existing = db.prepare('SELECT * FROM stores WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Магазин не найден' });
  if (existing.image_url) deleteProcessedImages(existing.image_url);
  db.prepare('DELETE FROM stores WHERE id = ?').run(id);
  broadcast('stores', 'deleted', { id: parseInt(id) });
  res.json({ success: true });
});

module.exports = router;
