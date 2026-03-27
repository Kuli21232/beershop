const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { db } = require('../config/db');
const { loginLimiter } = require('../middleware/rateLimit');
const { requireAuth } = require('../middleware/auth');
const { logSecurity } = require('../utils/securityLog');
const { checkBanAfterFailedLogin } = require('../middleware/banCheck');

const router = express.Router();

const IS_PROD = process.env.NODE_ENV === 'production';
const TOKEN_MAX_AGE = 4 * 60 * 60 * 1000;

const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: IS_PROD,
  sameSite: IS_PROD ? 'strict' : 'lax',
  maxAge: TOKEN_MAX_AGE,
  path: '/api',
};

function getIP(req) {
  return req.headers['x-real-ip'] || req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip;
}

// POST /api/auth/login
router.post('/login', loginLimiter, (req, res) => {
  const { email, password } = req.body;
  const ip = getIP(req);

  if (!email || !password) {
    return res.status(400).json({ error: 'Введите email и пароль' });
  }

  if (typeof email !== 'string' || email.length > 200) {
    logSecurity('suspicious_request', 'warn', ip, `Некорректный email: длина ${String(email).length}`);
    return res.status(400).json({ error: 'Некорректный email' });
  }

  const admin = db.prepare('SELECT * FROM admins WHERE email = ?').get(email);

  const fp = req.headers['x-fingerprint'] || req.cookies?.fp || null;

  if (!admin) {
    logSecurity('login_failed', 'warn', ip, `Неизвестный email: ${email}`);
    checkBanAfterFailedLogin(ip, fp);
    return res.status(401).json({ error: 'Неверный email или пароль' });
  }

  const valid = bcrypt.compareSync(password, admin.password_hash);

  if (!valid) {
    logSecurity('login_failed', 'critical', ip, `Неверный пароль для: ${email}`);
    checkBanAfterFailedLogin(ip, fp);
    return res.status(401).json({ error: 'Неверный email или пароль' });
  }

  const token = jwt.sign(
    { id: admin.id, email: admin.email },
    process.env.JWT_SECRET,
    { expiresIn: '4h' }
  );

  res.cookie('token', token, COOKIE_OPTIONS);

  logSecurity('login_success', 'info', ip, `Вход: ${email}`);

  res.json({
    message: 'Вход выполнен',
    admin: { id: admin.id, email: admin.email },
    token,
  });
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  const ip = getIP(req);
  logSecurity('logout', 'info', ip, null);
  res.clearCookie('token', {
    httpOnly: true,
    secure: IS_PROD,
    sameSite: IS_PROD ? 'strict' : 'lax',
    path: '/api',
  });
  res.json({ message: 'Выход выполнен' });
});

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  res.json({ admin: req.admin });
});

// POST /api/auth/change-password
router.post('/change-password', requireAuth, (req, res) => {
  const { oldPassword, newPassword } = req.body;
  const ip = getIP(req);

  if (!oldPassword || !newPassword) {
    return res.status(400).json({ error: 'Заполните все поля' });
  }

  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    return res.status(400).json({ error: 'Новый пароль должен быть не менее 8 символов' });
  }

  if (newPassword.length > 128) {
    return res.status(400).json({ error: 'Пароль слишком длинный' });
  }

  const admin = db.prepare('SELECT * FROM admins WHERE id = ?').get(req.admin.id);
  if (!admin) {
    return res.status(404).json({ error: 'Администратор не найден' });
  }

  const valid = bcrypt.compareSync(oldPassword, admin.password_hash);
  if (!valid) {
    logSecurity('password_changed', 'critical', ip, `Неверный текущий пароль при попытке смены для: ${admin.email}`);
    return res.status(401).json({ error: 'Неверный текущий пароль' });
  }

  const hash = bcrypt.hashSync(newPassword, 12);
  db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(hash, admin.id);

  logSecurity('password_changed', 'info', ip, `Пароль изменён для: ${admin.email}`);

  res.json({ message: 'Пароль успешно изменён' });
});

module.exports = router;
