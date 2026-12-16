import { useUploadContextComposable } from '../useUploadContextComposable';
import { MAX_UPLOAD_CONTEXT_SIZE } from '../../utils/upload';

const mockContext: any[] = [];
const mockCommit = jest.fn((mutation: string, payload: any) => {
  if (mutation.endsWith('/context/add')) {
    mockContext.push(payload);
  }
  if (mutation.endsWith('/context/remove')) {
    mockContext.splice(0, mockContext.length, ...mockContext.filter((c) => c.tag !== payload));
  }
});

jest.mock('vuex', () => ({
  useStore: () => ({
    commit:  mockCommit,
    getters: {
      'rancher-ai-ui/context/transient': mockContext,
      'i18n/t':                          (key: string, args?: { index: string }) => (args ? `${ key }:${ args.index }` : key),
    },
  })
}));

jest.mock('../../utils/log', () => ({ warn: jest.fn() }));

function mockClipboard(readText?: jest.Mock) {
  Object.defineProperty(navigator, 'clipboard', {
    value:        readText ? { readText } : undefined,
    configurable: true,
  });
}

describe('useUploadContextComposable', () => {
  beforeEach(() => {
    mockContext.length = 0;
    mockCommit.mockClear();
    mockClipboard();
  });

  describe('clipboard', () => {
    it('should keep the clipboard text empty when the clipboard API is not available', async() => {
      const { clipboardText, refreshClipboard } = useUploadContextComposable();

      await refreshClipboard();

      expect(clipboardText.value).toBe('');
    });

    it('should keep the clipboard text empty when reading the clipboard is denied', async() => {
      mockClipboard(jest.fn().mockRejectedValue(new Error('NotAllowedError')));

      const { clipboardText, refreshClipboard } = useUploadContextComposable();

      await refreshClipboard();

      expect(clipboardText.value).toBe('');
    });

    it('should store the clipboard text', async() => {
      mockClipboard(jest.fn().mockResolvedValue('kubectl get pods'));

      const { clipboardText, refreshClipboard } = useUploadContextComposable();

      await refreshClipboard();

      expect(clipboardText.value).toBe('kubectl get pods');
    });

    it('should keep the clipboard text empty when the clipboard has only whitespaces', async() => {
      mockClipboard(jest.fn().mockResolvedValue(' \n\t '));

      const { clipboardText, refreshClipboard } = useUploadContextComposable();

      await refreshClipboard();

      expect(clipboardText.value).toBe('');
    });

    it('should clear the previous clipboard text while checking the clipboard again', async() => {
      let resolveRead: any;

      mockClipboard(jest.fn()
        .mockResolvedValueOnce('kubectl get pods')
        .mockReturnValueOnce(new Promise((resolve) => {
          resolveRead = resolve;
        })));

      const { clipboardText, refreshClipboard } = useUploadContextComposable();

      await refreshClipboard();
      expect(clipboardText.value).toBe('kubectl get pods');

      const check = refreshClipboard();

      expect(clipboardText.value).toBe('');

      resolveRead('');
      await check;

      expect(clipboardText.value).toBe('');
    });

    it('should ignore the result of an older clipboard check', async() => {
      let resolveOld: any;

      mockClipboard(jest.fn()
        .mockReturnValueOnce(new Promise((resolve) => {
          resolveOld = resolve;
        }))
        .mockResolvedValueOnce(''));

      const { clipboardText, refreshClipboard } = useUploadContextComposable();

      const oldCheck = refreshClipboard();

      await refreshClipboard();
      resolveOld('stale content');
      await oldCheck;

      expect(clipboardText.value).toBe('');
    });

    it('should not paste the previously checked text when the clipboard has been emptied', async() => {
      mockClipboard(jest.fn().mockResolvedValueOnce('kubectl get pods').mockResolvedValueOnce(''));

      const {
        clipboardText, refreshClipboard, addClipboard, error
      } = useUploadContextComposable();

      await refreshClipboard();
      await addClipboard();

      expect(error.value).toBe('empty');
      expect(clipboardText.value).toBe('');
      expect(mockCommit).not.toHaveBeenCalled();
    });

    it('should paste the previously checked text when the clipboard cannot be read anymore', async() => {
      mockClipboard(jest.fn().mockResolvedValueOnce('kubectl get pods').mockRejectedValueOnce(new Error('NotAllowedError')));

      const { refreshClipboard, addClipboard, error } = useUploadContextComposable();

      await refreshClipboard();
      await addClipboard();

      expect(error.value).toBeNull();
      expect(mockContext).toStrictEqual([expect.objectContaining({
        tag:   'clipboard',
        value: 'kubectl get pods'
      })]);
    });

    it('should overwrite the clipboard context tag on every paste', async() => {
      mockClipboard(jest.fn().mockResolvedValueOnce('first').mockResolvedValueOnce('second'));

      const { addClipboard, error } = useUploadContextComposable();

      await addClipboard();
      await addClipboard();

      expect(error.value).toBeNull();
      expect(mockContext).toStrictEqual([
        expect.objectContaining({
          tag:        'clipboard',
          value:      'second',
          valueLabel: 'ai.upload.clipboard.label'
        }),
      ]);
    });

    it('should keep the previous clipboard context tag when the new content is not valid', async() => {
      mockClipboard(jest.fn().mockResolvedValueOnce('first').mockResolvedValueOnce('a'.repeat(MAX_UPLOAD_CONTEXT_SIZE + 1)));

      const { addClipboard, error } = useUploadContextComposable();

      await addClipboard();
      await addClipboard();

      expect(error.value).toBe('tooLarge');
      expect(mockContext).toStrictEqual([expect.objectContaining({
        tag:   'clipboard',
        value: 'first'
      })]);
    });

    it('should report an error when the clipboard cannot be read', async() => {
      const { addClipboard, error } = useUploadContextComposable();

      await addClipboard();

      expect(error.value).toBe('clipboard');
      expect(mockCommit).not.toHaveBeenCalled();
    });

    it('should report an error when the clipboard content is too large', async() => {
      mockClipboard(jest.fn().mockResolvedValue('a'.repeat(MAX_UPLOAD_CONTEXT_SIZE + 1)));

      const { addClipboard, error } = useUploadContextComposable();

      await addClipboard();

      expect(error.value).toBe('tooLarge');
      expect(mockCommit).not.toHaveBeenCalled();
    });
  });

  describe('file', () => {
    it('should add the file content as a new context tag', async() => {
      const { addFile, error } = useUploadContextComposable();

      await addFile(new File(['apiVersion: v1\nkind: Pod'], 'pod.yaml', { type: 'text/yaml' }));
      await addFile(new File(['other'], 'other.txt', { type: 'text/plain' }));

      expect(error.value).toBeNull();
      expect(mockContext).toStrictEqual([
        {
          tag:   'file',
          value: {
            name:    'pod.yaml',
            type:    'text/yaml',
            size:    24,
            content: 'apiVersion: v1\nkind: Pod'
          },
          valueLabel:  'pod.yaml',
          description: 'apiVersion: v1<br>kind: Pod',
          icon:        'icon-upload',
        },
        expect.objectContaining({
          tag:        'file-2',
          valueLabel: 'other.txt'
        }),
      ]);
    });

    it('should not add any context when no file is selected', async() => {
      const { addFile, error } = useUploadContextComposable();

      await addFile(undefined);

      expect(error.value).toBeNull();
      expect(mockCommit).not.toHaveBeenCalled();
    });

    it('should reject files larger than the maximum size', async() => {
      const { addFile, error } = useUploadContextComposable();

      await addFile(new File(['a'.repeat(MAX_UPLOAD_CONTEXT_SIZE + 1)], 'big.log'));

      expect(error.value).toBe('tooLarge');
      expect(mockCommit).not.toHaveBeenCalled();
    });

    it('should reject binary files', async() => {
      const { addFile, error } = useUploadContextComposable();

      await addFile(new File([new Uint8Array([0x89, 0x50, 0x00, 0x47])], 'image.png', { type: 'image/png' }));

      expect(error.value).toBe('binary');
      expect(mockCommit).not.toHaveBeenCalled();
    });

    it('should reject empty files', async() => {
      const { addFile, error } = useUploadContextComposable();

      await addFile(new File([''], 'empty.txt'));

      expect(error.value).toBe('empty');
      expect(mockCommit).not.toHaveBeenCalled();
    });
  });
});
