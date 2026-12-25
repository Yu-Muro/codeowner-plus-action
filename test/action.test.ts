import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { GitHubClient, options, run } from '../src/action.ts';
import { integer, plan, usernames } from '../src/planner.ts';
import type { Config, Event, PullRequest, Review } from '../src/types.ts';

const config: Config = {
  owners: ['example-owner'],
  candidates: ['example-owner', 'example-author', 'example-a', 'example-b'],
  ownerCount: 1,
  additionalCount: 2,
  mode: 'native',
  dryRun: false,
  waitSeconds: 5,
};
const pr = (names = ['example-owner']): PullRequest => ({
  number: 1,
  state: 'open',
  draft: false,
  user: { login: 'example-author' },
  requested_reviewers: names.map((login) => ({ login })),
});
const event: Event = {
  pull_request: pr(),
  repository: { owner: { login: 'example-org' }, name: 'example-repo' },
};
const random = () => 0.5;
const planning = (overrides = {}) =>
  plan({
    author: 'example-author',
    owners: config.owners,
    candidates: config.candidates,
    requested: ['example-owner'],
    random,
    ...overrides,
  });

function fixture({
  states = [pr()],
  reviews = [] as Review[],
  members = ['example-owner'],
  status = 200,
  collaborators = {} as Record<string, number>,
} = {}) {
  const posts: string[][] = [];
  const calls: string[] = [];
  let read = 0;
  const client = new GitHubClient({
    token: 'synthetic-token',
    fetchImpl: async (url, init) => {
      const path = new URL(String(url)).pathname;
      calls.push(`${init?.method} ${path}`);
      let data: unknown;
      if (status !== 200) return new Response('sensitive response body', { status });
      if (path.includes('/collaborators/')) {
        const login = decodeURIComponent(path.split('/').at(-1) || '');
        const code = collaborators[login] ?? 404;
        return new Response(null, { status: code });
      }
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        posts.push(body.reviewers);
        data = {};
      } else if (path.endsWith('/reviews')) data = reviews;
      else if (path.endsWith('/members')) data = members.map((login) => ({ login }));
      else data = states[Math.min(read++, states.length - 1)];
      return new Response(JSON.stringify(data), { status: 200 });
    },
  });
  return { client, posts, calls };
}
const execute = (client: GitHubClient, overrides = {}) =>
  run({
    client,
    event,
    eventName: 'pull_request_target',
    config,
    random,
    sleep: async () => {},
    ...overrides,
  });

test('normalizes and deduplicates usernames', () => {
  assert.deepEqual(usernames('@Example-A,example-a\nexample-b'), ['example-a', 'example-b']);
});
for (const value of ['team/name', 'example.invalid', '-invalid', 'x'.repeat(40)]) {
  test(`rejects invalid username: ${value}`, () => assert.throws(() => usernames(value)));
}
test('validates integer boundaries', () => {
  assert.equal(integer('0', 'count', 0, 15), 0);
  for (const value of ['-1', '1.5', '16', 'NaN', ''])
    assert.throws(() => integer(value, 'count', 0, 15));
});
test('native owner plus two unique additional reviewers', () => {
  const result = planning();
  assert(!result.waiting);
  assert.deepEqual(result.owners, ['example-owner']);
  assert.equal(result.requests.length, 2);
  assert.equal(new Set(result.requests).size, 2);
  assert(!result.requests.includes('example-author'));
  assert(!result.requests.includes('example-owner'));
});
test('does not mistake arbitrary existing reviewer for owner', () => {
  assert.deepEqual(planning({ requested: ['example-a'] }), { waiting: true });
});
test('direct mode selects owner and additional reviewers atomically', () => {
  const result = planning({ mode: 'direct', requested: [] });
  assert(!result.waiting);
  assert.equal(result.requests.length, 3);
  assert(result.requests.includes('example-owner'));
});
test('all pools are deduplicated and case insensitive', () => {
  const result = planning({
    requested: ['EXAMPLE-OWNER'],
    candidates: ['EXAMPLE-AUTHOR', 'EXAMPLE-OWNER', 'example-a', 'EXAMPLE-A', 'example-b'],
  });
  assert(!result.waiting);
  assert.deepEqual(new Set(result.requests), new Set(['example-a', 'example-b']));
});
test('rerun with three requests is unchanged even when extras are owners too', () => {
  const result = planning({
    owners: ['example-owner', 'example-a'],
    requested: ['example-owner', 'example-a', 'example-b'],
  });
  assert(!result.waiting);
  assert.deepEqual(result.requests, []);
});
test('submitted reviews count toward target and are not requested again', () => {
  const result = planning({
    requested: ['example-a'],
    reviewed: ['example-owner', 'example-b'],
    ownerReviewed: ['example-owner'],
  });
  assert(!result.waiting);
  assert.deepEqual(result.requests, []);
});
test('partial assignment fills only one slot', () => {
  const result = planning({ requested: ['example-owner', 'example-a'] });
  assert(!result.waiting);
  assert.deepEqual(result.requests, ['example-b']);
});
test('preserves manual and surplus review requests', () => {
  const result = planning({
    requested: ['example-owner', 'example-a', 'example-b', 'example-manual'],
  });
  assert(!result.waiting);
  assert.deepEqual(result.requests, []);
});
test('insufficient candidates fail before mutation', () =>
  assert.throws(() => planning({ candidates: [] }), /Not enough/));
test('author cannot fill owner slot', () =>
  assert.deepEqual(planning({ owners: ['example-author'] }), { waiting: true }));
test('zero extra reviewers requires no candidates', () => {
  const result = planning({ additionalCount: 0, candidates: [] });
  assert(!result.waiting);
  assert.deepEqual(result.requests, []);
});
test('supports multiple required owner reviewers', () => {
  const result = planning({
    owners: ['example-owner', 'example-owner2'],
    ownerCount: 2,
    mode: 'direct',
  });
  assert(!result.waiting);
  assert.equal(result.owners.length, 2);
  assert.equal(result.requests.length, 3);
});
test('direct mode requests only the configured number of owners from a larger pool', async () => {
  const owners = [
    'example-owner',
    'example-owner2',
    'example-owner3',
    'example-owner4',
    'example-owner5',
  ];
  const { client, posts } = fixture({ states: [pr([])] });
  const result = await execute(client, {
    config: { ...config, mode: 'direct', owners, candidates: ['example-a', 'example-b'] },
  });

  assert.equal(result.status, 'requested');
  assert.equal(result.owners.length, 1);
  assert(owners.includes(result.owners[0]));
  assert.deepEqual(new Set(result.additional), new Set(['example-a', 'example-b']));
  assert.deepEqual(posts, [[...result.owners, ...result.additional]]);
});
test('native mode keeps every assigned owner when they exceed the total target', async () => {
  const owners = ['example-owner', 'example-owner2', 'example-owner3', 'example-owner4'];
  const { client, calls } = fixture({ states: [pr(owners)] });
  const result = await execute(client, { config: { ...config, owners } });

  assert.equal(result.status, 'unchanged');
  assert.deepEqual(result.owners, owners);
  assert.deepEqual(result.additional, []);
  assert.deepEqual(result.requests, []);
  assert(calls.every((call) => call.startsWith('GET ')));
});
test('integration waits for native owner before POST', async () => {
  const { client, posts, calls } = fixture({ states: [pr([]), pr()] });
  const result = await execute(client);
  assert.equal(result.status, 'requested');
  assert.equal(posts[0].length, 2);
  assert(calls.every((call) => !call.startsWith('DELETE')));
});
test('native timeout makes no writes', async () => {
  const { client, posts } = fixture({ states: [pr(['example-a'])] });
  await assert.rejects(execute(client), /Timed out/);
  assert.equal(posts.length, 0);
});
test('dry-run produces real plan without writes', async () => {
  const { client, posts } = fixture();
  const result = await execute(client, { config: { ...config, dryRun: true } });
  assert.equal(result.status, 'planned');
  assert.equal(result.requests.length, 2);
  assert.deepEqual(posts, []);
});
for (const state of [
  { ...pr(), draft: true },
  { ...pr(), state: 'closed' },
]) {
  test(`skips ${state.draft ? 'draft' : 'closed'} PR using live state`, async () => {
    const { client, posts } = fixture({ states: [state] });
    assert.equal((await execute(client)).status, 'skipped');
    assert.deepEqual(posts, []);
  });
}
test('stops when PR becomes draft during wait', async () => {
  const { client, posts } = fixture({ states: [pr([]), { ...pr(), draft: true }] });
  assert.equal((await execute(client)).status, 'skipped');
  assert.equal(posts.length, 0);
});
test('approved owner counts but bot and dismissed reviews do not', async () => {
  const { client, posts } = fixture({
    states: [pr(['example-a'])],
    reviews: [
      { user: { login: 'example-owner' }, state: 'APPROVED', author_association: 'MEMBER' },
      { user: { login: 'example-b' }, state: 'DISMISSED', author_association: 'MEMBER' },
      {
        user: { login: 'example-b', type: 'Bot' },
        state: 'COMMENTED',
        author_association: 'COLLABORATOR',
      },
    ],
  });
  await execute(client);
  assert.deepEqual(posts, [['example-b']]);
});
test('optional team lookup resolves owner membership', async () => {
  const { client, calls } = fixture();
  await execute(client, { config: { ...config, owners: [], team: 'example-org/example-team' } });
  assert(calls.some((call) => call.includes('/orgs/example-org/teams/example-team/members')));
});
test('rejects a team outside the repository organization', async () => {
  const { client, posts } = fixture();
  await assert.rejects(
    execute(client, { config: { ...config, team: 'other-org/example-team' } }),
    /repository organization/,
  );
  assert.equal(posts.length, 0);
});
test('API error does not disclose token or response body', async () => {
  const { client } = fixture({ status: 403 });
  await assert.rejects(execute(client), (error) => {
    assert(error instanceof Error);
    assert.match(error.message, /HTTP 403/);
    assert(!error.message.includes('synthetic-token'));
    assert(!error.message.includes('sensitive response'));
    return true;
  });
});
test('pagination loads more than 100 results', async () => {
  let pages = 0;
  const client = new GitHubClient({
    token: 'synthetic-token',
    fetchImpl: async (url) => {
      pages++;
      assert.equal(new URL(String(url)).searchParams.get('page'), String(pages));
      return new Response(
        JSON.stringify(
          pages === 1 ? Array(100).fill({ login: 'example-user' }) : [{ login: 'example-last' }],
        ),
      );
    },
  });
  assert.equal((await client.list('/example')).length, 101);
  assert.equal(pages, 2);
});
test('uses authenticated enterprise API without redirects', async () => {
  const client = new GitHubClient({
    token: 'synthetic-token',
    apiUrl: 'https://example.invalid/api/v3/',
    fetchImpl: async (url, init) => {
      assert.equal(url, 'https://example.invalid/api/v3/example');
      assert.equal(init?.redirect, 'error');
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer synthetic-token');
      return new Response('{}');
    },
  });
  await client.request('GET', '/example');
  assert.throws(() => new GitHubClient({ token: 'x', apiUrl: 'http://example.invalid' }));
});
test('rejects unrelated events before API access', async () => {
  const { client, calls } = fixture();
  await assert.rejects(execute(client, { eventName: 'issue_comment' }), /pull_request/);
  assert.equal(calls.length, 0);
});
test('validates options and defaults', () => {
  const values: Record<string, string> = {
    'code-owner-reviewers': 'example-owner',
    reviewers: 'example-a,example-b',
  };
  const input = (name: string) => values[name] || '';
  assert.equal(options(input).additionalCount, 2);
  for (const [name, value] of [
    ['mode', 'invalid'],
    ['dry-run', 'yes'],
    ['wait-seconds', '301'],
    ['code-owner-count', '0'],
    ['code-owner-team', '../team'],
    ['additional-reviewer-count', '15'],
  ]) {
    assert.throws(() => options((key) => (key === name ? value : input(key))));
  }
  assert.throws(() => options(() => ''));
});
test('compiled entry point fails cleanly without token', () => {
  const result = spawnSync(process.execPath, ['dist/index.js'], { encoding: 'utf8', env: {} });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /A GitHub token is required/);
});

for (const association of ['NONE', 'CONTRIBUTOR', 'FIRST_TIMER', 'FIRST_TIME_CONTRIBUTOR']) {
  test(`untrusted ${association} reviews do not fill additional slots`, async () => {
    const { client, posts } = fixture({
      reviews: [
        { user: { login: 'example-a' }, state: 'COMMENTED', author_association: association },
      ],
    });
    await execute(client);
    assert.equal(posts[0].length, 2);
    assert(posts[0].includes('example-a'));
  });
}
for (const association of ['OWNER', 'MEMBER', 'COLLABORATOR']) {
  test(`trusted ${association} comments count toward additional slots`, async () => {
    const { client, posts } = fixture({
      reviews: [
        { user: { login: 'example-a' }, state: 'COMMENTED', author_association: association },
      ],
    });
    await execute(client);
    assert.deepEqual(posts, [['example-b']]);
  });
}
test('native mode requests a comment-only owner again instead of timing out', async () => {
  const { client, posts } = fixture({
    states: [pr(['example-a', 'example-b'])],
    reviews: [
      { user: { login: 'example-owner' }, state: 'COMMENTED', author_association: 'MEMBER' },
    ],
  });
  const result = await execute(client);
  assert.equal(result.status, 'requested');
  assert.deepEqual(posts, [['example-owner']]);
  assert.deepEqual(result.additional, []);
});
test('direct mode can request an owner again after a comment-only review', async () => {
  const { client, posts } = fixture({
    states: [pr([])],
    reviews: [
      { user: { login: 'example-owner' }, state: 'COMMENTED', author_association: 'MEMBER' },
    ],
  });
  await execute(client, { config: { ...config, mode: 'direct' } });
  assert.equal(posts[0].length, 3);
  assert(posts[0].includes('example-owner'));
});
for (const state of ['APPROVED', 'CHANGES_REQUESTED']) {
  test(`trusted ${state} review satisfies owner count`, async () => {
    const { client, posts } = fixture({
      states: [pr([])],
      reviews: [{ user: { login: 'example-owner' }, state, author_association: 'MEMBER' }],
    });
    await execute(client);
    assert.equal(posts[0].length, 2);
    assert(!posts[0].includes('example-owner'));
  });
}
test('untrusted approval cannot satisfy native owner count', async () => {
  const { client, posts } = fixture({
    states: [pr([])],
    reviews: [{ user: { login: 'example-owner' }, state: 'APPROVED', author_association: 'NONE' }],
  });
  await assert.rejects(execute(client), /Timed out/);
  assert.deepEqual(posts, []);
});
test('outputs all existing owners above the minimum', () => {
  const result = planning({
    owners: ['example-owner', 'example-owner2'],
    requested: ['example-owner', 'example-owner2', 'example-a'],
  });
  assert(!result.waiting);
  assert.deepEqual(result.owners, ['example-owner', 'example-owner2']);
  assert.deepEqual(result.requests, []);
});
test('outputs owners chosen through the additional candidate pool', () => {
  const result = planning({ owners: ['example-owner', 'example-a'] });
  assert(!result.waiting);
  assert.deepEqual(result.owners, ['example-owner', 'example-a']);
});
test('accepts underscore in team slug but rejects unsafe paths', () => {
  const values: Record<string, string> = {
    'code-owner-team': 'example-org/example_team',
    reviewers: 'example-a,example-b',
  };
  assert.equal(options((name) => values[name] || '').team, 'example-org/example_team');
  for (const slug of [
    '../team',
    'example-org/../team',
    'example-org/team?x=1',
    'example-org/team#x',
    'example-org/team%2fother',
  ]) {
    assert.throws(() =>
      options((name) => (name === 'code-owner-team' ? slug : values[name] || '')),
    );
  }
});

test('native mode only re-requests owners who have already reviewed', () => {
  const result = planning({
    requested: ['example-a', 'example-b'],
    reviewed: ['example-owner'],
    fallback: true,
    owners: ['example-new-owner', 'example-owner'],
  });
  assert(!result.waiting);
  assert.deepEqual(result.requests, ['example-owner']);
});
test('native mode still waits if observed owners cannot meet the minimum', () => {
  assert.deepEqual(
    planning({
      requested: [],
      reviewed: ['example-owner'],
      owners: ['example-owner', 'example-owner2'],
      ownerCount: 2,
    }),
    { waiting: true },
  );
});
for (const association of ['NONE', 'CONTRIBUTOR']) {
  test(`private member with ${association} review is recognized through collaborator lookup`, async () => {
    const { client, posts, calls } = fixture({
      reviews: [
        { user: { login: 'example-a' }, state: 'COMMENTED', author_association: association },
      ],
      collaborators: { 'example-a': 204 },
    });
    await execute(client);
    assert.deepEqual(posts, [['example-b']]);
    assert.equal(calls.filter((call) => call.includes('/collaborators/example-a')).length, 1);
  });
}
test('private owner approval satisfies native minimum after collaborator verification', async () => {
  const { client, posts } = fixture({
    states: [pr(['example-a', 'example-b'])],
    reviews: [
      { user: { login: 'example-owner' }, state: 'APPROVED', author_association: 'CONTRIBUTOR' },
    ],
    collaborators: { 'example-owner': 204 },
  });
  assert.equal((await execute(client)).status, 'unchanged');
  assert.deepEqual(posts, []);
});
test('private owner comment is re-requested without duplicating additional reviewers', async () => {
  const { client, posts } = fixture({
    states: [pr(['example-a', 'example-b'])],
    reviews: [{ user: { login: 'example-owner' }, state: 'COMMENTED', author_association: 'NONE' }],
    collaborators: { 'example-owner': 204 },
  });
  await execute(client);
  assert.deepEqual(posts, [['example-owner']]);
});
test('collaborator lookup caches results across reviews and native polling', async () => {
  const { client, calls, posts } = fixture({
    states: [pr([]), pr()],
    reviews: [
      { user: { login: 'example-a' }, state: 'COMMENTED', author_association: 'NONE' },
      { user: { login: 'EXAMPLE-A' }, state: 'COMMENTED', author_association: 'CONTRIBUTOR' },
      { user: { login: 'example-external' }, state: 'COMMENTED', author_association: 'NONE' },
    ],
    collaborators: { 'example-a': 204 },
  });
  await execute(client);
  assert.deepEqual(posts, [['example-b']]);
  assert.equal(calls.filter((call) => call.includes('/collaborators/example-a')).length, 1);
  assert.equal(calls.filter((call) => call.includes('/collaborators/example-external')).length, 1);
});
for (const code of [401, 403, 429, 500]) {
  test(`collaborator lookup HTTP ${code} fails without assigning extra reviewers`, async () => {
    const { client, posts } = fixture({
      reviews: [{ user: { login: 'example-a' }, state: 'COMMENTED', author_association: 'NONE' }],
      collaborators: { 'example-a': code },
    });
    await assert.rejects(execute(client), new RegExp(`HTTP ${code}`));
    assert.deepEqual(posts, []);
  });
}
test('trusted associations and irrelevant reviews do not need collaborator lookup', async () => {
  const { client, calls } = fixture({
    reviews: [
      { user: { login: 'example-a' }, state: 'COMMENTED', author_association: 'MEMBER' },
      {
        user: { login: 'example-bot', type: 'Bot' },
        state: 'COMMENTED',
        author_association: 'NONE',
      },
      { user: { login: 'example-old' }, state: 'DISMISSED', author_association: 'NONE' },
      { user: { login: 'example-pending' }, state: 'PENDING', author_association: 'NONE' },
      { user: { login: 'example-author' }, state: 'COMMENTED', author_association: 'NONE' },
      { user: null, state: 'COMMENTED', author_association: 'NONE' },
    ],
  });
  await execute(client);
  assert(!calls.some((call) => call.includes('/collaborators/')));
});

test('native planning waits before the fallback deadline even for a commented owner', () => {
  assert.deepEqual(
    planning({ requested: ['example-a', 'example-b'], reviewed: ['example-owner'] }),
    { waiting: true },
  );
});
test('native mode waits for delayed GitHub assignment without re-requesting the old owner', async () => {
  const { client, posts } = fixture({
    states: [pr([]), pr(['example-owner2'])],
    reviews: [
      { user: { login: 'example-owner' }, state: 'COMMENTED', author_association: 'MEMBER' },
    ],
  });
  const waits: number[] = [];
  const result = await execute(client, {
    config: { ...config, owners: ['example-owner', 'example-owner2'], waitSeconds: 10 },
    sleep: async (ms: number) => {
      assert.deepEqual(posts, []);
      waits.push(ms);
    },
  });
  assert.deepEqual(waits, [5000]);
  assert.deepEqual(result.owners, ['example-owner2']);
  assert.equal(posts[0].length, 1);
  assert(!posts[0].includes('example-owner'));
  assert(!posts[0].includes('example-owner2'));
});
test('native mode re-requests a commented owner only after the complete wait expires', async () => {
  const { client, posts } = fixture({
    states: [pr(['example-a', 'example-b'])],
    reviews: [
      { user: { login: 'example-owner' }, state: 'COMMENTED', author_association: 'MEMBER' },
    ],
  });
  const waits: number[] = [];
  const result = await execute(client, {
    config: { ...config, waitSeconds: 7 },
    sleep: async (ms: number) => {
      assert.deepEqual(posts, []);
      waits.push(ms);
    },
  });
  assert.deepEqual(waits, [5000, 2000]);
  assert.equal(result.status, 'requested');
  assert.deepEqual(posts, [['example-owner']]);
  assert.deepEqual(result.additional, []);
});
test('native dry-run fallback waits without sending requests', async () => {
  const { client, posts } = fixture({
    states: [pr(['example-a', 'example-b'])],
    reviews: [
      { user: { login: 'example-owner' }, state: 'COMMENTED', author_association: 'MEMBER' },
    ],
  });
  let waited = 0;
  const result = await execute(client, {
    config: { ...config, dryRun: true },
    sleep: async (ms: number) => {
      waited += ms;
    },
  });
  assert.equal(waited, 5000);
  assert.equal(result.status, 'planned');
  assert.deepEqual(result.requests, ['example-owner']);
  assert.deepEqual(posts, []);
});
