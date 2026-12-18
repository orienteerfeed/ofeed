import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  isStartSlotInCart,
  useAddCartItem,
  useCartCount,
  useCartItems,
  useCartStore,
  useClearCart,
  useClearCartEvent,
  useRemoveCartItem,
  type CartEntryItem,
} from '@/stores';

const item = (
  overrides: Partial<Omit<CartEntryItem, 'id'>> = {}
): Omit<CartEntryItem, 'id'> => ({
  eventId: 'e1',
  eventName: 'Spring Cup',
  currencyCode: 'CZK',
  classId: 1,
  className: 'H21',
  firstname: 'Jan',
  lastname: 'Novak',
  cardRental: false,
  fee: 200,
  cardRentalFee: null,
  ...overrides,
});

afterEach(() => {
  useCartStore.getState().clear();
});

describe('cart selectors and actions', () => {
  it('adds, removes and clears items through the selector hooks', () => {
    const { result } = renderHook(() => ({
      items: useCartItems(),
      count: useCartCount(),
      add: useAddCartItem(),
      remove: useRemoveCartItem(),
      clearEvent: useClearCartEvent(),
      clear: useClearCart(),
    }));

    act(() => {
      result.current.add(item());
      result.current.add(item({ eventId: 'e2' }));
      result.current.add(item({ eventId: 'e2', firstname: 'Eva' }));
    });
    expect(result.current.count).toBe(3);

    act(() => result.current.clearEvent('e2'));
    expect(result.current.items.map(i => i.eventId)).toEqual(['e1']);

    const id = result.current.items[0]?.id ?? '';
    act(() => result.current.remove(id));
    expect(result.current.count).toBe(0);

    act(() => {
      result.current.add(item());
      result.current.clear();
    });
    expect(result.current.items).toEqual([]);
  });

  it('persists the cart to localStorage', () => {
    useCartStore.getState().addItem(item());
    const stored: unknown = JSON.parse(
      localStorage.getItem('ofeed-entry-cart') ?? 'null'
    );
    expect(stored).toMatchObject({ state: { items: [{ eventId: 'e1' }] } });
  });
});

describe('isStartSlotInCart', () => {
  it('ignores candidates without a valid start time', () => {
    const items = [{ ...item({ startTime: '2026-05-09T10:00:00Z' }), id: 'a' }];
    expect(isStartSlotInCart(items, item())).toBe(false);
    expect(isStartSlotInCart(items, item({ startTime: 'nope' }))).toBe(false);
  });

  it('skips cart items without a start time', () => {
    const items = [{ ...item(), id: 'a' }];
    expect(
      isStartSlotInCart(items, item({ startTime: '2026-05-09T10:00:00Z' }))
    ).toBe(false);
  });
});
