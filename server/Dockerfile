FROM node:20-alpine

WORKDIR /app/server

# Зависимости
COPY beershop/server/package.json beershop/server/package-lock.json* ./
RUN npm install --production

# Серверный код
COPY beershop/server/ ./

# Папки для загрузок
RUN mkdir -p uploads/thumb uploads/full data

EXPOSE 4000

CMD ["node", "index.js"]
