// POST /api/tournaments/:id/seeds: its organiser sets the order of the seeds by hand (see tournaments/api.js).
import { seeds } from '../../../../tournaments/api.js';

export const onRequestPost = ({ request, env, params }) => seeds(request, env, params.id);
