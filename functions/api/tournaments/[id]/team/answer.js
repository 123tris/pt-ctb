// POST /api/tournaments/:id/team/answer: accept or decline a team's invite (see tournaments/api.js).
import { teamAnswer } from '../../../../../tournaments/api.js';

export const onRequestPost = ({ request, env, params }) => teamAnswer(request, env, params.id);
