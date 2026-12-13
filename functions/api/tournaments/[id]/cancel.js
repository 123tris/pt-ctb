// POST /api/tournaments/:id/cancel: its organiser or an admin calls it off; a draft is deleted (see tournaments/api.js).
import { cancel } from '../../../../tournaments/api.js';

export const onRequestPost = ({ request, env, params }) => cancel(request, env, params.id);
