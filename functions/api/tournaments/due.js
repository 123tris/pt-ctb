// GET /api/tournaments/due: for the bot, the matches starting soon and the ones it has open (see tournaments/api.js).
import { due } from '../../../tournaments/api.js';

export const onRequestGet = ({ request, env }) => due(request, env);
