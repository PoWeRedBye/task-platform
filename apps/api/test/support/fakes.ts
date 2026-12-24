import type { NewTask, Task, TaskCursor, TaskPageQuery } from '../../src/interfaces/index.js';
import { TasksRepository } from '../../src/repository/index.js';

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

/** Same order as the Prisma repository: createdAt descending, then id descending. */
function compareNewestFirst(a: TaskCursor, b: TaskCursor): number {
  return b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id);
}
