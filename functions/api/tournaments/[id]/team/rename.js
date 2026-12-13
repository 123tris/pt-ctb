// POST /api/tournaments/:id/team/rename: its captain, or an admin, renames a team (see tournaments/api.js).
import { teamRename } from '../../../../../tournaments/api.js';

export const onRequestPost = ({ request, env, params }) => teamRename(request, env, params.id);
