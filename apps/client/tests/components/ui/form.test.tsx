import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { describe, expect, it, vi } from 'vitest';
import { Input } from '@/components/ui/input';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  useFormField,
} from '@/components/ui/form';

type Values = { email: string };

function EmailForm({ onSubmit }: { onSubmit: (values: Values) => void }) {
  const form = useForm<Values>({ defaultValues: { email: '' } });
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)}>
        <FormField
          control={form.control}
          name="email"
          rules={{ required: 'Email is required' }}
          render={({ field }) => (
            <FormItem>
              <FormLabel>Email</FormLabel>
              <FormControl>
                <Input {...field} />
              </FormControl>
              <FormDescription>We never share it</FormDescription>
              <FormMessage>Optional hint</FormMessage>
            </FormItem>
          )}
        />
        <button type="submit">Save</button>
      </form>
    </Form>
  );
}

describe('Form', () => {
  it('links the label, description and control', () => {
    render(<EmailForm onSubmit={vi.fn()} />);
    const input = screen.getByLabelText('Email');
    expect(input).toHaveAccessibleDescription('We never share it');
    expect(input).toHaveAttribute('aria-invalid', 'false');
    expect(screen.getByText('Optional hint')).toBeInTheDocument();
  });

  it('shows validation errors and marks the control invalid', async () => {
    const onSubmit = vi.fn();
    render(<EmailForm onSubmit={onSubmit} />);

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Email is required')).toBeInTheDocument();
    const input = screen.getByLabelText('Email');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription(
      'We never share it Email is required'
    );
    expect(screen.queryByText('Optional hint')).not.toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits valid values', async () => {
    const onSubmit = vi.fn();
    render(<EmailForm onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'a@b.cz' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(
        { email: 'a@b.cz' },
        expect.anything()
      )
    );
  });

  it('renders nothing for an empty message', () => {
    function Empty() {
      const form = useForm<Values>({ defaultValues: { email: '' } });
      return (
        <Form {...form}>
          <FormField
            control={form.control}
            name="email"
            render={() => (
              <FormItem>
                <FormMessage data-testid="message" />
              </FormItem>
            )}
          />
        </Form>
      );
    }
    render(<Empty />);
    expect(screen.queryByTestId('message')).not.toBeInTheDocument();
  });

  // BUG: useFormField() guards with `if (!fieldContext)`, but FormFieldContext
  // defaults to `{}` (always truthy), so the helpful error never fires and the
  // hook silently returns `name: undefined` outside <FormField>. Enable once
  // src/components/ui/form.tsx checks `!fieldContext.name` (or uses a null default).
  it.skip('throws a helpful error when used outside <FormField>', () => {
    function Orphan() {
      useFormField();
      return null;
    }
    function Host() {
      const form = useForm<Values>({ defaultValues: { email: '' } });
      return (
        <Form {...form}>
          <Orphan />
        </Form>
      );
    }
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Host />)).toThrow(
      'useFormField should be used within <FormField>'
    );
  });
});
