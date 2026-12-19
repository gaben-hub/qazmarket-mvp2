# QazMarket — MVP с PostgreSQL

Учебный маркетплейс. Группа 2413 IS.

## Что реализовано

- Общий каталог и публикация товаров продавцом. Товары, фотографии, цены и остатки сохраняются в PostgreSQL.
- Поиск, фильтры, карточка товара и корзина.
- Оформление заказа, имитация успешной и неуспешной оплаты.
- Сервер рассчитывает сумму, проверяет наличие и сохраняет заказ с позициями. При успешной оплате остатки уменьшаются. Повторная отправка одного запроса не дублирует заказ.
- История по браузерной гостевой сессии. Сохранённый заказ можно открыть на другом устройстве по приватному коду из подтверждения.
- Корзина сохраняется локально в браузере. Заказы и каталог читаются из базы.

Платежи и доставка учебные. Вводите вымышленные данные доставки. Сервер проверяет форму, но сохраняет только город, без имени, телефона и адреса. Форма продавца открыта всем для демонстрации. Для коммерческого использования необходимы полноценная авторизация, права продавцов, защита от злоупотреблений и настоящая платёжная интеграция.

## Публикация через GitHub и Render

В корне репозитория должны находиться `package.json`, `package-lock.json`, `server.js`, `render.yaml`, папки `public`, `db`, `tests`. Распакуйте архив и загрузите эти файлы в репозиторий, сохранив структуру папок.

1. На [Render Dashboard](https://dashboard.render.com/) выберите **New → Blueprint**. Подключите GitHub и дайте Render доступ к репозиторию проекта.
2. Выберите репозиторий и его основную ветку. Файл `render.yaml` описывает два ресурса: Web Service и PostgreSQL.
3. Проверьте, что оба ресурса выбраны на бесплатном плане. Подтвердите применение Blueprint.
4. После завершения деплоя откройте адрес Web Service. По адресу `/api/health` должна возвращаться строка JSON с `status: ok` и `database: postgresql`.

Render передаёт внутреннюю строку подключения в переменную окружения `DATABASE_URL`. Пароль не добавляется в GitHub. Сервер создаёт таблицы и исходные товары при первом старте. Последующие запуски сохраняют имеющиеся данные. Для каждого коммита автоматически собирается новая версия.

Если Blueprint не подходит, создайте PostgreSQL и Node Web Service вручную в одном регионе. Укажите:

| Настройка Web Service | Значение |
|---|---|
| Runtime | Node |
| Build Command | npm ci --include=dev && npm test |
| Start Command | npm start |
| Health Check Path | /api/health |
| Environment | DATABASE_URL = Internal Database URL из PostgreSQL |

Бесплатный Render Postgres действует 30 дней, затем становится недоступным. Для хранения дольше этого срока нужен платный PostgreSQL или другой постоянный PostgreSQL-сервис с отдельной строкой подключения. При необходимости экспортируйте данные до истечения срока. Бесплатный веб-сервис может просыпаться после простоя.

Документация: [Blueprint](https://render.com/docs/blueprint-spec), [Free plan](https://render.com/docs/free), [PostgreSQL](https://render.com/docs/postgresql).

## Проверка на защите

1. Откройте Seller. Добавьте товар с уникальным названием, ценой и количеством.
2. Откройте Catalog на другом устройстве или в режиме инкогнито и найдите опубликованный товар.
3. Добавьте рюкзак Canvas City Backpack в корзину. Один рюкзак с доставкой стоит 13 990 ₸.
4. В Checkout введите вымышленные данные. Нажмите Simulate payment failure. Заказ не создаётся.
5. Нажмите Pay (demo). Появится подтверждение с приватным кодом сохранённого заказа.
6. Перейдите в Orders и обновите страницу. Заказ останется.
7. На другом устройстве откройте Orders, вставьте код в Find a saved order и проверьте сумму. После перезапуска Web Service обновите страницу снова.

## Структура базы

- `products` — товары, цены, количество на складе, категория, продавец, описание, фото.
- `orders` — UUID заказа, гостевой идентификатор, сумма, доставка, город, статус, дата.
- `order_items` — товары в заказе, цена на момент покупки, количество.

Один заказ имеет несколько позиций. Каждый товар может участвовать в нескольких заказах. Связи между таблицами заданы внешними ключами.

```sql
SELECT id, name, price, stock FROM products;
SELECT id, total, status, created_at FROM orders ORDER BY created_at DESC;
SELECT order_id, product_id, name, unit_price, quantity FROM order_items;
```

## Запуск на компьютере

Node.js 24 (версия не ниже 24.15). Установка зависимостей: `npm ci`.

Для локальной демонстрации без отдельного сервера PostgreSQL: `npm run demo`. Откройте http://localhost:3000. Эта команда использует PGlite (PostgreSQL в WebAssembly) и сохраняет данные в папке .local-db, исключённой из Git.

Для обычного запуска с PostgreSQL задайте переменную окружения DATABASE_URL и запустите `npm start`. Пример строки подключения хранится в .env.example. Node не загружает .env автоматически: для локального запуска с .env используйте `node --env-file=.env server.js`.

`npm test` запускает тесты HTTP API, сохранения товаров и заказов, повторной оплаты, перезапуска базы, проверки остатков и пользовательского сценария через DOM. Тесты работают с временной базой PostgreSQL в PGlite и не изменяют рабочую базу.

Исходный Netlify-сайт остаётся прежней демонстрацией с локальным хранилищем. Новая серверная версия предназначена для Render.

## Authentication update
Login and registration are available from the navigation. Registration validates name, email, password length and confirmation; login rejects invalid credentials. Passwords use salted scrypt and session tokens are hashed in PostgreSQL. Sessions expire after seven days; logout revokes the session. Account orders use the account UUID; previous guest orders remain separate. Guest checkout and the public demo seller form remain available. The database schema is extended automatically on startup; no database reset is needed. The basic per-IP rate limiter is process-local and may share a proxy IP on Render. Email verification and password recovery are not implemented.

Deploy by copying the updated files into the existing Git repository, committing and pushing to the branch connected to Render. Keep the existing DATABASE_URL.
