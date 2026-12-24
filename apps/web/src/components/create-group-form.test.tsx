import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { GROUP_NAME_MAX_LENGTH } from '@task-platform/api-types-generator';

import { CreateGroupForm } from './create-group-form';

describe('CreateGroupForm', () => {
  it('creates a group with the trimmed name', async () => {
    const onCreate = jest.fn().mockResolvedValue(undefined);
    render(<CreateGroupForm onCreate={onCreate} />);

    await userEvent.type(screen.getByLabelText('Create a group'), '  Platform team ');
    await userEvent.click(screen.getByRole('button', { name: 'Create group' }));

    expect(onCreate).toHaveBeenCalledWith('Platform team');
  });

  it('rejects a name over the limit', async () => {
    const onCreate = jest.fn();
    render(<CreateGroupForm onCreate={onCreate} />);

    await userEvent.click(screen.getByLabelText('Create a group'));
    await userEvent.paste('x'.repeat(GROUP_NAME_MAX_LENGTH + 1));
    await userEvent.click(screen.getByRole('button', { name: 'Create group' }));

    expect(onCreate).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(`at most ${GROUP_NAME_MAX_LENGTH}`);
  });
});
