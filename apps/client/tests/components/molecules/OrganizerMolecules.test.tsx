import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithRouter } from '../../utils/router';

const mocks = vi.hoisted(() => ({
  user: null as null | {
    id: string;
    firstname: string;
    lastname: string;
    avatarUrl?: string;
  },
  runSearch: vi.fn(),
  search: {
    loading: false,
    data: undefined as
      | undefined
      | {
          searchEvents: Array<{
            id: string;
            name: string;
            location: string;
            organizer: string;
            date: string;
            published: boolean;
          }>;
        },
  },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options && 'name' in options ? `${key}:${String(options.name)}` : key,
    i18n: { language: 'en' },
  }),
}));
vi.mock('@/hooks/useAuth', () => ({ useUser: () => mocks.user }));
vi.mock('@apollo/client/react', () => ({
  useLazyQuery: () => [mocks.runSearch, mocks.search],
}));

import { ConfirmDialog } from '@/components/molecules/ConfirmDialog';
import { DragDropContainer } from '@/components/molecules/DragDropContainer';
import { PasswordStrengthIndicator } from '@/components/molecules/PasswordStrengthIndicator';
import { SearchBox } from '@/components/molecules/SearchBox';
import { UserAvatar } from '@/components/molecules/UserAvatar';

beforeEach(() => {
  mocks.user = null;
  mocks.runSearch.mockReset();
  mocks.search.loading = false;
  mocks.search.data = undefined;
});

describe('PasswordStrengthIndicator', () => {
  it.each([
    ['', 'VeryWeak'],
    ['abc', 'Weak'],
    ['abcdefgh', 'Fair'],
    ['Abcdefgh1', 'Strong'],
    ['Abcdefghijk1!', 'VeryStrong'],
  ])('rates %s as %s with a labelled meter', (password, level) => {
    render(<PasswordStrengthIndicator password={password} />);
    const meter = screen.getByRole('meter', {
      name: 'Molecules.PasswordStrength.Label',
    });
    expect(meter).toHaveAttribute(
      'aria-valuetext',
      `Molecules.PasswordStrength.Levels.${level}`
    );
    expect(
      screen.getAllByText(`Molecules.PasswordStrength.Levels.${level}`)
    ).toHaveLength(1);
  });
});

describe('ConfirmDialog', () => {
  it.each(['default', 'destructive'] as const)(
    'confirms and cancels in the %s variant',
    variant => {
      const onConfirm = vi.fn();
      const onOpenChange = vi.fn();
      render(
        <ConfirmDialog
          open
          onOpenChange={onOpenChange}
          title="Delete event?"
          description="This cannot be undone."
          variant={variant}
          onConfirm={onConfirm}
        />
      );
      expect(
        screen.getByRole('alertdialog', { name: 'Delete event?' })
      ).toHaveTextContent('This cannot be undone.');
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      expect(onConfirm).toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(onOpenChange).toHaveBeenCalledWith(false);
    }
  );
});

describe('UserAvatar', () => {
  it('renders initials with a translated label and a status dot', () => {
    const { container } = render(
      <UserAvatar firstName="Jan" lastName="Novák" showStatus isOnline />
    );
    expect(
      screen.getByRole('img', { name: 'Molecules.UserAvatar.Label:Jan Novák' })
    ).toHaveTextContent('JN');
    expect(container.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });

  it('uses the current user image and is clickable', () => {
    mocks.user = {
      id: 'u1',
      firstname: 'Eva',
      lastname: 'Malá',
      avatarUrl: 'https://example.test/a.png',
    };
    const onClick = vi.fn();
    render(<UserAvatar userId="u1" onClick={onClick} size="sm" />);
    const image = screen.getByAltText('Molecules.UserAvatar.Image:Eva Malá');
    fireEvent.error(image);
    expect(image).toHaveStyle({ display: 'none' });
    fireEvent.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalled();
  });

  it('shows a placeholder and a loading skeleton', () => {
    const { rerender, container } = render(
      <UserAvatar alt="Anonymous" showStatus />
    );
    expect(screen.getByRole('img', { name: 'Anonymous' })).toHaveTextContent(
      '?'
    );
    rerender(<UserAvatar isLoading size="xl" />);
    expect(container.querySelector('[role="img"]')).toBeNull();
  });
});

describe('SearchBox', () => {
  it('debounces the search and lists results', async () => {
    vi.useFakeTimers();
    mocks.search.data = {
      searchEvents: [
        {
          id: 'e1',
          name: 'Sprint Brno',
          location: 'Brno',
          organizer: 'SK Brno',
          date: String(Date.UTC(2026, 11, 4)),
          published: true,
        },
      ],
    };
    await act(async () => {
      await renderWithRouter(<SearchBox debounceMs={10} />);
    });
    const input = screen.getByRole('textbox', { name: 'Search' });
    fireEvent.change(input, { target: { value: 'spr' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    vi.useRealTimers();
    expect(mocks.runSearch).toHaveBeenCalledWith({
      variables: { query: 'spr' },
    });
    const link = await screen.findByRole('link', { name: /Sprint Brno/ });
    fireEvent.click(link);
    await waitFor(() =>
      expect(
        screen.queryByText('Molecules.SearchBox.SearchResults')
      ).not.toBeInTheDocument()
    );
  });

  it('asks for more characters and closes on demand', async () => {
    vi.useFakeTimers();
    await act(async () => {
      await renderWithRouter(<SearchBox debounceMs={10} minChars={3} />);
    });
    const input = screen.getByRole('textbox', { name: 'Search' });
    fireEvent.change(input, { target: { value: 'abcd' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    vi.useRealTimers();
    expect(await screen.findByText('NoResults')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.change(input, { target: { value: 'a' } });
    fireEvent.focus(input);
  });

  it('shows a loading state', async () => {
    vi.useFakeTimers();
    mocks.search.loading = true;
    await act(async () => {
      await renderWithRouter(<SearchBox debounceMs={10} />);
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), {
      target: { value: 'sprint' },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    vi.useRealTimers();
    expect(
      await screen.findByText('Molecules.SearchBox.SearchResults')
    ).toBeInTheDocument();
  });
});

describe('DragDropContainer file list', () => {
  const base = {
    onUpload: vi.fn(),
    count: 2,
    formats: ['xml', 'png'],
  };

  it('lists uploaded files with size and lets the user remove them', () => {
    const onDelete = vi.fn();
    render(
      <DragDropContainer
        {...base}
        onDelete={onDelete}
        uploadedFiles={[
          {
            name: 'start.xml',
            data: '',
            type: 'text/xml',
            size: 2048,
            blob: new Blob(),
          },
          {
            name: 'map.png',
            data: '',
            type: 'image/png',
            size: 4096,
            blob: new Blob(),
          },
        ]}
      />
    );
    expect(screen.getByText('start.xml')).toBeInTheDocument();
    expect(screen.getByText('2 KB')).toBeInTheDocument();
    expect(screen.getByText('4 KB')).toBeInTheDocument();
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Molecules.DragDrop.Delete' })[1]!
    );
    expect(onDelete).toHaveBeenCalledWith(1);
  });

  it('accepts valid dropped files and converts them', async () => {
    const onUpload = vi.fn();
    render(
      <DragDropContainer
        {...base}
        onDelete={vi.fn()}
        onUpload={onUpload}
        uploadedFiles={[]}
      />
    );
    const zone = screen.getByRole('button', {
      name: 'Molecules.DragDrop.FileUpload',
    });
    fireEvent.dragEnter(zone);
    fireEvent.dragOver(zone);
    fireEvent.dragLeave(zone);
    await act(async () => {
      fireEvent.drop(zone, {
        dataTransfer: {
          files: [new File(['<xml/>'], 'start.xml', { type: 'text/xml' })],
        },
      });
    });
    await waitFor(() => expect(onUpload).toHaveBeenCalled());
    expect(onUpload.mock.calls[0]![0][0]).toMatchObject({
      name: 'start.xml',
      type: 'text/xml',
    });
  });

  it('rejects invalid formats, too many files and full lists', async () => {
    const onUpload = vi.fn();
    const { rerender } = render(
      <DragDropContainer
        {...base}
        onDelete={vi.fn()}
        onUpload={onUpload}
        uploadedFiles={[]}
      />
    );
    const zone = screen.getByRole('button', {
      name: 'Molecules.DragDrop.FileUpload',
    });
    await act(async () => {
      fireEvent.drop(zone, {
        dataTransfer: { files: [new File(['x'], 'notes.txt')] },
      });
    });
    await act(async () => {
      fireEvent.drop(zone, {
        dataTransfer: {
          files: [
            new File(['x'], 'a.xml'),
            new File(['x'], 'b.xml'),
            new File(['x'], 'c.xml'),
          ],
        },
      });
    });
    rerender(
      <DragDropContainer
        {...base}
        count={1}
        onDelete={vi.fn()}
        onUpload={onUpload}
        uploadedFiles={[
          { name: 'x.xml', data: '', type: '', size: 1, blob: new Blob() },
        ]}
      />
    );
    await act(async () => {
      fireEvent.drop(zone, {
        dataTransfer: { files: [new File(['x'], 'd.xml')] },
      });
    });
    expect(onUpload).not.toHaveBeenCalled();
  });

  it('uses custom validation and reports processing errors', async () => {
    const onUpload = vi.fn();
    const onFileValidation = vi
      .fn()
      .mockResolvedValueOnce([
        { name: 'ok.xml', data: '', type: '', size: 1, blob: new Blob() },
      ])
      .mockRejectedValueOnce(new Error('bad'));
    const { container } = render(
      <DragDropContainer
        {...base}
        formats={['.xml']}
        onDelete={vi.fn()}
        onUpload={onUpload}
        onFileValidation={onFileValidation}
        uploadedFiles={[]}
      />
    );
    const input = container.querySelector('input')!;
    await act(async () => {
      fireEvent.change(input, {
        target: { files: [new File(['x'], 'ok.xml')] },
      });
    });
    await act(async () => {
      fireEvent.change(input, {
        target: { files: [new File(['x'], 'bad.xml')] },
      });
    });
    expect(onUpload).toHaveBeenCalledTimes(1);
  });
});
