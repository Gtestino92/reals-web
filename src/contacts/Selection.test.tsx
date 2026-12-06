import { parseVCard } from './vcard';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { Selection } from './Selection';

function mount(countryCode: string | undefined, numbers: string[]) {
  const confirm = vi.fn();
  render(<Selection countryCode={countryCode} rows={numbers.map((number, i) => ({ number, name: i === 1 ? 'Alias' : 'Ejemplo' }))}
    mode="REPLACE" initial disabled={false} confirm={confirm} cancel={() => {}}/>);
  return confirm;
}
const button = (name: string | RegExp) => screen.getByRole('button', { name });
async function choose(name: string) {
  fireEvent.click(button(/País de los números locales/));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar país' }), { target: { value: name } });
  fireEvent.click(button(name));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
}
it('groups Argentine mobile aliases with domestic 15 and preserves distinct phones with identical names', () => {
  const confirm = mount('AR', ['011 15-2345-6789', '+54 9 11 2345-6789', '011 4321-1234', '+12025550100', 'malformado']);
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.getAllByRole('checkbox')).toHaveLength(4);
  expect(screen.queryByText(/Alias/)).toBeNull();
  expect(screen.getByText('Teléfonos sin incluir (1)')).toBeVisible();
  fireEvent.click(button('Importar contactos'));
  expect(confirm).toHaveBeenCalledWith(['+5491123456789', '+541143211234', '+12025550100']);
});
it.each([undefined, 'XX'])('asks for a reference region when %s is unavailable', async region => {
  mount(region, ['2025550100', '+12025550101']);
  expect(screen.getAllByRole('checkbox')).toHaveLength(2);
  await choose('Estados Unidos');
  expect(screen.getAllByRole('checkbox')).toHaveLength(3);
  expect(screen.getByText('2 teléfonos seleccionados')).toBeVisible();
});
it('keeps excluded rows and canonical groups excluded through splits and merges', async () => {
  mount('US', ['2025550100', '+12025550100', '+492025550100']);
  fireEvent.click(screen.getByRole('checkbox', { name: /12025550100/ }));
  await choose('Alemania');
  expect(screen.getByRole('checkbox', { name: /492025550100/ })).not.toBeChecked();
  expect(button('Importar contactos')).toBeDisabled();
  await choose('Estados Unidos');
  expect(screen.getByRole('checkbox', { name: /12025550100/ })).not.toBeChecked();
  fireEvent.click(screen.getByRole('checkbox', { name: /Seleccionar todos/ }));
  expect(screen.getByText('2 teléfonos seleccionados')).toBeVisible();
});

it('keeps unresolved rows excluded after clearing all, then selects eligible groups from mixed', async () => {
  mount(undefined, ['2025550100', '+12025550101']);
  const master = screen.getByRole('checkbox', { name: /Deseleccionar todos/ });
  expect(master).toBeChecked();
  fireEvent.click(master);
  await choose('Estados Unidos');
  expect(master).not.toBeChecked();
  expect(button('Importar contactos')).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox', { name: /12025550100/ }));
  expect(master).toBePartiallyChecked();
  fireEvent.click(master);
  expect(master).toBeChecked();
});
it('sorts contacts alphabetically without changing the submitted order', () => {
  const confirm = vi.fn();
  render(<Selection countryCode="US" rows={[
    { name: 'Zoe', number: '+12025550100' },
    { name: '', number: '+12025550102' },
    { name: 'Álvaro', number: '+12025550101' },
    { name: 'Álvaro', number: '+12025550103' },
  ]} mode="REPLACE" initial disabled={false}
    confirm={confirm} cancel={() => {}}/>);

  const labels = screen.getAllByRole('checkbox').slice(1)
    .map(input => input.closest('label')?.textContent);

  expect(labels).toEqual([
    'Álvaro · +12025550101',
    'Álvaro · +12025550103',
    'Zoe · +12025550100',
    'Sin nombre · +12025550102',
  ]);

  fireEvent.click(button('Importar contactos'));
  expect(confirm).toHaveBeenCalledWith([
    '+12025550100', '+12025550102',
    '+12025550101', '+12025550103',
  ]);
});

it('filters names, aliases and phone formats without excluding hidden contacts', () => {
  const confirm = vi.fn();
  render(<Selection countryCode="US" rows={[
    { name: 'Zoe', number: '202 555 0100' },
    { name: 'Ángel', number: '+12025550100' },
    { name: 'Álvaro', number: '+12025550101' },
    { name: '', number: '+12025550102' },
  ]} mode="REPLACE" initial disabled={false}
    confirm={confirm} cancel={() => {}}/>);

  const search = screen.getByRole('searchbox', { name: 'Buscar contactos' });
  const query = (value: string) =>
    fireEvent.change(search, { target: { value } });

  query('ANGEL');
  expect(screen.getAllByRole('checkbox')).toHaveLength(2);
  expect(screen.getByRole('checkbox', { name: /Zoe/ })).toBeChecked();

  query('202 555 0100');
  expect(screen.getAllByRole('checkbox')).toHaveLength(2);

  query('alvaro');
  fireEvent.click(screen.getByRole('checkbox', { name: /Álvaro/ }));

  query('inexistente');
  expect(screen.getByText('No se encontraron contactos.')).toBeVisible();
  expect(screen.getByText('2 teléfonos seleccionados')).toBeVisible();

  fireEvent.click(button('Importar contactos'));
  expect(confirm).toHaveBeenCalledWith([
    '+12025550100', '+12025550102',
  ]);

  query('');
  expect(screen.getByRole('checkbox', { name: /Álvaro/ })).not.toBeChecked();
  expect(screen.getByRole('checkbox', { name: /Zoe/ })).toBeChecked();
});

it('keeps bulk selection global while filtering', () => {
  const confirm = mount('US', ['+12025550100', '+12025550101']);
  const search = screen.getByRole('searchbox', { name: 'Buscar contactos' });

  fireEvent.change(search, { target: { value: '0100' } });
  fireEvent.click(screen.getByRole('checkbox', { name: /Deseleccionar todos/ }));

  expect(button('Importar contactos')).toBeDisabled();

  fireEvent.click(screen.getByRole('checkbox', { name: /Seleccionar todos/ }));
  fireEvent.click(button('Importar contactos'));

  expect(confirm).toHaveBeenCalledWith([
    '+12025550100', '+12025550101',
  ]);
});

it('keeps contact search separate from country search', async () => {
  mount(undefined, ['2025550100', '+12025550101']);

  const search = screen.getByRole('searchbox', { name: 'Buscar contactos' });
  fireEvent.change(search, { target: { value: '0100' } });

  await choose('Estados Unidos');

  expect(search).toHaveValue('0100');
  expect(screen.getAllByRole('checkbox')).toHaveLength(2);
  expect(screen.getByText('2 teléfonos seleccionados')).toBeVisible();
});

it('locks the region and bulk controls during submission', () => {
  render(<Selection countryCode="AR" pending disabled rows={[{ name: 'Ejemplo', number: '011 4321-1234' }]}
    mode="REPLACE" initial={false} confirm={vi.fn()} cancel={vi.fn()}/>);
  expect(button(/País de los números locales/)).toBeDisabled();
  expect(screen.getByRole('searchbox', { name: 'Buscar contactos' })).toBeDisabled();
  expect(screen.getByRole('checkbox', { name: /Deseleccionar todos/ })).toBeDisabled();
});

it('explains excluded phone formats and missing reference countries without relaxing validation', async () => {
  const confirm = vi.fn();
  render(<Selection countryCode={undefined} rows={[
    { name: 'Local', number: '2025550100' },
    { name: 'Formato', number: '123-ABC' },
    { name: 'Internacional', number: '+1202555010' },
    { name: 'Válido', number: '+12025550101' },
  ]} mode="REPLACE" initial disabled={false}
    confirm={confirm} cancel={() => {}}/>);

  expect(screen.getByText('Teléfonos sin incluir (3)')).toBeVisible();
  expect(screen.getByText('Elegí un país para interpretar este número.')).toBeInTheDocument();
  expect(screen.getByText('Revisá el formato del teléfono en tu agenda.')).toBeInTheDocument();
  expect(screen.getByText('Revisá el prefijo internacional y el número.')).toBeInTheDocument();

  fireEvent.click(button('Importar contactos'));
  expect(confirm).toHaveBeenCalledWith(['+12025550101']);

  await choose('Estados Unidos');

  expect(screen.getByText('Teléfonos sin incluir (2)')).toBeVisible();
  expect(screen.queryByText('Elegí un país para interpretar este número.')).toBeNull();
  expect(screen.getByText('2 teléfonos seleccionados')).toBeVisible();
});

it('explains invalid local numbers separately from unsupported formats', () => {
  const confirm = mount('US', ['1234', '123-ABC', '+12025550101']);

  expect(screen.getByText('Número no válido para el país seleccionado.')).toBeInTheDocument();
  expect(screen.getByText('Revisá el formato del teléfono en tu agenda.')).toBeInTheDocument();

  fireEvent.click(button('Importar contactos'));
  expect(confirm).toHaveBeenCalledWith(['+12025550101']);
});

it('reviews local and international vCard aliases and excludes invalid telephone URIs', () => {
  const confirm = vi.fn();
  const rows = parseVCard('BEGIN:VCARD\nVERSION:4.0\nTEL:tel:+12025550100\nTEL:2025550100\nTEL:tel:+12025550101;ext=2\nEND:VCARD');
  render(<Selection countryCode="US" rows={rows} mode="ADD" initial={false} disabled={false} confirm={confirm} cancel={vi.fn()}/>);
  expect(screen.getByText('Teléfonos sin incluir (1)')).toBeVisible();
  fireEvent.click(button('Agregar contactos'));
  expect(confirm).toHaveBeenCalledWith(['+12025550100']);
});
