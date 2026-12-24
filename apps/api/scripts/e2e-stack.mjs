// End-to-end check of the running task API and identity service with the access tokens of two
// real users of the user pool. Creates tasks and a group as both, verifies ownership, isolation and
// the group rules, and always removes what it made. e2e-stack.sh signs the users in against the
// local stack and runs this script.
//
//   API_URL=… IDENTITY_URL=… ACCESS_TOKEN=… OTHER_ACCESS_TOKEN=… [E2E_RUN_ID=…] node e2e-stack.mjs
//   … E2E_RUN_ID=… node e2e-stack.mjs --cleanup
//
// Every task and group of a run is named "[e2e <run id>] …" (in CI the run id is
// "<GitHub run id>-<attempt>"). Cleanup deletes only the tasks and groups of this namespace, so it
// never touches real data, another run that is going on at the same time, or another attempt.
import assert from 'node:assert/strict';

const cleanupOnly = process.argv.includes('--cleanup');
const apiUrl = (process.env.API_URL ?? '').replace(/\/+$/, '');
const identityUrl = (process.env.IDENTITY_URL ?? '').replace(/\/+$/, '');
const token = process.env.ACCESS_TOKEN ?? '';
// The second user: isolation is checked in both directions.
const otherToken = process.env.OTHER_ACCESS_TOKEN ?? '';

function fail(message) {
  console.error(message);
  process.exit(2);
}

if (!apiUrl || !identityUrl || !token || !otherToken)
  fail('API_URL, IDENTITY_URL, ACCESS_TOKEN and OTHER_ACCESS_TOKEN are required');

// A cleanup must name the run it cleans up, and so must CI; a local check run makes its own id.
let runId = process.env.E2E_RUN_ID ?? '';
if (!runId && (cleanupOnly || process.env.GITHUB_ACTIONS)) fail('E2E_RUN_ID is required');
runId ||= `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
// Letters, digits, dot, dash and underscore only, so one namespace can never be a prefix of another.
if (!/^[\w.-]{1,64}$/.test(runId)) fail(`E2E_RUN_ID must match [A-Za-z0-9_.-]{1,64}: ${runId}`);
const NAMESPACE = `[e2e ${runId}]`;

async function call(method, path, { body, auth = true, as = token, base = apiUrl } = {}) {
  const headers = { accept: 'application/json' };
  if (auth) headers.authorization = `Bearer ${as}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await response.text();
  const requestId = response.headers.get('x-request-id');
  const nextCursor = response.headers.get('x-next-cursor');
  return {
    status: response.status,
    body: text ? JSON.parse(text) : undefined,
    requestId,
    nextCursor,
  };
}

/**
 * Every task of a user, following the page cursors: a check that a task is absent must see all
 * pages, or a task on a later page would pass it silently.
 */
async function listAll(as = token) {
  const tasks = [];
  let cursor = null;
  for (let page = 0; page < 100; page += 1) {
    const query = cursor ? `?limit=100&cursor=${encodeURIComponent(cursor)}` : '?limit=100';
    const list = await call('GET', `/tasks${query}`, { as });
    assert.equal(list.status, 200, `list failed (request ${list.requestId})`);
    tasks.push(...list.body);
    cursor = list.nextCursor;
    if (!cursor) return tasks;
  }
  throw new Error('more than 100 pages of tasks');
}

async function cleanupFor(as) {
  const leftovers = (await listAll(as)).filter((task) => task.title.startsWith(`${NAMESPACE} `));
  for (const task of leftovers) {
    const removed = await call('DELETE', `/tasks/${task.id}`, { as });
    assert.ok([204, 404].includes(removed.status), `cleanup of ${task.id} failed`);
  }
  return leftovers.length;
}

/** A call to the identity service. */
function identity(method, path, options = {}) {
  return call(method, path, { ...options, base: identityUrl });
}

/** Takes the user out of a group of this run: the admin deletes it, a member leaves it. */
async function leaveGroupFor(as) {
  const me = await identity('GET', '/me', { as });
  assert.equal(me.status, 200, `profile failed (request ${me.requestId})`);
  const group = me.body.group;
  if (!group?.name.startsWith(`${NAMESPACE} `)) return 0;
  const left = group.isAdmin
    ? await identity('DELETE', `/groups/${group.id}`, { as })
    : await identity('DELETE', `/groups/${group.id}/members/${me.body.id}`, { as });
  assert.ok([204, 404].includes(left.status), `cleanup of group ${group.id} failed`);
  return 1;
}

/** Each user can only delete their own tasks and group, so cleanup runs once per user. */
async function cleanup() {
  const removed = (await cleanupFor(token)) + (await cleanupFor(otherToken));
  // The member leaves first, so the admin's delete is the last change to the group.
  const groups = (await leaveGroupFor(otherToken)) + (await leaveGroupFor(token));
  console.log(`cleanup ${NAMESPACE}: removed ${removed} task(s), left ${groups} group(s)`);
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

check('pages through the list with a cursor', async () => {
  const first = await call('GET', '/tasks?limit=1');
  assert.equal(first.status, 200);
  assert.equal(first.body.length, 1);
  assert.equal(first.body[0].id, state.task.id);
  const bad = await call('GET', '/tasks?limit=0');
  assert.equal(bad.status, 400, 'limit=0 is not rejected');
  if (!first.nextCursor) return; // the e2e user has no other task: a single page is right
  const second = await call('GET', `/tasks?limit=1&cursor=${encodeURIComponent(first.nextCursor)}`);
  assert.equal(second.status, 200);
  assert.ok(
    !second.body.some((task) => task.id === state.task.id),
    'the second page repeats the first one',
  );
});

check('another user does not see the task', async () => {
  const list = await listAll(otherToken);
  assert.ok(
    !list.some((task) => task.id === state.task.id),
    "the other user's list contains the first user's task",
  );
});

check('another user cannot delete the task (404, task survives)', async () => {
  const attempt = await call('DELETE', `/tasks/${state.task.id}`, { as: otherToken });
  assert.equal(attempt.status, 404);
  const list = await listAll();
  assert.ok(
    list.some((task) => task.id === state.task.id),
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
    const list = await listAll();
    assert.ok(
      !list.some((task) => task.id === theirs.body.id),
      "the first user's list contains the other user's task",
    );
    const attempt = await call('DELETE', `/tasks/${theirs.body.id}`);
    assert.equal(attempt.status, 404);
    const own = await listAll(otherToken);
    assert.ok(
      own.some((task) => task.id === theirs.body.id),
      'the other user lost their task after the first user tried to delete it',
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
  const list = await listAll();
  assert.ok(!list.some((task) => task.id === state.task.id), 'the deleted task is still listed');
});

check('identity: health is public, group routes need a token', async () => {
  const health = await identity('GET', '/health', { auth: false });
  assert.equal(health.status, 200);
  assert.equal(health.body.status, 'ok');
  const anonymous = await identity('GET', '/me', { auth: false });
  assert.equal(anonymous.status, 401);
});

check('identity: both users start without a group', async () => {
  for (const as of [token, otherToken]) {
    const me = await identity('GET', '/me', { as });
    assert.equal(me.status, 200, `profile failed (request ${me.requestId})`);
    assert.equal(
      me.body.group,
      null,
      `${me.body.email} is already in "${me.body.group?.name}": an interrupted run? ` +
        'make e2e-stack-cleanup E2E_RUN_ID=<its run id>',
    );
  }
  const other = await identity('GET', '/me', { as: otherToken });
  state.other = other.body;
});

check('identity: the creator of a group is its admin, and one group is the limit', async () => {
  const created = await identity('POST', '/groups', { body: { name: `  ${NAMESPACE} team ` } });
  assert.equal(created.status, 201, `create group failed (request ${created.requestId})`);
  assert.equal(created.body.name, `${NAMESPACE} team`, 'name is trimmed');
  assert.equal(created.body.isAdmin, true);
  state.group = created.body;
  const second = await identity('POST', '/groups', { body: { name: `${NAMESPACE} second` } });
  assert.equal(second.status, 409);
});

check('identity: an outsider cannot see the members of a group', async () => {
  const members = await identity('GET', `/groups/${state.group.id}/members`, { as: otherToken });
  assert.equal(members.status, 404);
});

check('identity: the admin invites by email (stored lower-case), the invitee sees it', async () => {
  const invited = await identity('POST', `/groups/${state.group.id}/invitations`, {
    body: { email: state.other.email.toUpperCase() },
  });
  assert.equal(invited.status, 201, `invite failed (request ${invited.requestId})`);
  assert.equal(invited.body.email, state.other.email);
  const again = await identity('POST', `/groups/${state.group.id}/invitations`, {
    body: { email: state.other.email },
  });
  assert.equal(again.status, 409, 'the same address is invited twice');
  const received = await identity('GET', '/me/invitations', { as: otherToken });
  assert.equal(received.status, 200);
  state.invitation = received.body.find((item) => item.groupId === state.group.id);
  assert.ok(state.invitation, 'the invitee does not see the invitation');
  assert.equal(state.invitation.groupName, `${NAMESPACE} team`);
});

check('identity: accepting the invitation makes the invitee a member, not an admin', async () => {
  const accepted = await identity('POST', `/me/invitations/${state.invitation.id}/accept`, {
    as: otherToken,
  });
  assert.equal(accepted.status, 200, `accept failed (request ${accepted.requestId})`);
  assert.equal(accepted.body.id, state.group.id);
  assert.equal(accepted.body.isAdmin, false);
  const members = await identity('GET', `/groups/${state.group.id}/members`);
  assert.equal(members.status, 200);
  const roles = Object.fromEntries(members.body.map((member) => [member.userId, member.isAdmin]));
  assert.equal(roles[state.other.id], false);
  assert.equal(Object.values(roles).filter(Boolean).length, 1, 'exactly one admin');
  const pending = await identity('GET', `/groups/${state.group.id}/invitations`);
  assert.equal(pending.body.length, 0, 'the accepted invitation is still pending');
});

check('identity: a member can neither invite nor remove the admin', async () => {
  const invite = await identity('POST', `/groups/${state.group.id}/invitations`, {
    body: { email: `${runId}@example.com` },
    as: otherToken,
  });
  assert.equal(invite.status, 403);
  const me = await identity('GET', '/me');
  const remove = await identity('DELETE', `/groups/${state.group.id}/members/${me.body.id}`, {
    as: otherToken,
  });
  assert.equal(remove.status, 403);
});

check('identity: the admin removes the member, then deletes the group', async () => {
  const removed = await identity('DELETE', `/groups/${state.group.id}/members/${state.other.id}`);
  assert.equal(removed.status, 204);
  const other = await identity('GET', '/me', { as: otherToken });
  assert.equal(other.body.group, null, 'the removed member is still in the group');
  const deleted = await identity('DELETE', `/groups/${state.group.id}`);
  assert.equal(deleted.status, 204);
  const me = await identity('GET', '/me');
  assert.equal(me.body.group, null, 'the admin is still in the deleted group');
});

console.log(`run ${NAMESPACE}`);
if (cleanupOnly) {
  await cleanup();
} else {
  process.exitCode = await runChecks();
}

/**
 * Runs the checks in order and reports every one of them: passed, failed, or not run because an
 * earlier check failed (later checks depend on earlier ones). The run passes only if every check
 * ran and passed and the cleanup succeeded. In GitHub Actions each failure is also an error
 * annotation, and the results are a table in the job summary.
 */
async function runChecks() {
  const results = [];
  let stopped = false;
  for (const { name, fn } of checks) {
    if (stopped) {
      results.push({ name, status: 'not run' });
      continue;
    }
    try {
      await fn();
      results.push({ name, status: 'passed' });
    } catch (error) {
      results.push({ name, status: 'failed', detail: firstLine(error) });
      stopped = true;
    }
  }

  let cleanupError = null;
  try {
    await cleanup();
  } catch (error) {
    cleanupError = firstLine(error);
  }

  const label = { passed: 'PASS   ', failed: 'FAIL   ', 'not run': 'NOT RUN' };
  for (const { name, status, detail } of results) {
    console.log(`${label[status]} ${name}${detail ? `: ${detail}` : ''}`);
    if (status === 'failed') annotate('error', `e2e check failed: ${name}: ${detail}`);
  }
  if (cleanupError) {
    console.log(`FAIL    cleanup: ${cleanupError}`);
    annotate('error', `e2e cleanup failed: ${cleanupError}`);
  }

  const count = (status) => results.filter((result) => result.status === status).length;
  const ok = count('passed') === checks.length && checks.length > 0 && !cleanupError;
  const summary = `${count('passed')} passed, ${count('failed')} failed, ${count('not run')} not run, of ${checks.length} checks${cleanupError ? '; cleanup failed' : ''}`;
  console.log(`e2e ${ok ? 'passed' : 'FAILED'}: ${summary}`);
  await writeJobSummary(results, ok, summary);
  return ok ? 0 : 1;
}

/** The error message on one line (assert messages span several), at most 300 characters. */
function firstLine(error) {
  const text = String(error instanceof Error ? error.message : error);
  return text.replaceAll(/\s+/g, ' ').trim().slice(0, 300);
}

function annotate(level, message) {
  if (process.env.GITHUB_ACTIONS) console.log(`::${level}::${message.replaceAll('\n', ' ')}`);
}

async function writeJobSummary(results, ok, summary) {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (!file) return;
  const icon = { passed: '✅', failed: '❌', 'not run': '⏭️' };
  const rows = results.map(
    ({ name, status, detail }) =>
      `| ${icon[status]} ${status} | ${name} | ${(detail ?? '').replaceAll('|', '\\|')} |`,
  );
  const { appendFile } = await import('node:fs/promises');
  await appendFile(
    file,
    [
      `### Stack e2e ${NAMESPACE}: ${ok ? 'passed' : 'FAILED'}`,
      '',
      summary,
      '',
      '| Result | Check | Detail |',
      '| --- | --- | --- |',
      ...rows,
      '',
    ].join('\n'),
  );
}
