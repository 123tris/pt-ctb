// POST /api/challenges/:id/cancel: its creator, or an admin, takes a challenge down (see challenges/api.js).
import { cancel } from '../../../../challenges/api.js';

export const onRequestPost = ({ request, env, params }) => cancel(request, env, params.id);
