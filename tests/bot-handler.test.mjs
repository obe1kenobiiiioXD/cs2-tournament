import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { createBotHandler } from '../supabase/functions/organizm-bots/handler.mjs';

const key = generateKeyPairSync('ed25519');
const publicKey = key.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');
const env = {
  DISCORD_PUBLIC_KEY: publicKey,
  DISCORD_BOT_TOKEN: 'test',
  TELEGRAM_WEBHOOK_SECRET: 'test-webhook',
  TELEGRAM_BOT_TOKEN: 'test',
  BOT_CRON_SECRET: 'test-cron',
  SITE_URL: 'https://example.test/organizm/',
};
const request = (route, payload, headers = {}) => new Request('https://example.test/functions/v1/organizm-bots/' + route, {
  method: 'POST', headers, body: typeof payload === 'string' ? payload : JSON.stringify(payload),
});
const discord = (update, offset = 0, alter = false) => {
  const body = JSON.stringify(update);
  const ts = String(Math.floor(Date.now() / 1000) + offset);
  const signature = sign(null, Buffer.from(ts + body), key.privateKey).toString('hex');
  return request('discord', alter ? body + ' ' : body, { 'x-signature-ed25519': signature, 'x-signature-timestamp': ts });
};

test('Telegram requires the webhook secret and accepts verification only in private chats', async () => {
  let calls = 0;
  const handler = createBotHandler({
    env, rpc: async (name, args) => {
      calls++;
      assert.equal(name, '_bot_verify');
      assert.equal(args.p_external_id, '42');
      return calls === 1 ? 'linked' : 'invalid';
    },
  });
  const code = 'a'.repeat(32);
  const message = { text: '/verify ' + code, from: { id: 42 }, chat: { id: 42, type: 'private' } };
  const secret = { 'x-telegram-bot-api-secret-token': 'test-webhook' };
  assert.equal((await handler(request('telegram', { message }))).status, 401);
  assert.deepEqual(await (await handler(request('telegram', { message: { ...message, chat: { id: -10, type: 'group' } } }, secret))).json(), { ok: true });
  assert.equal(calls, 0);
  assert.match((await (await handler(request('telegram', { message }, secret))).json()).text, /Аккаунт привязан/);
  assert.match((await (await handler(request('telegram', { message }, secret))).json()).text, /истёк/);
});

test('Discord verifies signatures, rejects stale requests, and replies privately', async () => {
  const handler = createBotHandler({
    env, rpc: async (name, args) => {
      assert.equal(name, '_bot_subscription');
      assert.deepEqual(args, { p_platform: 'discord', p_external_id: '42', p_enabled: true });
      return true;
    },
  });
  assert.equal((await handler(discord({ type: 1 }, -301))).status, 401);
  assert.equal((await handler(discord({ type: 1 }, 0, true))).status, 401);
  assert.deepEqual(await (await handler(discord({ type: 1 }))).json(), { type: 1 });
  const optIn = await (await handler(discord({ type: 2, member: { user: { id: '42' } }, data: { name: 'subscribe' } }))).json();
  assert.equal(optIn.data.flags, 64);
  assert.deepEqual(optIn.data.allowed_mentions.parse, []);
});

test('cron authenticates, sends provider messages, and records blocked delivery', async () => {
  const calls = [];
  const base = { tournament_id: 'tid', starts_at: '2026-12-10T18:00:00Z', title: '@everyone CS2', external_id: '42', claim_token: 'lease' };
  const handler = createBotHandler({
    env,
    fetcher: async (url, opts) => {
      const body = JSON.parse(opts.body);
      if (url.includes('telegram.org')) {
        assert.match(body.text, /example.test\/organizm\/#\/t\/tid/);
        return Response.json({ ok: true });
      }
      if (url.endsWith('/users/@me/channels')) return Response.json({ id: '44' });
      assert.deepEqual(body.allowed_mentions.parse, []);
      return Response.json({ code: 50007 }, { status: 403 });
    },
    rpc: async (name, args) => {
      if (name === '_bot_claim_reminders') return [
        { ...base, platform: 'telegram', link_id: 'tg' },
        { ...base, platform: 'discord', link_id: 'dc' },
      ];
      if (name === '_bot_claim_team_notices') return [];
      assert.equal(name, '_bot_finish_reminder');
      assert.equal(args.p_claim_token, 'lease');
      calls.push([args.p_link_id, args.p_result]);
    },
  });
  assert.equal((await handler(request('reminders', {}))).status, 401);
  assert.deepEqual(calls, []);
  const result = await handler(request('reminders', {}, { 'x-organizm-cron-secret': 'test-cron' }));
  assert.deepEqual(await result.json(), { sent: 1, retry: 0, blocked: 1 });
  assert.deepEqual(calls.sort(), [['dc', 'blocked'], ['tg', 'sent']]);
});

test('production Discord handler defers a private reply and edits it after verification', async () => {
  let task;
  let reply;
  const handler = createBotHandler({
    env,
    background: promise => { task = promise; },
    rpc: async (name, args) => {
      assert.equal(name, '_bot_verify');
      assert.equal(args.p_code, 'b'.repeat(32));
      return 'linked';
    },
    fetcher: async (url, opts) => {
      assert.match(url, /\/webhooks\/123\/interaction_token\/messages\/@original$/);
      assert.equal(opts.method, 'PATCH');
      reply = JSON.parse(opts.body);
      return Response.json({ ok: true });
    },
  });
  const result = await handler(discord({
    type: 2, user: { id: '42' }, application_id: '123', token: 'interaction_token',
    data: { name: 'verify', options: [{ name: 'code', value: 'b'.repeat(32) }] },
  }));
  assert.deepEqual(await result.json(), { type: 5, data: { flags: 64 } });
  await task;
  assert.match(reply.content, /Аккаунт привязан/);
  assert.deepEqual(reply.allowed_mentions.parse, []);
});

test('organizer notice uses the private delivery queue and suppresses Discord mentions', async () => {
  const calls = [];
  let sent;
  const handler = createBotHandler({
    env,
    fetcher: async (url, opts) => {
      if (url.endsWith('/users/@me/channels')) {
        assert.equal(JSON.parse(opts.body).recipient_id, '42');
        return Response.json({ id: '44' });
      }
      assert.match(url, /\/channels\/44\/messages$/);
      sent = JSON.parse(opts.body);
      return Response.json({ id: '55' });
    },
    rpc: async (name, args) => {
      calls.push([name, args]);
      if (name === '_bot_claim_reminders') return [];
      if (name === '_bot_claim_team_notices') return [{
        tournament_id: 'tid', title: 'CS2', message: '@everyone Игра в 19:00',
        platform: 'discord', external_id: '42', notice_id: 'notice', link_id: 'link', claim_token: 'lease',
      }];
    },
  });
  const result = await handler(request('reminders', {}, { 'x-organizm-cron-secret': 'test-cron' }));
  assert.deepEqual(await result.json(), { sent: 1, retry: 0, blocked: 0 });
  assert.match(sent.content, /Сообщение организатора турнира «CS2»[\s\S]+@everyone Игра в 19:00/);
  assert.deepEqual(sent.allowed_mentions, { parse: [] });
  assert.deepEqual(calls.at(-1), ['_bot_finish_team_notice', {
    p_notice_id: 'notice', p_link_id: 'link', p_claim_token: 'lease', p_result: 'sent',
  }]);
});
