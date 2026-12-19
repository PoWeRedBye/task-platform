import type { TaskDto } from '@task-platform/shared';

/** Domain representation of a task, independent of the persistence technology. */
export interface Task {
  id: string;
  title: string;
  createdAt: Date;
}

export interface NewTask {
  title: string;
}

export function toTaskDto(task: Task): TaskDto {
  return { id: task.id, title: task.title, createdAt: task.createdAt.toISOString() };
}
