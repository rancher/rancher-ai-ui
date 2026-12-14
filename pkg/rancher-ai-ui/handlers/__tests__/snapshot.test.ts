import {
  describe, it, expect, jest, beforeEach, afterEach
} from '@jest/globals';
import { AreaSelector, HIGHLIGHT_TEST_ID } from '../snapshot';

describe('AreaSelector', () => {
  let onSelect: jest.Mock;
  let onCancel: jest.Mock;
  let selector: AreaSelector;

  const highlight = () => document.querySelector(`[data-testid="${ HIGHLIGHT_TEST_ID }"]`) as HTMLElement | null;
  const el = (id: string) => document.getElementById(id) as HTMLElement;

  beforeEach(() => {
    document.body.innerHTML = `
      <main id="page"><div id="card"><span id="name">web</span></div></main>
      <div data-testid="rancher-ai-ui-chat-container"><button id="chat-btn">x</button></div>
    `;
    onSelect = jest.fn();
    onCancel = jest.fn();
    selector = new AreaSelector({
      exclude: ['[data-testid="rancher-ai-ui-chat-container"]'],
      onSelect,
      onCancel
    });
    selector.start();
  });

  afterEach(() => {
    selector.destroy();
  });

  it('should highlight the hovered element and select it on click', () => {
    el('name').dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));

    expect(highlight()?.style.display).toBe('block');

    const click = new MouseEvent('click', {
      bubbles:    true,
      cancelable: true
    });

    el('name').dispatchEvent(click);

    expect(click.defaultPrevented).toBe(true);
    expect(onSelect).toHaveBeenCalledWith(el('name'));
  });

  it('should widen the selection with ArrowUp and confirm it with Enter', () => {
    el('name').dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));

    expect(onSelect).toHaveBeenCalledWith(el('card'));
  });

  it('should narrow a widened selection back with ArrowDown', () => {
    const key = (k: string) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k }));

    el('name').dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    key('ArrowUp');
    key('ArrowUp');
    key('ArrowDown');
    key('Enter');

    expect(onSelect).toHaveBeenLastCalledWith(el('card'));

    // ArrowDown stops at the originally hovered element
    key('ArrowDown');
    key('ArrowDown');
    key('Enter');

    expect(onSelect).toHaveBeenLastCalledWith(el('name'));
  });

  it('should confirm the selection with Enter when the focus is in an excluded area', () => {
    const chatListener = jest.fn();

    el('chat-btn').addEventListener('keydown', chatListener);
    el('chat-btn').focus();
    el('name').dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));

    const enter = new KeyboardEvent('keydown', {
      key:        'Enter',
      bubbles:    true,
      cancelable: true
    });

    el('chat-btn').dispatchEvent(enter);

    expect(enter.defaultPrevented).toBe(true);
    expect(chatListener).not.toHaveBeenCalled();
    expect(onSelect).toHaveBeenCalledWith(el('name'));
  });

  it('should ignore elements in excluded areas', () => {
    el('chat-btn').dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));

    expect(highlight()?.style.display).toBe('none');

    const click = new MouseEvent('click', {
      bubbles:    true,
      cancelable: true
    });

    el('chat-btn').dispatchEvent(click);

    expect(click.defaultPrevented).toBe(false);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('should cancel on Escape and remove the overlay on destroy', () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(onCancel).toHaveBeenCalled();

    selector.destroy();

    expect(highlight()).toBeNull();
    expect(document.body.style.cursor).toBe('');

    el('name').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onSelect).not.toHaveBeenCalled();
  });
});
