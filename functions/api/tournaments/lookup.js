// POST /api/tournaments/lookup: maps for a pool, by beatmap id (see tournaments/api.js).
import { lookup } from '../../../tournaments/api.js';

export const onRequestPost = ({ request, env }) => lookup(request, env);
