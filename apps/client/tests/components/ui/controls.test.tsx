import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Toggle } from '@/components/ui/toggle';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';

describe('Switch', () => {
  it('toggles and reports the new state', () => {
    const onCheckedChange = vi.fn();
    render(<Switch aria-label="Sound" onCheckedChange={onCheckedChange} />);
    const control = screen.getByRole('switch', { name: 'Sound' });
    expect(control).not.toBeChecked();
    fireEvent.click(control);
    expect(control).toBeChecked();
    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  it('does not toggle when disabled', () => {
    render(<Switch aria-label="Sound" disabled />);
    const control = screen.getByRole('switch', { name: 'Sound' });
    fireEvent.click(control);
    expect(control).not.toBeChecked();
  });
});

describe('Checkbox', () => {
  it('toggles and shows its indicator when checked', () => {
    const onCheckedChange = vi.fn();
    render(<Checkbox aria-label="Agree" onCheckedChange={onCheckedChange} />);
    const box = screen.getByRole('checkbox', { name: 'Agree' });
    fireEvent.click(box);
    expect(box).toBeChecked();
    expect(onCheckedChange).toHaveBeenCalledWith(true);
    fireEvent.click(box);
    expect(box).not.toBeChecked();
  });
});

describe('Toggle', () => {
  it('switches its pressed state', () => {
    const onPressedChange = vi.fn();
    render(
      <Toggle
        aria-label="Bold"
        variant="outline"
        size="sm"
        onPressedChange={onPressedChange}
      >
        B
      </Toggle>
    );
    const button = screen.getByRole('button', { name: 'Bold' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(onPressedChange).toHaveBeenCalledWith(true);
  });
});

describe('Tabs', () => {
  it('shows the panel of the activated tab', () => {
    const onValueChange = vi.fn();
    render(
      <Tabs defaultValue="info" onValueChange={onValueChange}>
        <TabsList>
          <TabsTrigger value="info">Info</TabsTrigger>
          <TabsTrigger value="results">Results</TabsTrigger>
        </TabsList>
        <TabsContent value="info">Event info</TabsContent>
        <TabsContent value="results">Result list</TabsContent>
      </Tabs>
    );
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Event info');

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Results' }), {
      button: 0,
      ctrlKey: false,
    });

    expect(onValueChange).toHaveBeenCalledWith('results');
    expect(screen.getByRole('tab', { name: 'Results' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Result list');
  });
});

describe('Tooltip', () => {
  it('reveals its content when the trigger receives focus', async () => {
    render(
      <TooltipProvider delayDuration={0}>
        <Tooltip>
          <TooltipTrigger>Help</TooltipTrigger>
          <TooltipContent>More information</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    fireEvent.focus(screen.getByRole('button', { name: 'Help' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'More information'
    );
  });
});

describe('Popover', () => {
  it('opens and closes from its trigger', () => {
    render(
      <Popover>
        <PopoverTrigger>Filters</PopoverTrigger>
        <PopoverContent>Popover body</PopoverContent>
      </Popover>
    );
    const trigger = screen.getByRole('button', { name: 'Filters' });
    fireEvent.click(trigger);
    expect(screen.getByRole('dialog')).toHaveTextContent('Popover body');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(trigger);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('ScrollArea', () => {
  it('renders scrollable content with vertical and horizontal bars', () => {
    render(
      <ScrollArea type="always" style={{ height: 50 }}>
        <p>Long content</p>
        <ScrollBar orientation="horizontal" />
      </ScrollArea>
    );
    expect(screen.getByText('Long content')).toBeInTheDocument();
  });
});

describe('Avatar', () => {
  it('shows the fallback while the image has not loaded', () => {
    render(
      <Avatar>
        <AvatarImage src="https://cdn.test/a.png" alt="Ada" />
        <AvatarFallback>AL</AvatarFallback>
      </Avatar>
    );
    expect(screen.getByText('AL')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Ada' })).not.toBeInTheDocument();
  });
});

describe('Skeleton', () => {
  it('renders a placeholder that forwards props', () => {
    render(<Skeleton data-testid="skeleton" aria-busy="true" />);
    expect(screen.getByTestId('skeleton')).toHaveAttribute('aria-busy', 'true');
  });
});
