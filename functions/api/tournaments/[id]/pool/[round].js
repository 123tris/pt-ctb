// PUT /api/tournaments/:id/pool/:round: its organiser saves a round's maps, a pool or rolled settings (see tournaments/api.js).
import { savePool } from '../../../../../tournaments/api.js';

export const onRequestPut = ({ request, env, params }) => savePool(request, env, params.id, params.round);
