// GET /api/tournaments/:id: a tournament whole. PUT: its organiser changes the draft (see tournaments/api.js).
import { one, save } from '../../../../tournaments/api.js';

export const onRequestGet = ({ request, env, params }) => one(request, env, params.id);
export const onRequestPut = ({ request, env, params }) => save(request, env, params.id);
