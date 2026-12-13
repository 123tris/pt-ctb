// POST /api/tournaments/:id/match/:n/answer: a player of the other team accepts the proposed time, or keeps the current one (see tournaments/api.js).
import { answerProposal } from '../../../../../../tournaments/api.js';

export const onRequestPost = ({ request, env, params }) => answerProposal(request, env, params.id, params.n);
