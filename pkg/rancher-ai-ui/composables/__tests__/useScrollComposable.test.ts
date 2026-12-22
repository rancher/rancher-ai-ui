import {
  describe, it, expect, beforeEach, afterEach, jest
} from '@jest/globals';
import { defineComponent, h, ref } from 'vue';
import { mount, type VueWrapper } from '@vue/test-utils';
import { useScrollComposable } from '../useScrollComposable';

const CLIENT_HEIGHT = 300;

let scrollHeight: number;
let scrollTop: number;
let rafCallbacks: Parameters<typeof window.requestAnimationFrame>[0][];
let wrapper: VueWrapper<any>;
let container: HTMLDivElement;
let composable: ReturnType<typeof useScrollComposable>;

function flushAnimationFrames() {
  const callbacks = rafCallbacks;

  rafCallbacks = [];
  callbacks.forEach((cb) => cb(0));
}

function mountComposable() {
  const Component = defineComponent({
    setup() {
      const containerRef = ref<HTMLDivElement | null>(null);

      composable = useScrollComposable(containerRef);

      return () => h('div', { ref: containerRef });
    }
  });

  wrapper = mount(Component, { attachTo: document.body });
  container = wrapper.element as HTMLDivElement;

  // jsdom has no layout: emulate a scrollable container
  Object.defineProperty(container, 'clientHeight', {
    configurable: true,
    get:          () => CLIENT_HEIGHT
  });
  Object.defineProperty(container, 'scrollHeight', {
    configurable: true,
    get:          () => scrollHeight
  });
  Object.defineProperty(container, 'scrollTop', {
    configurable: true,
    get:          () => scrollTop,
    set:          (value: number) => {
      scrollTop = Math.max(0, Math.min(value, scrollHeight - CLIENT_HEIGHT));
    }
  });
}

describe('useScrollComposable', () => {
  beforeEach(() => {
    scrollHeight = 1000;
    scrollTop = 0;
    rafCallbacks = [];

    jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafCallbacks.push(cb);

      return rafCallbacks.length;
    });

    mountComposable();
  });

  afterEach(() => {
    wrapper.unmount();
    jest.restoreAllMocks();
  });

  it('should scroll to the bottom of the container', () => {
    composable.scrollToBottom();
    flushAnimationFrames();

    expect(container.scrollTop).toBe(scrollHeight - CLIENT_HEIGHT);
    expect(composable.fastScrollEnabled.value).toBe(false);
  });

  it('should keep following the content when it grows before the programmatic scroll event is handled', () => {
    composable.scrollToBottom();

    // Content grows (e.g. a processing state row is added) before the async scroll event fires
    scrollHeight += 30;
    container.dispatchEvent(new Event('scroll'));

    flushAnimationFrames();

    expect(composable.fastScrollEnabled.value).toBe(false);

    // Auto-scroll must still be enabled: the next scroll request follows the new content
    composable.scrollToBottom();
    flushAnimationFrames();

    expect(container.scrollTop).toBe(scrollHeight - CLIENT_HEIGHT);
  });

  it('should stop auto-scrolling when the user scrolls up', () => {
    composable.scrollToBottom();
    flushAnimationFrames();

    container.scrollTop = 0;
    container.dispatchEvent(new Event('scroll'));

    expect(composable.fastScrollEnabled.value).toBe(true);

    scrollHeight += 500;
    composable.scrollToBottom();
    flushAnimationFrames();

    expect(container.scrollTop).toBe(0);

    composable.scrollToBottom({ force: true });
    flushAnimationFrames();

    expect(container.scrollTop).toBe(scrollHeight - CLIENT_HEIGHT);
    expect(composable.fastScrollEnabled.value).toBe(false);
  });
});
