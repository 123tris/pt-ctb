// POST /api/tournaments/:id/dates: an admin moves when sign-ups close and each round's days (see tournaments/api.js).
import { dates } from '../../../../tournaments/api.js';

export const onRequestPost = ({ request, env, params }) => dates(request, env, params.id);
