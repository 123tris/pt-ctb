// A map on its own page: the same view as beside the list, with room for every score. Where a link from Discord lands.

import { html } from '../html.js';
import { mapView } from '../mapview.js';

export async function page({ id }) {
  const view = await mapView(id, { page: true });
  return { title: view.title, html: html`<div class="wrap map-page">${view.html}</div>` };
}
