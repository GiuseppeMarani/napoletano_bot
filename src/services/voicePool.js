import { Client, Events, GatewayIntentBits } from 'discord.js';

const workers = [];

async function loginWorker(token, workerId) {
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
  });

  client.on(Events.Error, (err) => {
    console.warn(`[voice-pool:${workerId}] ⚠️ Errore client:`, err.message);
  });

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.destroy().catch(() => {});
      reject(new Error(`Timeout login worker ${workerId}`));
    }, 15_000);
    timer.unref?.();

    client.once(Events.ClientReady, (readyClient) => {
      clearTimeout(timer);
      console.log(`✅ Voice worker ${workerId} online come ${readyClient.user.tag} su ${readyClient.guilds.cache.size} server.`);
      resolve({
        id: workerId,
        client: readyClient,
        isPrimary: false,
      });
    });

    client.login(token).catch((err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

export async function initVoicePool(primaryClient, workerTokens = []) {
  workers.length = 0;
  workers.push({
    id: 'worker-0',
    client: primaryClient,
    isPrimary: true,
  });

  if (!Array.isArray(workerTokens) || workerTokens.length === 0) {
    return workers;
  }

  const results = await Promise.allSettled(
    workerTokens.map((token, idx) => loginWorker(token, `worker-${idx + 1}`)),
  );

  for (let i = 0; i < results.length; i++) {
    const res = results[i];
    if (res.status === 'fulfilled') {
      workers.push(res.value);
    } else {
      console.warn(`⚠️ Impossibile avviare voice worker-${i + 1}:`, res.reason?.message ?? res.reason);
    }
  }

  return workers;
}

export function getAllWorkers() {
  return [...workers];
}

export function getWorkersForGuild(guildId) {
  return workers.filter((w) => w.client?.isReady?.() && w.client.guilds.cache.has(guildId));
}

export function getPrimaryGuild(guildId) {
  const primary = workers.find((w) => w.isPrimary);
  return primary?.client?.guilds?.cache?.get(guildId) ?? null;
}

export async function destroyVoicePool() {
  const secondary = workers.filter((w) => !w.isPrimary);
  workers.length = 0;
  await Promise.allSettled(secondary.map((w) => w.client.destroy()));
}
