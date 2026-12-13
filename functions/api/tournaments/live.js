// POST /api/tournaments/live: for the bot, a lobby's state as it changes (see tournaments/api.js).
import { live } from '../../../tournaments/api.js';

export const onRequestPost = ({ request, env }) => live(request, env);
