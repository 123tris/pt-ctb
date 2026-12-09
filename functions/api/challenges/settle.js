// POST /api/challenges/settle: for the bot, settles the challenges with the oldest standings (see challenges/api.js).
import { settleSome } from '../../../challenges/api.js';

export const onRequestPost = ({ request, env }) => settleSome(request, env);
