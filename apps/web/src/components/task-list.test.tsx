import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { makeTask } from '@test/support/fixtures';

import { TaskList } from './task-list';

describe('TaskList', () => {
  it('renders the tasks in the given order', () => {
    render(
      <TaskList tasks={[makeTask('1', 'First'), makeTask('2', 'Second')]} onDelete={jest.fn()} />,
    );

    const items = within(screen.getByRole('list', { name: 'Tasks' })).getAllByRole('listitem');
    expect(items.map((item) => item.querySelector('.task-list__title')?.textContent)).toEqual([
      'First',
      'Second',
    ]);
  });

  it('deletes the task whose button was pressed', async () => {
    const onDelete = jest.fn().mockResolvedValue(undefined);
    render(
      <TaskList tasks={[makeTask('1', 'First'), makeTask('2', 'Second')]} onDelete={onDelete} />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Delete task "Second"' }));
    expect(onDelete).toHaveBeenCalledWith('2');
  });
});
