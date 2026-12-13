// POST /api/tournaments/:id/withdraw: leave: an entry, a team or an invite (see tournaments/api.js).
import { withdraw } from '../../../../tournaments/api.js';

export const onRequestPost = ({ request, env, params }) => withdraw(request, env, params.id);
