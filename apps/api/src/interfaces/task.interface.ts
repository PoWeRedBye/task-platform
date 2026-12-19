/** Domain representation of a task, independent of the persistence technology. */
export interface Task {
  id: string;
  title: string;
  createdAt: Date;
}

export interface NewTask {
  title: string;
}
