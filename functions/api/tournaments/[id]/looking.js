// POST /api/tournaments/:id/looking: ask for a team, or stop asking (see tournaments/api.js).
import { looking } from '../../../../tournaments/api.js';

export const onRequestPost = ({ request, env, params }) => looking(request, env, params.id);
