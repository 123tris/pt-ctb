// The Settings page (/settings, linked from the footer, the Help menu and the You menu): this browser's own settings,
// each a section with its heading, its control and at most one note. Where the bot's map links open (the `maplinks`
// cookie, which only the server sets: maplinks/maplinks.js), the language (client/i18n.ts), the song previews' volume
// (client/preview.ts), motion (client/ui.ts, and index.html before the first paint), the osu! sign-in with the snipe
// shield (client/you.ts, client/bananas.ts), and usage counting (the privacy page's switch, views/privacy.ts).
//
// All of it is the browser's to say, so the entry reads it and passes it in: render() stays pure. settings.mount.ts
// wires the controls.

import { html, raw, type Safe } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { LANGS, AUTO_LANG, type Lang } from '../kernel/i18n.ts';
import { pageHead } from '../ui/page.ts';
import { playerLink, type Players } from '../ui/players.ts';
import { signInButton, shieldButton, shieldNote } from '../ui/bananas.ts';
import { browserSection, type Block } from './privacy.ts';

/** Where the bot's map links open: the map's page here, or osu!'s (maplinks/maplinks.js CHOICES). */
export type MapLinks = 'ptcatch' | 'osu';

/** Motion: 'reduce', or null to follow the device's reduced-motion setting. */
export type Motion = 'reduce' | null;

/** Who's signed in with osu! in this browser (ctx.me), as Settings shows them. */
export interface Account {
  /** The players (the top bar's, client/players.ts) and the visitor's row in them; -1 when they can't be shown. */
  players: Players | null;
  row: number;
  /** Their snipe shield, on or off, once their wallet is signed in (economy.json); null without one. */
  shield: boolean | null;
}

export interface Data {
  mapLinks: MapLinks;
  /** The language picked in this browser, or null to follow the browser's. */
  lang: Lang | null;
  /** The song previews' volume, 0 to 1. */
  volume: number;
  motion: Motion;
  /** Who's signed in, or null when nobody is. */
  account: Account | null;
  /** Whether "Sign in with osu!" works on this address (client/bananas.ts signInHere()). */
  signInHere: boolean;
  /** Why nothing is counted in this browser, or '' when it is (client/track.ts trackingBlock()). */
  block: Block;
}

export const title = ({ t }: Ctx) => t('Settings');

/** A choice in a group of toggle buttons: pressed while it's the current one. settings.mount.ts reads `data-<attr>`. */
const choice = (attr: string, value: string, label: string, current: string, lang = ''): Safe =>
  html`<button class="btn btn-small" type="button" data-${raw(attr)}="${value}"${lang ? html` lang="${lang}"` : ''} aria-pressed="${String(value === current)}">${label}</button>`;

/** A volume as the readout says it: "50%". */
export const percent = ({ fmt }: Ctx, n: number): string => `${fmt.num(n)}%`;

/** Where the bot's map links open. Switching goes through the server (settings.mount.ts), which keeps the cookie. */
function mapLinks(ctx: Ctx, current: MapLinks): Safe {
  const { t, th } = ctx;
  return html`<section class="section setting" id="map-links">
    <h2 id="map-links-h">${t('Map links')}</h2>
    <div class="btn-row" role="group" aria-labelledby="map-links-h map-links-on">
      <span class="chips-label" id="map-links-on" aria-hidden="true">${t('Open on')}</span>
      ${choice('links', 'ptcatch', 'PT Catch', current)}
      ${choice('links', 'osu', 'osu!', current)}
    </div>
    <p class="small faint">${th('A map this site has nothing on always opens on osu!. The choice stays in the browser it was made in: on your phone, type {cmd} in Discord and open its link from there.', { cmd: html`<span class="kbd">!maplinks</span>` })}</p>
  </section>`;
}

/** The language: each named in itself, as the EN / PT buttons name them, or the browser's. */
function language(ctx: Ctx, picked: Lang | null): Safe {
  const { t } = ctx;
  const current = picked ?? AUTO_LANG;
  return html`<section class="section setting" id="language">
    <h2 id="language-h">${t('Language')}</h2>
    <div class="btn-row" role="group" aria-labelledby="language-h">
      ${choice('language', 'en', LANGS.en, current, 'en')}
      ${choice('language', 'pt', LANGS.pt, current, 'pt-PT')}
      ${choice('language', AUTO_LANG, t('Same as my browser'), current)}
    </div>
  </section>`;
}

/** The song previews' volume: the star filter's slider (DESIGN.md §9) with one thumb, read out beside it. */
function previews(ctx: Ctx, volume: number): Safe {
  const { t } = ctx;
  const n = Math.round(volume * 100);
  return html`<section class="section setting" id="previews">
    <h2>${t('Song previews')}</h2>
    <div class="setting-row">
      <label class="chips-label" for="preview-volume">${t('Volume')}</label>
      <div class="range range-one" style="--hi:${n}%">
        <div class="range-track"><div class="range-fill"></div></div>
        <input type="range" id="preview-volume" min="0" max="100" step="5" value="${n}" aria-valuetext="${percent(ctx, n)}">
      </div>
      <span class="range-out on" id="preview-volume-out">${percent(ctx, n)}</span>
    </div>
  </section>`;
}

/** Motion: the device's reduced-motion setting, or Reduce whatever the device says. */
function motion(ctx: Ctx, picked: Motion): Safe {
  const { t } = ctx;
  const current = picked ?? 'device';
  return html`<section class="section setting" id="motion">
    <h2 id="motion-h">${t('Motion')}</h2>
    <div class="btn-row" role="group" aria-labelledby="motion-h">
      ${choice('motion-pick', 'device', t('Follow my device'), current)}
      ${choice('motion-pick', 'reduce', t('Reduce'), current)}
    </div>
  </section>`;
}

/**
 * The osu! sign-in: who you are and Sign out, plus the snipe shield once your wallet is signed in; signed out, the
 * sign-in button where it works, else where it does.
 */
function account(ctx: Ctx, who: Account | null, signInHere: boolean): Safe {
  const { t } = ctx;
  if (!who) {
    return html`<section class="section setting" id="account">
    <h2>${t('osu! account')}</h2>
    <p>${signInButton(ctx, signInHere)}</p>
  </section>`;
  }
  return html`<section class="section setting" id="account">
    <h2>${t('osu! account')}</h2>
    <div class="setting-row">
      ${who.players && who.row >= 0 ? playerLink(ctx, who.players, who.row, 'avatar-md') : html`<span class="muted">${t('Signed in with osu! in this browser.')}</span>`}
      <button class="btn btn-small" type="button" data-signout>${t('Sign out')}</button>
    </div>
    ${who.shield === null ? '' : html`<div class="btn-row">${shieldButton(ctx, who.shield)}</div>
    ${shieldNote(ctx)}`}
  </section>`;
}

/**
 * Usage counting: the privacy page's switch (browserSection()), under its own heading, with the way to what's
 * recorded. settings.mount.ts draws it again after each click, as the privacy page does.
 */
export const countingSection = (ctx: Ctx, block: Block, said = ''): Safe =>
  browserSection(ctx, block, said, { heading: ctx.t('Usage counting'), more: html`<a href="/privacy">${ctx.t('What’s recorded')}</a>`, small: true });

export function render(ctx: Ctx, data: Data): Safe {
  return html`
    ${pageHead({ title: title(ctx) })}
    ${mapLinks(ctx, data.mapLinks)}
    ${language(ctx, data.lang)}
    ${previews(ctx, data.volume)}
    ${motion(ctx, data.motion)}
    ${account(ctx, data.account, data.signInHere)}
    <section class="section setting" id="counting">${countingSection(ctx, data.block)}</section>
  `;
}
