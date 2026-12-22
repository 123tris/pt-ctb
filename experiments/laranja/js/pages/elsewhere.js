// What this experiment leaves to the real site, said plainly, with the way there.

import { html } from '../html.js';

const REST = [['Games', 'Quizzes and daily games', '/games'], ['Top 10', 'The best plays by mod', '/top10'], ['Records', 'Longest, hardest, first', '/records'], ['Tournaments', 'Brackets run by the bot', '/tournaments'], ['pp calculator', 'What a play would be worth', '/calculator'], ['Shop', 'What Bananas buy', '/shop'], ['How to join', 'Getting on the leaderboards', '/join'], ['Glossary', 'The words, explained', '/glossary']];

export async function page({ url }) {
  const lost = url.pathname !== '/elsewhere';
  return {
    title: lost ? 'Not in the experiment' : 'The rest of the site',
    html: html`<div class="band"><div class="wrap page-head else-head"><h1>${lost ? 'That page isn’t in this experiment' : 'The rest of the site'}</h1>
        <p>This experiment covers choosing a map, the rankings, players, challenges and activity. Everything else is on the real site.</p>
        ${lost ? html`<a class="btn main" href="https://ptcatch.com${url.pathname}${url.search}">Open it on ptcatch.com</a>` : ''}</div></div>
      <div class="wrap"><ul class="else">${REST.map(([label, what, path]) => html`<li><a href="https://ptcatch.com${path}" target="_blank" rel="noopener"><b>${label}</b><span>${what}</span></a></li>`)}</ul></div>`,
  };
}
