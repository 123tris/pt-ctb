// GET /api/challenges/:id: a challenge with its standings, brought up to the site's data (see challenges/api.js).
import { one } from '../../../../challenges/api.js';

export const onRequestGet = ({ request, env, params }) => one(request, env, params.id);
