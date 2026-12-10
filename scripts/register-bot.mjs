const need = name => {
  const value = process.env[name];
  if (!value) throw new Error('Missing environment variable: ' + name);
  return value;
};
const descriptions = {
  verify: 'Привязать аккаунт к профилю Organizm',
  subscribe: 'Включить напоминания о турнирах CS2',
  unsubscribe: 'Выключить напоминания о турнирах CS2',
  help: 'Как пользоваться ботом Organizm',
};
const platform = process.argv[2];
const commands = Object.entries(descriptions);
async function request(url, method, data, headers = {}) {
  const response = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.ok === false) throw new Error('Registration failed: HTTP ' + response.status);
}

try {
  if (platform === 'telegram') {
    const base = 'https://api.telegram.org/bot' + need('TELEGRAM_BOT_TOKEN');
    const url = new URL(need('ORGANIZM_BOT_ENDPOINT').replace(/\/$/, '') + '/telegram');
    if (url.protocol !== 'https:') throw new Error('ORGANIZM_BOT_ENDPOINT must use HTTPS');
    await request(base + '/setMyCommands', 'POST', { commands: commands.map(([command, description]) => ({ command, description })) });
    await request(base + '/setWebhook', 'POST', {
      url: url.href,
      secret_token: need('TELEGRAM_WEBHOOK_SECRET'),
      allowed_updates: ['message'],
    });
  } else if (platform === 'discord') {
    const id = need('DISCORD_APPLICATION_ID');
    if (!/^[0-9]{17,21}$/.test(id)) throw new Error('Invalid Discord application ID');
    const endpoint = 'https://discord.com/api/v10/applications/' + id + '/commands';
    const headers = { Authorization: 'Bot ' + need('DISCORD_BOT_TOKEN') };
    // POST upserts each named command without removing unrelated commands.
    for (const [name, description] of commands) await request(endpoint, 'POST', {
      name, description, type: 1, contexts: [0, 1], integration_types: [0],
      ...(name === 'verify' ? { options: [{ name: 'code', description: 'Одноразовый код с сайта', type: 3, required: true }] } : {}),
    }, headers);
  } else {
    throw new Error('Usage: node scripts/register-bot.mjs telegram|discord');
  }
  console.log('Registered ' + platform + ' bot commands.');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Registration failed');
  process.exitCode = 1;
}
