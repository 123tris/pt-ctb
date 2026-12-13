// POST /api/tournaments/:id/return: an admin sends one that waits back to its organiser, with a note (see tournaments/api.js).
import { giveBack } from '../../../../tournaments/api.js';

export const onRequestPost = ({ request, env, params }) => giveBack(request, env, params.id);
