require('dotenv').config();

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const path = require('path');
const { seed } = require('./config/db');
const { apiLimiter } = require('./middleware/rateLimit');
const { banCheck } = require('./middleware/banCheck');

// ==================== ПРОВЕРКА КОНФИГУРАЦИИ ====================

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 || process.env.JWT_SECRET.startsWith('CHANGE_ME')) {
  console.error('\n  [FATAL] JWT_SECRET не задан или слишком короткий!');
  console.error('  Сгенерируйте: openssl rand -hex 64');
  console.error('  И добавьте в .env: JWT_SECRET=<значение>\n');
  process.exit(1);
}

const app = express();
const PORT = process.env.PORT || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// ==================== MIDDLEWARE ====================

// Trust proxy (Nginx перед Express)
app.set('trust proxy', 1);

// Защита HTTP-заголовков
app.use(helmet({
  contentSecurityPolicy: false, // CSP обрабатывается Nginx
  crossOriginEmbedderPolicy: false,
  hsts: IS_PROD ? { maxAge: 31536000, includeSubDomains: true } : false,
}));

// CORS — whitelist доменов
const ALLOWED_ORIGINS = IS_PROD
  ? [
      `https://${process.env.BEERSHOP_DOMAIN || '24beershop.ru'}`,
      `https://${process.env.BOILERSTORE_DOMAIN || 'boiler-store.ru'}`,
      `https://${process.env.FRANCHISE_DOMAIN || 'beershopfranchise.ru'}`,
    ]
  : true; // в dev разрешаем всё

app.use(cors({
  origin: ALLOWED_ORIGINS,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  maxAge: 86400,
}));

// Парсинг JSON и cookies
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// Проверка банов (до rate limit — отсекаем забаненных первыми)
app.use('/api', banCheck);

// Общий rate limit для API
app.use('/api', apiLimiter);

// Статические файлы — загруженные изображения (fallback, основное через Nginx)
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), {
  dotfiles: 'deny',
  index: false,
}));

// ==================== МАРШРУТЫ ====================

app.use('/api/auth', require('./routes/auth'));
app.use('/api/products', require('./routes/products'));
app.use('/api/gallery', require('./routes/gallery'));
app.use('/api/albums', require('./routes/albums'));
app.use('/api/reviews', require('./routes/reviews'));
app.use('/api/stores', require('./routes/stores'));
app.use('/api/analytics', require('./routes/analytics'));
app.use('/api/sites', require('./routes/sites'));
app.use('/api/security', require('./routes/security'));
app.use('/api/config', require('./routes/config'));

// SSE — live updates stream
const { addClient } = require('./utils/sse');
app.get('/api/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',  // disable nginx buffering
  });
  res.write('data: {"channel":"connected","action":"ok"}\n\n');
  addClient(res);
  req.on('close', () => res.end());
});

// Health check (без auth)
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', uptime: Math.floor(process.uptime()) });
});

// Catch-all 404 для API
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Маршрут не найден' });
});

// ==================== ОБРАБОТКА ОШИБОК ====================

app.use((err, req, res, next) => {
  // Ошибки multer
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'Файл слишком большой. Максимум 5MB.' });
  }
  if (err.message && err.message.includes('Разрешены только')) {
    return res.status(400).json({ error: err.message });
  }

  // Не раскрываем стек ошибок в продакшене
  if (IS_PROD) {
    console.error('[ERROR]', err.message);
    res.status(500).json({ error: 'Внутренняя ошибка сервера' });
  } else {
    console.error('[ERROR]', err.stack);
    res.status(500).json({ error: err.message });
  }
});

// ==================== ЗАПУСК ====================

seed();

app.listen(PORT, () => {
  console.log(`\n  BeerShop API запущен: http://localhost:${PORT}`);
  console.log(`  Режим: ${IS_PROD ? 'production' : 'development'}`);
  console.log(`  API: http://localhost:${PORT}/api\n`);
});
