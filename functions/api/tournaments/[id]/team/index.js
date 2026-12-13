// POST /api/tournaments/:id/team: start a team (see tournaments/api.js).
import { team } from '../../../../../tournaments/api.js';

export const onRequestPost = ({ request, env, params }) => team(request, env, params.id);
