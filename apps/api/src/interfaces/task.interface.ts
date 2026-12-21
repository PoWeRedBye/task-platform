/** Domain representation of a task, independent of the persistence technology. */
export interface Task {
  id: string;
  title: string;
  createdAt: Date;
}

/** What a user provides to create a task (already validated and trimmed at the HTTP boundary). */
export interface CreateTaskInput {
  title: string;
}

export interface NewTask {
  /** Owner of the task: the Cognito `sub` of the user who created it. */
  ownerId: string;
  title: string;
}

/** Where the next page starts: the newest-first position of the last task of the previous page. */
export interface TaskCursor {
  createdAt: Date;
  id: string;
}

/** One page request: at most `limit` tasks, starting after `after` (null: the first page). */
export interface TaskPageQuery {
  limit: number;
  after: TaskCursor | null;
}

/** One page of tasks, newest first, and the cursor of the next page (null: this is the last one). */
export interface TaskPage {
  items: Task[];
  next: TaskCursor | null;
}
