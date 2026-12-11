import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

beforeAll(() => {
  // Radix positions and scrolls content with APIs jsdom does not implement.
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});

function openMenu(name: string) {
  fireEvent.pointerDown(screen.getByRole('button', { name }), {
    button: 0,
    ctrlKey: false,
  });
}

describe('DropdownMenu', () => {
  function Menu({ onEdit }: { onEdit: () => void }) {
    const [showHidden, setShowHidden] = useState(false);
    const [sort, setSort] = useState('name');
    return (
      <DropdownMenu>
        <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel inset>Event</DropdownMenuLabel>
          <DropdownMenuGroup>
            <DropdownMenuItem inset onSelect={onEdit}>
              Edit
              <DropdownMenuShortcut>⌘E</DropdownMenuShortcut>
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem
            checked={showHidden}
            onCheckedChange={value => setShowHidden(value === true)}
          >
            Show hidden
          </DropdownMenuCheckboxItem>
          <DropdownMenuRadioGroup value={sort} onValueChange={setSort}>
            <DropdownMenuRadioItem value="name">By name</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="date">By date</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger inset>Export</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem>CSV</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  it('opens the menu and runs item actions', () => {
    const onEdit = vi.fn();
    render(<Menu onEdit={onEdit} />);
    openMenu('Actions');

    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(screen.getByText('Event')).toBeInTheDocument();
    expect(screen.getByText('⌘E')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitem', { name: /Edit/ }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('toggles checkbox items and selects radio items', () => {
    render(<Menu onEdit={vi.fn()} />);
    openMenu('Actions');
    const checkbox = screen.getByRole('menuitemcheckbox', {
      name: 'Show hidden',
    });
    expect(checkbox).not.toBeChecked();
    fireEvent.click(checkbox);

    openMenu('Actions');
    expect(
      screen.getByRole('menuitemcheckbox', { name: 'Show hidden' })
    ).toBeChecked();
    expect(
      screen.getByRole('menuitemradio', { name: 'By name' })
    ).toBeChecked();
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'By date' }));

    openMenu('Actions');
    expect(
      screen.getByRole('menuitemradio', { name: 'By date' })
    ).toBeChecked();
  });

  it('opens a submenu with the keyboard', () => {
    render(<Menu onEdit={vi.fn()} />);
    openMenu('Actions');
    const subTrigger = screen.getByRole('menuitem', { name: 'Export' });
    subTrigger.focus();
    fireEvent.keyDown(subTrigger, { key: 'ArrowRight' });
    expect(screen.getByRole('menuitem', { name: 'CSV' })).toBeInTheDocument();
  });
});

describe('Select', () => {
  function renderSelect(
    onValueChange = vi.fn(),
    position?: 'popper' | 'item-aligned'
  ) {
    render(
      <Select onValueChange={onValueChange}>
        <SelectTrigger aria-label="Class">
          <SelectValue placeholder="Pick a class" />
        </SelectTrigger>
        <SelectContent {...(position ? { position } : {})}>
          <SelectScrollUpButton />
          <SelectGroup>
            <SelectLabel>Men</SelectLabel>
            <SelectItem value="h21">H21</SelectItem>
          </SelectGroup>
          <SelectSeparator />
          <SelectGroup>
            <SelectLabel>Women</SelectLabel>
            <SelectItem value="d21">D21</SelectItem>
            <SelectItem value="d35" disabled>
              D35
            </SelectItem>
          </SelectGroup>
          <SelectScrollDownButton />
        </SelectContent>
      </Select>
    );
    return onValueChange;
  }

  it('shows the placeholder until a value is picked', () => {
    renderSelect();
    expect(screen.getByRole('combobox', { name: 'Class' })).toHaveTextContent(
      'Pick a class'
    );
  });

  it.each(['popper', 'item-aligned'] as const)(
    'lists grouped options and selects one (%s)',
    position => {
      const onValueChange = renderSelect(vi.fn(), position);
      const trigger = screen.getByRole('combobox', { name: 'Class' });
      fireEvent.keyDown(trigger, { key: 'Enter' });

      expect(screen.getByRole('listbox')).toBeInTheDocument();
      expect(screen.getByText('Men')).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'D35' })).toHaveAttribute(
        'aria-disabled',
        'true'
      );

      fireEvent.click(screen.getByRole('option', { name: 'D21' }));
      expect(onValueChange).toHaveBeenCalledWith('d21');
      expect(trigger).toHaveTextContent('D21');
    }
  );
});
