'use client';

import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, Columns2, Funnel, Search } from 'lucide-react';
import {
  createElement,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  allSectionsIcon,
  builtInUiColumn,
  builtInUiText,
  columnIcons,
  compatibilityRows,
  compatibilitySections,
  demoSources,
  ratingColumns,
  ratings,
  ratingSlugs,
  sectionIcon,
  testDocuments,
  type CompatibilityLink,
  type ColumnIconKey,
  type CompatibilityRow,
  type IconShape,
  type Rating,
  type RatingKey,
} from '@/lib/word-compatibility';
import { isRecord } from '@/lib/object-guards';
import { ShapeIcon } from './word-compatibility-icon';
import { WordCompatibilitySummary } from './word-compatibility-summary';
import { WordCompatibilityTestDocDialog } from './word-compatibility-test-doc-dialog';

type Sort = 'ascending' | 'descending' | null;
type RatingFilters = Partial<Record<RatingKey, Rating>>;

const columnCount = 7 + ratingColumns.length;
const HOVER_PRELOAD_DELAY_MS = 150;
const FIRST_ROW_IDLE_TIMEOUT_MS = 2000;
const firstComparableRowId = compatibilitySections
  .flatMap((name) => compatibilityRows.filter((row) => row.section === name))
  .find((row) => testDocuments.has(row.id))?.id;
const sortIcons = { ascending: ArrowUp, descending: ArrowDown, none: ArrowUpDown };

function visitorSavesData(): boolean {
  return 'connection' in navigator && isRecord(navigator.connection) && navigator.connection.saveData === true;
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

function nextSort(current: Sort): Sort {
  if (current === null) return 'ascending';
  return current === 'ascending' ? 'descending' : null;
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

function PlainHeader({
  description,
  filter,
  icon,
  label,
}: {
  description?: string;
  filter?: ReactNode;
  icon: ColumnIconKey;
  label: string;
}) {
  return (
    <th scope='col'>
      <div className='sd-wordcompat-th'>
        <span className='sd-wordcompat-th-label' title={description}>
          <ShapeIcon shapes={columnIcons[icon]} size={14} />
          {label}
        </span>
        {filter}
      </div>
    </th>
  );
}

function SortHeader({ label, onSort, sort }: { label: string; onSort: () => void; sort: Sort }) {
  const direction = sort ?? 'none';
  const Icon = sortIcons[direction];
  return (
    <th aria-sort={direction} scope='col'>
      <div className='sd-wordcompat-th'>
        <button type='button' onClick={onSort}>
          <span>{label}</span>
          <Icon aria-hidden='true' data-active={direction !== 'none'} />
        </button>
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

function opensTestDocument(event: MouseEvent<HTMLTableRowElement>) {
  if (!(event.target instanceof Element)) return false;
  if (event.target.closest('a, input, select, textarea')) return false;
  if (event.target.closest('button')) return true;
  return !window.getSelection()?.toString();
}

type TestDocumentHandlers = {
  open: (id: string) => void;
  preload: (id: string) => void;
  cancelPreload: () => void;
};

function FeatureRow({ row, testDocument }: { row: CompatibilityRow; testDocument: TestDocumentHandlers }) {
  const hasTestDocument = testDocuments.has(row.id);
  return (
    <tr
      data-test-document={hasTestDocument ? row.id : undefined}
      onClick={hasTestDocument ? (event) => opensTestDocument(event) && testDocument.open(row.id) : undefined}
      onPointerEnter={
        hasTestDocument ? (event) => event.pointerType === 'mouse' && testDocument.preload(row.id) : undefined
      }
      onPointerLeave={hasTestDocument ? testDocument.cancelPreload : undefined}
    >
      <th scope='row'>
        <span>{row.feature}</span>
        {hasTestDocument ? (
          <button
            className='sd-wordcompat-compare'
            onBlur={testDocument.cancelPreload}
            onFocus={() => testDocument.preload(row.id)}
            title='Open the test document in SuperDoc beside Microsoft Word'
            type='button'
          >
            <Columns2 aria-hidden='true' />
            <span>Compare with Word</span>
          </button>
        ) : null}
      </th>
      {ratingColumns.map((column) => (
        <td key={column.key}>
          <span className='sd-wordcompat-rating' data-rating={ratingSlugs[row.ratings[column.key]]}>
            {row.ratings[column.key]}
          </span>
        </td>
      ))}
      <td className='sd-wordcompat-note'>{row.note}</td>
      <td>{builtInUiText(row)}</td>
      <td>
        <LinkList code={false} links={row.docs} />
      </td>
      <td>
        {hasTestDocument || row.demos.length > 0 ? (
          <ul className='sd-wordcompat-links'>
            {hasTestDocument ? (
              <li>
                <button
                  className='sd-wordcompat-demo sd-wordcompat-demo-compare'
                  onBlur={testDocument.cancelPreload}
                  onFocus={() => testDocument.preload(row.id)}
                  title='Open the test document in SuperDoc beside Microsoft Word'
                  type='button'
                >
                  <Columns2 aria-hidden='true' size={14} />
                  <span>Compare with Word</span>
                </button>
              </li>
            ) : null}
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
  const [openRowId, setOpenRowId] = useState<string | null>(null);
  const [preloadRowId, setPreloadRowId] = useState<string | null>(null);
  const preloadTimer = useRef<number | undefined>(undefined);
  const deferredQuery = useDeferredValue(query);

  const testDocumentHandlers = useMemo<TestDocumentHandlers>(() => {
    const cancelPreload = () => window.clearTimeout(preloadTimer.current);
    return {
      cancelPreload,
      preload: (id) => {
        cancelPreload();
        preloadTimer.current = window.setTimeout(() => setPreloadRowId(id), HOVER_PRELOAD_DELAY_MS);
      },
      open: (id) => {
        cancelPreload();
        setOpenRowId(id);
      },
    };
  }, []);
  const closeTestDocument = useCallback(() => {
    setOpenRowId(null);
    setPreloadRowId(null);
  }, []);
  useEffect(() => () => window.clearTimeout(preloadTimer.current), []);

  useEffect(() => {
    const id = firstComparableRowId;
    if (id === undefined || visitorSavesData()) return;
    const preloadFirst = () => setPreloadRowId((current) => current ?? id);
    if (typeof window.requestIdleCallback === 'function') {
      const handle = window.requestIdleCallback(preloadFirst, { timeout: FIRST_ROW_IDLE_TIMEOUT_MS });
      return () => window.cancelIdleCallback(handle);
    }
    const handle = window.setTimeout(preloadFirst, FIRST_ROW_IDLE_TIMEOUT_MS / 2);
    return () => window.clearTimeout(handle);
  }, []);

  const lastOpenRowId = useRef<string | null>(null);
  useEffect(() => {
    if (openRowId !== null) {
      lastOpenRowId.current = openRowId;
      return;
    }
    const shownLast = lastOpenRowId.current;
    lastOpenRowId.current = null;
    if (shownLast === null) return;
    document
      .querySelector<HTMLButtonElement>(`tr[data-test-document="${CSS.escape(shownLast)}"] .sd-wordcompat-compare`)
      ?.focus();
  }, [openRowId]);

  const [readyRowIds, setReadyRowIds] = useState<ReadonlySet<string>>(() => new Set());
  const setRowReady = useCallback((id: string, ready: boolean) => {
    setReadyRowIds((current) => {
      if (current.has(id) === ready) return current;
      const next = new Set(current);
      if (ready) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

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
    const factor = sort === 'ascending' ? 1 : -1;
    return [...matches].sort((a, b) => factor * a.feature.localeCompare(b.feature));
  }, [deferredQuery, filters, section, sort]);

  const onSort = () => setSort(nextSort);
  const setFilter = (key: RatingKey, value: string) =>
    setFilters((current) => ({ ...current, [key]: ratings.find((rating) => rating === value) }));

  const controlsRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLTableSectionElement>(null);
  const toggleFilter = (key: RatingKey, rating: Rating) => {
    const turningOn = filters[key] !== rating;
    setFilters((current) => ({ ...current, [key]: turningOn ? rating : undefined }));
    const tableTop = scrollRef.current?.getBoundingClientRect().top;
    const headerHeight = headRef.current?.getBoundingClientRect().height ?? 0;
    if (!turningOn || tableTop === undefined || tableTop + headerHeight < window.innerHeight) return;
    controlsRef.current?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    });
  };

  const rowsBySection = useMemo(
    () => compatibilitySections.map((name) => ({ name, rows: visibleRows.filter((row) => row.section === name) })),
    [visibleRows],
  );

  const comparableRowIds = useMemo(
    () =>
      (sort ? visibleRows : rowsBySection.flatMap(({ rows }) => rows))
        .filter((row) => testDocuments.has(row.id))
        .map((row) => row.id),
    [rowsBySection, sort, visibleRows],
  );
  const openIndex = openRowId === null ? -1 : comparableRowIds.indexOf(openRowId);
  const previousRowId = openIndex > 0 ? comparableRowIds[openIndex - 1] : undefined;
  const nextRowId = openIndex >= 0 ? comparableRowIds[openIndex + 1] : undefined;

  const dialogSlots: readonly { id: string; open: boolean }[] =
    openRowId === null
      ? preloadRowId === null
        ? []
        : [{ id: preloadRowId, open: false }]
      : [
          { id: openRowId, open: true },
          ...(nextRowId !== undefined && (readyRowIds.has(openRowId) || readyRowIds.has(nextRowId))
            ? [{ id: nextRowId, open: false }]
            : []),
        ];

  const body = sort
    ? visibleRows.map((row) => <FeatureRow key={row.id} row={row} testDocument={testDocumentHandlers} />)
    : rowsBySection.flatMap(({ name, rows }) => {
        if (rows.length === 0) return [];
        return [
          <tr className='sd-wordcompat-section' key={name}>
            <th colSpan={columnCount} scope='colgroup'>
              <span>
                <ShapeIcon shapes={sectionIcon(name)} />
                {name}
              </span>
            </th>
          </tr>,
          ...rows.map((row) => <FeatureRow key={row.id} row={row} testDocument={testDocumentHandlers} />),
        ];
      });

  return (
    <div data-docs-demo='WordCompatibilityTable' className='not-prose sd-wordcompat'>
      <WordCompatibilitySummary filters={filters} onToggle={toggleFilter} />
      <div className='sd-wordcompat-controls' ref={controlsRef}>
        <label className='sd-wordcompat-section-picker'>
          <ShapeIcon shapes={section === '' ? allSectionsIcon : sectionIcon(section)} />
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
      <div aria-label='Word compatibility' className='sd-wordcompat-scroll' ref={scrollRef} role='region' tabIndex={0}>
        <table className='sd-wordcompat-table'>
          <thead ref={headRef}>
            <tr>
              <SortHeader label='Feature' onSort={onSort} sort={sort} />
              {ratingColumns.map((column) => (
                <PlainHeader
                  description={column.description}
                  filter={
                    <RatingFilter
                      label={column.label}
                      onChange={(value) => setFilter(column.key, value)}
                      value={filters[column.key]}
                    />
                  }
                  icon={column.key}
                  key={column.key}
                  label={column.label}
                />
              ))}
              <PlainHeader icon='notes' label='Notes' />
              <PlainHeader description={builtInUiColumn.description} icon='builtInUi' label={builtInUiColumn.label} />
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
      {dialogSlots.map(({ id, open }) => {
        const row = compatibilityRows.find((candidate) => candidate.id === id);
        const testDocument = testDocuments.get(id);
        if (!row || !testDocument) return null;
        return (
          <WordCompatibilityTestDocDialog
            key={id}
            onClose={closeTestDocument}
            onNext={open && nextRowId !== undefined ? () => setOpenRowId(nextRowId) : undefined}
            onPrevious={open && previousRowId !== undefined ? () => setOpenRowId(previousRowId) : undefined}
            onReadyChange={(ready) => setRowReady(id, ready)}
            open={open}
            row={row}
            testDocument={testDocument}
          />
        );
      })}
    </div>
  );
}
