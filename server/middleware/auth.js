const jwt = require('jsonwebtoken');
const { logSecurity } = require('../utils/securityLog');

function getIP(req) {
  return req.headers['x-real-ip'] || req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip || 'unknown';
}

function requireAuth(req, res, next) {
  let token = req.cookies.token;

  if (!token && req.headers.authorization) {
    const parts = req.headers.authorization.split(' ');
    if (parts.length === 2 && parts[0] === 'Bearer') {
      token = parts[1];
    }
  }

  if (!token) {
    logSecurity('auth_rejected', 'warn', getIP(req), `Нет токена: ${req.method} ${req.originalUrl}`);
    return res.status(401).json({ error: 'Необходима авторизация' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.admin = { id: decoded.id, email: decoded.email };
    next();
  } catch (err) {
    logSecurity('auth_rejected', 'critical', getIP(req), `Недействительный токен: ${req.method} ${req.originalUrl}`);
    res.clearCookie('token');
    return res.status(401).json({ error: 'Недействительный токен' });
  }
}

module.exports = { requireAuth };
