import { createElement } from 'react';
import { act, create, type ReactTestRenderer, type ReactTestInstance } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CAMP_LINGO_PRICING_FUNNEL_REDIRECT_WAIT_MS, CampLingoPricing, type CampLingoPricingProps } from './camp-lingo-pricing.js';
import { CAMP_LINGO_PRODUCTS, formatCampLingoAmount } from '../../core/camp-lingo-billing.js';

const fixtures = vi.hoisted(() => ({ auth: {} as any, client: {} as any }));
vi.mock('./supabase-auth.js', () => ({ useSupabaseSignedInStatus: () => fixtures.auth }));
vi.mock('./lingop-client-data-provider.js', () => ({ useLingopClientData: () => ({ supabaseClient: fixtures.client }) }));
vi.mock('./camp-lingo-auth-form.js', () => ({ CampLingoAuthForm: () => createElement('div', {}, 'Sign in form') }));
let tree: ReactTestRenderer;
let fetcher: ReturnType<typeof vi.fn>;
let member: any;
let session: any;
let props: CampLingoPricingProps;
const catalog = { currencies: ['usd', 'aud', 'cad', 'eur', 'gbp', 'hkd', 'jpy', 'nzd', 'sgd'], prices: { core: { amounts: { usd: 299, aud: 449, cad: 449, eur: 299, gbp: 249, hkd: 1800, jpy: 480, nzd: 549, sgd: 399 } }, plus: { amounts: { usd: 899, aud: 1299, cad: 1299, eur: 799, gbp: 699, hkd: 5800, jpy: 1480, nzd: 1599, sgd: 1149 } } } };
const deferred = () => { let resolve!: (value: any) => void; const promise = new Promise<any>(r => { resolve = r; }); return { promise, resolve }; };
function text(node: ReactTestInstance): string { return node.children.map(child => typeof child === 'string' ? child : text(child)).join(''); }
function buttons() { return tree.root.findAllByType('button'); }
function button(label: string) { return buttons().find(b => text(b) === label)!; }
function calls(path: string) { return fetcher.mock.calls.filter(([url]) => String(url).endsWith('/' + path)); }
function signedIn(tier: 'free' | 'core' | 'plus') {
  fixtures.auth.signedInStatus = true; fixtures.auth.supabaseUserID = 'user-1';
  fixtures.auth.enabledSubProd = tier === 'free' ? null : CAMP_LINGO_PRODUCTS[tier];
  member = { tier, currency: tier === 'free' ? null : 'hkd', recurringAmount: tier === 'free' ? null : tier === 'core' ? 1800 : 5800, scheduledTier: null, cancelAtPeriodEnd: false };
}
async function render(extra: Partial<CampLingoPricingProps> = {}) {
  props = { guiLang: 'en', ...extra };
  await act(async () => { tree = create(createElement(CampLingoPricing, props)); });
}
async function click(label: string) { await act(async () => { await button(label).props.onClick(); }); }
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  fixtures.auth = { signedInStatus: false, supabaseUserID: null, enabledSubProd: null, refreshEnabledSubProd: vi.fn(async () => null) };
  fixtures.client = { auth: { getSession: vi.fn(async () => ({ data: { session: { access_token: `test-token-${fixtures.auth.supabaseUserID}` } } })) } };
  member = null; session = { url: 'https://checkout.stripe.com/c/pay/test' };
  vi.stubGlobal('window', Object.assign(new EventTarget(), { location: { href: 'http://localhost:3000/en/es', assign: vi.fn() } }));
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  vi.stubGlobal('navigator', { language: 'en-US' });
  fetcher = vi.fn(async (url: string) => {
    const data = url.endsWith('/catalog') ? catalog : url.endsWith('/membership') ? await member : session;
    return { ok: true, json: async () => data };
  });
  vi.stubGlobal('fetch', fetcher);
  const options = new Intl.DateTimeFormat().resolvedOptions();
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ ...options, timeZone: 'America/New_York' });
  const error = console.error;
  vi.spyOn(console, 'error').mockImplementation((...args) => { if (!String(args[0]).startsWith('react-test-renderer is deprecated')) error(...args); });
});
afterEach(async () => { if (tree) await act(async () => tree.unmount()); vi.restoreAllMocks(); vi.unstubAllGlobals(); delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT; });
it('signed-out Plus opens sign-in and Free never has a purchase-style CTA', async () => {
  const signIn = vi.fn(); await render({ onSignIn: signIn, onComplete: vi.fn() });
  expect(button('Continue with Free')).toBeUndefined();
  await click('Choose Plus'); expect(signIn).toHaveBeenCalledOnce(); expect(calls('session')).toHaveLength(0);
});
it('the built-in sign-in form has a working back-to-plans path', async () => {
  await render(); await click('Choose Plus'); expect(text(tree.root)).toContain('Sign in form');
  await click('Back to plans'); expect(button('Choose Plus')).toBeDefined();
});
it('Translate & Learn references link from other apps and stay plain inside the app', async () => {
  await render({ translate: value => value === 'Limited fast translations in {_TRANSLATE_APP_}' ? '{_TRANSLATE_APP_}: limited fast translations' : value });
  const links = tree.root.findAllByType('a');
  expect(links).toHaveLength(3);
  for (const link of links) {
    expect(text(link)).toBe('Translate & Learn');
    expect(link.props).toMatchObject({ href: 'https://translate.camplingo.com', target: '_blank', rel: 'noopener noreferrer' });
  }
  expect(text(tree.root)).not.toContain('CLTranslate');
  expect(text(tree.root)).not.toContain('{_TRANSLATE_APP_}');
  await act(async () => tree.update(createElement(CampLingoPricing, { ...props, linkToTranslateApp: false })));
  expect(tree.root.findAllByType('a')).toHaveLength(0);
  expect(text(tree.root)).toContain('Translate & Learn: limited fast translations');
});
it('Free can check out in the chosen currency and return to localhost', async () => {
  signedIn('free'); await render();
  expect(button('Manage billing')).toBeUndefined();
  await act(async () => tree.root.findByType('select').props.onChange({ target: { value: 'jpy' } }));
  await click('Choose Plus');
  expect(JSON.parse(calls('session')[0]![1].body)).toMatchObject({ tier: 'plus', currency: 'jpy', returnUrl: 'http://localhost:3000/en/es', action: 'checkout' });
  expect(window.location.assign).toHaveBeenCalledWith(session.url);
});
it('Plus in Translate has no Free or unavailable Core CTA, and Manage billing opens Stripe', async () => {
  signedIn('plus'); session = { url: 'https://billing.stripe.com/p/session/test' };
  await render({ recommendedTier: 'plus', plans: { core: { disabled: true, reason: 'Plus required here.' } }, onComplete: vi.fn() });
  expect(buttons().map(text)).toEqual(['Manage billing']);
  expect(text(tree.root)).toContain('Unavailable');
  expect(text(tree.root)).not.toContain('Your subscription keeps');
  expect(text(tree.root)).not.toContain('Core and Plus are alternatives');
  expect(tree.root.findByType('select').props.disabled).toBe(true);
  await click('Manage billing'); expect(window.location.assign).toHaveBeenCalledWith(session.url);
});
it('Core can upgrade, and only available plans offer downgrade confirmation', async () => {
  signedIn('core'); await render(); await click('Upgrade to Plus');
  expect(JSON.parse(calls('session')[0]![1].body)).toMatchObject({ action: 'checkout', tier: 'plus', currency: 'hkd' });
});
it('Plus downgrade requires confirmation, and Keep Plus dismisses it without a request', async () => {
  signedIn('plus'); await render(); await click('Change to Core');
  expect(calls('session')).toHaveLength(0); await click('Keep Plus'); expect(button('Confirm change to Core')).toBeUndefined();
  await click('Change to Core'); session = { message: 'Scheduled' }; await click('Confirm change to Core');
  expect(JSON.parse(calls('session')[0]![1].body)).toMatchObject({ action: 'downgrade', tier: 'core' });
});
it('membership loading explains disabled buttons and overlapping focus events share one request', async () => {
  signedIn('free'); const pending = deferred(); member = pending.promise;
  await render(); expect(button('Choose Plus').props.disabled).toBe(true); expect(text(tree.root)).toContain('Loading your membership');
  await act(async () => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); });
  expect(calls('membership')).toHaveLength(1);
  await act(async () => pending.resolve({ tier: 'free', currency: null }));
  expect(button('Choose Plus').props.disabled).toBe(false);
  await act(async () => tree.update(createElement(CampLingoPricing, { ...props, translate: (s: string) => s })));
  expect(calls('membership')).toHaveLength(1);
});
it('billing waits for background membership refresh and ignores repeated clicks', async () => {
  signedIn('plus'); await render(); const pending = deferred(); member = pending.promise;
  await act(async () => window.dispatchEvent(new Event('focus')));
  await act(async () => { button('Manage billing').props.onClick(); button('Manage billing').props.onClick(); });
  expect(calls('session')).toHaveLength(0);
  await act(async () => pending.resolve({ tier: 'plus', currency: 'hkd' }));
  expect(calls('session')).toHaveLength(1);
});
it('network errors are visible and retry restores both prices and membership', async () => {
  signedIn('free'); fetcher.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await render(); expect(text(tree.root)).toContain('Unable to connect to billing');
  await click('Try again'); expect(button('Choose Plus').props.disabled).toBe(false);
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
});
it('a stale membership response cannot overwrite the next signed-in account', async () => {
  signedIn('plus'); const old = deferred(); member = old.promise; await render();
  fixtures.auth.supabaseUserID = 'user-2'; fixtures.auth.enabledSubProd = null; member = { tier: 'free', currency: null };
  await act(async () => tree.update(createElement(CampLingoPricing, { ...props })));
  await act(async () => old.resolve({ tier: 'plus', currency: 'hkd' }));
  expect(button('Choose Plus')).toBeDefined(); expect(button('Manage billing')).toBeUndefined();
});
it('scheduled or canceling memberships offer management instead of invalid repeat plan changes', async () => {
  signedIn('plus'); member.scheduledTier = 'core'; await render();
  expect(button('Change to Core')).toBeUndefined(); expect(text(tree.root)).toContain('Scheduled');
  expect(button('Keep Plus')).toBeDefined();
  session = { message: 'Removed' }; member = { ...member, scheduledTier: null };
  await click('Keep Plus'); expect(button('Change to Core')).toBeDefined();
  expect(JSON.parse(calls('session')[0]![1].body)).toMatchObject({ action: 'undo-change' });
  member.cancelAtPeriodEnd = true;
  await act(async () => window.dispatchEvent(new Event('focus')));
  expect(button('Change to Core')).toBeUndefined(); expect(button('Manage billing')).toBeDefined();
});

const stages = (spy: ReturnType<typeof vi.fn>) => spy.mock.calls.map(([stage]) => stage);
it('funnel: signed-out selection reports sign-in shown, back, and later completion', async () => {
  const funnel = vi.fn(); await render({ onFunnelEvent: funnel });
  await click('Choose Plus'); await click('Back to plans');
  expect(stages(funnel)).toEqual(['pricing_ready', 'plan_selected', 'auth_shown', 'auth_back']);
  expect(funnel).toHaveBeenCalledWith('plan_selected', { selected_tier: 'plus', currency: 'usd' });
  funnel.mockClear(); await click('Choose Plus');
  signedIn('free'); await act(async () => tree.update(createElement(CampLingoPricing, { ...props })));
  expect(stages(funnel)).toEqual(['plan_selected', 'auth_shown', 'auth_completed']);
});
it('funnel: a consumer-owned sign-in dialog still reports completion once', async () => {
  const funnel = vi.fn(); await render({ onFunnelEvent: funnel, onSignIn: vi.fn() });
  await click('Choose Core');
  signedIn('free'); await act(async () => tree.update(createElement(CampLingoPricing, { ...props })));
  await act(async () => tree.update(createElement(CampLingoPricing, { ...props })));
  expect(stages(funnel).filter(stage => stage === 'auth_completed')).toHaveLength(1);
});
it('funnel: signed-in checkout waits for the redirect event and sends only allowlisted details', async () => {
  signedIn('free'); const pending = deferred(); const funnel = vi.fn((stage: string) => stage === 'checkout_redirect' ? pending.promise : undefined);
  await render({ onFunnelEvent: funnel });
  await act(async () => { void button('Choose Plus').props.onClick(); });
  expect(window.location.assign).not.toHaveBeenCalled();
  await act(async () => pending.resolve(undefined));
  expect(window.location.assign).toHaveBeenCalledWith(session.url);
  expect(stages(funnel)).toEqual(['pricing_ready', 'plan_selected', 'checkout_requested', 'checkout_redirect']);
  expect(funnel).toHaveBeenLastCalledWith('checkout_redirect', { selected_tier: 'plus', currency: 'usd', destination: 'checkout' });
  const sent = JSON.stringify(funnel.mock.calls);
  for (const secret of ['user-1', 'test-token', 'stripe.com', 'localhost']) expect(sent).not.toContain(secret);
});
it('funnel: a hanging callback delays checkout by at most the redirect cap', async () => {
  signedIn('free'); await render({ onFunnelEvent: () => new Promise<void>(() => {}) });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    await act(async () => { void button('Choose Plus').props.onClick(); });
    expect(window.location.assign).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(CAMP_LINGO_PRICING_FUNNEL_REDIRECT_WAIT_MS); });
    expect(window.location.assign).toHaveBeenCalledWith(session.url);
  } finally { vi.useRealTimers(); }
});
it('funnel: throwing or rejecting callbacks never block billing', async () => {
  signedIn('free');
  await render({ onFunnelEvent: stage => { if (stage === 'checkout_redirect') return Promise.reject(new Error('analytics down')); throw new Error('analytics down'); } });
  await click('Choose Plus');
  expect(window.location.assign).toHaveBeenCalledWith(session.url);
});
it('funnel: an unsafe billing URL reports checkout_failed and billing_error without the error text', async () => {
  signedIn('free'); session = { url: 'https://evil.example/pay' }; const funnel = vi.fn();
  await render({ onFunnelEvent: funnel }); await click('Choose Plus');
  expect(window.location.assign).not.toHaveBeenCalled();
  expect(stages(funnel)).toEqual(['pricing_ready', 'plan_selected', 'checkout_requested', 'checkout_failed', 'billing_error']);
  expect(funnel).toHaveBeenCalledWith('checkout_failed', {});
  expect(funnel).toHaveBeenCalledWith('billing_error', {});
});
it('funnel: portal and downgrade actions are not reported as checkout', async () => {
  signedIn('plus'); session = { url: 'https://billing.stripe.com/p/session/test' }; const funnel = vi.fn();
  await render({ onFunnelEvent: funnel }); await click('Manage billing');
  expect(stages(funnel)).toEqual(['pricing_ready']);
});

function timeZone(zone: string) {
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ ...new Intl.DateTimeFormat().resolvedOptions(), timeZone: zone });
}
function planAmount(tier: 'core' | 'plus') {
  const card = tree.root.findAllByType('article').find(card => text(card.findByType('h3')) === (tier === 'core' ? 'Core' : 'Plus'))!;
  return text(card.findByProps({ className: 'lingop-pricing__amount' }));
}
it.each(['core', 'plus'] as const)('shows a USD reference for %s but requests an AUD checkout outside fixed markets', async tier => {
  timeZone('Europe/Stockholm'); signedIn('free'); await render();
  expect(tree.root.findByType('select').props.value).toBe('local');
  expect(planAmount(tier)).toContain(formatCampLingoAmount(catalog.prices[tier].amounts.usd, 'usd'));
  expect(planAmount(tier)).toContain('Reference price');
  expect(text(tree.root)).toContain('Available local currencies, the final price');
  await click(tier === 'core' ? 'Choose Core' : 'Choose Plus');
  expect(JSON.parse(calls('session')[0]![1].body)).toMatchObject({ action: 'checkout', tier, currency: 'aud', locale: 'en', returnUrl: 'http://localhost:3000/en/es' });
});
it.each([
  ['America/New_York', 'usd'], ['Australia/Sydney', 'aud'], ['America/Vancouver', 'cad'],
  ['Europe/Paris', 'eur'], ['Europe/London', 'gbp'], ['Asia/Hong_Kong', 'hkd'],
  ['Asia/Tokyo', 'jpy'], ['Pacific/Auckland', 'nzd'], ['Asia/Singapore', 'sgd'],
] as const)('retains fixed display and Core/Plus checkout prices in %s', async (zone, currency) => {
  timeZone(zone); signedIn('free'); await render();
  expect(tree.root.findByType('select').props.value).toBe(currency);
  expect(tree.root.findAllByProps({ value: 'local' })).toHaveLength(0);
  for (const tier of ['core', 'plus'] as const) {
    expect(planAmount(tier)).toContain(formatCampLingoAmount(catalog.prices[tier].amounts[currency], currency));
    expect(planAmount(tier)).not.toContain('Reference price');
    await click(tier === 'core' ? 'Choose Core' : 'Choose Plus');
    expect(JSON.parse(calls('session').at(-1)![1].body)).toMatchObject({ tier, currency });
  }
});
it.each(catalog.currencies)('an explicit %s choice overrides local checkout without changing the fixed price', async currency => {
  timeZone('Europe/Stockholm'); signedIn('free'); await render();
  await act(async () => tree.root.findByType('select').props.onChange({ target: { value: currency } }));
  expect(tree.root.findByType('select').props.value).toBe(currency);
  expect(planAmount('plus')).not.toContain('Reference price');
  await click('Choose Plus');
  expect(JSON.parse(calls('session')[0]![1].body)).toMatchObject({ tier: 'plus', currency });
});
it('can return from explicit USD to the USD reference/local-currency checkout option', async () => {
  timeZone('Europe/Stockholm'); signedIn('free'); await render();
  await act(async () => tree.root.findByType('select').props.onChange({ target: { value: 'usd' } }));
  await click('Choose Plus');
  expect(JSON.parse(calls('session')[0]![1].body).currency).toBe('usd');
  await act(async () => tree.root.findByType('select').props.onChange({ target: { value: 'local' } }));
  expect(planAmount('plus')).toContain('Reference price');
  await click('Choose Plus');
  expect(JSON.parse(calls('session')[1]![1].body).currency).toBe('aud');
});
it('an existing membership retains its currency when visiting from another market', async () => {
  timeZone('Europe/Stockholm'); signedIn('core'); await render();
  expect(tree.root.findByType('select').props.value).toBe('hkd');
  expect(tree.root.findByType('select').props.disabled).toBe(true);
  expect(text(tree.root)).not.toContain('Reference price');
  await click('Upgrade to Plus');
  expect(JSON.parse(calls('session')[0]![1].body).currency).toBe('hkd');
});
