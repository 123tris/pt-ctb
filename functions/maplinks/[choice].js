// /maplinks/<osu|ptcatch>: where the bot's map links take this browser (maplinks/maplinks.js). A GET is a link followed:
// from a map page the first time a bot link lands there (?map=<id>), or the bot's !maplinks; it keeps the choice and
// shows it. A POST is the Settings page switching in place: it keeps the choice and answers 204.
import { chooseLinks } from '../../maplinks/maplinks.js';

export const onRequestGet = ({ request, params }) => chooseLinks(request, params.choice);
export const onRequestPost = onRequestGet;
