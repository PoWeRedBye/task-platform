import { jest } from '@jest/globals';

import { InvalidAccessTokenError } from '../../src/common/errors/index.js';
import type {
  AuthenticatedUser,
  NewTask,
  Task,
  TaskCursor,
  TaskPageQuery,
} from '../../src/interfaces/index.js';
import { TasksRepository } from '../../src/repository/index.js';
import { AccessTokenVerifier } from '../../src/services/index.js';

/** In-memory TasksRepository for tests that exercise the HTTP stack without a database. */
export class InMemoryTasksRepository extends TasksRepository {
  readonly tasks: (Task & { ownerId: string })[] = [];
  private sequence = 0;
  failWith: Error | undefined;

  findPage(ownerId: string, { limit, after }: TaskPageQuery): Promise<Task[]> {
    if (this.failWith) return Promise.reject(this.failWith);
    const newestFirst = this.tasks
      .filter((task) => task.ownerId === ownerId)
      .sort((a, b) => compareNewestFirst(a, b))
      .filter((task) => !after || compareNewestFirst(task, after) > 0);
    return Promise.resolve(newestFirst.slice(0, limit).map(withoutOwner));
  }

  create(task: NewTask): Promise<Task> {
    if (this.failWith) return Promise.reject(this.failWith);
    this.sequence += 1;
    const created = {
      id: `0194f000-0000-7000-8000-${this.sequence.toString(16).padStart(12, '0')}`,
      ownerId: task.ownerId,
      title: task.title,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, this.sequence)),
    };
    this.tasks.push(created);
    return Promise.resolve(withoutOwner(created));
  }

  delete(ownerId: string, id: string): Promise<boolean> {
    if (this.failWith) return Promise.reject(this.failWith);
    const index = this.tasks.findIndex((task) => task.id === id && task.ownerId === ownerId);
    if (index === -1) return Promise.resolve(false);
    this.tasks.splice(index, 1);
    return Promise.resolve(true);
  }
}

function withoutOwner({ id, title, createdAt }: Task): Task {
  return { id, title, createdAt };
}

/**
 * Token verifier for tests: `test.<id>` is a valid token for user <id>, anything else is
 * rejected like an invalid Cognito token. `failWith` simulates an unreachable JWKS endpoint.
 */
export class FakeAccessTokenVerifier extends AccessTokenVerifier {
  failWith: Error | undefined;

  verify(token: string): Promise<AuthenticatedUser> {
    if (this.failWith) return Promise.reject(this.failWith);
    const match = /^test\.(.+)$/.exec(token);
    if (!match?.[1]) return Promise.reject(new InvalidAccessTokenError());
    return Promise.resolve({ id: match[1] });
  }
}

/**
 * Captures what JsonLogger writes to stdout as parsed JSON lines for the rest of the test.
 * The stdout spy is removed after each test (test/support/setup-after-env.ts).
 */
export function captureLogs(): { lines: Record<string, unknown>[] } {
  const lines: Record<string, unknown>[] = [];
  jest.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => {
    for (const line of String(chunk).split('\n')) {
      if (line.startsWith('{')) lines.push(JSON.parse(line) as Record<string, unknown>);
    }
    return true;
  });
  return { lines };
}

/** Same order as the Prisma repository: createdAt descending, then id descending. */
function compareNewestFirst(a: TaskCursor, b: TaskCursor): number {
  return b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id);
}
