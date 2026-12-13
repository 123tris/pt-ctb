// POST /api/tournaments/:id/close: its organiser or an admin closes sign-ups and draws the bracket (see tournaments/api.js).
import { close } from '../../../../tournaments/api.js';

export const onRequestPost = ({ request, env, params }) => close(request, env, params.id);
