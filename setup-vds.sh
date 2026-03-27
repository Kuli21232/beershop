#!/bin/bash
set -e

echo "=== BeerShop API — Установка на VDS ==="

# 1. Обновление системы
echo "[1/7] Обновление системы..."
apt update && apt upgrade -y

# 2. Установка Node.js 20 LTS
echo "[2/7] Установка Node.js 20..."
if ! command -v node &> /dev/null; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt install -y nodejs
fi
echo "Node.js: $(node -v), npm: $(npm -v)"

# 3. Установка PM2
echo "[3/7] Установка PM2..."
npm install -g pm2

# 4. Установка nginx
echo "[4/7] Установка nginx..."
apt install -y nginx
systemctl enable nginx

# 5. Создание директории и установка зависимостей
echo "[5/7] Настройка приложения..."
mkdir -p /opt/beershop/server
cd /opt/beershop

# Копируем файлы (предполагается, что архив уже распакован)
if [ ! -f server/package.json ]; then
  echo "ОШИБКА: Файлы сервера не найдены в /opt/beershop/server/"
  echo "Сначала скопируйте файлы: scp -r server/ root@46.19.67.135:/opt/beershop/"
  exit 1
fi

cd /opt/beershop/server
npm install --production

# Создание директорий для загрузок
mkdir -p uploads/thumb uploads/full

# 6. Создание .env файла
echo "[6/7] Настройка переменных окружения..."
if [ ! -f .env ]; then
  JWT_SECRET=$(openssl rand -hex 64)
  cat > .env << EOF
PORT=3000
JWT_SECRET=${JWT_SECRET}
ADMIN_EMAIL=admin@beershop.ru
ADMIN_PASSWORD=securePassword123!
NODE_ENV=production
EOF
  echo "Файл .env создан. Измените ADMIN_EMAIL и ADMIN_PASSWORD!"
else
  echo "Файл .env уже существует, пропускаем."
fi

# 7. Настройка nginx
echo "[7/7] Настройка nginx..."
cat > /etc/nginx/sites-available/beershop-api << 'NGINX'
server {
    listen 80;
    server_name _;

    client_max_body_size 10M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_connect_timeout 60s;
        proxy_send_timeout 60s;
        proxy_read_timeout 60s;
    }
}
NGINX

ln -sf /etc/nginx/sites-available/beershop-api /etc/nginx/sites-enabled/
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl restart nginx

# Запуск приложения через PM2
cd /opt/beershop/server
pm2 delete beershop-api 2>/dev/null || true
pm2 start index.js --name beershop-api
pm2 save
pm2 startup systemd -u root --hp /root 2>/dev/null || true

echo ""
echo "=== Готово! ==="
echo "API доступен: http://46.19.67.135/api"
echo ""
echo "Важно:"
echo "  1. Измените пароль в /opt/beershop/server/.env"
echo "  2. После изменения: pm2 restart beershop-api"
echo "  3. Логи: pm2 logs beershop-api"
echo "  4. Статус: pm2 status"
