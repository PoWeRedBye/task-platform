import type { TaskDto } from '@task-platform/api-types-generator';

import { TaskItem } from '@/components/task-item';

interface TaskListProps {
  tasks: TaskDto[];
  onDelete: (id: string) => Promise<void>;
}

export function TaskList({ tasks, onDelete }: Readonly<TaskListProps>) {
  return (
    <ul className="task-list" aria-label="Tasks">
      {tasks.map((task) => (
        <TaskItem key={task.id} task={task} onDelete={onDelete} />
      ))}
    </ul>
  );
}
