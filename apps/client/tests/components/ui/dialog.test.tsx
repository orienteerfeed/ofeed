import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';

describe('Dialog', () => {
  function renderDialog(onOpenChange = vi.fn()) {
    render(
      <Dialog onOpenChange={onOpenChange}>
        <DialogTrigger>Open dialog</DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit event</DialogTitle>
            <DialogDescription>Change the event name</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose>Done</DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
    return onOpenChange;
  }

  it('opens an accessible dialog from its trigger', () => {
    const onOpenChange = renderDialog();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Open dialog' }));

    const dialog = screen.getByRole('dialog', { name: 'Edit event' });
    expect(dialog).toHaveAccessibleDescription('Change the event name');
    expect(onOpenChange).toHaveBeenCalledWith(true);
  });

  it('closes from the built-in close button', () => {
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Open dialog' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes from a custom close action and Escape', () => {
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Open dialog' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Open dialog' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('AlertDialog', () => {
  function renderAlert(onAction = vi.fn()) {
    render(
      <AlertDialog>
        <AlertDialogTrigger>Delete event</AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this event?</AlertDialogTitle>
            <AlertDialogDescription>
              This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep</AlertDialogCancel>
            <AlertDialogAction onClick={onAction}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
    return onAction;
  }

  it('asks for confirmation and runs the action', () => {
    const onAction = renderAlert();
    fireEvent.click(screen.getByRole('button', { name: 'Delete event' }));

    const dialog = screen.getByRole('alertdialog', {
      name: 'Delete this event?',
    });
    expect(dialog).toHaveAccessibleDescription('This cannot be undone.');

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('cancels without running the action', () => {
    const onAction = renderAlert();
    fireEvent.click(screen.getByRole('button', { name: 'Delete event' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(onAction).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });
});

describe('Sheet', () => {
  it.each(['top', 'right', 'bottom', 'left'] as const)(
    'opens from the %s side and closes',
    side => {
      render(
        <Sheet>
          <SheetTrigger>Open filters</SheetTrigger>
          <SheetContent side={side}>
            <SheetHeader>
              <SheetTitle>Filters</SheetTitle>
              <SheetDescription>Narrow the list</SheetDescription>
            </SheetHeader>
            <SheetFooter>
              <SheetClose>Apply</SheetClose>
            </SheetFooter>
          </SheetContent>
        </Sheet>
      );

      fireEvent.click(screen.getByRole('button', { name: 'Open filters' }));
      expect(
        screen.getByRole('dialog', { name: 'Filters' })
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Open filters' }));
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    }
  );
});
