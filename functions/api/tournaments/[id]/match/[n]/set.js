// POST /api/tournaments/:id/match/:n/set: its organiser or an admin sets a match's time, or its result (see tournaments/api.js).
import { setMatch } from '../../../../../../tournaments/api.js';

export const onRequestPost = ({ request, env, params }) => setMatch(request, env, params.id, params.n);
