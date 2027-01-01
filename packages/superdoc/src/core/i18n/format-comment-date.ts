import { DEFAULT_LOCALE } from './resolve-locale.js';

export type CommentDateFormatter = (timestamp: number | string | Date) => string;

type DateFormatter = (date: Date) => string;

function partValue(parts: readonly Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): string {
  return parts.find((part) => part.type === type)?.value ?? '';
}

function createEnglishCommentDateFormatter(): DateFormatter {
  const format = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    month: 'short',
    day: 'numeric',
  });
  return (date) => {
    const parts = format.formatToParts(date);
    const time = `${partValue(parts, 'hour')}:${partValue(parts, 'minute')}${partValue(parts, 'dayPeriod').toUpperCase()}`;
    return `${time} ${partValue(parts, 'month')} ${partValue(parts, 'day')}`;
  };
}

function createLocalizedCommentDateFormatter(formatLocale: string): DateFormatter {
  const time = new Intl.DateTimeFormat(formatLocale, { hour: '2-digit', minute: '2-digit' });
  const date = new Intl.DateTimeFormat(formatLocale, { month: 'short', day: 'numeric' });
  return (value) => `${time.format(value)} ${date.format(value)}`;
}

export function createCommentDateFormatter(packLocale: string, formatLocale: string): CommentDateFormatter {
  const format =
    packLocale === DEFAULT_LOCALE
      ? createEnglishCommentDateFormatter()
      : createLocalizedCommentDateFormatter(formatLocale);
  return (timestamp) => {
    const date = new Date(timestamp);
    return Number.isFinite(date.getTime()) ? format(date) : '';
  };
}
