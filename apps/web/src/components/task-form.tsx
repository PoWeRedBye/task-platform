'use client';

import type { CreateTaskRequest } from '@task-platform/api-types-generator';
import { TASK_TITLE_MAX_LENGTH } from '@task-platform/api-types-generator';

import { SingleFieldForm } from '@/components/single-field-form';
import { checkTaskTitle } from '@/lib/task-title';

interface TaskFormProps {
  onCreate: (input: CreateTaskRequest) => Promise<unknown>;
}

export function TaskForm({ onCreate }: Readonly<TaskFormProps>) {
  return (
    <SingleFieldForm
      label="New task"
      placeholder="What needs to be done?"
      submitLabel="Add task"
      pendingLabel="Adding…"
      maxLength={TASK_TITLE_MAX_LENGTH + 1}
      check={checkTaskTitle}
      onSubmit={(title) => onCreate({ title })}
      failureMessage="Could not create the task."
    />
  );
}
