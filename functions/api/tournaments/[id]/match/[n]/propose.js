// POST /api/tournaments/:id/match/:n/propose: a player of either team proposes a time (see tournaments/api.js).
import { propose } from '../../../../../../tournaments/api.js';

export const onRequestPost = ({ request, env, params }) => propose(request, env, params.id, params.n);
