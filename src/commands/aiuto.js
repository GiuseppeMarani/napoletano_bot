import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { COLORS, createBaseEmbed } from '../utils/embeds.js';

export const data = new SlashCommandBuilder()
  .setName('aiuto')
  .setDescription('Mostra l\'elenco completo dei comandi del bot del clan NAPL');

export async function execute(interaction, { db }) {
  const settings = db.getGuildSettings(interaction.guildId);

  const embed = createBaseEmbed(settings.style, COLORS.napl)
    .setTitle('🤖 Comandi Bot Discord — Clan NAPL (ROB RUN)')
    .setDescription('Tutti gli strumenti operativi per dominare Looty Bay e il deserto!')
    .addFields(
      {
        name: '💣 Raid & Economia',
        value: '• `/raid` — Calcolatore Decoder & tempi (tutti i 13 tipi di struttura/recinzione + preset fusibili)\n• `/guida prigione` — Calcola anni di prigione dal valore sequestrato',
        inline: false,
      },
      {
        name: '🚨 Allarmi & Timer',
        value: '• `/sos` — Lancia allarme raid base con bottoni *Sto arrivando!* / *Cessato allarme*\n• `/timer` — Countdown live per Wipe settimanale e Sit-Down (ora italiana)',
        inline: false,
      },
      {
        name: '👥 Organizzazione Clan NAPL',
        value: '• `/clan registra | profilo | roster | rimuovi` — Schede membri (IGN, rango, anni prigione, plot)\n• `/party` — Crea un party rapido da 3 giocatori con bottoni\n• `/guerra` — Roster 3v3 / 6v6 / 12v12 con titolari e riserve',
        inline: false,
      },
      {
        name: '📘 Guide & Stato Live',
        value: '• `/guida rapina | armi | armature | argomento` — Database rapido e mappe\n• `/stato` — Giocatori online su Steam + ultime patch notes',
        inline: false,
      },
      {
        name: '⚙️ Admin Server',
        value: '• `/setup mostra | canali | wipe | stile` — Imposta canali automatici, ruolo clan, ora wipe e stile Napoletano/Serio',
        inline: false,
      },
    );

  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}
