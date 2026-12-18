import { isSingleMessageContext, uniqueContextTag } from '../upload';

describe('upload utils', () => {
  it('uniqueContextTag should return the first tag not used by the context', () => {
    expect(uniqueContextTag('file', [])).toBe('file');
    expect(uniqueContextTag('file', [{
      tag:   'file',
      value: 'a'
    }, {
      tag:   'file-2',
      value: 'b'
    }])).toBe('file-3');
  });

  it.each([
    ['snapshot', true],
    ['file', true],
    ['file-2', true],
    ['clipboard-3', true],
    ['cluster', false],
    ['namespace', false],
  ])('isSingleMessageContext(%s) should be %s', (tag, expected) => {
    expect(isSingleMessageContext({
      tag,
      value: 'x'
    })).toBe(expected);
  });
});
