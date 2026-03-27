const express = require('express');
const { db } = require('../config/db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// POST /api/products/:id/view — зафиксировать просмотр (публичный)
router.post('/products/:id/view', (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: 'Некорректный ID' });

  const product = db.prepare('SELECT id FROM products WHERE id = ?').get(id);
  if (!product) return res.status(404).json({ error: 'Товар не найден' });

  db.prepare('UPDATE products SET views = views + 1 WHERE id = ?').run(id);
  db.prepare('INSERT INTO product_views (product_id) VALUES (?)').run(id);

  res.json({ ok: true });
});

// GET /api/analytics/summary — сводная статистика (админ)
router.get('/summary', requireAuth, (req, res) => {
  const totalProducts = db.prepare('SELECT COUNT(*) as count FROM products').get().count;
  const totalGallery = db.prepare('SELECT COUNT(*) as count FROM gallery').get().count;
  const totalReviews = db.prepare('SELECT COUNT(*) as count FROM reviews').get().count;
  const totalViews = db.prepare('SELECT COALESCE(SUM(views), 0) as count FROM products').get().count;

  // Средний рейтинг
  const avgRating = db.prepare('SELECT ROUND(AVG(rating), 1) as avg FROM products WHERE rating > 0').get().avg || 0;

  // Топ-5 по просмотрам
  const topViewed = db.prepare(`
    SELECT id, name, brewery, type, views, rating
    FROM products ORDER BY views DESC LIMIT 5
  `).all();

  // Топ-5 по рейтингу
  const topRated = db.prepare(`
    SELECT id, name, brewery, type, rating, rating_count
    FROM products WHERE rating_count > 0 ORDER BY rating DESC LIMIT 5
  `).all();

  // Просмотры по дням (последние 30 дней)
  const viewsByDay = db.prepare(`
    SELECT DATE(viewed_at) as date, COUNT(*) as count
    FROM product_views
    WHERE viewed_at >= DATE('now', '-30 days')
    GROUP BY DATE(viewed_at)
    ORDER BY date ASC
  `).all();

  // Отзывы по дням (последние 30 дней)
  const reviewsByDay = db.prepare(`
    SELECT DATE(created_at) as date, COUNT(*) as count
    FROM reviews
    WHERE created_at >= DATE('now', '-30 days')
    GROUP BY DATE(created_at)
    ORDER BY date ASC
  `).all();

  // Распределение по типам
  const typeDistribution = db.prepare(`
    SELECT type, COUNT(*) as count FROM products GROUP BY type ORDER BY count DESC
  `).all();

  res.json({
    totalProducts,
    totalGallery,
    totalReviews,
    totalViews,
    avgRating,
    topViewed,
    topRated,
    viewsByDay,
    reviewsByDay,
    typeDistribution,
  });
});

module.exports = router;
