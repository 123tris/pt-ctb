// GET /api/regions: the region each player picked (see regions/api.js).
import { list } from '../../../regions/api.js';

export const onRequestGet = ({ request, env }) => list(request, env);
