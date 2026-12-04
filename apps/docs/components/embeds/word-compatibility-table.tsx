'use client';

import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, Funnel, Search } from 'lucide-react';
import Link from 'next/link';
import { createElement, useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import {
  allSectionsIcon,
  calloutParts,
  columnIcons,
  compatibilityRows,
  compatibilitySections,
  demoSources,
  ratingCallout,
  ratingColumns,
  ratings,
  sectionIcon,
  type CompatibilityLink,
  type ColumnIconKey,
  type CompatibilityRow,
  type IconShape,
  type Rating,
  type RatingKey,
} from '@/lib/word-compatibility';

type SortKey = 'feature' | RatingKey;
type SortDirection = 'ascending' | 'descending';
type Sort = { key: SortKey; direction: SortDirection } | null;
type RatingFilters = Partial<Record<RatingKey, Rating>>;

const columnCount = 6 + ratingColumns.length;
const ratingRank = new Map(ratings.map((rating, index) => [rating, index]));
const ratingSlug: Record<Rating, string> = { Full: 'full', Partial: 'partial', 'Not yet': 'not-yet', 'N/A': 'na' };
const sortIcons = { ascending: ArrowUp, descending: ArrowDown, none: ArrowUpDown };

function RatingCallout() {
  return (
    <aside aria-label='How the rating columns map to SuperDoc' className='sd-wordcompat-callout'>
      {ratingCallout.map((item) => {
        return (
          <div className='sd-wordcompat-callout-item' key={item.key}>
            <span aria-hidden='true' className='sd-wordcompat-callout-icon'>
              <SectionIcon shapes={columnIcons[item.key]} size={16} />
            </span>
            <div>
              <p className='sd-wordcompat-callout-label'>{item.label}</p>
              <p>
                {calloutParts(item.text).map((part, index) =>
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
          </div>
        );
      })}
    </aside>
  );
}

function RatingFilter({
  label,
  onChange,
  value,
}: {
  label: string;
  onChange: (value: string) => void;
  value: Rating | undefined;
}) {
  return (
    <span className='sd-wordcompat-filter' data-active={value !== undefined} title={`Filter ${label}`}>
      <Funnel aria-hidden='true' />
      <select aria-label={`Filter ${label}`} onChange={(event) => onChange(event.target.value)} value={value ?? ''}>
        <option value=''>All</option>
        {ratings.map((rating) => (
          <option key={rating} value={rating}>
            {rating}
          </option>
        ))}
      </select>
    </span>
  );
}

const indexedRows = compatibilityRows.map((row) => ({
  row,
  text: [
    row.feature,
    row.section,
    row.note,
    ...Object.values(row.ratings),
    ...row.ooxml,
    ...row.docs.map((link) => link.title),
    ...row.demos.map((demo) => demo.title),
    ...row.apiRefs.map((link) => link.title),
  ]
    .join(' ')
    .toLowerCase(),
}));

function compareRows(a: CompatibilityRow, b: CompatibilityRow, key: SortKey) {
  if (key === 'feature') return a.feature.localeCompare(b.feature);
  return (ratingRank.get(a.ratings[key]) ?? 0) - (ratingRank.get(b.ratings[key]) ?? 0);
}

function nextSort(current: Sort, key: SortKey): Sort {
  if (current?.key !== key) return { key, direction: 'ascending' };
  return current.direction === 'ascending' ? { key, direction: 'descending' } : null;
}

function SectionIcon({ shapes, size = 16 }: { shapes: readonly IconShape[]; size?: number }) {
  return (
    <svg
      aria-hidden='true'
      fill='none'
      height={size}
      stroke='currentColor'
      strokeLinecap='round'
      strokeLinejoin='round'
      strokeWidth='1.4'
      viewBox='0 0 16 16'
      width={size}
    >
      {shapes.map((shape, index) => createElement(shape.tag, { key: index, ...shape.attributes }))}
    </svg>
  );
}

function DemoIcon({ shapes }: { shapes: readonly IconShape[] }) {
  return (
    <svg
      aria-hidden='true'
      fill='none'
      height='14'
      stroke='currentColor'
      strokeLinecap='round'
      strokeLinejoin='round'
      strokeWidth='2'
      viewBox='0 0 24 24'
      width='14'
    >
      {shapes.map((shape, index) => createElement(shape.tag, { key: index, ...shape.attributes }))}
    </svg>
  );
}

function PlainHeader({ icon, label }: { icon: ColumnIconKey; label: string }) {
  return (
    <th scope='col'>
      <div className='sd-wordcompat-th'>
        <span className='sd-wordcompat-th-label'>
          <SectionIcon shapes={columnIcons[icon]} size={14} />
          {label}
        </span>
      </div>
    </th>
  );
}

function SortHeader({
  description,
  filter,
  icon,
  label,
  onSort,
  sort,
  sortKey,
}: {
  description?: string;
  filter?: ReactNode;
  icon?: ColumnIconKey;
  label: string;
  onSort: (key: SortKey) => void;
  sort: Sort;
  sortKey: SortKey;
}) {
  const direction = sort?.key === sortKey ? sort.direction : 'none';
  const Icon = sortIcons[direction];
  return (
    <th aria-sort={direction} scope='col'>
      <div className='sd-wordcompat-th'>
        <button title={description} type='button' onClick={() => onSort(sortKey)}>
          {icon ? <SectionIcon shapes={columnIcons[icon]} size={14} /> : null}
          <span>{label}</span>
          <Icon aria-hidden='true' data-active={direction !== 'none'} />
        </button>
        {filter}
      </div>
    </th>
  );
}

function PageIcon() {
  return (
    <svg
      aria-hidden='true'
      fill='none'
      height='14'
      stroke='currentColor'
      strokeLinecap='round'
      strokeLinejoin='round'
      strokeWidth='1.4'
      viewBox='0 0 16 16'
      width='14'
    >
      <path d='M4 2.5h5.5L12 5v8.5H4z' />
      <path d='M9.5 2.5V5H12' />
      <path d='M6 8h4M6 10.5h4' />
    </svg>
  );
}

function LinkList({ links, code }: { links: readonly CompatibilityLink[]; code: boolean }) {
  if (links.length === 0) return null;
  return (
    <ul className='sd-wordcompat-links'>
      {links.map((link) => (
        <li key={link.url}>
          {code ? (
            <a
              className='sd-wordcompat-api'
              href={link.url}
              rel='noreferrer'
              target='_blank'
              title={`Document API reference: ${link.title} (opens in a new tab)`}
            >
              {link.title}
            </a>
          ) : (
            <a
              className='sd-wordcompat-doc'
              href={link.url}
              rel='noreferrer'
              target='_blank'
              title={`${link.title} (opens in a new tab)`}
            >
              <PageIcon />
              <span>{link.title}</span>
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

function FeatureRow({ row }: { row: CompatibilityRow }) {
  return (
    <tr>
      <th scope='row'>
        <span>{row.feature}</span>
      </th>
      {ratingColumns.map((column) => (
        <td key={column.key}>
          <span className='sd-wordcompat-rating' data-rating={ratingSlug[row.ratings[column.key]]}>
            {row.ratings[column.key]}
          </span>
        </td>
      ))}
      <td className='sd-wordcompat-note'>{row.note}</td>
      <td>
        <LinkList code={false} links={row.docs} />
      </td>
      <td>
        {row.demos.length > 0 ? (
          <ul className='sd-wordcompat-links'>
            {row.demos.map((demo) => (
              <li key={demo.url}>
                <a
                  className='sd-wordcompat-demo'
                  href={demo.url}
                  rel='noreferrer'
                  target='_blank'
                  title={`${demo.title} (${demoSources[demo.kind]}, opens in a new tab)`}
                >
                  <DemoIcon shapes={demo.icon} />
                  <span>{demo.title}</span>
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </td>
      <td>
        <LinkList code links={row.apiRefs} />
      </td>
      <td>
        {row.ooxml.length > 0 ? (
          <ul className='sd-wordcompat-tags'>
            {row.ooxml.map((tag) => (
              <li key={tag}>
                <code>{tag}</code>
              </li>
            ))}
          </ul>
        ) : null}
      </td>
    </tr>
  );
}

export function WordCompatibilityTable() {
  const [query, setQuery] = useState('');
  const [section, setSection] = useState('');
  const [filters, setFilters] = useState<RatingFilters>({});
  const [sort, setSort] = useState<Sort>(null);
  const deferredQuery = useDeferredValue(query);

  const visibleRows = useMemo(() => {
    const terms = deferredQuery.trim().toLowerCase().split(/\s+/u).filter(Boolean);
    const matches = indexedRows
      .filter(
        ({ row, text }) =>
          (section === '' || row.section === section) &&
          ratingColumns.every((column) => !filters[column.key] || row.ratings[column.key] === filters[column.key]) &&
          terms.every((term) => text.includes(term)),
      )
      .map(({ row }) => row);
    if (!sort) return matches;
    const factor = sort.direction === 'ascending' ? 1 : -1;
    return [...matches].sort((a, b) => factor * compareRows(a, b, sort.key));
  }, [deferredQuery, filters, section, sort]);

  const onSort = (key: SortKey) => setSort((current) => nextSort(current, key));
  const setFilter = (key: RatingKey, value: string) =>
    setFilters((current) => ({ ...current, [key]: ratings.find((rating) => rating === value) }));

  const body = sort
    ? visibleRows.map((row) => <FeatureRow key={row.id} row={row} />)
    : compatibilitySections.flatMap((name) => {
        const rows = visibleRows.filter((row) => row.section === name);
        if (rows.length === 0) return [];
        return [
          <tr className='sd-wordcompat-section' key={name}>
            <th colSpan={columnCount} scope='colgroup'>
              <span>
                <SectionIcon shapes={sectionIcon(name)} />
                {name}
              </span>
            </th>
          </tr>,
          ...rows.map((row) => <FeatureRow key={row.id} row={row} />),
        ];
      });

  return (
    <div data-docs-demo='WordCompatibilityTable' className='not-prose sd-wordcompat'>
      <RatingCallout />
      <div className='sd-wordcompat-controls'>
        <label className='sd-wordcompat-section-picker'>
          <SectionIcon shapes={section === '' ? allSectionsIcon : sectionIcon(section)} />
          <select aria-label='Section' onChange={(event) => setSection(event.target.value)} value={section}>
            <option value=''>All sections</option>
            {compatibilitySections.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden='true' />
        </label>
        <label className='sd-wordcompat-search'>
          <Search aria-hidden='true' />
          <input
            aria-label='Search features'
            onChange={(event) => setQuery(event.target.value)}
            placeholder='Search features, notes, doc commands, or OOXML tags'
            type='search'
            value={query}
          />
        </label>
      </div>
      <div aria-label='Word compatibility' className='sd-wordcompat-scroll' role='region' tabIndex={0}>
        <table className='sd-wordcompat-table'>
          <thead>
            <tr>
              <SortHeader label='Feature' onSort={onSort} sort={sort} sortKey='feature' />
              {ratingColumns.map((column) => (
                <SortHeader
                  description={column.description}
                  icon={column.key}
                  filter={
                    <RatingFilter
                      label={column.label}
                      onChange={(value) => setFilter(column.key, value)}
                      value={filters[column.key]}
                    />
                  }
                  key={column.key}
                  label={column.label}
                  onSort={onSort}
                  sort={sort}
                  sortKey={column.key}
                />
              ))}
              <PlainHeader icon='notes' label='Notes' />
              <PlainHeader icon='docs' label='Docs' />
              <PlainHeader icon='demos' label='Demos' />
              <PlainHeader icon='apiRefs' label='Document API' />
              <PlainHeader icon='ooxml' label='OOXML tags' />
            </tr>
          </thead>
          <tbody>
            {body.length > 0 ? (
              body
            ) : (
              <tr>
                <td className='sd-wordcompat-empty' colSpan={columnCount}>
                  No features match these filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
