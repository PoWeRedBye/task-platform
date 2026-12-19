import { TASK_TITLE_MAX_LENGTH } from '@task-platform/api-types-generator';

export type TaskTitleCheck = { ok: true; title: string } | { ok: false; error: string };

/**
 * Client-side mirror of the API's CreateTaskRequestDto rules, for instant feedback.
 * The API stays the authority; the limit comes from the generated OpenAPI contract.
 */
export function checkTaskTitle(raw: string): TaskTitleCheck {
  const title = raw.trim();
  if (title.length === 0) return { ok: false, error: 'Title must not be empty' };
  if (title.length > TASK_TITLE_MAX_LENGTH) {
    return { ok: false, error: `Title must be at most ${TASK_TITLE_MAX_LENGTH} characters` };
  }
  return { ok: true, title };
}
