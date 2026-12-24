'use client';

import { GROUP_NAME_MAX_LENGTH } from '@task-platform/api-types-generator';

import { SingleFieldForm } from '@/components/single-field-form';
import { checkGroupName } from '@/lib/team-input';

interface CreateGroupFormProps {
  onCreate: (name: string) => Promise<unknown>;
}

/** Creates a group; its creator becomes the admin. */
export function CreateGroupForm({ onCreate }: Readonly<CreateGroupFormProps>) {
  return (
    <SingleFieldForm
      label="Create a group"
      placeholder="Group name"
      submitLabel="Create group"
      pendingLabel="Creating…"
      maxLength={GROUP_NAME_MAX_LENGTH + 1}
      check={checkGroupName}
      onSubmit={onCreate}
      failureMessage="Could not create the group."
    />
  );
}
