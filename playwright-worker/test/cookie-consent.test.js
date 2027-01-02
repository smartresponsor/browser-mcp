import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from '@playwright/test';
import { assertCookieAuthorization, bindCookieRejectControl } from '../src/cookie-consent.js';
import { classifyHumanBoundary } from '../src/human-boundary.js';

const approved = { approved: true, cookieConsentAction: 'reject_optional', expectedTargetId: 'A'.repeat(32),
  expectedPageRevision: 'b'.repeat(64), expectedFormRevision: 'c'.repeat(64), expectedUrl: 'https://example.invalid/fixture' };
test('cookie action requires explicit authorization, exact target URL and revisions; never generic click', () => {
  assert.doesNotThrow(() => assertCookieAuthorization(approved));
  for (const change of [{approved:false},{cookieConsentAction:'accept_all'},{expectedTargetId:undefined},
    {expectedUrl:undefined},{expectedUrl:'http://user:password@example.invalid/'},{expectedUrl:'file:///tmp/test'},{expectedOutcome:{}},{expectedPageRevision:undefined},{expectedFormRevision:undefined},
    {selector:'#accept'},{text:'Reject all'},{nth:0}]) {
    assert.throws(() => assertCookieAuthorization({...approved,...change}), {webStatus:'WEB_APPROVAL_REQUIRED'});
  }
});
test('consent detection preserves CAPTCHA and recognizes necessary-only prompt', () => {
  const consentText = 'We use optional cookies. Necessary cookies only';
  assert.equal(classifyHumanBoundary({text:consentText,consentText}).type,'consent_required');
  assert.equal(classifyHumanBoundary({text:'Verify you are human',consentText}).type,'captcha');
  assert.equal(classifyHumanBoundary({text:'Enter verification code',consentText}).type,'two_factor');
});
test('isolated browser: reject optional cookies exactly once, deny ambiguous or unrelated controls', {timeout:30000}, async t => {
  const channel = process.env.CONSOLE_WORKER_SMOKE_CHANNEL || 'msedge';
  assert.ok(['msedge','chromium'].includes(channel));
  const browser = await chromium.launch({channel,headless:true});
  t.after(() => browser.close());
  const page = await browser.newPage();
  const dialog = content => '<section id="cookie-banner" role="dialog"><p>Cookies: optional advertising and necessary cookies.</p>'+content+'</section>';
  await page.setContent(dialog('<button id="reject">Reject all cookies</button><button id="accept">Accept all</button>')+
    '<script>window.rejected=0;window.accepted=0;document.querySelector("#reject").onclick=()=>{window.rejected++;document.querySelector("#cookie-banner").remove()};document.querySelector("#accept").onclick=()=>window.accepted++;</script>');
  let control = await bindCookieRejectControl(page);
  try {
    await control.revalidate();
    await control.click();
    await control.verifyDismissed();
    assert.deepEqual(await page.evaluate(() => [window.rejected,window.accepted]), [1,0]);
  } finally { await control.dispose(); }
  await assert.rejects(bindCookieRejectControl(page), {webStatus:'WEB_COOKIE_ACTION_REQUIRED'});
  for (const html of [
    dialog('<button>Accept all</button>'),
    dialog('<button>Reject all</button><button>Reject optional cookies</button>'),
    '<section role="dialog">Reject a job application <button>Reject all</button></section>',
    dialog('<form><button>Reject all</button></form>'),
    dialog('<button disabled>Reject all</button>'),
    dialog('<button style="opacity:0">Reject all</button>'),
    dialog('<div inert><button>Reject all</button></div>'),
    dialog('<button aria-label="Accept all">Reject all</button>'),
    dialog('<iframe></iframe><button>Reject all</button>'),
  ]) {
    await page.setContent(html);
    await assert.rejects(bindCookieRejectControl(page), {webStatus:'WEB_COOKIE_ACTION_REQUIRED'});
  }
  await page.setContent(dialog('<button id="reject">Necessary cookies only</button>'));
  control = await bindCookieRejectControl(page);
  try {
    await page.locator('#reject').evaluate(node => {node.textContent='Accept all'});
    await assert.rejects(control.revalidate(), {webStatus:'WEB_COOKIE_ACTION_REQUIRED'});
  } finally {await control.dispose();}
  await page.setContent(dialog('<button id="reject">Reject all</button>'));
  control=await bindCookieRejectControl(page);
  try {
    await page.locator('#reject').evaluate(node => node.replaceWith(node.cloneNode(true)));
    await assert.rejects(control.revalidate(), {webStatus:'WEB_COOKIE_ACTION_REQUIRED'});
  } finally {await control.dispose();}
});
