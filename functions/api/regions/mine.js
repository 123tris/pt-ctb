// PUT /api/regions/mine: the signed-in player picks their region, or none (see regions/api.js).
import { setMine } from '../../../regions/api.js';

export const onRequestPut = ({ request, env }) => setMine(request, env);
