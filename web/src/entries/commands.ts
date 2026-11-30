// /commands for the app's router: the bot's own list (commands.json), or the hand-written one when the data has
// none or it can't be read, as the old page does. No packs, so the old page never has to stand in. Also says where the
// bot's map links open in this browser (the `maplinks` cookie, maplinks/maplinks.js), which Settings switches.

import { page } from '../client/page.ts';
import { store } from '../client/boot.ts';
import { render, title, type CommandsFile, type Data } from '../views/commands.ts';
import { choiceOf } from '../../../maplinks/maplinks.js';

/** commands.json when the export lists it, or null: the bot writes it on start, so older data has none. */
async function commandsFile(): Promise<CommandsFile | null> {
  try {
    if (await store.hasJson('commands.json')) return await store.json<CommandsFile>('commands.json');
  } catch { /* the hand-written list */ }
  return null;
}

export default page<Data>({
  old: 'commands',
  load: async () => ({ file: await commandsFile(), mapLinks: choiceOf(document.cookie) === 'osu' ? 'osu' : 'ptcatch' }),
  title: ctx => title(ctx),
  render: (ctx, data) => render(ctx, data),
});
