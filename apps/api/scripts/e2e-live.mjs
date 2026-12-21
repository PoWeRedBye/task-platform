// End-to-end check against a deployed API with the access tokens of two real Cognito users.
// Creates tasks as both, verifies list/delete/ownership behaviour, and always removes what it made.
//
//   API_URL=… ACCESS_TOKEN=… OTHER_ACCESS_TOKEN=… [E2E_RUN_ID=…] node e2e-live.mjs        # checks
//   API_URL=… ACCESS_TOKEN=… OTHER_ACCESS_TOKEN=… E2E_RUN_ID=… node e2e-live.mjs --cleanup # cleanup
//
// Every task of a run is titled "[e2e <run id>] …" (in CI the run id is
// "<GitHub run id>-<attempt>"). Cleanup deletes only the tasks of this namespace, so it never
// touches real tasks, another run that is going on at the same time, or another attempt.
import assert from 'node:assert/strict';

const cleanupOnly = process.argv.includes('--cleanup');
const apiUrl = (process.env.API_URL ?? '').replace(/\/+$/, '');
const token = process.env.ACCESS_TOKEN ?? '';
// The second user: isolation is checked in both directions.
const otherToken = process.env.OTHER_ACCESS_TOKEN ?? '';

function fail(message) {
  console.error(message);
  process.exit(2);
}

if (!apiUrl || !token || !otherToken)
  fail('API_URL, ACCESS_TOKEN and OTHER_ACCESS_TOKEN are required');

// A cleanup must name the run it cleans up, and so must CI; a local check run makes its own id.
let runId = process.env.E2E_RUN_ID ?? '';
if (!runId && (cleanupOnly || process.env.GITHUB_ACTIONS)) fail('E2E_RUN_ID is required');
runId ||= `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
// Letters, digits, dot, dash and underscore only, so one namespace can never be a prefix of another.
if (!/^[\w.-]{1,64}$/.test(runId)) fail(`E2E_RUN_ID must match [A-Za-z0-9_.-]{1,64}: ${runId}`);
const NAMESPACE = `[e2e ${runId}]`;

async function call(method, path, { body, auth = true, as = token } = {}) {
  const headers = { accept: 'application/json' };
  if (auth) headers.authorization = `Bearer ${as}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${apiUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await response.text();
  const requestId = response.headers.get('x-request-id');
  return { status: response.status, body: text ? JSON.parse(text) : undefined, requestId };
}

async function cleanupFor(as) {
  const list = await call('GET', '/tasks', { as });
  assert.equal(list.status, 200, `list for cleanup failed (request ${list.requestId})`);
  const leftovers = list.body.filter((task) => task.title.startsWith(`${NAMESPACE} `));
  for (const task of leftovers) {
    const removed = await call('DELETE', `/tasks/${task.id}`, { as });
    assert.ok([204, 404].includes(removed.status), `cleanup of ${task.id} failed`);
  }
  return leftovers.length;
}

/** Each user can only delete their own tasks, so cleanup runs once per user. */
async function cleanup() {
  const removed = (await cleanupFor(token)) + (await cleanupFor(otherToken));
  console.log(`cleanup ${NAMESPACE}: removed ${removed} task(s)`);
}

const checks = [];
function check(name, fn) {
  checks.push({ name, fn });
}

const state = {};

check('health is public and returns a request id', async () => {
  const health = await call('GET', '/health', { auth: false });
  assert.equal(health.status, 200);
  assert.equal(health.body.status, 'ok');
  assert.match(health.requestId ?? '', /^[0-9a-f-]{36}$/);
});

check('task routes reject requests without a token', async () => {
  const anonymous = await call('GET', '/tasks', { auth: false });
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.body.message, 'Authentication required');
});

check('task routes reject a forged token', async () => {
  const forged = await fetch(`${apiUrl}/tasks`, {
    headers: { authorization: 'Bearer eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ4In0.forged' },
  });
  assert.equal(forged.status, 401);
});

check('creates a task for the signed-in user', async () => {
  const created = await call('POST', '/tasks', { body: { title: `  ${NAMESPACE} api  ` } });
  assert.equal(created.status, 201, `create failed (request ${created.requestId})`);
  assert.equal(created.body.title, `${NAMESPACE} api`, 'title is trimmed');
  assert.equal(created.body.ownerId, undefined, 'owner id is not exposed');
  state.task = created.body;
});

check('lists the new task newest first', async () => {
  const list = await call('GET', '/tasks');
  assert.equal(list.status, 200);
  assert.equal(list.body[0]?.id, state.task.id);
});

check('another user does not see the task', async () => {
  const list = await call('GET', '/tasks', { as: otherToken });
  assert.equal(list.status, 200);
  assert.ok(!list.body.some((task) => task.id === state.task.id));
});

check('another user cannot delete the task (404, task survives)', async () => {
  const attempt = await call('DELETE', `/tasks/${state.task.id}`, { as: otherToken });
  assert.equal(attempt.status, 404);
  const list = await call('GET', '/tasks');
  assert.ok(
    list.body.some((task) => task.id === state.task.id),
    'owner still has the task',
  );
});

check(
  'the other way round: the first user neither sees nor deletes the other user’s task',
  async () => {
    const theirs = await call('POST', '/tasks', {
      body: { title: `${NAMESPACE} other user` },
      as: otherToken,
    });
    assert.equal(
      theirs.status,
      201,
      `create as the other user failed (request ${theirs.requestId})`,
    );
    const list = await call('GET', '/tasks');
    assert.ok(
      !list.body.some((task) => task.id === theirs.body.id),
      'not listed for the first user',
    );
    const attempt = await call('DELETE', `/tasks/${theirs.body.id}`);
    assert.equal(attempt.status, 404);
    const own = await call('GET', '/tasks', { as: otherToken });
    assert.ok(
      own.body.some((task) => task.id === theirs.body.id),
      'the other user still has the task',
    );
    const removed = await call('DELETE', `/tasks/${theirs.body.id}`, { as: otherToken });
    assert.equal(removed.status, 204);
  },
);

check('rejects invalid input', async () => {
  const invalid = await call('POST', '/tasks', { body: { title: '   ' } });
  assert.equal(invalid.status, 400);
  const badId = await call('DELETE', '/tasks/not-an-id');
  assert.equal(badId.status, 400);
});

check('deletes the task, then reports it as gone', async () => {
  const removed = await call('DELETE', `/tasks/${state.task.id}`);
  assert.equal(removed.status, 204);
  const again = await call('DELETE', `/tasks/${state.task.id}`);
  assert.equal(again.status, 404);
  const list = await call('GET', '/tasks');
  assert.ok(!list.body.some((task) => task.id === state.task.id));
});

console.log(`run ${NAMESPACE}`);
if (cleanupOnly) {
  await cleanup();
} else {
  let failed = 0;
  try {
    for (const { name, fn } of checks) {
      try {
        await fn();
        console.log(`ok   ${name}`);
      } catch (error) {
        failed += 1;
        console.log(`FAIL ${name}: ${error.message}`);
        break; // later checks depend on earlier ones
      }
    }
  } finally {
    await cleanup();
  }
  console.log(failed ? 'e2e failed' : `e2e passed (${checks.length} checks)`);
  process.exitCode = failed ? 1 : 0;
}
