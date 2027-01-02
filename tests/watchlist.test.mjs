import assert from 'node:assert/strict';
import test from 'node:test';
import { handle } from '../lib/backend.mjs';
import { airing, isFullyWatched, progressLimit } from '../lib/watch.mjs';
import { fanserviceLevel } from '../lib/fanservice.mjs';
import { recommendationSeeds, rankRecommendations } from '../lib/recommendations.mjs';

const origin = 'http://127.0.0.1:4173';
function request(path, input, { cookie, source = origin } = {}) {
  const headers = { origin: source };
  if (cookie) headers.cookie = cookie;
  return handle(new Request(origin + path, input === undefined ? { headers }
    : { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(input) }));
}

test('lists saved entries and updates episode progress and status', async () => {
  process.env.WATCHLIST_DEMO = '1';
  const entries = await (await request('/api/watchlist')).json();
  const overgeared = entries.find(entry => entry.media.title.english === 'Overgeared');
  assert.equal(entries.length, 6);
  assert.equal(airing(overgeared.media, overgeared.progress), '1 aired episode unwatched');
  const input = { id: overgeared.media.id, action: 'increment' };
  assert.equal((await request('/api/entry', input, { source: 'https://example.com' })).status, 403);
  const updated = await (await request('/api/entry', input)).json();
  assert.equal(updated.progress, 9);
  assert.equal(updated.status, 'CURRENT');
  assert.equal(isFullyWatched(updated.media, updated.media.episodes), false);
  assert.equal(airing(updated.media, updated.progress), 'Caught Up');
  assert.equal(progressLimit(updated.media), 9);
  assert.equal((await request('/api/entry', input)).status, 400);
  assert.equal((await request('/api/entry', { id: input.id, action: 'save', progress: 10,
    expectedProgress: 9, expectedStatus: 'CURRENT' })).status, 400);
  const missing = entries.find(entry => entry.media.title.english === 'Missing schedule');
  assert.equal(progressLimit(missing.media), null);
  assert.equal((await request('/api/entry', { id: missing.media.id, action: 'increment' })).status, 400);
  const corrected = await (await request('/api/entry', { id: missing.media.id, action: 'save', progress: 2,
    expectedProgress: 3, expectedStatus: 'CURRENT' })).json();
  assert.equal(corrected.progress, 2);
  const upcoming = { ...updated.media, nextAiringEpisode: { episode: 11, airingAt: 1000 } };
  assert.equal(progressLimit(upcoming, 999999), 10);
  assert.equal(progressLimit(upcoming, 1000000), null);
  assert.equal(progressLimit({ ...updated.media, status: 'NOT_YET_RELEASED' }), 0);
  assert.equal(airing(updated.media, 10), 'Watched count exceeds aired episodes');
  const reread = await (await request('/api/watchlist')).json();
  assert.equal(reread.find(entry => entry.media.id === input.id).progress, 9);
  const stale = await request('/api/entry', { id: input.id, action: 'save', progress: 8,
    expectedProgress: 8, expectedStatus: 'CURRENT' });
  assert.equal(stale.status, 409);
  const [movie] = await (await request('/api/search?q=Josee')).json();
  assert.equal(movie.format, 'MOVIE');
  assert.equal((await request('/api/entry', { id: movie.id, action: 'increment' })).status, 400);
  const [newSeason] = await (await request('/api/search?q=Blue%20Box%20Season%202')).json();
  const added = await (await request('/api/entry', { id: newSeason.id, action: 'save', progress: 0,
    expectedProgress: null, expectedStatus: null })).json();
  assert.equal(added.status, 'PLANNING');
  const paused = await (await request('/api/entry', { id: input.id, action: 'save', progress: 9,
    expectedProgress: 9, expectedStatus: 'CURRENT', status: 'PAUSED' })).json();
  assert.equal(paused.status, 'PAUSED');
  const [season] = await (await request('/api/search?q=Blue%20Box')).json();
  const complete = await (await request('/api/entry', { id: season.id, action: 'save',
    progress: season.episodes, expectedProgress: 0, expectedStatus: 'PLANNING', status: 'CURRENT' })).json();
  assert.equal(complete.status, 'COMPLETED');
  const list = await (await request('/api/watchlist')).json();
  assert.equal(list.find(entry => entry.media.id === season.id).status, 'COMPLETED');
  const [goldenTime] = await (await request('/api/search?q=Golden%20Time')).json();
  const beforeFinal = await (await request('/api/entry', { id: goldenTime.id, action: 'save',
    progress: goldenTime.episodes - 1, expectedProgress: 13, expectedStatus: 'PAUSED', status: 'CURRENT' })).json();
  assert.equal(beforeFinal.status, 'CURRENT');
  const afterFinal = await (await request('/api/entry', { id: goldenTime.id, action: 'increment' })).json();
  assert.equal(afterFinal.progress, goldenTime.episodes);
  assert.equal(afterFinal.status, 'COMPLETED');
  assert.equal(isFullyWatched(movie, 1), true);
  assert.equal(isFullyWatched({ ...movie, episodes: null }, 1), false);
});

test('fanservice flags take precedence over personal marks and seeds exclude unstarted lists', () => {
  assert.equal(fanserviceLevel({ genres: ['Ecchi'] }, true), 'flagged');
  assert.equal(fanserviceLevel({ tags: [{ name: 'Sexual Content' }] }, false), 'flagged');
  assert.equal(fanserviceLevel({ tags: [{ name: 'Other', isAdult: true }] }, false), 'flagged');
  assert.equal(fanserviceLevel({}, true), 'low');
  assert.equal(fanserviceLevel({}, false), 'unknown');
  assert.deepEqual(recommendationSeeds([{ status: 'PLANNING', progress: 0 }]), []);
  assert.deepEqual(rankRecommendations([], [], []), []);
});

test('requires authorization and loads all AniList list chunks without duplicates', async t => {
  process.env.WATCHLIST_DEMO = '0';
  process.env.ANILIST_CLIENT_ID = 'test-id';
  process.env.ANILIST_CLIENT_SECRET = 'test-secret';
  assert.equal((await request('/api/watchlist')).status, 401);
  const start = await request('/oauth/start', {});
  assert.equal(start.status, 303);
  const authorization = new URL(start.headers.get('Location'));
  const pendingCookie = start.headers.get('Set-Cookie').split(';')[0];
  const mock = (id, updatedAt) => ({ updatedAt, media: { id, title: { english: 'Seed ' + id } }, status: 'CURRENT', progress: 1 });
  let coldStart = false;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/oauth/token')) return Response.json({ access_token: 'fake-token' });
    assert.equal(options.headers.Authorization, 'Bearer fake-token');
    const { query, variables } = JSON.parse(options.body);
    let depth = 0;
    for (const character of query) {
      if (character === '{') depth++;
      if (character === '}') depth--;
      assert.ok(depth >= 0, 'Unexpected GraphQL closing brace');
    }
    assert.equal(depth, 0, 'GraphQL braces must be balanced');
    if (query.includes('Viewer')) return Response.json({ data: { Viewer: { id: 42, name: 'Test' } } });
    if (query.includes('ForYou')) {
      return Response.json({ data: { Page: { media: [{ id: variables.ids[0], recommendations: { nodes: [
        { rating: 8, mediaRecommendation: { id: 80, isAdult: false, status: 'FINISHED' } }
      ] } }] } } });
    }
    if (query.includes('DiscoverPicks')) {
      assert.ok(variables.excluded.includes(77));
      return Response.json({ data: { Page: { pageInfo: { hasNextPage: false }, media: [
        { id: 77, isAdult: false, status: 'FINISHED' },
        { id: 78, isAdult: false, status: 'FINISHED', tags: [{ name: 'Sexual Content' }] },
        { id: 79, isAdult: true, status: 'FINISHED' }
      ] } } });
    }
    if (query.includes('SkippedPicks')) return Response.json({ data: { Page: {
      media: variables.ids.map(id => ({ id, isAdult: false, status: 'FINISHED' }))
    } } });
    assert.equal(variables.userId, 42);
    if (coldStart) return Response.json({ data: { MediaListCollection: { hasNextChunk: false, lists: [] } } });
    const first = variables.chunk === 1;
    return Response.json({ data: { MediaListCollection: { hasNextChunk: first, lists: [
      { entries: first ? [mock(1, 50)] : [mock(1, 50), mock(2, 60)] },
    ] } } });
  });
  const callback = await request('/oauth/callback?code=example&state=' + authorization.searchParams.get('state'), undefined,
    { cookie: pendingCookie });
  assert.equal(callback.headers.get('Location'), '/');
  const cookie = callback.headers.get('Set-Cookie').split(';')[0];
  const list = await (await request('/api/watchlist', undefined, { cookie })).json();
  assert.deepEqual(list.map(entry => entry.media.id), [2, 1]);
  const personalizedResponse = await request('/api/recommendations', { skipped: [77] }, { cookie });
  assert.equal(personalizedResponse.status, 200);
  const personalized = await personalizedResponse.json();
  assert.equal(personalized.hasSeeds, true);
  assert.equal(personalized.items[0].media.id, 80);
  assert.ok(personalized.items[0].because.english.startsWith('Seed '));
  coldStart = true;
  const picks = await (await request('/api/recommendations', { skipped: [77] }, { cookie })).json();
  assert.equal(picks.hasSeeds, false);
  assert.deepEqual(picks.items.map(item => [item.media.id, item.fanservice, item.because]), [[78, 'flagged', null]]);
  const skipped = await (await request('/api/recommendations', { skipped: [77], showSkipped: true }, { cookie })).json();
  assert.deepEqual(skipped.items.map(item => item.media.id), [77]);
  assert.equal((await request('/api/recommendations', { skipped: ['bad'] }, { cookie })).status, 400);
});


test('hosted flow requires the verified owner and validates the OAuth callback across handlers', async t => {
  const before = { ...process.env };
  t.after(() => {
    for (const name of ['VERCEL', 'APP_ORIGIN', 'OWNER_EMAIL', 'FIREBASE_API_KEY', 'SESSION_SECRET']) {
      if (before[name] === undefined) delete process.env[name]; else process.env[name] = before[name];
    }
  });
  const hosted = 'https://watchlist.example.test';
  const email = 'owner@example.test';
  Object.assign(process.env, { VERCEL: '1', APP_ORIGIN: hosted, OWNER_EMAIL: email,
    FIREBASE_API_KEY: 'test-firebase', SESSION_SECRET: 'a'.repeat(64) });
  const { handle: otherInstance } = await import('../lib/backend.mjs?hosted-callback');
  const call = (path, { body, cookie, origin = hosted, handler = handle } = {}) => {
    const headers = { Origin: origin };
    if (cookie) headers.Cookie = cookie;
    return handler(new Request(hosted + path, { headers, ...(body !== undefined
      ? { method: 'POST', body: JSON.stringify(body) } : {}) }));
  };
  const cookieOf = (response, name) => response.headers.getSetCookie().find(value => value.startsWith(name + '=')).split(';')[0];
  let sent = 0;
  let verifiedEmail = email;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const body = JSON.parse(options.body);
    if (url.includes('accounts:sendOobCode')) {
      sent++;
      assert.equal(body.email, email);
      assert.equal(body.continueUrl, hosted + '/oauth/email-link');
      assert.equal(body.canHandleCodeInApp, true);
      return Response.json({});
    }
    if (url.includes('accounts:signInWithEmailLink')) {
      assert.equal(body.oobCode, 'test-code');
      return Response.json({ idToken: 'test-id-token' });
    }
    if (url.includes('accounts:lookup')) {
      return Response.json({ users: [{ email: verifiedEmail, emailVerified: true, localId: 'owner-id' }] });
    }
    if (url.endsWith('/oauth/token')) {
      assert.equal(body.redirect_uri, hosted + '/oauth/callback');
      return Response.json({ access_token: 'test-ani-token' });
    }
    assert.equal(options.headers.Authorization, 'Bearer test-ani-token');
    return Response.json({ data: { Viewer: { id: 42, name: 'Owner' } } });
  });
  assert.equal((await call('/api/search?q=Golden')).status, 401);
  assert.equal((await call('/api/watchlist')).status, 401);
  assert.equal((await call('/oauth/start', { body: {} })).headers.get('location'), '/');
  assert.equal((await call('/oauth/email/start', { body: { email }, origin })).status, 403);
  await call('/oauth/email/start', { body: { email: 'another@example.test' } });
  assert.equal(sent, 0);
  assert.equal((await call('/oauth/email/start', { body: { email } })).status, 200);
  assert.equal(sent, 1);
  const link = await call('/oauth/email-link?mode=signIn&oobCode=test-code');
  assert.equal(link.headers.get('location'), '/?email=confirm');
  const pending = cookieOf(link, 'watchlist_email');
  verifiedEmail = 'another@example.test';
  const rejected = await call('/oauth/email/confirm', { body: {}, cookie: pending, handler: otherInstance });
  assert.equal(rejected.headers.get('location'), '/?email=failed');
  verifiedEmail = email;
  const confirmed = await call('/oauth/email/confirm', { body: {}, cookie: pending, handler: otherInstance });
  assert.match(confirmed.headers.getSetCookie()[0], /HttpOnly; SameSite=Lax; Secure/);
  const owner = cookieOf(confirmed, 'watchlist_owner');
  assert.equal((await (await call('/api/session', { cookie: owner })).json()).signedIn, true);
  const start = await call('/oauth/start', { body: {}, cookie: owner });
  const authorize = new URL(start.headers.get('location'));
  assert.equal(authorize.searchParams.get('redirect_uri'), hosted + '/oauth/callback');
  const state = cookieOf(start, 'watchlist_state');
  const callback = '/oauth/callback?code=test&state=' + authorize.searchParams.get('state');
  assert.equal((await call(callback, { cookie: owner + '; ' + state, handler: otherInstance })).headers.get('location'), '/');
  const linked = await call(callback, { cookie: owner + '; ' + state, handler: otherInstance });
  const connection = cookieOf(linked, 'watchlist_ani');
  assert.equal((await (await call('/api/session', { cookie: owner + '; ' + connection })).json()).name, 'Owner');
  assert.equal((await (await call('/api/session', { cookie: connection })).json()).signedIn, false);
});


import { scheduleDays, WEEK_MS } from '../lib/schedule-days.mjs';
test('rolling schedule trims empty boundaries and retains empty interior dates', () => {
  const start = new Date(2027, 0, 2, 11, 15).getTime();
  const item = ms => ({ airingAt: ms / 1000 });
  const all = scheduleDays([item(start), item(start + 1000), item(start + WEEK_MS - 1000), item(start + WEEK_MS)], start);
  assert.equal(all.length, 8);
  assert.equal(all[0].key, '2027-01-02');
  assert.equal(all[7].key, '2027-01-09');
  assert.equal(all[0].episodes.length, 1);
  assert.equal(all[7].episodes.length, 1);
  const trimmed = scheduleDays([item(new Date(2027, 0, 3, 12).getTime()), item(new Date(2027, 0, 8, 12).getTime())], start);
  assert.equal(trimmed.length, 6);
  assert.equal(trimmed[0].key, '2027-01-03');
  assert.deepEqual(scheduleDays([], start), []);
});
