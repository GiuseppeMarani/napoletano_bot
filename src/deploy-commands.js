import { REST, Routes } from 'discord.js';
import { config } from './config.js';
import { commands } from './commands/index.js';

if (!config.discordToken || !config.discordClientId) {
  console.error('❌ Mancano DISCORD_TOKEN o DISCORD_CLIENT_ID nel file .env');
  process.exit(1);
}

const body = commands.map((cmd) => cmd.data.toJSON());
const rest = new REST({ version: '10' }).setToken(config.discordToken);

try {
  if (config.discordGuildId) {
    console.log(`🔄 Registrazione di ${body.length} comandi slash sul server ${config.discordGuildId}...`);
    await rest.put(
      Routes.applicationGuildCommands(config.discordClientId, config.discordGuildId),
      { body },
    );
    console.log(`✅ Registrati ${body.length} comandi sul server NAPL (attivi immediatamente!).`);
  } else {
    console.log(`🔄 Registrazione globale di ${body.length} comandi slash...`);
    await rest.put(Routes.applicationCommands(config.discordClientId), { body });
    console.log(`✅ Registrati ${body.length} comandi globalmente (possono impiegare fino a ~1 ora per apparire).`);
  }
} catch (err) {
  console.error('❌ Errore durante la registrazione dei comandi:', err);
  process.exit(1);
}
