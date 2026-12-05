import { render } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { describe, expect, it, vi } from 'vitest';
import { Form, useFormField } from '@/components/ui/form';

// Regression for #710: FormFieldContext defaults to `{}`, so the guard never
// fired and the hook silently returned `name: undefined`.
describe('useFormField', () => {
  it('throws a helpful error when used outside <FormField>', () => {
    function Orphan() {
      useFormField();
      return null;
    }
    function Host() {
      const form = useForm<{ email: string }>({
        defaultValues: { email: '' },
      });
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
