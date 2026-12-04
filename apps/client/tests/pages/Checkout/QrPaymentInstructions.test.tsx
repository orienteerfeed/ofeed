import { render, screen } from '@testing-library/react';
import { forwardRef } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));
vi.mock('qrcode.react', () => ({
  QRCodeCanvas: forwardRef<
    HTMLCanvasElement,
    { value: string; 'aria-label'?: string }
  >(({ value, 'aria-label': ariaLabel }, ref) => (
    <canvas ref={ref} data-value={value} aria-label={ariaLabel} />
  )),
}));
vi.mock('@/components/molecules/QrPaymentActions', () => ({
  QrPaymentActions: () => <button type="button">save QR</button>,
}));

import { QrPaymentInstructions } from '@/pages/Checkout/QrPaymentInstructions';

const payment = {
  bankAccountIban: 'CZ6508000000192000145399',
  bankAccountName: 'Test club',
  amount: 250,
  currency: 'CZK',
  paymentReference: '2674805125',
  constantSymbol: '0308',
  recipientMessage: 'Entry',
  payload: 'SPD*1.0*AM:250.00',
};

describe('QrPaymentInstructions', () => {
  it('renders the payment QR code, account and actions', () => {
    render(<QrPaymentInstructions payment={payment} />);

    expect(
      screen.getByRole('region', { name: 'Pages.Checkout.QrPayment.Title' })
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText('Pages.Checkout.QrPayment.QrCodeAriaLabel')
    ).toHaveAttribute('data-value', 'SPD*1.0*AM:250.00');
    expect(
      screen.getByText('Test club · CZ6508000000192000145399')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'save QR' })).toBeInTheDocument();
  });

  it('omits the account line when no account details exist', () => {
    render(
      <QrPaymentInstructions
        payment={{ ...payment, bankAccountName: null, bankAccountIban: '' }}
      />
    );
    expect(screen.queryByText(/·/)).not.toBeInTheDocument();
  });
});
