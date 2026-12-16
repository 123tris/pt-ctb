// The Settings page (/settings, linked from the footer, the Help menu and the You menu): two groups. This browser's own
// settings, Map links first (most visitors come from the bot's !maplinks): where the bot's map links open (the
// `maplinks` cookie, which only the server sets: maplinks/maplinks.js), the language (client/i18n.ts), the song
// previews' volume (client/preview.ts), motion (client/ui.ts, and index.html before the first paint) and usage counting
// (the privacy page's switch, views/privacy.ts). Then the osu! account: the sign-in, with the player's region, which
// the site keeps (client/regions.ts), the snipe shield (client/you.ts, client/bananas.ts), which the bot keeps, and
// what's kept on the account for the bot as well as here (client/account.ts): how it draws your score cards and whether
// it DMs you receipts. Signed in, map links are kept on the account too, so every browser you sign in on follows them.
//
// Each setting is its heading, its control and at most one note; a choice is a radio group drawn as the toggle buttons
// (DESIGN.md §9), the checked one pressed. Beside each heading, "Saved." shows for a moment after a change
// (settings.mount.ts saved()).
//
// All of it is the browser's to say, so the entry reads it and passes it in: render() stays pure. settings.mount.ts
// wires the controls.

import { html, raw, type Safe, type Value } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { LANGS, AUTO_LANG, type Lang } from '../kernel/i18n.ts';
import { pageHead } from '../ui/page.ts';
import { playerLink, type Players } from '../ui/players.ts';
import { signInButton, shieldButton, shieldNote } from '../ui/bananas.ts';
import { regionOptions } from '../ui/regions.ts';
import { browserSection, type Block } from './privacy.ts';
import type { AccountSettings } from '../client/account.ts';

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
  /** Their region's code, '' when they picked none; null where the site keeps no regions (regions/api.js). */
  region: string | null;
  /** Their region is the starting one from their osu!world profile, which they haven't picked here themself. */
  regionImported?: boolean;
  /** What's kept on their osu! account (client/account.ts), or null when it can't be read (no Bananas on this copy). */
  settings?: AccountSettings | null;
}

export interface Data {
  mapLinks: MapLinks;
  /** The language picked in this browser, or null to follow the browser's. */
  lang: Lang | null;
  /** The browser's language as the site takes it now: what "Same as my browser" shows (client/i18n.ts). */
  browserLang: Lang;
  /** The song previews' volume, 0 to 1. */
  volume: number;
  motion: Motion;
  /** Whether the device asks for reduced motion now: what "Follow my device" does. */
  deviceReduced: boolean;
  /** Who's signed in, or null when nobody is. */
  account: Account | null;
  /** Whether "Sign in with osu!" works on this address (client/bananas.ts signInHere()). */
  signInHere: boolean;
  /** Why nothing is counted in this browser, or '' when it is (client/track.ts trackingBlock()). */
  block: Block;
}

export const title = ({ t }: Ctx) => t('Settings');

/**
 * A setting's heading (`id`-h), and the "Saved." beside it that settings.mount.ts saved() shows for a moment after a
 * change. Hidden from screen readers, which hear it through the live region instead.
 */
const heading = ({ t }: Ctx, id: string, text: string): Safe =>
  html`<h3 id="${id}-h">${text}</h3><span class="saved" aria-hidden="true">${t('Saved.')}</span>`;

/**
 * One choice of a radio group (`name`), drawn as a toggle button and checked while it's `current`. `track` is its name
 * in the usage counts, in English whatever the page's language (client/track.ts reads data-track), as the buttons
 * before it were counted. The label is one piece, so the button's gap (for the ✓) stays out of it.
 */
const choice = (name: string, value: string, label: Value, current: string, track: string): Safe =>
  html`<label class="choice"><input type="radio" name="${name}" value="${value}" data-track="${track}"${value === current ? raw(' checked') : ''}><span class="btn btn-small"><span>${label}</span></span></label>`;

/** A language named in itself, as the EN / PT buttons name them, marked as that language for screen readers. */
const ownName = (code: Lang): Safe => html`<span lang="${code === 'pt' ? 'pt-PT' : 'en'}">${LANGS[code]}</span>`;

/** A volume as the readout says it: "50%", or "Off" at 0. */
export const percent = ({ t, fmt }: Ctx, n: number): string => (n > 0 ? `${fmt.num(n)}%` : t('Off'));

/**
 * Where the bot's map links open. Switching asks the server, which keeps the cookie (settings.mount.ts). The group's
 * name is its heading and the "Open on" beside the choices.
 */
function mapLinks(ctx: Ctx, current: MapLinks, onAccount: boolean): Safe {
  const { t, th } = ctx;
  return html`<fieldset class="setting" id="map-links" aria-labelledby="map-links-h map-links-on">
    <legend>${heading(ctx, 'map-links', t('Map links'))}</legend>
    <div class="choices">
      <span class="chips-label" id="map-links-on" aria-hidden="true">${t('Open on')}</span>
      ${choice('map-links', 'ptcatch', 'PT Catch', current, 'PT Catch')}
      ${choice('map-links', 'osu', 'osu!', current, 'osu!')}
    </div>
    <p class="small faint">${onAccount
      ? th('A map this site has nothing on always opens on osu!. It’s kept on your osu! account: every browser you sign in on follows it, and {cmd} in Discord changes it too.', { cmd: html`<span class="kbd">!maplinks</span>` })
      : th('A map this site has nothing on always opens on osu!. The choice stays in the browser it was made in: on your phone, type {cmd} in Discord and open its link from there.', { cmd: html`<span class="kbd">!maplinks</span>` })}</p>
  </fieldset>`;
}

/** How the bot draws your score cards in Discord (!scorestyle), kept on the account: classic until you pick. */
function scoreStyle(ctx: Ctx, current: string): Safe {
  const { t, th } = ctx;
  return html`<fieldset class="setting" id="score-style">
    <legend>${heading(ctx, 'score-style', t('Score cards'))}</legend>
    <div class="choices">
      ${choice('score-style', 'classic', t('Classic'), current, 'Classic cards')}
      ${choice('score-style', 'bathbot', 'Bathbot', current, 'Bathbot cards')}
      ${choice('score-style', 'sleek', 'Sleek', current, 'Sleek cards')}
    </div>
    <p class="small faint">${th('How the bot draws your score cards in Discord, as {cmd} sets it.', { cmd: html`<span class="kbd">!scorestyle</span>` })}</p>
  </fieldset>`;
}

/** Whether the bot DMs you once it has handled what you sent from the site (!receipts): a switch, on until turned off. */
function receipts(ctx: Ctx, on: boolean): Safe {
  const { t } = ctx;
  return html`<section class="setting" id="receipts">
    ${heading(ctx, 'receipts', t('Receipts'))}
    <div class="btn-row"><button class="btn btn-small" type="button" id="receipts-switch" role="switch" aria-checked="${on ? 'true' : 'false'}" aria-describedby="receipts-note" data-track="Receipts">${t('DMs from the bot')}<span class="switch-state" aria-hidden="true">${on ? t('On') : t('Off')}</span></button></div>
    <p class="small faint" id="receipts-note" aria-live="polite">${t('Once the bot has handled a tip, a purchase or a bounty you sent from here, it tells you in Discord: done, or not done and why.')}</p>
  </section>`;
}

/** The language: English, Português, or the browser's, with the one that is now. */
function language(ctx: Ctx, picked: Lang | null, browser: Lang): Safe {
  const { t, th } = ctx;
  const current = picked ?? AUTO_LANG;
  return html`<fieldset class="setting" id="language">
    <legend>${heading(ctx, 'language', t('Language'))}</legend>
    <div class="choices">
      ${choice('language', 'en', ownName('en'), current, 'English')}
      ${choice('language', 'pt', ownName('pt'), current, 'Português')}
      ${choice('language', AUTO_LANG, th('Same as my browser ({lang})', { lang: ownName(browser) }), current, 'Same as my browser')}
    </div>
  </fieldset>`;
}

/**
 * The song previews' volume: the star filter's slider (DESIGN.md §9) with one thumb, read out beside it, and a Listen
 * button to hear it, which plays the map of the week's clip once settings.mount.ts knows its set.
 */
function previews(ctx: Ctx, volume: number): Safe {
  const { t } = ctx;
  const n = Math.round(volume * 100);
  return html`<section class="setting" id="previews">
    ${heading(ctx, 'previews', t('Song previews'))}
    <div class="setting-row">
      <label class="chips-label" for="preview-volume">${t('Volume')}</label>
      <div class="range range-one" style="--hi:${n}%">
        <div class="range-track"><div class="range-fill"></div></div>
        <input type="range" id="preview-volume" min="0" max="100" step="5" value="${n}" aria-valuetext="${percent(ctx, n)}">
      </div>
      <span class="range-out on" id="preview-volume-out" aria-hidden="true">${percent(ctx, n)}</span>
      <button class="btn btn-small preview-btn" type="button" id="preview-try" aria-pressed="false" title="${t('Plays osu!’s 10-second preview of the song')}" disabled>${t('Listen')}</button>
    </div>
  </section>`;
}

/** Motion: the device's reduced-motion setting, saying what it asks for now, or Reduce whatever the device says. */
function motion(ctx: Ctx, picked: Motion, deviceReduced: boolean): Safe {
  const { t } = ctx;
  const current = picked ?? 'device';
  return html`<fieldset class="setting" id="motion">
    <legend>${heading(ctx, 'motion', t('Motion'))}</legend>
    <div class="choices">
      ${choice('motion', 'device', deviceReduced ? t('Follow my device (reduced)') : t('Follow my device (normal)'), current, 'Follow my device')}
      ${choice('motion', 'reduce', t('Reduce'), current, 'Reduce')}
    </div>
  </fieldset>`;
}

/**
 * Usage counting: the privacy page's switch (browserSection()), under its own heading, with the way to what's
 * recorded. settings.mount.ts draws it again after each click, as the privacy page does.
 */
export const countingSection = (ctx: Ctx, block: Block, said = ''): Safe =>
  browserSection(ctx, block, said, { heading: ctx.t('Usage counting'), level: 3, more: html`<a href="/privacy">${ctx.t('What’s recorded')}</a>`, small: true });

/**
 * The player's region: one of the list, or none. A change is kept at once (settings.mount.ts), and what went wrong
 * with one shows under the picker. One that came from osu!world says so, until the player picks here.
 */
function region(ctx: Ctx, current: string, imported: boolean): Safe {
  const { t, th } = ctx;
  return html`<section class="setting" id="region">
      ${heading(ctx, 'region', t('Region'))}
      <div><select class="select" id="region-pick" aria-labelledby="region-h" aria-describedby="region-note" data-was="${current}">
        ${regionOptions(ctx, current, t('Not set'))}
      </select></div>
      <p class="small faint" id="region-note">${t('Where in Portugal you’re from. It shows on your profile, where anyone can see it, and puts you on your region’s leaderboard.')}${current && imported
        ? html` <span id="region-from">${th('This one comes from your {site} profile: change it here if it’s wrong.', { site: html`<a href="https://osuworld.octo.moe/" target="_blank" rel="noopener">osu!world</a>` })}</span>` : ''}</p>
      <p class="shop-error" id="region-error" role="alert" hidden></p>
    </section>`;
}

/**
 * The osu! account: who you are and Sign out, your region where the site keeps them, plus the snipe shield once your
 * wallet is signed in; signed out, the sign-in button where it works, else where it does.
 */
function account(ctx: Ctx, who: Account | null, signInHere: boolean): Safe {
  const { t } = ctx;
  if (!who) {
    return html`<section class="section settings-group" id="account">
    <h2>${t('osu! account')}</h2>
    <p>${signInButton(ctx, signInHere)}</p>
  </section>`;
  }
  return html`<section class="section settings-group" id="account">
    <h2>${t('osu! account')}</h2>
    <div class="setting-row">
      ${who.players && who.row >= 0 ? playerLink(ctx, who.players, who.row, 'avatar-md') : html`<span class="muted">${t('Signed in with osu! in this browser.')}</span>`}
      <button class="btn btn-small" type="button" data-signout>${t('Sign out')}</button>
    </div>
    ${who.region === null ? '' : region(ctx, who.region, Boolean(who.regionImported))}
    ${who.shield === null ? '' : html`<div class="btn-row">${shieldButton(ctx, who.shield)}</div>
    ${shieldNote(ctx)}`}
    ${who.settings ? html`${scoreStyle(ctx, who.settings.scoreStyle ?? 'classic')}${receipts(ctx, who.settings.receipts !== 'off')}` : ''}
  </section>`;
}

export function render(ctx: Ctx, data: Data): Safe {
  const { t } = ctx;
  return html`
    ${pageHead({ title: title(ctx) })}
    <section class="section settings-group" id="browser">
      <h2>${t('In this browser')}</h2>
      ${mapLinks(ctx, data.mapLinks, Boolean(data.account?.settings))}
      ${language(ctx, data.lang, data.browserLang)}
      ${previews(ctx, data.volume)}
      ${motion(ctx, data.motion, data.deviceReduced)}
      <section class="setting" id="counting">${countingSection(ctx, data.block)}</section>
    </section>
    ${account(ctx, data.account, data.signInHere)}
  `;
}
