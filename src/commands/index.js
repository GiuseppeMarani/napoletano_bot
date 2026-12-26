import * as setup from './setup.js';
import * as raid from './raid.js';
import * as timer from './timer.js';
import * as sos from './sos.js';
import * as clan from './clan.js';
import * as party from './party.js';
import * as guerra from './guerra.js';
import * as guida from './guida.js';
import * as stato from './stato.js';
import * as chiedi from './chiedi.js';
import * as voce from './voce.js';
import * as dm from './dm.js';
import * as hub from './hub.js';
import * as scanner from './scanner.js';
import * as whatsapp from './whatsapp.js';
import * as aiuto from './aiuto.js';

export const commands = [
  setup,
  raid,
  timer,
  sos,
  clan,
  party,
  guerra,
  guida,
  stato,
  chiedi,
  voce,
  dm,
  hub,
  scanner,
  whatsapp,
  aiuto,
];

export const commandsByName = new Map(commands.map((cmd) => [cmd.data.name, cmd]));
