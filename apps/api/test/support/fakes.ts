import type { NewTask, Task } from '../../src/interfaces/task.interface.js';
import { TasksRepository } from '../../src/repository/tasks.repository.js';

/** In-memory TasksRepository for tests that exercise the HTTP stack without a database. */
export class InMemoryTasksRepository extends TasksRepository {
  readonly tasks: Task[] = [];
  private sequence = 0;
  failWith: Error | undefined;

  findMany(limit: number): Promise<Task[]> {
    if (this.failWith) return Promise.reject(this.failWith);
    const newestFirst = [...this.tasks].sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
    );
    return Promise.resolve(newestFirst.slice(0, limit));
  }

  create(task: NewTask): Promise<Task> {
    if (this.failWith) return Promise.reject(this.failWith);
    this.sequence += 1;
    const created: Task = {
      id: this.sequence.toString(16).padStart(24, '0'),
      title: task.title,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, this.sequence)),
    };
    this.tasks.push(created);
    return Promise.resolve(created);
  }

  delete(id: string): Promise<boolean> {
    if (this.failWith) return Promise.reject(this.failWith);
    const index = this.tasks.findIndex((task) => task.id === id);
    if (index === -1) return Promise.resolve(false);
    this.tasks.splice(index, 1);
    return Promise.resolve(true);
  }
}

/** Captures JSON log lines written by JsonLogger. */
export function captureLogs(): { lines: Record<string, unknown>[]; write: (line: string) => void } {
  const lines: Record<string, unknown>[] = [];
  return {
    lines,
    write: (line: string) => {
      lines.push(JSON.parse(line) as Record<string, unknown>);
    },
  };
}
