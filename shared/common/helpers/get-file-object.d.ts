import type { DocumentType } from '../document-types';
export type KnownMimeType = DocumentType | 'text/plain' | 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';
export type CustomMimeType = `${string}/${string}`;
export type MimeType =
  | KnownMimeType
  | (CustomMimeType & {
      readonly __custom?: never;
    });
export declare class FileObjectError extends Error {
  readonly cause?: unknown;
  constructor(message: string, cause?: unknown);
}
export declare class InvalidDataUriError extends FileObjectError {
  readonly uri: string;
  constructor(uri: string);
}
export declare class FetchFailedError extends FileObjectError {
  readonly url: string;
  constructor(url: string, cause: unknown);
}
export declare const getFileObject: (fileUrl: string, name: string, type: MimeType) => Promise<File>;
