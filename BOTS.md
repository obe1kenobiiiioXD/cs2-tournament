# Боты Organizm

Боты связывают Telegram и Discord с существующим профилем Organizm. Пользователь входит через Steam, открывает «Мой профиль → Боты и напоминания» и получает отдельный одноразовый код на 10 минут. Ни контакт из профиля, ни имя в мессенджере не используются как подтверждение личности.

| Команда | Действие |
| --- | --- |
| /verify | Привязка по коду. В Telegram отправьте /verify КОД, в Discord передайте код в поле code. |
| /subscribe | Напоминания о публичных турнирах включаются для этого аккаунта мессенджера. |
| /unsubscribe | Напоминания для этого аккаунта выключаются. |
| /help | Инструкция по привязке. |

После подписки бот отправляет личное сообщение примерно за час до старта опубликованного турнира. Турниры в статусе «Регистрация» или «Регистрация закрыта» ещё могут начаться. Снятые с публикации, отменённые, уже начавшиеся и завершённые турниры пропускаются. Для Discord нужны разрешённые личные сообщения от бота. При отключении привязки отложенные напоминания этого аккаунта удаляются.

## 1. База и функция

Примените только миграцию [20261210190000_organizm_bots.sql](supabase/migrations/20261210190000_organizm_bots.sql) в SQL Editor действующего проекта. Для новой базы сначала примените [schema.sql](supabase/schema.sql). Репозиторий не ведёт историю основной схемы через Supabase CLI, поэтому для этой установки не нужен db push.

Создайте нового бота в Telegram через [BotFather](https://t.me/BotFather) и приложение с ботом в [Discord Developer Portal](https://discord.com/developers/applications). У Discord нужен Guild Install с областями bot и applications.commands, без дополнительных серверных прав. Включать привилегированные intents не требуется. Для проверки команд в личном чате добавьте приложение на сервер, где вы состоите.

В Supabase Edge Functions → Secrets добавьте:

| Секрет | Значение |
| --- | --- |
| TELEGRAM_BOT_TOKEN | Токен бота от BotFather |
| TELEGRAM_WEBHOOK_SECRET | Случайная строка из латинских букв, цифр, дефиса или подчёркивания |
| DISCORD_BOT_TOKEN | Токен бота из раздела Bot |
| DISCORD_PUBLIC_KEY | Public Key приложения из General Information |
| BOT_CRON_SECRET | Отдельная длинная случайная строка |
| ORGANIZM_SITE_URL | Публичный адрес Organizm, если публикация перенесена |
| ORGANIZM_BOT_TIME_ZONE | Часовой пояс в сообщениях, по умолчанию Europe/Moscow |

Не добавляйте токены в assets/config.js. Supabase автоматически предоставляет SUPABASE_URL и SUPABASE_SERVICE_ROLE_KEY. Конфигурация отключает проверку JWT платформой для вебхуков. Telegram проверяется секретным заголовком, Discord — подписью Ed25519, задание напоминаний — отдельным секретом.

Опубликуйте функцию из корня репозитория:

    supabase functions deploy organizm-bots --project-ref PROJECT_REF --no-verify-jwt

## 2. Мессенджеры

Адрес функции: https://PROJECT_REF.supabase.co/functions/v1/organizm-bots.

- В Discord Developer Portal укажите Interactions Endpoint URL с окончанием /discord.
- Для Telegram сохраните TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET и ORGANIZM_BOT_ENDPOINT (полный адрес функции без /telegram) в переменных окружения текущего терминала. Запустите: node scripts/register-bot.mjs telegram.
- Для Discord задайте в терминале DISCORD_APPLICATION_ID и DISCORD_BOT_TOKEN. Запустите: node scripts/register-bot.mjs discord.
- Чтобы пользователи могли найти ботов с сайта, добавьте только публичные значения TELEGRAM_BOT_USERNAME (без @) и DISCORD_APPLICATION_ID в объект ORGANIZM_CONFIG файла assets/config.js.

## 3. Расписание

В Supabase включите расширения pg_cron и pg_net. В Vault создайте записи organizm_bot_endpoint (полный адрес функции с окончанием /reminders) и organizm_bot_cron_secret (значение BOT_CRON_SECRET). В Supabase Cron создайте SQL-задание organizm-bot-reminders с расписанием * * * * *:

    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'organizm_bot_endpoint'),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-organizm-cron-secret',
        (select decrypted_secret from vault.decrypted_secrets where name = 'organizm_bot_cron_secret')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 55000
    );

Задание берёт до 25 напоминаний за запуск и резервирует их на 5 минут, чтобы параллельные запуски не отправляли одну запись одновременно. После сетевого сбоя возможна повторная попытка до времени старта. Если провайдер принял запрос, но ответ потерялся, сообщение иногда может прийти дважды. При блокировке личных сообщений подписка отключается.

## 4. Проверка

На опубликованном сайте войдите через Steam, привяжите оба аккаунта и убедитесь, что повторное использование кода отклоняется. Включите напоминания командой /subscribe. В тестовом проекте опубликуйте турнир на ближайшие 30 минут. Проверьте доставку на обе платформы, затем используйте /unsubscribe и проверьте, что следующее уведомление не приходит. Автоматические тесты обработчиков: node --test tests/bot-handler.test.mjs.
