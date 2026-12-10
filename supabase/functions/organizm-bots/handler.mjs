const HELP = 'Войдите через Steam на Organizm, откройте «Мой профиль → Боты и напоминания» и получите код. Затем используйте /verify КОД (в Discord — поле code). /subscribe включает напоминания, /unsubscribe выключает.';
const json = (body, status = 200) => Response.json(body, { status });
const validId = id => typeof id === 'string' && /^[1-9][0-9]{0,20}$/.test(id);

function matchesSecret(expected, supplied) {
  if (!expected || !supplied || expected.length !== supplied.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ supplied.charCodeAt(i);
  return diff === 0;
}

function hexBytes(hex, length) {
  if (!hex || hex.length !== length * 2 || !/^[0-9a-f]+$/i.test(hex)) return null;
  return Uint8Array.from(hex.match(/../g), pair => Number.parseInt(pair, 16));
}

export async function verifyDiscord(key, signature, timestamp, body, now = Date.now()) {
  const bytes = hexBytes(key, 32);
  const proof = hexBytes(signature, 64);
  if (!bytes || !proof || !/^[0-9]{1,12}$/.test(timestamp || '')) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  try {
    const publicKey = await crypto.subtle.importKey('raw', bytes, 'Ed25519', false, ['verify']);
    return await crypto.subtle.verify('Ed25519', publicKey, proof, new TextEncoder().encode(timestamp + body));
  } catch {
    return false;
  }
}

async function action(rpc, platform, id, command, argument) {
  if (command === 'verify') {
    const code = (argument || '').toLowerCase();
    if (!/^[0-9a-f]{32}$/.test(code)) return 'Введите одноразовый код из профиля Organizm.';
    const result = await rpc('_bot_verify', { p_platform: platform, p_external_id: id, p_code: code });
    if (result === 'linked') return 'Аккаунт привязан. Отправьте /subscribe, чтобы получать напоминания.';
    if (result === 'linked_elsewhere') return 'У одного из аккаунтов уже есть привязка. Проверьте раздел ботов в профиле Organizm.';
    return 'Код истёк, уже использован или введён с ошибкой. Получите новый в профиле Organizm.';
  }
  if (command === 'subscribe' || command === 'unsubscribe') {
    const enabled = command === 'subscribe';
    const linked = await rpc('_bot_subscription', { p_platform: platform, p_external_id: id, p_enabled: enabled });
    if (!linked) return 'Сначала привяжите аккаунт командой /verify.';
    return enabled ? 'Напоминания включены. Отправим сообщение примерно за час до старта опубликованного турнира.' : 'Напоминания отключены.';
  }
  return HELP;
}

function formatReminder(row, siteUrl, timeZone) {
  const time = new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone, timeZoneName: 'short',
  }).format(new Date(row.starts_at));
  return 'Скоро турнир Organizm: ' + row.title + '\nНачало: ' + time + '\n' + siteUrl + '#/t/' + row.tournament_id;
}

async function post(fetcher, url, data, headers = {}) {
  return fetcher(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(7000),
  });
}

async function deliver(row, env, fetcher) {
  const text = row.notice_id
    ? 'Сообщение организатора турнира «' + row.title + '»\n\n' + row.message + '\n\n' + env.SITE_URL + '#/t/' + row.tournament_id
    : formatReminder(row, env.SITE_URL, env.BOT_TIME_ZONE || 'Europe/Moscow');
  if (row.platform === 'telegram') {
    if (!env.TELEGRAM_BOT_TOKEN) return 'retry';
    const url = 'https://api.telegram.org/bot' + env.TELEGRAM_BOT_TOKEN + '/sendMessage';
    const response = await post(fetcher, url, {
      chat_id: row.external_id, text, link_preview_options: { is_disabled: true },
    });
    if (response.ok && (await response.json()).ok) return 'sent';
    return response.status === 403 ? 'blocked' : 'retry';
  }

  if (!env.DISCORD_BOT_TOKEN) return 'retry';
  const base = 'https://discord.com/api/v10';
  const auth = { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN };
  const dm = await post(fetcher, base + '/users/@me/channels', { recipient_id: row.external_id }, auth);
  if (!dm.ok) {
    const error = await dm.json().catch(() => null);
    return error?.code === 50007 ? 'blocked' : 'retry';
  }
  const channel = (await dm.json()).id;
  if (!validId(channel)) return 'retry';
  const sent = await post(fetcher, base + '/channels/' + channel + '/messages', {
    content: text, allowed_mentions: { parse: [] },
  }, auth);
  if (sent.ok) return 'sent';
  const error = await sent.json().catch(() => null);
  return error?.code === 50007 ? 'blocked' : 'retry';
}

async function runReminders(env, rpc, fetcher) {
  const reminders = await rpc('_bot_claim_reminders') || [];
  const notices = await rpc('_bot_claim_team_notices') || [];
  const claimed = [...reminders, ...notices];
  const counts = { sent: 0, retry: 0, blocked: 0 };
  for (let start = 0; start < claimed.length; start += 5) {
    await Promise.all(claimed.slice(start, start + 5).map(async row => {
      // If a provider times out, the lease allows a later attempt.
      const result = await deliver(row, env, fetcher).catch(() => 'retry');
      const outcome = { p_link_id: row.link_id, p_claim_token: row.claim_token, p_result: result };
      if (row.notice_id) {
        await rpc('_bot_finish_team_notice', { ...outcome, p_notice_id: row.notice_id });
      } else {
        await rpc('_bot_finish_reminder', { ...outcome, p_tournament_id: row.tournament_id });
      }
      counts[result]++;
    }));
  }
  return counts;
}

export function createBotHandler({ env, rpc, fetcher = fetch, background }) {
  return async request => {
    const route = new URL(request.url).pathname.split('/').filter(Boolean).at(-1);
    if (!['telegram', 'discord', 'reminders'].includes(route)) return json({ error: 'Not found' }, 404);
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

    try {
      if (route === 'reminders') {
        if (!matchesSecret(env.BOT_CRON_SECRET, request.headers.get('x-organizm-cron-secret'))) {
          return json({ error: 'Unauthorized' }, 401);
        }
        return json(await runReminders(env, rpc, fetcher));
      }
      if (route === 'telegram' && !matchesSecret(env.TELEGRAM_WEBHOOK_SECRET, request.headers.get('x-telegram-bot-api-secret-token'))) {
        return json({ error: 'Unauthorized' }, 401);
      }
      if (Number(request.headers.get('content-length')) > 131072) return json({ error: 'Payload too large' }, 413);
      const body = await request.text();
      if (body.length > 131072) return json({ error: 'Payload too large' }, 413);
      if (route === 'discord' && !await verifyDiscord(env.DISCORD_PUBLIC_KEY,
        request.headers.get('x-signature-ed25519'), request.headers.get('x-signature-timestamp'), body)) {
        return json({ error: 'Invalid signature' }, 401);
      }
      let update;
      try { update = JSON.parse(body); } catch { return json({ error: 'Invalid JSON' }, 400); }

      if (route === 'telegram') {
        const message = update?.message;
        const id = String(message?.from?.id || '');
        if (message?.chat?.type !== 'private' || String(message.chat.id) !== id ||
            !validId(id) || typeof message.text !== 'string') return json({ ok: true });
        const [raw, argument] = message.text.trim().split(/\s+/, 2);
        if (!raw?.startsWith('/')) return json({ ok: true });
        const command = raw.slice(1).split('@')[0].toLowerCase();
        const text = await action(rpc, route, id, command, argument);
        return json({ method: 'sendMessage', chat_id: id, text });
      }

      if (update?.type === 1) return json({ type: 1 });
      if (update?.type !== 2) return json({ error: 'Unsupported interaction' }, 400);
      const id = update.member?.user?.id ?? update.user?.id;
      if (!validId(id)) return json({ error: 'Missing user' }, 400);
      const option = update.data?.options?.find(option => option.name === 'code')?.value;
      const argument = typeof option === 'string' ? option : '';
      const response = () => action(rpc, route, id, update.data?.name, argument);
      if (background && validId(update.application_id) && /^[A-Za-z0-9._-]{1,500}$/.test(update.token || '')) {
        const task = async () => {
          const content = await response().catch(() => 'Не удалось обработать команду. Попробуйте ещё раз.');
          const url = 'https://discord.com/api/v10/webhooks/' + update.application_id + '/' + update.token + '/messages/@original';
          await fetcher(url, {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
            signal: AbortSignal.timeout(7000),
          });
        };
        background(task().catch(() => undefined));
        return json({ type: 5, data: { flags: 64 } });
      }
      return json({ type: 4, data: { content: await response(), flags: 64, allowed_mentions: { parse: [] } } });
    } catch {
      return json({ error: 'Temporary bot error' }, 503);
    }
  };
}
