import { Client, Events, GatewayIntentBits, MessageFlags } from 'discord.js';
import { config } from './config.js';
import { commandsByName } from './commands/index.js';
import { createDatabase } from './db/database.js';
import { handleButtonInteraction } from './interactions/buttons.js';
import { initAntiNuke } from './services/antiNukeService.js';
import { extractGameInviteId } from './services/gameIdService.js';
import { warmUpResearchCache } from './services/researchService.js';
import { startScheduler } from './services/scheduler.js';
import { warmUpLocalStt } from './services/sttService.js';
import { warmUpTts } from './services/ttsService.js';
import { scanGameScreenshot } from './services/visionScannerService.js';
import { initAutoVoiceManager } from './services/voiceAutoManager.js';
import { destroyVoicePool, initVoicePool } from './services/voicePool.js';
import { disconnectAllVoice, speakToUserInGuild } from './services/voiceService.js';
import { COLORS, createBaseEmbed, truncate } from './utils/embeds.js';

if (!config.discordToken) {
  console.error('❌ DISCORD_TOKEN non configurato. Copia .env.example in .env e inserisci il token del bot.');
  process.exit(1);
}

const db = createDatabase(config.dbPath);

function createBotClient({ withMessageContent = true, withGuildMembers = true } = {}) {
  const intents = [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMessages,
  ];
  if (withMessageContent) {
    intents.push(GatewayIntentBits.MessageContent);
  }
  if (withGuildMembers) {
    intents.push(GatewayIntentBits.GuildMembers);
  }
  return new Client({ intents });
}

let activeClient = null;
let stopScheduler = null;
let stopAntiNuke = null;
let autoVoiceManager = null;

function wireClientEvents(client) {
  client.on(Events.Error, (err) => {
    console.warn('[discord] ⚠️ Errore client:', err.message);
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    try {
      if (interaction.isChatInputCommand()) {
        const command = commandsByName.get(interaction.commandName);
        if (!command) {
          await interaction.reply({ content: 'Comando non riconosciuto.', flags: MessageFlags.Ephemeral });
          return;
        }
        if (!interaction.inGuild()) {
          await interaction.reply({
            content: 'Questo bot funziona solo all\'interno di un server Discord.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        await command.execute(interaction, { db, config });
        return;
      }

      if (interaction.isButton()) {
        if (!interaction.inGuild()) {
          await interaction.reply({
            content: 'Questa azione è disponibile solo dentro un server Discord.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        await handleButtonInteraction(interaction, db);
      }
    } catch (err) {
      console.error('[interaction] Errore:', err);
      const errorPayload = {
        content: '❌ Si è verificato un errore durante l\'esecuzione del comando. Riprova tra poco.',
        flags: MessageFlags.Ephemeral,
      };
      try {
        if (interaction.replied || interaction.deferred) {
          await interaction.followUp(errorPayload);
        } else {
          await interaction.reply(errorPayload);
        }
      } catch {
        // Ignore secondary reply failures (e.g. expired interaction token)
      }
    }
  });

  // Capture 8-digit in-game invite IDs + auto screenshot scanner
  client.on(Events.MessageCreate, async (message) => {
    try {
      if (!message.guild || message.author?.bot) return;

      // 1. Always capture any 8-digit in-game invite ID written in text channels
      if (message.content) {
        const gameId = extractGameInviteId(message.content);
        if (gameId) {
          db.saveGameInviteId({
            guildId: message.guild.id,
            channelId: message.channel.id,
            userId: message.author.id,
            authorName: message.member?.displayName || message.author.username,
            gameId,
            createdAt: message.createdTimestamp || Date.now(),
          });
        }
      }

      // 2. Auto screenshot scanner in #scanner channels or when mentioning the bot with an image
      if (message.attachments.size === 0) return;
      const isScannerCh = String(message.channel?.name || '').toLowerCase().includes('scanner');
      const isMentioned = client.user ? message.mentions.has(client.user) : false;
      if (!isScannerCh && !isMentioned) return;

      const img = [...message.attachments.values()].find((a) => String(a.contentType || '').startsWith('image/'));
      if (!img) return;

      const settings = db.getGuildSettings(message.guild.id);
      const res = await scanGameScreenshot({ imageUrl: img.url, mode: 'auto', config });
      const color = res.kind === 'fuses' ? COLORS.war : (res.kind === 'loot' ? COLORS.success : COLORS.info);
      const embed = createBaseEmbed(settings.style, color)
        .setTitle(res.title)
        .setDescription(truncate(res.description, 3500))
        .setThumbnail(img.url);
      await message.reply({ embeds: [embed] }).catch(() => {});
    } catch (err) {
      console.warn('[scanner] Errore auto-scan:', err.message);
    }
  });
}

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n🛑 Ricevuto ${signal}, arresto ordinato in corso...`);
  try {
    stopScheduler?.();
    stopAntiNuke?.();
    autoVoiceManager?.stop();
    disconnectAllVoice();
    await destroyVoicePool();
    await activeClient?.destroy();
    db.close();
  } catch (err) {
    console.error('Errore durante lo shutdown:', err);
  } finally {
    process.exit(0);
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  console.error('[process] ⚠️ Unhandled rejection:', reason);
});

function isDisallowedIntentError(err) {
  return (
    err?.code === 'DisallowedIntents' ||
    /disallowed intent|privileged intent|\b4014\b/i.test(String(err?.message || ''))
  );
}

async function onClientReady(readyClient) {
  console.log(`✅ Bot NAPL online come ${readyClient.user.tag} su ${readyClient.guilds.cache.size} server.`);
  const workers = await initVoicePool(readyClient, config.voiceWorkerTokens);
  console.log(`🎙️ Voice pool pronto: ${workers.length} bot worker disponibili per canali vocali simultanei.`);
  warmUpLocalStt(config);
  warmUpResearchCache(config);
  warmUpTts(config.ttsVoice);
  stopAntiNuke = initAntiNuke(readyClient, db);
  autoVoiceManager = initAutoVoiceManager(readyClient, db, config);
  autoVoiceManager.sweepOccupiedChannels();
  stopScheduler = startScheduler(readyClient, db, config, {
    speakToUserFn: speakToUserInGuild,
  });
}

function loginAndAwaitReady(client, token, timeoutMs = 15_000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      client.off(Events.ClientReady, onReady);
      client.off(Events.ShardError, onShardError);
      client.off(Events.ShardDisconnect, onShardDisconnect);
    };
    const settleResolve = (val) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(val);
    };
    const settleReject = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onReady = (readyClient) => settleResolve(readyClient);
    const onShardError = (err) => {
      if (isDisallowedIntentError(err)) {
        settleReject(err);
      }
    };
    const onShardDisconnect = (event) => {
      if (event?.code === 4014) {
        settleReject(new Error('Used disallowed intents (4014)'));
      }
    };
    const timer = setTimeout(() => {
      settleReject(new Error('Timeout attesa ClientReady dal gateway Discord.'));
    }, timeoutMs);
    timer.unref?.();

    client.once(Events.ClientReady, onReady);
    client.on(Events.ShardError, onShardError);
    client.on(Events.ShardDisconnect, onShardDisconnect);

    client.login(token).catch(settleReject);
  });
}

async function start() {
  const attempts = [
    { withMessageContent: true, withGuildMembers: true, warn: null },
    {
      withMessageContent: true,
      withGuildMembers: false,
      warn: '⚠️ Server Members Intent non attivo nel Developer Portal: attivalo su Napoletano base per vedere il 100% dei membri (es. /whatsapp invita).',
    },
    {
      withMessageContent: false,
      withGuildMembers: true,
      warn: '⚠️ Message Content Intent non attivo nel Developer Portal: avvio in modalità compatibile.',
    },
    {
      withMessageContent: false,
      withGuildMembers: false,
      warn: '⚠️ Message Content e Server Members Intent non attivi: avvio in modalità compatibile minima.',
    },
  ];

  let lastErr = null;
  for (const attempt of attempts) {
    const client = createBotClient({
      withMessageContent: attempt.withMessageContent,
      withGuildMembers: attempt.withGuildMembers,
    });
    activeClient = client;
    try {
      if (attempt.warn) console.warn(attempt.warn);
      const readyClient = await loginAndAwaitReady(client, config.discordToken);
      wireClientEvents(readyClient);
      await onClientReady(readyClient);
      return;
    } catch (err) {
      lastErr = err;
      try {
        await client.destroy();
      } catch {
        // ignore
      }
      if (!isDisallowedIntentError(err)) {
        throw err;
      }
    }
  }
  throw lastErr;
}

start().catch((err) => {
  console.error('❌ Login Discord fallito:', err);
  db.close();
  process.exit(1);
});
