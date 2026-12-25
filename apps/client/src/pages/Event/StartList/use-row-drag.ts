import { useState, type DragEvent } from 'react';

/** What a row of a start list needs to be dragged or dropped on. */
export interface DragRow {
  /** Null for a vacant slot, which can be dropped on but not dragged. */
  competitorId: number | null;
  classId: number;
  /** Start time of a vacant slot in ms. */
  vacantAt?: number;
}

/** A vacant slot a start was dropped on. */
export interface DropSlot {
  classId: number;
  at: number;
}

/** Props of a draggable table row; spread them on `<TableRow>`. */
export interface DragRowProps {
  draggable?: true;
  'data-drag'?: 'idle' | 'dragging' | 'target';
  onDragStart?: (event: DragEvent<HTMLElement>) => void;
  onDragEnd?: () => void;
  onDragOver?: (event: DragEvent<HTMLElement>) => void;
  onDragLeave?: () => void;
  onDrop?: (event: DragEvent<HTMLElement>) => void;
}

/** Row classes for the states of {@link DragRowProps}. */
export const DRAG_ROW_CLASS =
  'data-[drag=dragging]:opacity-40 data-[drag=target]:bg-primary/10 data-[drag=target]:outline-2 data-[drag=target]:-outline-offset-2 data-[drag=target]:outline-primary data-[drag=target]:outline';

export interface RowDragHandlers {
  /** Dropped on another start of the class: the two swap their times. */
  onSwap?: ((from: number, to: number) => void) | undefined;
  /** Dropped on a vacant slot of the class: the start moves there. */
  onMove?: ((from: number, slot: DropSlot) => void) | undefined;
}

const keyOf = (row: DragRow) =>
  row.competitorId === null ? `v${row.vacantAt}` : `c${row.competitorId}`;

/**
 * Drag and drop of a start within its class: onto another start (swap) or onto
 * a vacant slot (move). Without handlers no row is draggable. Native HTML drag
 * and drop works with a mouse; the edit dialog is the way to do the same with a
 * keyboard or a touch screen.
 */
export function useRowDrag({ onSwap, onMove }: RowDragHandlers) {
  const [dragged, setDragged] = useState<DragRow | null>(null);
  const [target, setTarget] = useState<string | null>(null);

  const accepts = (row: DragRow) =>
    dragged !== null &&
    dragged.competitorId !== null &&
    dragged.classId === row.classId &&
    (row.competitorId === null
      ? row.vacantAt !== undefined && onMove !== undefined
      : row.competitorId !== dragged.competitorId && onSwap !== undefined);
  const reset = () => {
    setDragged(null);
    setTarget(null);
  };

  return (row: DragRow): DragRowProps => {
    if (!onSwap && !onMove) return {};
    const key = keyOf(row);
    const drop: DragRowProps = {
      'data-drag':
        dragged && keyOf(dragged) === key
          ? 'dragging'
          : target === key
            ? 'target'
            : 'idle',
      onDragOver: event => {
        if (!accepts(row)) return;
        // Without this the browser does not offer the row as a drop target.
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setTarget(key);
      },
      onDragLeave: () =>
        setTarget(current => (current === key ? null : current)),
      onDrop: event => {
        if (!accepts(row) || dragged?.competitorId == null) return;
        event.preventDefault();
        const from = dragged.competitorId;
        reset();
        if (row.competitorId === null) {
          onMove?.(from, { classId: row.classId, at: row.vacantAt! });
        } else {
          onSwap?.(from, row.competitorId);
        }
      },
    };
    if (row.competitorId === null) return drop;
    const { competitorId } = row;
    return {
      ...drop,
      draggable: true,
      onDragStart: event => {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', String(competitorId));
        setDragged(row);
      },
      onDragEnd: reset,
    };
  };
}
