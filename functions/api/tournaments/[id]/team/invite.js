// POST /api/tournaments/:id/team/invite: a captain invites a player (see tournaments/api.js).
import { teamInvite } from '../../../../../tournaments/api.js';

export const onRequestPost = ({ request, env, params }) => teamInvite(request, env, params.id);
