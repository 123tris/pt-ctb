// POST /api/tournaments/result: for the bot, a match started, ended, was forfeited or given up (see tournaments/api.js).
import { result } from '../../../tournaments/api.js';

export const onRequestPost = ({ request, env }) => result(request, env);
