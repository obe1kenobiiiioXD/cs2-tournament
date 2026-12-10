import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { createBotHandler } from './handler.mjs';

const env = {
  SITE_URL: Deno.env.get('ORGANIZM_SITE_URL') ?? 'https://obe1kenobiiiioxd.github.io/cs2-tournament/',
  BOT_TIME_ZONE: Deno.env.get('ORGANIZM_BOT_TIME_ZONE'),
  TELEGRAM_BOT_TOKEN: Deno.env.get('TELEGRAM_BOT_TOKEN'),
  TELEGRAM_WEBHOOK_SECRET: Deno.env.get('TELEGRAM_WEBHOOK_SECRET'),
  DISCORD_PUBLIC_KEY: Deno.env.get('DISCORD_PUBLIC_KEY'),
  DISCORD_BOT_TOKEN: Deno.env.get('DISCORD_BOT_TOKEN'),
  BOT_CRON_SECRET: Deno.env.get('BOT_CRON_SECRET'),
};
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
Deno.serve(createBotHandler({
  env,
  async rpc(name: string, args?: Record<string, unknown>) {
    const { data, error } = await db.rpc(name, args);
    if (error) throw new Error('Bot database request failed');
    return data;
  },
  background: (task: Promise<unknown>) => EdgeRuntime.waitUntil(task),
}));
