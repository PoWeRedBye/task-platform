// End-to-end check against a deployed API with a real Cognito access token.
// Creates one task, verifies list/delete/ownership behaviour, and always removes what it made.
//
//   API_URL=https://... ACCESS_TOKEN=... node apps/api/scripts/e2e-live.mjs           # run checks
//   API_URL=https://... ACCESS_TOKEN=... node apps/api/scripts/e2e-live.mjs --cleanup # only clean up
//
// Every task it creates has a title starting with E2E_PREFIX, and cleanup deletes all of them,
// including leftovers of an earlier run that failed half-way. Other tasks are never touched.
import assert from 'node:assert/strict';

export const E2E_PREFIX = '[e2e]';

const apiUrl = (process.env.API_URL ?? '').replace(/\/+$/, '');
const token = process.env.ACCESS_TOKEN ?? '';
// Second user, for the isolation checks; they are skipped when it is not configured.
const otherToken = process.env.OTHER_ACCESS_TOKEN ?? '';
const runId = process.env.E2E_RUN_ID ?? `local-${Date.now()}`;
if (!apiUrl || !token) {
  console.error('API_URL and ACCESS_TOKEN are required');
  process.exit(2);
}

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
  const leftovers = list.body.filter((task) => task.title.startsWith(E2E_PREFIX));
  for (const task of leftovers) {
    const removed = await call('DELETE', `/tasks/${task.id}`, { as });
    assert.ok([204, 404].includes(removed.status), `cleanup of ${task.id} failed`);
  }
  return leftovers.length;
}

/** Each user can only delete their own tasks, so cleanup runs once per user. */
async function cleanup() {
  let removed = await cleanupFor(token);
  if (otherToken) removed += await cleanupFor(otherToken);
  console.log(`cleanup: removed ${removed} e2e task(s)`);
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
  const created = await call('POST', '/tasks', { body: { title: `  ${E2E_PREFIX} ${runId}  ` } });
  assert.equal(created.status, 201, `create failed (request ${created.requestId})`);
  assert.equal(created.body.title, `${E2E_PREFIX} ${runId}`, 'title is trimmed');
  assert.equal(created.body.ownerId, undefined, 'owner id is not exposed');
  state.task = created.body;
});

check('lists the new task newest first', async () => {
  const list = await call('GET', '/tasks');
  assert.equal(list.status, 200);
  assert.equal(list.body[0]?.id, state.task.id);
});

if (otherToken) {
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
} else {
  console.log('skip isolation checks: OTHER_ACCESS_TOKEN not set');
}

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

if (process.argv.includes('--cleanup')) {
  await cleanup();
} else {
  let failed = 0;
  try {
    await cleanup(); // leftovers of an earlier failed run must not affect the checks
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
