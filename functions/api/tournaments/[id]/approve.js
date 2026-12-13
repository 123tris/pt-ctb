// POST /api/tournaments/:id/approve: an admin approves one that waits (see tournaments/api.js).
import { approve } from '../../../../tournaments/api.js';

export const onRequestPost = ({ request, env, params }) => approve(request, env, params.id);
