// POST /api/tournaments/:id/team/remove: a captain takes back an invite, or removes a teammate (see tournaments/api.js).
import { teamRemove } from '../../../../../tournaments/api.js';

export const onRequestPost = ({ request, env, params }) => teamRemove(request, env, params.id);
