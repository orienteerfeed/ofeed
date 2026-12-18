import { createContext, useContext, type ReactNode } from 'react';

/**
 * Shared stubs for admin page tests. Used from `vi.mock` factories via
 * `await import('./admin-test-support')`, so they stay free of test globals.
 */

type SelectContextValue = {
  onValueChange?: ((value: string) => void) | undefined;
  disabled?: boolean | undefined;
};

const SelectContext = createContext<SelectContextValue>({});

/** Native stand-in for the Radix select: every option is a plain button. */
export const selectModule = {
  Select: ({
    children,
    onValueChange,
    disabled,
  }: {
    children: ReactNode;
    value?: string;
    onValueChange?: (value: string) => void;
    disabled?: boolean;
  }) => (
    <SelectContext.Provider value={{ onValueChange, disabled }}>
      <div>{children}</div>
    </SelectContext.Provider>
  ),
  SelectTrigger: ({
    children,
    id,
    'aria-label': ariaLabel,
  }: {
    children?: ReactNode;
    id?: string;
    'aria-label'?: string;
  }) => (
    <span id={id} aria-label={ariaLabel}>
      {children}
    </span>
  ),
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectItem: ({ children, value }: { children: ReactNode; value: string }) => {
    const ctx = useContext(SelectContext);
    return (
      <button
        type="button"
        role="option"
        aria-selected={false}
        disabled={ctx.disabled}
        onClick={() => ctx.onValueChange?.(value)}
      >
        {children}
      </button>
    );
  },
  SelectGroup: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectLabel: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectSeparator: () => null,
};

/** Admin layout stub: keeps the page content and breadcrumb labels. */
export function AdminPageLayoutStub({
  breadcrumbs,
  children,
}: {
  breadcrumbs: Array<{ label: string; to?: string }>;
  children: ReactNode;
}) {
  return (
    <div>
      <nav aria-label="breadcrumbs">
        {breadcrumbs.map(crumb => (
          <span key={crumb.label}>{crumb.label}</span>
        ))}
      </nav>
      <main>{children}</main>
    </div>
  );
}

export function LinkStub({
  children,
  to,
  params,
  className,
}: {
  children?: ReactNode;
  to?: string;
  params?: Record<string, string>;
  className?: string;
}) {
  const href = Object.entries(params ?? {}).reduce(
    (path, [key, value]) => path.replace(`$${key}`, value),
    to ?? '#'
  );
  return (
    <a href={href} className={className}>
      {children}
    </a>
  );
}

const wideRange = {
  range: { from: new Date('2000-01-01'), to: new Date('2100-01-01') },
  fromTime: '',
  toTime: '',
};

type EventsHeaderProps = {
  onSort: (column: 'name' | 'date') => void;
  onTextFilterChange: (
    column: 'name' | 'organizer' | 'authorName',
    value: string
  ) => void;
  onDateRangeChange: (next: typeof wideRange) => void;
  onDisciplineFiltersChange: (next: string[]) => void;
  onPublishedFiltersChange: (next: string[]) => void;
  onRankingFiltersChange: (next: string[]) => void;
};

/** Events table header stub exposing every filter/sort callback as a button. */
export function EventsHeaderStub(props: EventsHeaderProps) {
  return (
    <thead>
      <tr>
        <th>
          <button type="button" onClick={() => props.onSort('name')}>
            sort events by name
          </button>
          <button type="button" onClick={() => props.onSort('date')}>
            sort events by date
          </button>
          <button
            type="button"
            onClick={() => {
              props.onTextFilterChange('name', 'Sprint');
              props.onTextFilterChange('organizer', 'SK');
              props.onTextFilterChange('authorName', 'Jan');
            }}
          >
            filter events by text
          </button>
          <button
            type="button"
            onClick={() => {
              props.onDateRangeChange(wideRange);
              props.onDisciplineFiltersChange(['SPRINT']);
              props.onPublishedFiltersChange(['true']);
              props.onRankingFiltersChange(['true']);
            }}
          >
            filter events by flags
          </button>
          <button
            type="button"
            onClick={() => props.onTextFilterChange('name', 'zzz')}
          >
            filter events to nothing
          </button>
        </th>
      </tr>
    </thead>
  );
}

type UsersHeaderProps = {
  onSort: (column: 'name' | 'createdAt') => void;
  onTextFilterChange: (
    column: 'name' | 'email' | 'organisation',
    value: string
  ) => void;
  onEmailVerifiedFiltersChange: (next: string[]) => void;
  onRoleFiltersChange: (next: string[]) => void;
  onActiveFiltersChange: (next: string[]) => void;
  onCreatedAtRangeChange: (next: typeof wideRange) => void;
};

export function UsersHeaderStub(props: UsersHeaderProps) {
  return (
    <thead>
      <tr>
        <th>
          <button type="button" onClick={() => props.onSort('name')}>
            sort users by name
          </button>
          <button type="button" onClick={() => props.onSort('createdAt')}>
            sort users by created
          </button>
          <button
            type="button"
            onClick={() => {
              props.onTextFilterChange('name', 'Jana');
              props.onTextFilterChange('email', 'jana@');
              props.onTextFilterChange('organisation', 'SK');
            }}
          >
            filter users by text
          </button>
          <button
            type="button"
            onClick={() => {
              props.onEmailVerifiedFiltersChange(['true']);
              props.onRoleFiltersChange(['ADMIN']);
              props.onActiveFiltersChange(['true']);
              props.onCreatedAtRangeChange(wideRange);
            }}
          >
            filter users by flags
          </button>
          <button
            type="button"
            onClick={() => props.onTextFilterChange('name', 'zzz')}
          >
            filter users to nothing
          </button>
        </th>
      </tr>
    </thead>
  );
}

export function RowsPerPageStub({
  onPageSizeChange,
}: {
  onPageSizeChange: (size: number) => void;
}) {
  return (
    <button type="button" onClick={() => onPageSizeChange(50)}>
      rows 50
    </button>
  );
}

export const adminEvent = (
  overrides: Partial<{
    id: string;
    name: string;
    organizer: string | null;
    authorName: string | null;
    published: boolean;
    ranking: boolean;
    discipline: string;
    date: string;
  }> = {}
) => ({
  id: 'evt-1',
  name: 'Sprint Cup',
  organizer: 'SK Brno',
  date: '2026-12-04T09:00:00.000Z',
  discipline: 'SPRINT',
  published: true,
  ranking: true,
  authorName: 'Jan Novak',
  createdAt: '2026-11-01T09:00:00.000Z',
  ...overrides,
});

export const adminUser = (
  overrides: Partial<{
    id: number;
    firstname: string;
    lastname: string;
    email: string;
    role: 'ADMIN' | 'USER';
    active: boolean;
    organisation: string | null;
    emailVerifiedAt: string | null;
  }> = {}
) => ({
  id: 2,
  email: 'jana@example.test',
  firstname: 'Jana',
  lastname: 'Kralova',
  role: 'ADMIN' as const,
  organisation: 'SK Brno',
  active: true,
  emailVerifiedAt: '2026-01-01T00:00:00.000Z',
  createdAt: '2026-10-01T00:00:00.000Z',
  ...overrides,
});
