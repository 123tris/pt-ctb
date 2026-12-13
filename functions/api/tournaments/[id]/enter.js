// POST /api/tournaments/:id/enter: enter alone (1v1, or teams that are drawn) (see tournaments/api.js).
import { enter } from '../../../../tournaments/api.js';

export const onRequestPost = ({ request, env, params }) => enter(request, env, params.id);
