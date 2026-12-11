import { afterEach, expect, it, vi } from 'vitest';
import { startKeyboardWatcher } from './keyboard';

const root = document.documentElement;
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

function setup() {
  const viewport = Object.assign(new EventTarget(), { height: 800, scale: 1, offsetTop: 0 });
  vi.stubGlobal('innerHeight', 800);
  vi.stubGlobal('visualViewport', viewport);
  document.body.innerHTML = '<input id="a"><textarea id="b"></textarea>';
  const stop = startKeyboardWatcher();
  const resize = (height: number) => {
    viewport.height = height;
    viewport.dispatchEvent(new Event('resize'));
  };
  return { viewport, stop, resize };
}

it('requires a viewport change together with focus and restores the bar when Android closes the keyboard', () => {
  const { stop, resize } = setup();
  document.getElementById('a')?.focus();
  expect(root.dataset.kbd).toBeUndefined();
  resize(500);
  expect(root.dataset.kbd).toBe('1');
  expect(root.style.getPropertyValue('--keyboard-inset')).toBe('300px');
  document.getElementById('b')?.focus();
  expect(root.dataset.kbd).toBe('1');
  resize(800);
  expect(root.dataset.kbd).toBeUndefined();
  stop();
});

it('avoids treating pinch zoom as a keyboard and reconciles layout resizing on resume', () => {
  const { viewport, stop, resize } = setup();
  document.getElementById('a')?.focus();
  viewport.scale = 1.5;
  resize(500);
  expect(root.dataset.kbd).toBeUndefined();
  viewport.scale = 1;
  vi.stubGlobal('innerHeight', 500);
  document.dispatchEvent(new Event('visibilitychange'));
  expect(root.dataset.kbd).toBe('1');
  expect(root.style.getPropertyValue('--keyboard-inset')).toBe('0px');
  stop();
  expect(root.dataset.kbd).toBeUndefined();
});
