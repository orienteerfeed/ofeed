import { render } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Form, useFormField } from '@/components/ui/form';

// Regression for #710: React Hook Form has no context outside its provider,
// and a provider alone does not supply the field name.
describe('useFormField', () => {
  function Orphan() {
    useFormField();
    return null;
  }

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('throws a helpful error without a form provider', () => {
    expect(() => render(<Orphan />)).toThrow(
      'useFormField should be used within <FormField>'
    );
  });

  it('throws a helpful error when a form provider has no <FormField>', () => {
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
    expect(() => render(<Host />)).toThrow(
      'useFormField should be used within <FormField>'
    );
  });
});
