import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  messages: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  invalidate: vi.fn(),
  toast: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));
vi.mock('@/templates', async () => ({
  AdminPageLayout: (await import('./admin-test-support')).AdminPageLayoutStub,
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
}));
vi.mock('@/utils', () => ({ toast: mocks.toast }));
vi.mock(
  '@/components/ui/select',
  async () => (await import('./admin-test-support')).selectModule
);
vi.mock('@/pages/Admin/admin.hooks', () => ({
  useAdminSystemMessagesQuery: mocks.messages,
  useAdminSystemMessageCreateMutation: () => ({
    mutateAsync: mocks.create,
    isPending: false,
  }),
  useAdminSystemMessageUpdateMutation: () => ({
    mutateAsync: mocks.update,
    isPending: false,
  }),
  useAdminSystemMessageDeleteMutation: () => ({
    mutateAsync: mocks.remove,
    isPending: false,
  }),
}));

import { AdminSystemMessagesPage } from '@/pages/Admin/AdminSystemMessagesPage';
import { pickDateTime } from '../../utils/pickers';

const base = {
  createdAt: '2026-11-01T10:00:00.000Z',
  updatedAt: '2026-11-02T10:00:00.000Z',
};
const items = [
  {
    ...base,
    id: 1,
    title: 'Maintenance',
    message: 'Planned downtime',
    severity: 'WARNING' as const,
    publishedAt: '2026-11-01T10:00:00.000Z',
    expiresAt: '2099-01-01T10:00:00.000Z',
  },
  {
    ...base,
    id: 2,
    title: null,
    message: 'Draft text',
    severity: 'INFO' as const,
    publishedAt: null,
    expiresAt: null,
  },
  {
    ...base,
    id: 3,
    title: 'Old',
    message: 'Expired text',
    severity: 'ERROR' as const,
    publishedAt: '2020-01-01T10:00:00.000Z',
    expiresAt: '2020-02-01T10:00:00.000Z',
  },
  {
    ...base,
    id: 4,
    title: 'Done',
    message: 'Great',
    severity: 'SUCCESS' as const,
    publishedAt: '2026-01-01T10:00:00.000Z',
    expiresAt: null,
  },
];

beforeEach(() => {
  mocks.messages.mockReturnValue({
    data: { total: items.length, items },
    isLoading: false,
    error: null,
  });
  mocks.create.mockResolvedValue({});
  mocks.update.mockResolvedValue({});
  mocks.remove.mockResolvedValue({});
});
afterEach(() => vi.clearAllMocks());

describe('AdminSystemMessagesPage', () => {
  it('renders messages with severity and status labels', () => {
    render(<AdminSystemMessagesPage />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Pages.Admin.SystemMessages.Title',
      })
    ).toBeInTheDocument();
    expect(screen.getByText('Maintenance')).toBeInTheDocument();
    expect(
      screen.getByText('Pages.Admin.SystemMessages.Dialog.Untitled')
    ).toBeInTheDocument();
    for (const label of ['Published', 'Draft', 'Expired']) {
      expect(
        screen.getAllByText(`Pages.Admin.SystemMessages.Status.${label}`).length
      ).toBeGreaterThan(0);
    }
    for (const severity of ['INFO', 'WARNING', 'ERROR', 'SUCCESS']) {
      expect(
        screen.getByText(`Pages.Admin.SystemMessages.Severity.${severity}`)
      ).toBeInTheDocument();
    }
  });

  it('validates and creates a message', async () => {
    render(<AdminSystemMessagesPage />);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Admin.SystemMessages.Actions.Add',
      })
    );
    expect(
      await screen.findByText('Pages.Admin.SystemMessages.Dialog.CreateTitle')
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Admin.SystemMessages.Actions.Create',
      })
    );
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: 'Pages.Admin.SystemMessages.Toast.MessageRequired',
      })
    );

    fireEvent.change(
      screen.getByLabelText('Pages.Admin.SystemMessages.Fields.Title'),
      { target: { value: ' Notice ' } }
    );
    fireEvent.change(
      screen.getByLabelText('Pages.Admin.SystemMessages.Fields.Message'),
      { target: { value: 'Hello runners' } }
    );
    await pickDateTime(
      screen.getByLabelText('Pages.Admin.SystemMessages.Fields.ExpiresAt'),
      '2099-05-01T10:00'
    );
    fireEvent.click(
      screen.getByRole('option', {
        name: 'Pages.Admin.SystemMessages.Severity.ERROR',
      })
    );
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Admin.SystemMessages.Actions.Create',
      })
    );

    await waitFor(() =>
      expect(mocks.create).toHaveBeenCalledWith({
        title: 'Notice',
        message: 'Hello runners',
        severity: 'ERROR',
        expiresAt: new Date('2099-05-01T10:00').toISOString(),
        published: true,
      })
    );
    await waitFor(() =>
      expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ['admin'] })
    );
  });

  it('edits, toggles publication and deletes messages', async () => {
    render(<AdminSystemMessagesPage />);

    fireEvent.click(
      screen.getAllByRole('button', {
        name: 'Pages.Admin.SystemMessages.Actions.Edit',
      })[0]!
    );
    expect(
      await screen.findByLabelText('Pages.Admin.SystemMessages.Fields.Title')
    ).toHaveValue('Maintenance');
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Admin.SystemMessages.Actions.Save',
      })
    );
    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith(
        expect.objectContaining({
          messageId: 1,
          data: expect.objectContaining({ message: 'Planned downtime' }),
        })
      )
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );

    fireEvent.click(
      screen.getAllByRole('button', {
        name: 'Pages.Admin.SystemMessages.Actions.Unpublish',
      })[0]!
    );
    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith({
        messageId: 1,
        data: { published: false },
      })
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Admin.SystemMessages.Actions.Publish',
      })
    );
    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith({
        messageId: 2,
        data: { published: true },
      })
    );

    fireEvent.click(
      screen.getAllByRole('button', {
        name: 'Pages.Admin.SystemMessages.Actions.Delete',
      })[1]!
    );
    expect(
      await screen.findByText('Pages.Admin.SystemMessages.Confirm.DeleteTitle')
    ).toBeInTheDocument();
    fireEvent.click(
      screen
        .getAllByRole('button', {
          name: 'Pages.Admin.SystemMessages.Actions.Delete',
        })
        .at(-1)!
    );
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith(2));
  });

  it('reports failures from every action', async () => {
    mocks.update.mockRejectedValue(new Error('update failed'));
    mocks.remove.mockRejectedValue('nope');
    mocks.create.mockRejectedValue(new Error('create failed'));
    render(<AdminSystemMessagesPage />);

    fireEvent.click(
      screen.getAllByRole('button', {
        name: 'Pages.Admin.SystemMessages.Actions.Unpublish',
      })[0]!
    );
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'update failed' })
      )
    );

    fireEvent.click(
      screen.getAllByRole('button', {
        name: 'Pages.Admin.SystemMessages.Actions.Delete',
      })[0]!
    );
    await screen.findByText('Pages.Admin.SystemMessages.Confirm.DeleteTitle');
    fireEvent.click(
      screen
        .getAllByRole('button', {
          name: 'Pages.Admin.SystemMessages.Actions.Delete',
        })
        .at(-1)!
    );
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Pages.Admin.SystemMessages.Toast.UnknownError',
        })
      )
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Admin.SystemMessages.Actions.Add',
      })
    );
    fireEvent.change(
      await screen.findByLabelText('Pages.Admin.SystemMessages.Fields.Message'),
      { target: { value: 'x' } }
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Admin.SystemMessages.Actions.Create',
      })
    );
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'create failed' })
      )
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Admin.SystemMessages.Actions.Cancel',
      })
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
  });
});
