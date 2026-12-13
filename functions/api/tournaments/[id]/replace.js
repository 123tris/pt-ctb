// POST /api/tournaments/:id/replace: its organiser swaps one player for another (see tournaments/api.js).
import { replace } from '../../../../tournaments/api.js';

export const onRequestPost = ({ request, env, params }) => replace(request, env, params.id);
