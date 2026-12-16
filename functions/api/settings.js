// GET and POST /api/settings: the settings a player keeps on their osu! account (see economy/api.js).
import { settingsGet, settingsPost } from '../../economy/api.js';

export const onRequestGet = ({ request, env }) => settingsGet(request, env);
export const onRequestPost = ({ request, env }) => settingsPost(request, env);
