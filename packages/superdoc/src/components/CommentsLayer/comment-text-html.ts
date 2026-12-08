import type { CommentFormat } from './comment-params.js';

export const escapeCommentHtml = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const commentTextToHtml = (value: unknown): string => {
  const normalized = String(value ?? '').replace(/\r\n/g, '\n');
  if (!normalized) return '<p></p>';
  return `<p>${escapeCommentHtml(normalized).replace(/\n/g, '<br>')}</p>`;
};

export const isBlankCommentBody = (comment: { commentText?: unknown; commentFormat?: CommentFormat }): boolean => {
  if (typeof comment.commentText !== 'string') return true;
  const visibleText =
    comment.commentFormat === 'text'
      ? comment.commentText
      : comment.commentText.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ');
  return visibleText.trim().length === 0;
};

export const commentBodyAsHtml = (comment: { commentText?: unknown; commentFormat?: CommentFormat }): string =>
  comment.commentFormat === 'text' ? commentTextToHtml(comment.commentText) : String(comment.commentText ?? '');

const BLOCK_BOUNDARY = /<br\s*\/?>|<\/(?:p|div|li|h[1-6])>/gi;

/**
 * Plain-text start of a comment body, for naming its card for assistive technology.
 * Parsed in an inert document, so markup in the body never runs or loads.
 */
export const commentBodyExcerpt = (
  comment: { commentText?: unknown; commentFormat?: CommentFormat },
  maxLength = 50,
): string => {
  const html = commentBodyAsHtml(comment).replace(BLOCK_BOUNDARY, ' ');
  const text = (new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '').replace(/\s+/g, ' ').trim();
  const characters = Array.from(text);
  if (characters.length <= maxLength) return text;
  return `${characters.slice(0, maxLength).join('').trimEnd()}…`;
};
