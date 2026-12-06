import { act, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { HomePullToRefresh, pullSlop, pullThreshold } from './PullToRefresh';

type Point = { x?: number; y: number; id?: number };
function touch(target: EventTarget, type: string, points: Point[], changed = points) {
  const list = (items: Point[]) => items.map(p => ({ identifier: p.id ?? 1, clientX: p.x ?? 100, clientY: p.y }));
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'touches', { value: type === 'touchend' || type === 'touchcancel' ? [] : list(points) });
  Object.defineProperty(event, 'changedTouches', { value: list(changed) });
  act(() => { target.dispatchEvent(event); });
  return event;
}
// Finger travel that produces the given indicator offset after slop and resistance.
const travel = (offset: number) => pullSlop + offset * 2;
function pull(target: Element, offset = pullThreshold, x = 0) {
  touch(target, 'touchstart', [{ y: 100 }]);
  touch(target, 'touchmove', [{ y: 100 + pullSlop + 1 }]);
  const move = touch(target, 'touchmove', [{ x: 100 + x, y: 100 + travel(offset) }]);
  touch(target, 'touchend', [], [{ y: 100 + travel(offset) }]);
  return move;
}
function Harness({ enabled = true, onRefresh }: { enabled?: boolean; onRefresh: () => Promise<unknown> }) {
  const root = useRef<HTMLDivElement>(null);
  return <main><div ref={root}><HomePullToRefresh enabled={enabled} surface={root} onRefresh={onRefresh}/>
    <h2 tabIndex={-1}>Inicio</h2><input aria-label="Campo"/><div data-testid="scroller" style={{ overflow: 'auto' }}><p>Contenido</p></div></div></main>;
}
afterEach(() => { vi.restoreAllMocks(); document.documentElement.scrollTop = 0; });
const indicator = () => document.querySelector('.home-pull');

it('recognizes a committed downward pull at the top, shows feedback and refreshes once on release', async () => {
  let release!: (value: unknown) => void;
  const refresh = vi.fn(() => new Promise(resolve => { release = resolve; }));
  render(<Harness onRefresh={refresh}/>);
  const heading = screen.getByRole('heading', { name: 'Inicio' }); heading.focus();
  touch(heading, 'touchstart', [{ y: 100 }]);
  const slop = touch(heading, 'touchmove', [{ y: 100 + pullSlop }]);
  expect(slop.defaultPrevented).toBe(false); expect(indicator()).toBeNull();
  touch(heading, 'touchmove', [{ y: 100 + pullSlop + 1 }]);
  const move = touch(heading, 'touchmove', [{ y: 100 + travel(pullThreshold) }]);
  expect(move.defaultPrevented).toBe(true); // native pull-to-refresh is suppressed only for this gesture
  expect(indicator()).toHaveAttribute('data-state', 'ready');
  touch(heading, 'touchend', [], [{ y: 100 + travel(pullThreshold) }]);
  await act(async () => { await Promise.resolve(); });
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('status')).toHaveTextContent('Actualizando Inicio…');
  // Overlapping gestures while refreshing are coalesced.
  pull(heading); await act(async () => { await Promise.resolve(); });
  expect(refresh).toHaveBeenCalledTimes(1);
  await act(async () => { release(null); });
  expect(indicator()).toBeNull();
  expect(screen.getByRole('heading', { name: 'Inicio' })).toBe(heading); expect(heading).toHaveFocus();
});

it('does not refresh below the threshold', async () => {
  const refresh = vi.fn(async () => null); render(<Harness onRefresh={refresh}/>);
  pull(screen.getByRole('heading'), pullThreshold - 1); await act(async () => { await Promise.resolve(); });
  expect(refresh).not.toHaveBeenCalled(); expect(indicator()).toBeNull();
});

it.each([
  ['horizontal', (t: Element) => { touch(t, 'touchstart', [{ y: 100 }]); touch(t, 'touchmove', [{ x: 140, y: 110 }]); touch(t, 'touchmove', [{ x: 140, y: 100 + travel(pullThreshold) }]); touch(t, 'touchend', [], [{ y: 300 }]); }],
  ['upward', (t: Element) => { touch(t, 'touchstart', [{ y: 300 }]); touch(t, 'touchmove', [{ y: 280 }]); touch(t, 'touchmove', [{ y: 300 + travel(pullThreshold) }]); touch(t, 'touchend', [], [{ y: 500 }]); }],
  ['multitouch', (t: Element) => { touch(t, 'touchstart', [{ y: 100 }]); touch(t, 'touchmove', [{ y: 120 }]); touch(t, 'touchmove', [{ y: 100 + travel(pullThreshold) }, { id: 2, y: 100 }]); touch(t, 'touchend', [], [{ y: 300 }]); }],
  ['cancelled', (t: Element) => { touch(t, 'touchstart', [{ y: 100 }]); touch(t, 'touchmove', [{ y: 120 }]); touch(t, 'touchmove', [{ y: 100 + travel(pullThreshold) }]); touch(t, 'touchcancel', [], [{ y: 300 }]); touch(t, 'touchend', [], [{ y: 300 }]); }],
  ['returned upward', (t: Element) => { touch(t, 'touchstart', [{ y: 100 }]); touch(t, 'touchmove', [{ y: 100 + travel(pullThreshold) }]); touch(t, 'touchmove', [{ y: 90 }]); touch(t, 'touchend', [], [{ y: 90 }]); }],
])('ignores a %s gesture', async (_, gesture) => {
  const refresh = vi.fn(async () => null); render(<Harness onRefresh={refresh}/>);
  gesture(screen.getByRole('heading')); await act(async () => { await Promise.resolve(); });
  expect(refresh).not.toHaveBeenCalled(); expect(indicator()).toBeNull();
});

it('leaves ordinary scrolling, editable targets and scrolled nested content to the browser', async () => {
  const refresh = vi.fn(async () => null); render(<Harness onRefresh={refresh}/>);
  document.documentElement.scrollTop = 40;
  expect(pull(screen.getByRole('heading')).defaultPrevented).toBe(false);
  document.documentElement.scrollTop = 0;
  expect(pull(screen.getByRole('textbox', { name: 'Campo' })).defaultPrevented).toBe(false);
  const scroller = screen.getByTestId('scroller'); scroller.scrollTop = 20;
  expect(pull(screen.getByText('Contenido')).defaultPrevented).toBe(false);
  // Touches outside the Home surface do not start a pull.
  const outside = document.createElement('div'); document.body.append(outside);
  expect(pull(outside).defaultPrevented).toBe(false); outside.remove();
  await act(async () => { await Promise.resolve(); });
  expect(refresh).not.toHaveBeenCalled();
});

it('clears the indicator after a failed refresh and allows another gesture', async () => {
  const refresh = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(null);
  render(<Harness onRefresh={refresh}/>);
  pull(screen.getByRole('heading')); await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(indicator()).toBeNull();
  pull(screen.getByRole('heading')); await act(async () => { await Promise.resolve(); });
  expect(refresh).toHaveBeenCalledTimes(2);
});

it('scopes overscroll suppression and listeners to the enabled lifetime and ignores late completions', async () => {
  let release!: (value: unknown) => void;
  const refresh = vi.fn(() => new Promise(resolve => { release = resolve; }));
  const view = render(<Harness onRefresh={refresh}/>);
  expect(document.documentElement).toHaveClass('home-pull-refresh');
  pull(screen.getByRole('heading')); await act(async () => { await Promise.resolve(); });
  expect(indicator()).not.toBeNull();
  view.rerender(<Harness enabled={false} onRefresh={refresh}/>); // navigation lock, chat opening or mutation
  expect(document.documentElement).not.toHaveClass('home-pull-refresh'); expect(indicator()).toBeNull();
  expect(pull(screen.getByRole('heading')).defaultPrevented).toBe(false);
  view.rerender(<Harness onRefresh={refresh}/>);
  await act(async () => { release(null); });
  expect(indicator()).toBeNull();
  pull(screen.getByRole('heading')); await act(async () => { await Promise.resolve(); });
  expect(refresh).toHaveBeenCalledTimes(2); // the retired completion did not keep the gesture locked
  view.unmount();
  expect(document.documentElement).not.toHaveClass('home-pull-refresh'); expect(indicator()).toBeNull();
});
