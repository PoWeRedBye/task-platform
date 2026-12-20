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
