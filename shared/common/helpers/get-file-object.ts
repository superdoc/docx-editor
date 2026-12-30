import type { DocumentType } from '../document-types';

export type KnownMimeType = DocumentType | 'text/plain' | 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';

export type CustomMimeType = `${string}/${string}`;

export type MimeType = KnownMimeType | (CustomMimeType & { readonly __custom?: never });

interface V8ErrorConstructor extends ErrorConstructor {
  captureStackTrace(targetObject: object, constructorOpt?: new (...args: unknown[]) => unknown): void;
}

function hasV8CaptureStackTrace(error: ErrorConstructor): error is V8ErrorConstructor {
  return typeof (error as V8ErrorConstructor).captureStackTrace === 'function';
}

export class FileObjectError extends Error {
  constructor(
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'FileObjectError';
    if (hasV8CaptureStackTrace(Error)) {
      Error.captureStackTrace(this, this.constructor as new (...args: unknown[]) => unknown);
    }
  }
}

export class InvalidDataUriError extends FileObjectError {
  constructor(public readonly uri: string) {
    super(`Invalid data URI format: URI must contain exactly one comma separator`);
    this.name = 'InvalidDataUriError';
  }
}

export class FetchFailedError extends FileObjectError {
  constructor(
    public readonly url: string,
    cause: unknown,
  ) {
    super(`Failed to fetch file from URL: ${url}`, cause);
    this.name = 'FetchFailedError';
  }
}

export const getFileObject = async (
  fileUrl: string,
  name: string,
  type: MimeType,
  options?: { signal?: AbortSignal },
): Promise<File> => {
  try {
    if (fileUrl.startsWith('data:') && fileUrl.includes(';base64,')) {
      const parts = fileUrl.split(',');
      if (parts.length !== 2) {
        throw new InvalidDataUriError(fileUrl);
      }
      const binary = atob(parts[1]);
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      return new File([bytes], name, { type });
    }

    const response = await (options?.signal ? fetch(fileUrl, { signal: options.signal }) : fetch(fileUrl));
    if (!response.ok) {
      throw new FetchFailedError(fileUrl, new Error(`HTTP ${response.status}: ${response.statusText}`));
    }
    const blob = await response.blob();
    return new File([blob], name, { type });
  } catch (error) {
    if (error instanceof FileObjectError) {
      throw error;
    }
    throw new FileObjectError('Failed to create file object', error);
  }
};
