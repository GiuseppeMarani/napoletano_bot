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
        name: '🧠 Voce & Ricerca Incrociata',
        value: '• `/chiedi` — Risponde subito o incrocia 2–3 siti affidabili (`robrun.info`, `robrundatabase.com`, `igamemag.com`, Steam News)\n• `/voce entra | esci | stato | parla` — Bot in vocale con wakeword **"Napoletano"** e risposte parlate',
        inline: false,
      },
      {
        name: '💣 Raid & Economia',
        value: '• `/raid` — Calcolatore Decoder & tempi (13 strutture/recinzioni + preset fusibili)\n• `/guida prigione` — Calcola anni di prigione dal valore sequestrato',
        inline: false,
      },
      {
        name: '🚨 Allarmi & Timer',
        value: '• `/sos` — Allarme raid base con bottoni *Sto arrivando!* / *Cessato allarme*\n• `/timer` — Countdown live per Wipe settimanale e Sit-Down (ora italiana)',
        inline: false,
      },
      {
        name: '👥 Organizzazione Clan NAPL',
        value: '• `/clan registra | profilo | roster | rimuovi` — Schede membri\n• `/party` — Party rapido da 3 giocatori con bottoni\n• `/guerra` — Roster 3v3 / 6v6 / 12v12 con titolari e riserve',
        inline: false,
      },
      {
        name: '📘 Guide, Stato & Admin',
        value: '• `/guida rapina | armi | armature | argomento` — Database rapido\n• `/stato` — Giocatori online su Steam + ultime patch notes\n• `/setup mostra | canali | wipe | stile` — Configurazione admin',
        inline: false,
      },
    );

  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}
