// GET /api/clock: when the bot last looked and when it looks next (see economy/api.js).
import { botClock } from '../../economy/api.js';

export const onRequestGet = ({ request, env }) => botClock(request, env);
