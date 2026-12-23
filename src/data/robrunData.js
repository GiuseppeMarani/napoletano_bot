export const DECODER_INSTALL_SECONDS = 12;

export const DECODERS = {
  uncommon: {
    id: 'uncommon',
    label: 'Uncommon (Verde)',
    shortLabel: 'Verdi',
    emoji: '🟢',
    power: 1,
  },
  epic: {
    id: 'epic',
    label: 'Epic (Viola)',
    shortLabel: 'Viola',
    emoji: '🟣',
    power: 3,
  },
  legendary: {
    id: 'legendary',
    label: 'Legendary (Oro)',
    shortLabel: 'Oro',
    emoji: '🟡',
    power: 5,
  },
};

export const FUSES = {
  uncommon: {
    id: 'uncommon',
    label: 'Uncommon (Verde)',
    emoji: '🟢',
    defense: 1,
  },
  epic: {
    id: 'epic',
    label: 'Epic (Viola)',
    emoji: '🟣',
    defense: 3,
  },
  legendary: {
    id: 'legendary',
    label: 'Legendary (Oro)',
    emoji: '🟡',
    defense: 5,
  },
  exotic: {
    id: 'exotic',
    label: 'Exotic (Rosso - solo loot)',
    emoji: '🔴',
    defense: 20,
  },
};

export const BUILDINGS = [
  { id: 'chem_lab', name: 'Chemical Laboratory', labelIt: 'Laboratorio Chimico', baseDefense: 3, fuseSlots: 6, hackable: true },
  { id: 'car_garage', name: 'Car Garage', labelIt: 'Garage Auto', baseDefense: 4, fuseSlots: 6, hackable: true },
  { id: 'trailer', name: 'Trailer', labelIt: 'Roulotte / Trailer', baseDefense: 5, fuseSlots: 9, hackable: true },
  { id: 'workshop', name: 'Workshop', labelIt: 'Officina', baseDefense: 5, fuseSlots: 9, hackable: true },
  { id: 'grow_room', name: 'Grow Room', labelIt: 'Serra / Grow Room', baseDefense: 5, fuseSlots: 9, hackable: true },
  { id: 'large_garage', name: 'Large Car Garage', labelIt: 'Garage Grande', baseDefense: 6, fuseSlots: 12, hackable: true },
  { id: 'warehouse', name: 'Warehouse', labelIt: 'Magazzino', baseDefense: 10, fuseSlots: 15, hackable: true },
  { id: 'small_house', name: 'Small House', labelIt: 'Casa Piccola', baseDefense: 15, fuseSlots: 27, hackable: true },
  { id: 'mansion', name: 'Mansion', labelIt: 'Villa / Mansion', baseDefense: 30, fuseSlots: 42, hackable: true },
  { id: 'mesh_fence', name: 'Mesh Fence', labelIt: 'Recinzione a Rete', baseDefense: 2, fuseSlots: 3, hackable: true },
  { id: 'metal_fence', name: 'Metal Fence', labelIt: 'Recinzione Metallica', baseDefense: 5, fuseSlots: 6, hackable: true },
  { id: 'concrete_fence', name: 'Concrete Fence', labelIt: 'Recinzione in Cemento', baseDefense: 10, fuseSlots: 9, hackable: true },
  { id: 'farm_fence', name: 'Farm Fence', labelIt: 'Recinzione Agricola', baseDefense: 0, fuseSlots: 0, hackable: false },
];

export const BUILDINGS_BY_ID = Object.fromEntries(BUILDINGS.map((b) => [b.id, b]));

export const DISTRICTS = {
  desertLevel3: [
    { name: 'Highlands', tier: 'III', note: 'Hub centrale: il leader del clan diventa Shadow Governor.' },
  ],
  desertLevel2: [
    { name: 'Rivertown', tier: 'II', note: 'Distretto intermedio ad alta competizione.' },
    { name: 'Fallrock', tier: 'II', note: 'Distretto intermedio ad alta competizione.' },
    { name: 'El Peso', tier: 'II', note: 'Distretto intermedio ad alta competizione.' },
  ],
  desertLevel1: [
    { name: 'Dustbowl', tier: 'I', note: 'Distretto base nel deserto per basi e lotti.' },
    { name: 'Redstone', tier: 'I', note: 'Distretto base nel deserto per basi e lotti.' },
    { name: 'Fairfield', tier: 'I', note: 'Distretto base nel deserto per basi e lotti.' },
    { name: 'Rustvale', tier: 'I', note: 'Distretto base nel deserto per basi e lotti.' },
    { name: 'Loneford', tier: 'I', note: 'Distretto base nel deserto per basi e lotti.' },
    { name: 'Cascadas', tier: 'I', note: 'Distretto base nel deserto per basi e lotti.' },
  ],
  lootyBay: [
    { name: 'Loraine Hills', note: 'Isola nord-ovest: ville e cottage.' },
    { name: 'Sunny Beach', note: 'Isola sud-ovest: Grand Hotel.' },
    { name: 'Palmside', note: 'Isola centrale: Stazione di Polizia e Galleria d\'Arte.' },
    { name: 'Downtown', note: 'Isola est: Banca di Looty Bay e negozi principali.' },
  ],
  hubs: [
    { name: "Lenny's Motel", note: 'Hub iniziale, mercante e punto di partenza.' },
    { name: 'Sales Center', note: 'Hangar nel deserto per vendite e scambi.' },
    { name: 'Prison', note: 'Prigione federale: tatuaggi, Autorità e sentenza.' },
  ],
};

export const ALL_DISTRICTS_CHOICES = [
  'Highlands',
  'Rivertown',
  'Fallrock',
  'El Peso',
  'Dustbowl',
  'Redstone',
  'Fairfield',
  'Rustvale',
  'Loneford',
  'Cascadas',
  'Looty Bay',
];

export const CLAN_RANKS = ['Leader', 'Officer', 'Fighter', 'Recruit'];

export const HEISTS = {
  bank: {
    id: 'bank',
    name: 'Looty Bay Bank',
    emoji: '🏦',
    location: 'Downtown (isola est di Looty Bay)',
    requirements: [
      'Drill / Mini Drill (per il vault e le cassette di sicurezza)',
      'Bank ID Card / Access Card (settori ad alta sicurezza / caveau oro)',
      'USB Hacking Tools (utili per baratti/progressioni legate ai tool)',
    ],
    loot: 'Lingotti d\'oro, grandi pile di contanti sporchi, oggetti rari dalle cassette di sicurezza.',
    obstacles: 'Telecamere, metal detector, griglie laser, allarmi e forte risposta della polizia.',
    tips: 'Organizzatevi in party da 3 con ruoli chiari (uno ai drill, due a copertura). Tenete i commessi sotto tiro per ritardare l\'allarme e portate subito il bottino al Laundering Desk.',
  },
  grand_hotel: {
    id: 'grand_hotel',
    name: 'Grand Hotel',
    emoji: '🏨',
    location: 'Sunny Beach (isola sud-ovest di Looty Bay)',
    requirements: [
      'Grand Hotel Keycard (Gold Keycard) per le stanze ad alto valore',
      'Jammer (obbligatorio per il furto dell\'auto da esposizione / Buletti)',
      'Lockpicks / Mini Drill (per stanze secondarie e casseforti minori)',
    ],
    loot: 'Oggetti di lusso, casse di valore, auto da esposizione (es. Buletti) al piano inferiore.',
    obstacles: 'Corridoi stretti, telecamere interne, porte bloccate e player rivali in uscita.',
    tips: 'Controllate sempre gli ingressi prima di attivare il Jammer sul veicolo. Una via di fuga rapida verso il ponte riduce il rischio di imboscate.',
  },
  art_gallery: {
    id: 'art_gallery',
    name: 'Art Gallery',
    emoji: '🖼️',
    location: 'Palmside (isola centrale di Looty Bay)',
    requirements: [
      'Art Gallery Keycard (aree riservate e zona espositiva/vault)',
      'Glass Cutter (per aprire le teche riducendo il rischio di allarmi immediati)',
    ],
    loot: 'Opere d\'arte e oggetti unici molto preziosi (ottimi anche per vendite/collezioni).',
    obstacles: 'Vicinanza immediata alla Stazione di Polizia, laser e telecamere di sala.',
    tips: 'Essendo vicinissima alla Centrale, uscite con tempismo rapido: controllate se ci sono molti poliziotti attivi prima di entrare.',
  },
  jewelry: {
    id: 'jewelry',
    name: 'Gioiellerie & Negozi',
    emoji: '💎',
    location: 'Vari quartieri di Looty Bay (soprattutto Downtown)',
    requirements: [
      'Lockpicks / chiavi locali delle stanze (reperibili in armadi e casseforti)',
      'Mini Drill (opzionale/consigliato per le casseforti sul retro)',
    ],
    loot: 'Gioielli, orologi, oggetti da Collection Crates e contanti veloci.',
    obstacles: 'Commessi NPC che possono far scattare l\'allarme e passanti armati.',
    tips: 'Puntate i commessi invece di ucciderli: ogni civile NPC ucciso dà +4 punti di Wanted Level (con 3 uccisioni siete Most Wanted 10/10 visibili a tutti).',
  },
};

export const WEAPONS = [
  { category: 'pistole', categoryLabel: 'Pistole', name: 'DP-9', rarity: 'Common', notes: 'Pistola base più economica (~$300), utile a inizio wipe.' },
  { category: 'smg', categoryLabel: 'SMG', name: 'MC-10', rarity: 'Uncommon', notes: 'Mitraglietta compatta per combattimenti ravvicinati.' },
  { category: 'smg', categoryLabel: 'SMG', name: 'CB45', rarity: 'Uncommon', notes: 'Buona alternativa economica a corto raggio.' },
  { category: 'smg', categoryLabel: 'SMG', name: 'AP Scalar (Mk1–Mk3)', rarity: 'Legendary', notes: 'Cadenza fino a 1.000 RPM nelle varianti alte.' },
  { category: 'fucili', categoryLabel: 'Fucili & DMR', name: 'KL-545', rarity: 'Uncommon', notes: 'Fucile d\'assalto d\'ingresso economico e affidabile.' },
  { category: 'fucili', categoryLabel: 'Fucili & DMR', name: 'STAR-H', rarity: 'Epic', notes: 'Fucile d\'assalto solido di fascia medio-alta.' },
  { category: 'fucili', categoryLabel: 'Fucili & DMR', name: 'RC 5.56', rarity: 'Epic', notes: 'Ottimo equilibrio tra DPS, precisione e portata.' },
  { category: 'fucili', categoryLabel: 'Fucili & DMR', name: 'DRM-14', rarity: 'Legendary', notes: 'Designated Marksman Rifle per ingaggi a lunga distanza.' },
  { category: 'fucili', categoryLabel: 'Fucili & DMR', name: 'SR Reaper', rarity: 'Legendary', notes: 'Altissimo danno a raffica tra i fucili automatici.' },
  { category: 'pesanti', categoryLabel: 'Pesanti & Altro', name: 'LM 249 Mk2', rarity: 'Exotic', notes: 'Mitragliatrice leggera con nastro da 200 colpi.' },
  { category: 'pesanti', categoryLabel: 'Pesanti & Altro', name: 'Shotguns', rarity: 'Varie', notes: 'Ideali per difesa interni base e corridoi stretti.' },
  { category: 'pesanti', categoryLabel: 'Pesanti & Altro', name: 'Frag / Gas Grenades', rarity: 'Tattiche', notes: 'Utili per sloggiare difensori dai pannelli o dalle stanze.' },
];

export const ARMORS = [
  { name: 'Light Body Armor', rarity: 'Common', segments: '1 segmento', notes: 'Protezione base leggera.' },
  { name: 'Medium Body Armor', rarity: 'Uncommon', segments: '2 segmenti', notes: 'Standard per rapine rapide.' },
  { name: 'Assault Body Armor', rarity: 'Epic', segments: '3 segmenti', notes: 'Buona tenuta per PvP in città.' },
  { name: 'Heavy Body Armor ("Gold")', rarity: 'Legendary', segments: '4 segmenti', notes: 'Alta protezione per raid e guerre clan.' },
  { name: 'Bastion Body Armor ("Red")', rarity: 'Exotic (solo loot)', segments: '100 punti + 25% mitigazione extra', notes: 'Top di gamma trovabile solo nel mondo di gioco.' },
];

export const LINKS = {
  steam: 'https://store.steampowered.com/app/4262460/ROB_RUN/',
  robrunInfo: 'https://robrun.info',
  metaforge: 'https://metaforge.app/rob-run',
  metaforgeTimers: 'https://metaforge.app/rob-run',
};

export const GUIDES = {
  clans: {
    title: 'Clan, Sit-Down e Piramide del Potere',
    color: 0xf4a261,
    description: 'Come funziona l\'organizzazione dei clan in ROB RUN e la corsa al titolo di Shadow Governor.',
    fields: [
      {
        name: 'Creazione e limiti',
        value: '• Costo creazione: **5.000 monete di soldi puliti** (dal conto in banca).\n• Nome 4–16 caratteri + **tag obbligatorio da 4 caratteri** (`NAPL`).\n• Party in giro: **max 3 giocatori**.\n• Clan: fino a **100 membri** (alcune patch/server 50–100) e max 99 richieste pendenti.\n• Lock server: cambiare stato/server rimuove il clan.\n• Cooldown uscita: **8 ore** prima di rientrare o crearne uno nuovo.',
      },
      {
        name: 'Ranghi',
        value: '`Leader` (pieno controllo e avvio guerre) • `Officer` (inviti, kick ranghi inferiori, annunci) • `Fighter` (combattenti) • `Recruit` (membri in prova).',
      },
      {
        name: 'Piramide del Potere',
        value: 'Hobo (Motel) → Settlement Resident → Settlement Owner → District Owner (Clan) → **Shadow Governor** (leader del clan che controlla **Highlands**: incassa tasse da tutta la mappa e ha riciclaggio più veloce).',
      },
      {
        name: 'Sit-Down e Guerre',
        value: '• **22 Business a Looty Bay:** finestre di offerta ogni **4 ore** (01:00, 05:00, 09:00, 13:00, 17:00, 21:00 UTC, durata ~2h30m).\n• **Distretti:** 1 volta al giorno (**07:00 UTC EU** / **15:00 UTC NA**).\n• **Formati scontro:** **3v3**, **6v6** o **12v12** (Highlands: offerte da ~$500.000+ e 12v12).',
      },
    ],
  },
  economy: {
    title: 'Economia, Riciclaggio e Collezioni',
    color: 0x2a9d8f,
    description: 'Come trasformare il bottino di Looty Bay in soldi al sicuro prima del wipe o dei raid offline.',
    fields: [
      {
        name: 'Soldi Sporchi vs Soldi Puliti',
        value: 'Il bottino rubato va lavato al **Laundering Desk** della base e depositato sul conto in banca (da creare a Looty Bay). I soldi puliti in banca sono al sicuro dai raid offline e, dopo la patch QoL recente, possono essere usati direttamente per gli acquisti.',
      },
      {
        name: 'Collection Table & Crates',
        value: 'Raggruppa oggetti specifici di valore al **Collection Table** per creare **Collection Crates** da vendere allo Smuggler: i set unici possono fruttare oltre **+$400.000** netti rispetto alla vendita singola.',
      },
      {
        name: 'Produzione in Base',
        value: '• **Chemical Laboratory:** processa reagenti in cristalli.\n• **Grow Room:** coltiva piante rare da lavorare o vendere.',
      },
      {
        name: 'Difesa Economica',
        value: 'Ricicla sempre prima di disconnetterti! Non esiste protezione offline totale: ti proteggono solo **fusibili** e **Allarmi Personali/di Clan**.',
      },
    ],
  },
  police: {
    title: 'Polizia, Wanted Level e Tangenti',
    color: 0x0088cc,
    description: 'Tutto quello che devi sapere sul ruolo di poliziotto e sulle conseguenze dell\'arresto.',
    fields: [
      {
        name: 'Prendere servizio (solo Looty Bay)',
        value: 'Vai alla Centrale (Palmside) **senza maschera** al banco registrazioni. Slot limitati per server. Equipaggiamento e auto base sono gratuiti; sblocchi grado e loadouts con i **Police Badges** (Sergeant, Lieutenant, Captain).',
      },
      {
        name: 'Wanted Level (max 10)',
        value: '• Uccidere un NPC civile: **+4 punti** (3 uccisioni = **10/10 Most Wanted**).\n• Uccidere un player pacifico: **+1 punto**.\n• A **10/10** la tua posizione è trasmessa a tutta la città.\n• *Trucco:* tieni sotto tiro i commessi senza ucciderli per evitare allarmi e Wanted rapido.',
      },
      {
        name: 'Resa, Arresto e Tangenti',
        value: '• Arrendendosi o venendo ammanettati si perde **solo lo zaino** (l\'equipaggiamento indossato resta salvo).\n• Puoi offrire una **tangente dal conto in banca (fino a $200.000)** per uscire libero con tutto il bottino.',
      },
    ],
  },
  prison: {
    title: 'Wipe Settimanale (Federal Raid) & Prigione',
    color: 0xe63946,
    description: 'Come funzionano il ciclo da 7 giorni e la progressione permanente dell\'account.',
    fields: [
      {
        name: 'Ciclo Wipe di 7 Giorni',
        value: 'Ogni server subisce il **Federal Raid** lo stesso giorno/ora della settimana in cui è stato aperto. Vengono resettati contanti non spesi, basi, lotti e inventario del server.',
      },
      {
        name: 'Jail Time (Anni di Prigione)',
        value: 'Non si aspetta in cella per ore reali: è un **contatore permanente** che sale al sequestro dei beni/denaro (**~1 anno ogni $500.000**, con cap di **40 anni** per server/giorno) o ripagando il debito al motel di Lenny.',
      },
      {
        name: 'Cosa sblocca (resta per sempre)',
        value: '• Fino a **20 spedizioni al mercato nero** di Lenny (5–1.000 anni).\n• **23 tatuaggi** / gradi di **Autorità**.\n• Sblocco chat (a 3 anni) e accesso a server di tier più alto.',
      },
    ],
  },
  lenny: {
    title: 'Albero di Lenny (Trade Laptop)',
    color: 0x0088cc,
    description: 'La progressione del mercato nero che sostituisce i classici alberi abilità.',
    fields: [
      {
        name: 'Contenuto dell\'albero',
        value: '**172 oggetti** divisi in **8 categorie**: Documenti, Veicoli, Costruzione, Armi, Arredi, Equipaggiamento, Produzione, Gadget.',
      },
      {
        name: 'Requisiti per sbloccare i nodi',
        value: '1. **Prezzo di ricerca** (pagamento unico).\n2. **Vendor Tier** (legato al livello della tua base/insediamento).\n3. **Anni di prigione richiesti** (nascosti dietro `?` finché non raggiungi la sentenza necessaria).',
      },
    ],
  },
  map: {
    title: 'Mappa di ROB RUN e Link Utili',
    color: 0x0088cc,
    description: 'Struttura del mondo di gioco e strumenti esterni affidabili della community.',
    fields: [
      {
        name: 'Deserto (10 Distretti)',
        value: '• **Livello III:** Highlands\n• **Livello II:** Rivertown, Fallrock, El Peso\n• **Livello I:** Dustbowl, Redstone, Fairfield, Rustvale, Loneford, Cascadas',
      },
      {
        name: 'Looty Bay (4 Quartieri su 3 Isole)',
        value: '• **Loraine Hills** (nord-ovest: ville/cottage)\n• **Sunny Beach** (sud-ovest: Grand Hotel)\n• **Palmside** (centro: Polizia & Art Gallery)\n• **Downtown** (est: Banca & negozi)',
      },
      {
        name: 'Hub Esterni & Link',
        value: `• **Hub:** Lenny's Motel, Sales Center, Prison\n• [Steam Ufficiale ROB RUN](${LINKS.steam})\n• [robrun.info (Database & Mappe)](${LINKS.robrunInfo})\n• [MetaForge ROB RUN (Mappe & Timer)](${LINKS.metaforge})`,
      },
    ],
  },
};

export const SITDOWN_CONFIG = {
  businessHoursUtc: [1, 5, 9, 13, 17, 21],
  businessDurationMinutes: 150,
  districtHoursUtc: {
    EU: 7,
    NA: 15,
  },
};

export const WEEKDAYS_IT = [
  'Domenica',
  'Lunedì',
  'Martedì',
  'Mercoledì',
  'Giovedì',
  'Venerdì',
  'Sabato',
];

export const STYLES = {
  napoletano: {
    id: 'napoletano',
    label: 'Napoletano NAPL',
    footer: 'Clan NAPL • Rob Run • Aizamm \'o bottino!',
    sosHeadline: '🚨 ALLARME RAID! UAGLIÙ, SVEGLIA!',
    sosSubtext: 'Stanno provando a sfondare la base! Chi è online si fiondi subito!',
    sosResolved: '✅ CESSATO ALLARME — Tutto sotto controllo, guagliù!',
    sitdownAlertTitle: '⏰ UAGLIÙ, TRA POCO APRE \'O SIT-DOWN!',
    wipeAlertTitle: '🚨 FEDERAL RAID IMMINENTE! LAVATE \'E SOLDI!',
    patchAlertTitle: '📰 NUOVA PATCH DI ROB RUN SU STEAM!',
    partyLabel: 'SQUADRA DA 3 (PARTY)',
    warLabel: 'CHIAMATA ALLE ARMI — GUERRA CLAN',
    joinSuccess: 'Grande! Ti ho segnato, preparati che scendiamo in campo!',
    leaveSuccess: 'Va bene, ti ho tolto dalla lista.',
    reserveSuccess: 'Ti ho messo in panchina come riserva!',
  },
  serio: {
    id: 'serio',
    label: 'Italiano Serio / Tecnico',
    footer: 'Clan NAPL • ROB RUN Tactical Bot',
    sosHeadline: '🚨 ALLARME RAID BASE ATTIVO',
    sosSubtext: 'Rilevato tentativo di raid. Tutti i membri disponibili rispondano subito.',
    sosResolved: '✅ ALLARME RAID RISOLTO',
    sitdownAlertTitle: '⏰ Apertura finestra Sit-Down imminente',
    wipeAlertTitle: '🚨 Wipe settimanale (Federal Raid) imminente',
    patchAlertTitle: '📰 Nuove Patch Notes ufficiali su Steam',
    partyLabel: 'PARTY (MAX 3 GIOCATORI)',
    warLabel: 'ROSTER GUERRA / SIT-DOWN',
    joinSuccess: 'Iscrizione confermata.',
    leaveSuccess: 'Sei stato rimosso dalla lista.',
    reserveSuccess: 'Sei stato inserito tra le riserve.',
  },
};

export function getStyle(styleName) {
  return STYLES[styleName] ?? STYLES.napoletano;
}
