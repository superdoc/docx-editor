import { X } from 'lucide-react';
import Link from 'next/link';
import {
  columnIcons,
  compatibilitySummary,
  ratingColumns,
  ratings,
  ratingSlugs,
  ratingSummaryText,
  summaryTextParts,
  type Rating,
  type RatingKey,
  type RatingSummary,
} from '@/lib/word-compatibility';
import { ShapeIcon } from './word-compatibility-icon';

const chartedRatings: readonly Rating[] = ['Full', 'Partial', 'Not yet'];
const LABELLED_SHARE = 0.12;
const count = (value: number) => value.toLocaleString('en-US');

function breakdown(summary: RatingSummary, shown: readonly Rating[]): string {
  return shown
    .filter((rating) => summary.counts[rating] > 0)
    .map((rating) => `${count(summary.counts[rating])} ${rating}`)
    .join(', ');
}

function OverallBar({ summary }: { summary: RatingSummary }) {
  return (
    <div
      aria-label={`All ratings: ${breakdown(summary, chartedRatings)}`}
      className='sd-wordcompat-summary-bar'
      data-size='tall'
      role='img'
    >
      {chartedRatings
        .filter((rating) => summary.counts[rating] > 0)
        .map((rating) => (
          <span
            data-rating={ratingSlugs[rating]}
            key={rating}
            style={{ flexGrow: summary.counts[rating] }}
            title={`${count(summary.counts[rating])} ${rating}`}
          >
            {summary.counts[rating] / summary.applicable >= LABELLED_SHARE ? count(summary.counts[rating]) : null}
          </span>
        ))}
    </div>
  );
}

function ColumnTile({
  active,
  column,
  onToggle,
}: {
  active: Rating | undefined;
  column: { key: RatingKey; label: string };
  onToggle: (key: RatingKey, rating: Rating) => void;
}) {
  const summary = compatibilitySummary.columns[column.key];
  return (
    <div className='sd-wordcompat-summary-tile'>
      <p className='sd-wordcompat-summary-tile-label'>
        <ShapeIcon shapes={columnIcons[column.key]} />
        {column.label}
      </p>
      <p className='sd-wordcompat-summary-tile-value'>
        <strong>{summary.supportedPercent}%</strong>
        <span>Full or Partial</span>
      </p>
      <div aria-hidden='true' className='sd-wordcompat-summary-bar'>
        {chartedRatings
          .filter((rating) => summary.counts[rating] > 0)
          .map((rating) => (
            <span data-rating={ratingSlugs[rating]} key={rating} style={{ flexGrow: summary.counts[rating] }} />
          ))}
      </div>
      <div aria-label={`Filter the table by ${column.label}`} className='sd-wordcompat-summary-counts' role='group'>
        {ratings.map((rating) => {
          const total = summary.counts[rating];
          const pressed = active === rating;
          return (
            <button
              aria-pressed={pressed}
              data-rating={ratingSlugs[rating]}
              disabled={total === 0 && !pressed}
              key={rating}
              onClick={() => onToggle(column.key, rating)}
              title={
                pressed
                  ? `Stop filtering ${column.label}`
                  : total === 0
                    ? `No features are rated ${rating} for ${column.label}`
                    : `Filter the table by ${column.label}: ${rating}. ${count(total)} of all ${count(compatibilitySummary.features)} features have this rating.`
              }
              type='button'
            >
              <span aria-hidden='true' className='sd-wordcompat-summary-swatch' />
              <span>
                {count(total)} {rating}
              </span>
              {pressed ? <X aria-hidden='true' /> : null}
            </button>
          );
        })}
      </div>
      <p className='sd-wordcompat-summary-tile-text'>
        {summaryTextParts(ratingSummaryText[column.key]).map((part, index) =>
          part.kind === 'text' ? (
            part.text
          ) : (
            <Link href={part.url} key={index}>
              {part.text}
            </Link>
          ),
        )}
      </p>
    </div>
  );
}

export function WordCompatibilitySummary({
  filters,
  onToggle,
}: {
  filters: Partial<Record<RatingKey, Rating>>;
  onToggle: (key: RatingKey, rating: Rating) => void;
}) {
  const { features, overall } = compatibilitySummary;
  return (
    <section aria-label='Compatibility summary' className='sd-wordcompat-summary'>
      <div className='sd-wordcompat-summary-overall'>
        <div className='sd-wordcompat-summary-headline'>
          <p className='sd-wordcompat-summary-figure'>{overall.supportedPercent}%</p>
          <div>
            <p className='sd-wordcompat-summary-lead'>of Word feature ratings are Full or Partial</p>
            <p className='sd-wordcompat-summary-detail'>
              {count(features)} Word features are each rated three ways (
              {ratingColumns.map((column) => column.label).join(', ')})
            </p>
          </div>
        </div>
        <div className='sd-wordcompat-summary-breakdown'>
          <OverallBar summary={overall} />
          <div className='sd-wordcompat-summary-key'>
            <ul>
              {chartedRatings.map((rating) => (
                <li data-rating={ratingSlugs[rating]} key={rating}>
                  <span aria-hidden='true' className='sd-wordcompat-summary-swatch' />
                  {rating}
                </li>
              ))}
            </ul>
            <p>
              {count(overall.applicable)} total ratings ({count(overall.counts['N/A'])} N/A ratings excluded) across{' '}
              {count(features)} Word features
            </p>
          </div>
        </div>
      </div>
      <div className='sd-wordcompat-summary-tiles'>
        {ratingColumns.map((column) => (
          <ColumnTile active={filters[column.key]} column={column} key={column.key} onToggle={onToggle} />
        ))}
      </div>
    </section>
  );
}
