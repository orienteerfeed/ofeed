import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TFunction } from 'i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { UploadedFile } from '@/types/upload';

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  request: vi.fn(),
}));

vi.mock('@/utils', () => ({ toast: mocks.toast }));
vi.mock('@/hooks/useRequest', () => ({
  useRequest: () => ({ request: mocks.request }),
}));
vi.mock('@/lib/api/endpoints', () => ({
  ENDPOINTS: { eventRentalCardsImport: (id: string) => `/import/${id}` },
}));
vi.mock('@/components/molecules', () => ({
  DragDropContainer: (props: {
    uploadedFiles: UploadedFile[];
    onUpload: (files: UploadedFile[]) => void;
    onDelete: (index: number) => void;
  }) => (
    <div>
      <button
        type="button"
        onClick={() =>
          props.onUpload([
            { name: 'a.csv', blob: new Blob(['1']) } as UploadedFile,
            { name: 'b.csv', blob: new Blob(['2']) } as UploadedFile,
          ])
        }
      >
        pick
      </button>
      <button type="button" onClick={() => props.onDelete(0)}>
        remove
      </button>
      <span data-testid="count">{props.uploadedFiles.length}</span>
    </div>
  ),
}));

import { RentalCardImportDialog } from '@/pages/Event/Settings/RentalCardImportDialog';

const t = ((key: string) => key) as unknown as TFunction;
const P = 'Pages.Event.Settings.Services.RentalCards.ImportDialog';

function renderDialog() {
  const onOpenChange = vi.fn();
  const onImported = vi.fn();
  render(
    <RentalCardImportDialog
      t={t}
      eventId="e1"
      open
      onOpenChange={onOpenChange}
      onImported={onImported}
    />
  );
  return { onOpenChange, onImported };
}

beforeEach(() => vi.clearAllMocks());

describe('RentalCardImportDialog', () => {
  it('warns when no file is selected', async () => {
    renderDialog();

    fireEvent.click(screen.getByRole('button', { name: `${P}.Import` }));

    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'warning' })
    );
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it('keeps only the first file and removes it on delete', () => {
    renderDialog();

    fireEvent.click(screen.getByText('pick'));
    expect(screen.getByTestId('count')).toHaveTextContent('1');
    fireEvent.click(screen.getByText('remove'));
    expect(screen.getByTestId('count')).toHaveTextContent('0');
  });

  it('uploads the file and reports success', async () => {
    mocks.request.mockImplementation(
      async (
        _url: string,
        opts: { onSuccess: (d: unknown) => Promise<void> }
      ) => opts.onSuccess({ imported: 3 })
    );
    const { onOpenChange, onImported } = renderDialog();

    fireEvent.click(screen.getByText('pick'));
    fireEvent.click(screen.getByRole('button', { name: `${P}.Import` }));

    await waitFor(() => expect(onImported).toHaveBeenCalledTimes(1));
    expect(mocks.request).toHaveBeenCalledWith(
      '/import/e1',
      expect.objectContaining({ method: 'POST', body: expect.any(FormData) })
    );
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'default' })
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('shows the server error message on failure', async () => {
    mocks.request.mockImplementation(
      async (_url: string, opts: { onError: (m: string) => void }) =>
        opts.onError('Bad CSV')
    );
    const { onImported } = renderDialog();

    fireEvent.click(screen.getByText('pick'));
    fireEvent.click(screen.getByRole('button', { name: `${P}.Import` }));

    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Bad CSV', variant: 'error' })
      )
    );
    expect(onImported).not.toHaveBeenCalled();
  });

  it('closes via cancel', () => {
    const { onOpenChange } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Operations.Cancel' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
