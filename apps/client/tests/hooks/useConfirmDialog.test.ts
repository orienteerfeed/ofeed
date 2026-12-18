import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useConfirmDialog } from '@/hooks/useConfirmDialog';

describe('useConfirmDialog', () => {
  it('starts closed with default labels', () => {
    const { result } = renderHook(() => useConfirmDialog());
    expect(result.current.dialogState).toEqual({
      isOpen: false,
      title: '',
      description: '',
      confirmText: 'Confirm',
      cancelText: 'Cancel',
      variant: 'default',
    });
  });

  it('opens with defaults and runs the callback on confirm', () => {
    const onConfirm = vi.fn();
    const { result } = renderHook(() => useConfirmDialog());

    act(() => result.current.showConfirm('Delete?', 'Gone forever', onConfirm));
    expect(result.current.dialogState).toMatchObject({
      isOpen: true,
      title: 'Delete?',
      description: 'Gone forever',
      confirmText: 'Confirm',
      cancelText: 'Cancel',
      variant: 'default',
    });

    act(() => result.current.handleConfirm());
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(result.current.dialogState.isOpen).toBe(false);
    expect(result.current.dialogState.title).toBe('Delete?');
  });

  it('accepts custom labels and closes without confirming', () => {
    const onConfirm = vi.fn();
    const { result } = renderHook(() => useConfirmDialog());

    act(() =>
      result.current.showConfirm('Remove', 'Sure?', onConfirm, {
        confirmText: 'Yes',
        cancelText: 'No',
        variant: 'destructive',
      })
    );
    expect(result.current.dialogState).toMatchObject({
      confirmText: 'Yes',
      cancelText: 'No',
      variant: 'destructive',
    });

    act(() => result.current.hideConfirm());
    expect(result.current.dialogState.isOpen).toBe(false);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('closes safely when confirmed without a callback', () => {
    const { result } = renderHook(() => useConfirmDialog());
    act(() => result.current.handleConfirm());
    expect(result.current.dialogState.isOpen).toBe(false);
  });
});
