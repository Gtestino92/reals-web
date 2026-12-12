import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PhoneVerificationBadge } from './PhoneVerificationBadge';

it('drops the disclosure on revocation and opens closed for a newly verified owner', () => {
  const view = render(<PhoneVerificationBadge/>);
  expect(screen.queryByRole('button')).toBeNull();
  view.rerender(<PhoneVerificationBadge phoneVerified/>);
  fireEvent.click(screen.getByRole('button', { name: 'Teléfono verificado' }));
  expect(screen.getByRole('tooltip')).toHaveTextContent('Esta persona verificó el número de teléfono asociado a su cuenta.');
  view.rerender(<PhoneVerificationBadge phoneVerified={false}/>);
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByRole('tooltip')).toBeNull();
  view.rerender(<PhoneVerificationBadge phoneVerified owner/>);
  expect(screen.queryByRole('tooltip')).toBeNull();
  const button = screen.getByRole('button');
  button.focus();
  fireEvent.click(button);
  expect(screen.getByRole('tooltip')).toHaveTextContent('Verificaste el número de teléfono asociado a tu cuenta.');
  fireEvent.keyDown(button, { key: 'Escape' });
  expect(button).toHaveFocus();
  expect(screen.queryByRole('tooltip')).toBeNull();
});

it('keeps a focused composer and its draft while opening and dismissing the explanation', () => {
  const composer = createRef<HTMLTextAreaElement>();
  render(<><textarea ref={composer} defaultValue="Borrador"/><PhoneVerificationBadge phoneVerified composer={composer}/></>);
  composer.current?.focus();
  const button = screen.getByRole('button');
  expect(fireEvent.mouseDown(button, { button: 0 })).toBe(false);
  fireEvent.click(button);
  expect(screen.getByRole('tooltip')).toBeVisible();
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole('tooltip')).toBeNull();
  expect(screen.getByRole('textbox')).toHaveFocus();
  expect(screen.getByRole('textbox')).toHaveValue('Borrador');
});
