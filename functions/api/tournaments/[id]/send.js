// POST /api/tournaments/:id/send: its organiser sends a draft for approval (see tournaments/api.js).
import { send } from '../../../../tournaments/api.js';

export const onRequestPost = ({ request, env, params }) => send(request, env, params.id);
