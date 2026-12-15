// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import {
  AliasField,
  SearchField,
  SelectField,
  TextAreaField,
  TextField,
} from '../src/components/field/Field.tsx';

afterEach(cleanup);

function describedText(element: HTMLElement): string {
  const ids = element.getAttribute('aria-describedby')?.split(' ') ?? [];
  return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' | ');
}

describe('TextField', () => {
  it('links the visible label and passes native attributes through', () => {
    render(
      <TextField
        label="Email"
        type="email"
        name="email"
        inputMode="email"
        autoComplete="email"
        required
      />,
    );
    const input = screen.getByLabelText('Email');
    expect(input.getAttribute('type')).toBe('email');
    expect(input.getAttribute('name')).toBe('email');
    expect(input.getAttribute('autocomplete')).toBe('email');
    expect(input.hasAttribute('required')).toBe(true);
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(input.getAttribute('aria-describedby')).toBeNull();
  });

  it('describes the input with hint and error, error first', () => {
    render(
      <TextField
        label="Password"
        type="password"
        name="password"
        hint="At least 12 characters."
        error="Too short."
      />,
    );
    const input = screen.getByLabelText('Password');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(describedText(input)).toBe('Too short. | At least 12 characters.');
  });

  it('gives each field its own ids', () => {
    render(
      <>
        <TextField label="First" type="text" name="a" hint="One" />
        <TextField label="Second" type="text" name="b" hint="Two" />
      </>,
    );
    expect(describedText(screen.getByLabelText('First'))).toBe('One');
    expect(describedText(screen.getByLabelText('Second'))).toBe('Two');
  });
});

describe('AliasField', () => {
  it('shows the prefix outside the input and turns off text correction', () => {
    render(<AliasField label="Short code" name="code" prefix="short.example/" />);
    const input = screen.getByLabelText('Short code');
    expect(screen.getByText('short.example/').getAttribute('aria-hidden')).toBe('true');
    expect(input.getAttribute('autocapitalize')).toBe('none');
    expect(input.getAttribute('spellcheck')).toBe('false');
  });

  it('keeps an empty live region and announces availability in it', () => {
    const { rerender } = render(<AliasField label="Short code" name="code" prefix="s/" />);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');

    rerender(
      <AliasField
        label="Short code"
        name="code"
        prefix="s/"
        availability={{ state: 'unavailable', message: 'Already taken.' }}
      />,
    );
    expect(screen.getByRole('status')).toBe(status);
    expect(status.getAttribute('data-state')).toBe('unavailable');
    expect(describedText(screen.getByLabelText('Short code'))).toContain('Already taken.');
  });
});

describe('SelectField', () => {
  it('renders a labelled native select with its options and default value', () => {
    render(
      <SelectField
        label="Sort"
        name="sort"
        defaultValue="clicks"
        hint="Applies to all pages"
        options={[
          { value: 'newest', label: 'Newest first' },
          { value: 'clicks', label: 'Most clicks' },
        ]}
      />,
    );
    const select = screen.getByLabelText<HTMLSelectElement>('Sort');
    expect(select.tagName).toBe('SELECT');
    expect(select.name).toBe('sort');
    expect(select.value).toBe('clicks');
    expect([...select.options].map((option) => option.textContent)).toEqual([
      'Newest first',
      'Most clicks',
    ]);
    expect(describedText(select)).toBe('Applies to all pages');
  });
});

describe('TextAreaField', () => {
  it('renders a labelled text area with hint and error', () => {
    render(
      <TextAreaField
        label="Details"
        name="description"
        maxLength={1000}
        hint="Optional"
        error="Too long."
      />,
    );
    const area = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Details' });
    expect(area.tagName).toBe('TEXTAREA');
    expect(area.name).toBe('description');
    expect(area.getAttribute('rows')).toBe('5');
    expect(area.getAttribute('maxlength')).toBe('1000');
    expect(area.getAttribute('aria-invalid')).toBe('true');
    expect(describedText(area)).toBe('Too long. | Optional');
  });
});

describe('SearchField', () => {
  it('is a labelled search box with placeholder and a shortcut key', () => {
    render(<SearchField label="Search" name="q" placeholder="Code or URL" shortcut="/" />);
    const input = screen.getByRole('searchbox', { name: 'Search' });
    expect(input.getAttribute('placeholder')).toBe('Code or URL');
    expect(input.getAttribute('aria-keyshortcuts')).toBe('/');
    const key = document.querySelector('kbd');
    expect(key?.textContent).toBe('/');
    expect(key?.getAttribute('aria-hidden')).toBe('true');
    expect(key?.hidden).toBe(false);
  });

  it('hides the key while the shortcut is inactive, without changing the markup', () => {
    const { rerender } = render(
      <SearchField label="Search" name="q" shortcut="/" shortcutActive={false} />,
    );
    const input = screen.getByRole('searchbox', { name: 'Search' });
    expect(input.getAttribute('aria-keyshortcuts')).toBeNull();
    expect(document.querySelector('kbd')?.hidden).toBe(true);

    rerender(<SearchField label="Search" name="q" shortcut="/" />);
    expect(screen.getByRole('searchbox', { name: 'Search' })).toBe(input);
    expect(document.querySelector('kbd')?.hidden).toBe(false);
  });

  it('renders no key without a shortcut', () => {
    render(<SearchField label="Search" name="q" />);
    expect(document.querySelector('kbd')).toBeNull();
  });
});
