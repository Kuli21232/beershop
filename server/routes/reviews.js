const express = require('express');
const { db } = require('../config/db');

const router = express.Router();

// HTML sanitization — strip dangerous tags
function sanitizeHTML(str) {
  return str.replace(/[<>]/g, c => c === '<' ? '&lt;' : '&gt;');
}

// GET /api/reviews/:productId — отзывы к товару (публичный)
router.get('/:productId', (req, res) => {
  const productId = parseInt(req.params.productId);
  if (isNaN(productId)) {
    return res.status(400).json({ error: 'Некорректный ID товара' });
  }

  const product = db.prepare('SELECT id FROM products WHERE id = ?').get(productId);
  if (!product) {
    return res.status(404).json({ error: 'Товар не найден' });
  }

  const reviews = db.prepare('SELECT * FROM reviews WHERE product_id = ? ORDER BY created_at DESC').all(productId);
  res.json(reviews);
});

// POST /api/reviews/:productId — добавить отзыв (публичный)
router.post('/:productId', (req, res) => {
  const productId = parseInt(req.params.productId);
  if (isNaN(productId)) {
    return res.status(400).json({ error: 'Некорректный ID товара' });
  }

  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
  if (!product) {
    return res.status(404).json({ error: 'Товар не найден' });
  }

  const { author, rating, text } = req.body;

  if (!author || !text || !rating) {
    return res.status(400).json({ error: 'Заполните все поля: author, rating, text' });
  }

  if (typeof author !== 'string' || author.length < 2 || author.length > 100) {
    return res.status(400).json({ error: 'Имя должно быть от 2 до 100 символов' });
  }

  if (typeof text !== 'string' || text.length < 3 || text.length > 2000) {
    return res.status(400).json({ error: 'Текст отзыва должен быть от 3 до 2000 символов' });
  }

  const ratingNum = parseInt(rating);
  if (isNaN(ratingNum) || ratingNum < 1 || ratingNum > 5) {
    return res.status(400).json({ error: 'Рейтинг должен быть от 1 до 5' });
  }

  const result = db.prepare(`
    INSERT INTO reviews (product_id, author, rating, text)
    VALUES (?, ?, ?, ?)
  `).run(productId, sanitizeHTML(author.trim()), ratingNum, sanitizeHTML(text.trim()));

  // Пересчитать рейтинг товара
  const stats = db.prepare(`
    SELECT AVG(rating) as avg_rating, COUNT(*) as count FROM reviews WHERE product_id = ?
  `).get(productId);

  db.prepare('UPDATE products SET rating = ?, rating_count = ? WHERE id = ?')
    .run(Math.round(stats.avg_rating * 10) / 10, stats.count, productId);

  const review = db.prepare('SELECT * FROM reviews WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json(review);
});

module.exports = router;
