const express = require('express');
const multer = require('multer');
const path = require('path');
const { db } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { processImage, deleteProcessedImages } = require('../utils/imageProcessor');
const { broadcast } = require('../utils/sse');

const router = express.Router();

// Настройка multer для загрузки изображений товаров
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, path.join(__dirname, '..', 'uploads'));
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `product-${Date.now()}${ext}`);
  },
});

const fileFilter = (req, file, cb) => {
  const allowed = ['.jpg', '.jpeg', '.png', '.webp'];
  const ext = path.extname(file.originalname).toLowerCase();
  cb(allowed.includes(ext) ? null : new Error('Разрешены только изображения: jpg, jpeg, png, webp'), allowed.includes(ext));
};

const upload = multer({ storage, fileFilter, limits: { fileSize: 5 * 1024 * 1024 } });

// Обёртка multer для корректной обработки ошибок загрузки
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

// GET /api/products — список товаров (публичный)
router.get('/', (req, res) => {
  const { type, abv, sort } = req.query;

  let sql = 'SELECT * FROM products WHERE 1=1';
  const params = [];

  if (type && type !== 'all') {
    const types = type.split(',').filter(t => ['ipa', 'stout', 'lager', 'wheat', 'sour', 'porter', 'filtered', 'unfiltered', 'dark', 'white'].includes(t));
    if (types.length > 0) {
      sql += ` AND type IN (${types.map(() => '?').join(',')})`;
      params.push(...types);
    }
  }

  if (abv === 'light') sql += ' AND abv < 5';
  else if (abv === 'medium') sql += ' AND abv >= 5 AND abv <= 7';
  else if (abv === 'strong') sql += ' AND abv > 7';

  switch (sort) {
    case 'rating': sql += ' ORDER BY rating DESC'; break;
    case 'price-asc': sql += ' ORDER BY price ASC'; break;
    case 'price-desc': sql += ' ORDER BY price DESC'; break;
    case 'name': sql += ' ORDER BY name ASC'; break;
    default: sql += ' ORDER BY rating_count DESC';
  }

  const products = db.prepare(sql).all(...params);
  res.json(products);
});

// GET /api/products/:id — один товар (публичный)
router.get('/:id', (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: 'Некорректный ID' });

  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!product) return res.status(404).json({ error: 'Товар не найден' });

  const reviews = db.prepare('SELECT * FROM reviews WHERE product_id = ? ORDER BY created_at DESC').all(id);
  res.json({ ...product, reviews });
});

// POST /api/products — создать товар (админ)
router.post('/', requireAuth, handleUpload, async (req, res) => {
  try {
    const { name, brewery, type, abv, ibu, price, description, density, shelf_life, color1, color2, badge } = req.body;

    if (!name || !brewery || !type || abv == null) {
      return res.status(400).json({ error: 'Заполните обязательные поля: name, brewery, type, abv' });
    }

    const validTypes = ['ipa', 'stout', 'lager', 'wheat', 'sour', 'porter', 'filtered', 'unfiltered', 'dark', 'white'];
    if (!validTypes.includes(type)) {
      return res.status(400).json({ error: `Тип должен быть одним из: ${validTypes.join(', ')}` });
    }

    let image_url = null;
    if (req.file) {
      const baseName = path.basename(req.file.filename, path.extname(req.file.filename));
      const result = await processImage(req.file.path, baseName);
      image_url = result.full;
    }

    const result = db.prepare(`
      INSERT INTO products (name, brewery, type, abv, ibu, price, description, density, shelf_life, color1, color2, badge, image_url)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(name, brewery, type, parseFloat(abv), parseInt(ibu) || 0, parseInt(price) || 0, description || '', density || '', shelf_life || '', color1 || '#2d1f0e', color2 || '#4a3520', badge || '', image_url);

    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(result.lastInsertRowid);
    broadcast('products', 'created', product);
    res.status(201).json(product);
  } catch (err) {
    console.error('[Product Create Error]', err);
    res.status(500).json({ error: 'Ошибка создания товара' });
  }
});

// PUT /api/products/:id — обновить товар (админ)
router.put('/:id', requireAuth, handleUpload, async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.status(400).json({ error: 'Некорректный ID' });

    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Товар не найден' });

    const { name, brewery, type, abv, ibu, price, description, density, shelf_life, color1, color2, badge } = req.body;

    if (type) {
      const validTypes = ['ipa', 'stout', 'lager', 'wheat', 'sour', 'porter', 'filtered', 'unfiltered', 'dark', 'white'];
      if (!validTypes.includes(type)) {
        return res.status(400).json({ error: `Тип должен быть одним из: ${validTypes.join(', ')}` });
      }
    }

    let image_url = undefined;
    if (req.file) {
      // Delete old images
      deleteProcessedImages(existing.image_url);
      const baseName = path.basename(req.file.filename, path.extname(req.file.filename));
      const result = await processImage(req.file.path, baseName);
      image_url = result.full;
    }

    db.prepare(`
      UPDATE products SET
        name = COALESCE(?, name),
        brewery = COALESCE(?, brewery),
        type = COALESCE(?, type),
        abv = COALESCE(?, abv),
        ibu = COALESCE(?, ibu),
        price = COALESCE(?, price),
        description = COALESCE(?, description),
        density = COALESCE(?, density),
        shelf_life = COALESCE(?, shelf_life),
        color1 = COALESCE(?, color1),
        color2 = COALESCE(?, color2),
        badge = COALESCE(?, badge),
        image_url = COALESCE(?, image_url)
      WHERE id = ?
    `).run(
      name || null, brewery || null, type || null,
      abv != null ? parseFloat(abv) : null,
      ibu != null ? parseInt(ibu) : null,
      price != null ? parseInt(price) : null,
      description ?? null, density ?? null, shelf_life ?? null,
      color1 || null, color2 || null, badge ?? null,
      image_url !== undefined ? image_url : null,
      id
    );

    const updated = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    broadcast('products', 'updated', updated);
    res.json(updated);
  } catch (err) {
    console.error('[Product Update Error]', err);
    res.status(500).json({ error: 'Ошибка обновления товара' });
  }
});

// DELETE /api/products/:id — удалить товар (админ)
router.delete('/:id', requireAuth, (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: 'Некорректный ID' });

  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Товар не найден' });

  deleteProcessedImages(existing.image_url);
  db.prepare('DELETE FROM products WHERE id = ?').run(id);
  broadcast('products', 'deleted', { id });
  res.json({ message: 'Товар удалён' });
});

module.exports = router;
