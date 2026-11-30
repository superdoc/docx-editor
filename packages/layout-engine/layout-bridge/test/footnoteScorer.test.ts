import { describe, expect, it } from 'vite-plus/test';
import type { FootnotePageLedger, Layout } from '@superdoc/contracts';
import {
  canPreferredReserveTargetImproveCandidate,
  getPreferredReserveCandidates,
  getPreferredReserveTrialTargets,
  scoreFootnoteWindow,
  shouldRunPreferredReserveTrials,
  shouldAbsorbOneLineFootnoteWidow,
  summarizeFootnoteWindow,
} from '../src/footnote-scorer';

const makeLedger = (pageIndex: number, overrides: Partial<FootnotePageLedger> = {}): FootnotePageLedger => ({
  pageIndex,
  anchorIds: [],
  mandatorySliceIds: [],
  continuationSliceIds: [],
  extendedSliceIds: [],
  continuationIn: [],
  continuationOut: [],
  mandatoryReservePx: 0,
  preferredReservePx: 0,
  actualBandHeightPx: 0,
  appliedBodyReservePx: 0,
  deadReservePx: 0,
  lastAnchorRenderedLines: 0,
  ...overrides,
});

const makeLayout = (pageCount: number, ledgers: FootnotePageLedger[]): Layout =>
  ({
    pages: Array.from({ length: pageCount }, (_, pageIndex) => ({
      number: pageIndex + 1,
      fragments: [],
      footnoteLedger: ledgers.find((ledger) => ledger.pageIndex === pageIndex),
    })),
  }) as Layout;

describe('SD-2656 footnote preferred-reserve scorer', () => {
  it('defers optional preferred trials only for broad warm reflows', () => {
    expect(shouldRunPreferredReserveTrials('full', 500, 64)).toBe(true);
    expect(shouldRunPreferredReserveTrials('tail-splice', null, 64)).toBe(true);
    expect(shouldRunPreferredReserveTrials('tail-splice', 64, 64)).toBe(true);
    expect(shouldRunPreferredReserveTrials('tail-splice', 65, 64)).toBe(false);
  });

  it('selects only mandatory-only pages as preferred-reserve candidates', () => {
    const ledgers = [
      makeLedger(0, {
        anchorIds: ['1'],
        mandatoryReservePx: 36,
        preferredReservePx: 121,
        actualBandHeightPx: 36,
        lastAnchorRenderedLines: 1,
        continuationOut: [{ id: '1', remainingRangeCount: 1, remainingHeightPx: 85 }],
      }),
      makeLedger(1, {
        anchorIds: ['2'],
        mandatoryReservePx: 44,
        preferredReservePx: 96,
        actualBandHeightPx: 72,
        lastAnchorRenderedLines: 3,
      }),
      makeLedger(2, {
        anchorIds: ['3'],
        mandatoryReservePx: 40,
        preferredReservePx: 44,
        actualBandHeightPx: 40,
        lastAnchorRenderedLines: 1,
      }),
    ];

    expect(getPreferredReserveCandidates(ledgers)).toEqual([
      {
        pageIndex: 0,
        anchorIds: ['1'],
        mandatoryReservePx: 36,
        preferredReservePx: 121,
        reserveDeltaPx: 85,
        actualBandHeightPx: 36,
        lastAnchorRenderedLines: 1,
      },
    ]);
  });

  it('does not trial a fully rendered one-line anchor without a continuation', () => {
    const ledger = makeLedger(0, {
      anchorIds: ['1'],
      mandatoryReservePx: 36,
      preferredReservePx: 121,
      actualBandHeightPx: 36,
      lastAnchorRenderedLines: 1,
      continuationOut: [],
    });

    expect(getPreferredReserveCandidates([ledger])).toEqual([]);
    expect(summarizeFootnoteWindow(makeLayout(1, [ledger]), [ledger], 0, 0).mandatoryOnlyCount).toBe(0);
  });

  it('does not treat a continuation from a different anchor as a last-anchor spill', () => {
    const ledger = makeLedger(0, {
      anchorIds: ['1', '2'],
      mandatoryReservePx: 36,
      preferredReservePx: 121,
      actualBandHeightPx: 36,
      lastAnchorRenderedLines: 1,
      continuationOut: [{ id: '1', remainingRangeCount: 1, remainingHeightPx: 85 }],
    });

    expect(getPreferredReserveCandidates([ledger])).toEqual([]);
    expect(summarizeFootnoteWindow(makeLayout(1, [ledger]), [ledger], 0, 0).mandatoryOnlyCount).toBe(0);
  });

  it('also flags pages where the last anchor partially rendered but spilled', () => {
    const ledgers = [
      makeLedger(0, {
        anchorIds: ['1'],
        mandatoryReservePx: 36,
        preferredReservePx: 121,
        actualBandHeightPx: 36,
        lastAnchorRenderedLines: 1,
        continuationOut: [{ id: '1', remainingRangeCount: 1, remainingHeightPx: 80 }],
      }),
      makeLedger(1, {
        anchorIds: ['4'],
        mandatoryReservePx: 36,
        preferredReservePx: 82,
        actualBandHeightPx: 51,
        lastAnchorRenderedLines: 2,
        continuationOut: [{ id: '4', remainingRangeCount: 1, remainingHeightPx: 30 }],
      }),
      makeLedger(2, {
        anchorIds: ['24'],
        mandatoryReservePx: 42,
        preferredReservePx: 150,
        actualBandHeightPx: 116,
        lastAnchorRenderedLines: 5,
        continuationOut: [{ id: '24', remainingRangeCount: 2, remainingHeightPx: 30 }],
      }),
      makeLedger(3, {
        anchorIds: ['5'],
        mandatoryReservePx: 36,
        preferredReservePx: 96,
        actualBandHeightPx: 96,
        lastAnchorRenderedLines: 5,
        continuationOut: [],
      }),
    ];

    const candidates = getPreferredReserveCandidates(ledgers).map((c) => c.pageIndex);
    expect(candidates).toEqual([0, 1, 2]);
  });

  it('summarizes only the candidate page window', () => {
    const ledgers = [
      makeLedger(0, {
        anchorIds: ['1'],
        mandatoryReservePx: 36,
        preferredReservePx: 121,
        actualBandHeightPx: 36,
        deadReservePx: 0,
        lastAnchorRenderedLines: 1,
        continuationOut: [{ id: '1', remainingRangeCount: 1, remainingHeightPx: 85 }],
      }),
      makeLedger(4, {
        anchorIds: ['9'],
        mandatoryReservePx: 36,
        preferredReservePx: 140,
        actualBandHeightPx: 36,
        deadReservePx: 50,
        lastAnchorRenderedLines: 1,
        continuationOut: [{ id: '9', remainingRangeCount: 1, remainingHeightPx: 104 }],
      }),
    ];

    expect(summarizeFootnoteWindow(makeLayout(5, ledgers), ledgers, 0, 1)).toMatchObject({
      totalPages: 5,
      mandatoryOnlyCount: 1,
      deadReserveSum: 0,
      clusterSplitCount: 1,
    });
  });

  it('creates partial preferred-reserve targets when full preferred may be unsafe', () => {
    const [candidate] = getPreferredReserveCandidates([
      makeLedger(0, {
        anchorIds: ['17', '18', '19'],
        mandatoryReservePx: 133,
        preferredReservePx: 601,
        actualBandHeightPx: 133,
        lastAnchorRenderedLines: 1,
        continuationOut: [{ id: '19', remainingRangeCount: 1, remainingHeightPx: 468 }],
      }),
    ]);

    const targets = getPreferredReserveTrialTargets(candidate, 133);

    expect(targets[0]).toBe(601);
    expect(targets).toContain(367);
    expect(targets).toContain(229);
    expect(targets.every((target) => target > 133 && target <= 601)).toBe(true);
  });

  it("skips a capped trial that cannot fit the candidate anchor's single remaining range", () => {
    const candidate = {
      pageIndex: 152,
      anchorIds: ['last-anchor'],
      mandatoryReservePx: 34,
      preferredReservePx: 903,
      reserveDeltaPx: 869,
      actualBandHeightPx: 833,
      lastAnchorRenderedLines: 58,
    };
    const continuation = { id: 'last-anchor', remainingRangeCount: 1, remainingHeightPx: 70 };

    expect(canPreferredReserveTargetImproveCandidate(candidate, continuation, 863)).toBe(false);
    expect(canPreferredReserveTargetImproveCandidate(candidate, continuation, 903)).toBe(true);
    expect(canPreferredReserveTargetImproveCandidate(candidate, { ...continuation, remainingRangeCount: 2 }, 863)).toBe(
      true,
    );
  });

  it('absorbs one-line widows only for single-anchor pages', () => {
    expect(
      shouldAbsorbOneLineFootnoteWidow(
        makeLedger(0, {
          anchorIds: ['7'],
          continuationOut: [{ id: '7', remainingRangeCount: 1, remainingHeightPx: 15 }],
        }),
        15,
      ),
    ).toBe(true);

    expect(
      shouldAbsorbOneLineFootnoteWidow(
        makeLedger(0, {
          anchorIds: ['5', '6', '7'],
          continuationOut: [{ id: '7', remainingRangeCount: 1, remainingHeightPx: 15 }],
        }),
        15,
      ),
    ).toBe(false);

    expect(
      shouldAbsorbOneLineFootnoteWidow(
        makeLedger(0, {
          anchorIds: ['7'],
          continuationOut: [{ id: '7', remainingRangeCount: 1, remainingHeightPx: 30 }],
        }),
        30,
      ),
    ).toBe(false);
  });

  it('accepts a trial only when it reduces mandatory-only pages without growing pages or slack', () => {
    const beforeLedger = [
      makeLedger(0, {
        anchorIds: ['1'],
        mandatoryReservePx: 36,
        preferredReservePx: 121,
        actualBandHeightPx: 36,
        lastAnchorRenderedLines: 1,
        continuationOut: [{ id: '1', remainingRangeCount: 1, remainingHeightPx: 85 }],
      }),
    ];
    const afterLedger = [
      makeLedger(0, {
        anchorIds: ['1'],
        mandatoryReservePx: 36,
        preferredReservePx: 121,
        actualBandHeightPx: 121,
        lastAnchorRenderedLines: 8,
      }),
    ];

    const result = scoreFootnoteWindow({
      beforeLayout: makeLayout(1, beforeLedger),
      afterLayout: makeLayout(1, afterLedger),
      candidatePageIndex: 0,
      beforeLedger,
      afterLedger,
    });

    expect(result.accept).toBe(true);
    expect(result.reason).toBe('globally-safe');
    expect(result.before.mandatoryOnlyCount).toBe(1);
    expect(result.after.mandatoryOnlyCount).toBe(0);
  });

  it('rejects a trial that grows by more than one page even if the candidate page improves', () => {
    const beforeLedger = [
      makeLedger(0, {
        anchorIds: ['1'],
        mandatoryReservePx: 36,
        preferredReservePx: 121,
        actualBandHeightPx: 36,
        lastAnchorRenderedLines: 1,
        continuationOut: [{ id: '1', remainingRangeCount: 1, remainingHeightPx: 85 }],
      }),
    ];
    const afterLedger = [
      makeLedger(0, {
        anchorIds: ['1'],
        mandatoryReservePx: 36,
        preferredReservePx: 121,
        actualBandHeightPx: 121,
        lastAnchorRenderedLines: 8,
      }),
    ];

    const result = scoreFootnoteWindow({
      beforeLayout: makeLayout(1, beforeLedger),
      afterLayout: makeLayout(3, afterLedger),
      candidatePageIndex: 0,
      beforeLedger,
      afterLedger,
    });

    expect(result.accept).toBe(false);
    expect(result.reason).toBe('page-count-grew');
  });

  it('allows extra dead-reserve growth when the trial eliminates a cluster split', () => {
    const beforeLedger = [
      makeLedger(0, {
        anchorIds: ['2', '3'],
        mandatoryReservePx: 53,
        preferredReservePx: 130,
        actualBandHeightPx: 115,
        deadReservePx: 0,
        lastAnchorRenderedLines: 5,
        continuationOut: [{ id: '3', remainingRangeCount: 1, remainingHeightPx: 30 }],
      }),
      makeLedger(1, {
        anchorIds: [],
        deadReservePx: 0,
        continuationIn: [{ id: '3', remainingRangeCount: 1, remainingHeightPx: 30 }],
      }),
    ];
    const afterLedger = [
      makeLedger(0, {
        anchorIds: ['2', '3'],
        mandatoryReservePx: 53,
        preferredReservePx: 130,
        actualBandHeightPx: 130,
        deadReservePx: 0,
        lastAnchorRenderedLines: 7,
      }),
      makeLedger(1, {
        anchorIds: [],
        deadReservePx: 148,
      }),
    ];

    const result = scoreFootnoteWindow({
      beforeLayout: makeLayout(2, beforeLedger),
      afterLayout: makeLayout(2, afterLedger),
      candidatePageIndex: 0,
      candidateAnchorId: '3',
      beforeLedger,
      afterLedger,
    });

    expect(result.accept).toBe(true);
    expect(result.reason).toBe('globally-safe');
  });

  it('accepts a direct candidate-line improvement without requiring unrelated pages to change', () => {
    const beforeLedger = [
      makeLedger(0, {
        anchorIds: ['1'],
        mandatoryReservePx: 36,
        preferredReservePx: 121,
        actualBandHeightPx: 36,
        lastAnchorRenderedLines: 1,
        continuationOut: [{ id: '1', remainingRangeCount: 1, remainingHeightPx: 85 }],
      }),
      makeLedger(1, {
        anchorIds: ['2'],
        mandatoryReservePx: 36,
        preferredReservePx: 75,
        actualBandHeightPx: 36,
        lastAnchorRenderedLines: 1,
        continuationOut: [{ id: '2', remainingRangeCount: 1, remainingHeightPx: 39 }],
      }),
    ];
    const afterLedger = [
      makeLedger(0, {
        anchorIds: ['1'],
        mandatoryReservePx: 36,
        preferredReservePx: 121,
        actualBandHeightPx: 75,
        lastAnchorRenderedLines: 4,
      }),
      makeLedger(1, {
        anchorIds: ['2'],
        mandatoryReservePx: 36,
        preferredReservePx: 75,
        actualBandHeightPx: 36,
        lastAnchorRenderedLines: 1,
        continuationOut: [{ id: '2', remainingRangeCount: 1, remainingHeightPx: 39 }],
      }),
    ];

    const result = scoreFootnoteWindow({
      beforeLayout: makeLayout(2, beforeLedger),
      afterLayout: makeLayout(2, afterLedger),
      candidatePageIndex: 0,
      candidateAnchorId: '1',
      beforeLedger,
      afterLedger,
    });

    expect(result.accept).toBe(true);
    expect(result.reason).toBe('globally-safe');
    expect(result.before.candidateRenderedLines).toBe(1);
    expect(result.after.candidateRenderedLines).toBe(4);
  });

  it('rejects a direct candidate improvement that creates a new mandatory-only anchor', () => {
    const beforeLedger = [
      makeLedger(0, {
        anchorIds: ['1'],
        mandatoryReservePx: 36,
        preferredReservePx: 121,
        actualBandHeightPx: 36,
        lastAnchorRenderedLines: 1,
        continuationOut: [{ id: '1', remainingRangeCount: 1, remainingHeightPx: 85 }],
      }),
      makeLedger(1, {
        anchorIds: ['2'],
        mandatoryReservePx: 36,
        preferredReservePx: 75,
        actualBandHeightPx: 50,
        lastAnchorRenderedLines: 2,
        continuationOut: [{ id: '2', remainingRangeCount: 1, remainingHeightPx: 25 }],
      }),
    ];
    const afterLedger = [
      makeLedger(0, {
        anchorIds: ['1'],
        mandatoryReservePx: 36,
        preferredReservePx: 121,
        actualBandHeightPx: 75,
        lastAnchorRenderedLines: 4,
      }),
      makeLedger(1, {
        anchorIds: ['2'],
        mandatoryReservePx: 36,
        preferredReservePx: 75,
        actualBandHeightPx: 36,
        lastAnchorRenderedLines: 1,
        continuationOut: [{ id: '2', remainingRangeCount: 1, remainingHeightPx: 39 }],
      }),
    ];

    const result = scoreFootnoteWindow({
      beforeLayout: makeLayout(2, beforeLedger),
      afterLayout: makeLayout(2, afterLedger),
      candidatePageIndex: 0,
      candidateAnchorId: '1',
      beforeLedger,
      afterLedger,
    });

    expect(result.accept).toBe(false);
    expect(result.reason).toBe('new-mandatory-only');
  });

  it('rejects a reserve trial that does not render more of the target footnote', () => {
    const beforeLedger = [
      makeLedger(0, {
        anchorIds: ['1'],
        mandatoryReservePx: 36,
        preferredReservePx: 121,
        actualBandHeightPx: 36,
        lastAnchorRenderedLines: 1,
        continuationOut: [{ id: '1', remainingRangeCount: 1, remainingHeightPx: 85 }],
      }),
    ];
    const afterLedger = [
      makeLedger(0, {
        anchorIds: ['1'],
        mandatoryReservePx: 36,
        preferredReservePx: 121,
        actualBandHeightPx: 64,
        lastAnchorRenderedLines: 1,
        continuationOut: [{ id: '1', remainingRangeCount: 1, remainingHeightPx: 57 }],
      }),
    ];

    const result = scoreFootnoteWindow({
      beforeLayout: makeLayout(1, beforeLedger),
      afterLayout: makeLayout(1, afterLedger),
      candidatePageIndex: 0,
      candidateAnchorId: '1',
      beforeLedger,
      afterLedger,
    });

    expect(result.accept).toBe(false);
    expect(result.reason).toBe('candidate-not-improved');
    expect(result.after.candidateRenderedLines).toBe(result.before.candidateRenderedLines);
  });

  it('rejects a locally safe trial that creates a new mandatory-only anchor outside the page window', () => {
    const beforeLedger = [
      makeLedger(0, {
        anchorIds: ['1'],
        mandatoryReservePx: 36,
        preferredReservePx: 121,
        actualBandHeightPx: 36,
        lastAnchorRenderedLines: 1,
        continuationOut: [{ id: '1', remainingRangeCount: 1, remainingHeightPx: 85 }],
      }),
      makeLedger(4, {
        anchorIds: ['9'],
        mandatoryReservePx: 36,
        preferredReservePx: 96,
        actualBandHeightPx: 50,
        lastAnchorRenderedLines: 2,
        continuationOut: [{ id: '9', remainingRangeCount: 1, remainingHeightPx: 46 }],
      }),
    ];
    const afterLedger = [
      makeLedger(0, {
        anchorIds: ['1'],
        mandatoryReservePx: 36,
        preferredReservePx: 121,
        actualBandHeightPx: 75,
        lastAnchorRenderedLines: 4,
      }),
      makeLedger(4, {
        anchorIds: ['9'],
        mandatoryReservePx: 36,
        preferredReservePx: 96,
        actualBandHeightPx: 36,
        lastAnchorRenderedLines: 1,
        continuationOut: [{ id: '9', remainingRangeCount: 1, remainingHeightPx: 60 }],
      }),
    ];

    const result = scoreFootnoteWindow({
      beforeLayout: makeLayout(5, beforeLedger),
      afterLayout: makeLayout(5, afterLedger),
      candidatePageIndex: 0,
      candidateAnchorId: '1',
      beforeLedger,
      afterLedger,
      windowAhead: 1,
    });

    expect(result.accept).toBe(false);
    expect(result.reason).toBe('new-mandatory-only');
  });

  it('rejects a locally safe trial that bloats dead reserve outside the page window', () => {
    const beforeLedger = [
      makeLedger(0, {
        anchorIds: ['1'],
        mandatoryReservePx: 36,
        preferredReservePx: 121,
        actualBandHeightPx: 36,
        lastAnchorRenderedLines: 1,
        continuationOut: [{ id: '1', remainingRangeCount: 1, remainingHeightPx: 85 }],
      }),
      makeLedger(4, {
        deadReservePx: 0,
      }),
    ];
    const afterLedger = [
      makeLedger(0, {
        anchorIds: ['1'],
        mandatoryReservePx: 36,
        preferredReservePx: 121,
        actualBandHeightPx: 75,
        lastAnchorRenderedLines: 4,
        continuationOut: [{ id: '1', remainingRangeCount: 1, remainingHeightPx: 46 }],
      }),
      makeLedger(4, {
        deadReservePx: 256,
      }),
    ];

    const result = scoreFootnoteWindow({
      beforeLayout: makeLayout(5, beforeLedger),
      afterLayout: makeLayout(5, afterLedger),
      candidatePageIndex: 0,
      candidateAnchorId: '1',
      beforeLedger,
      afterLedger,
      windowAhead: 1,
    });

    expect(result.accept).toBe(false);
    expect(result.reason).toBe('dead-reserve-bloat');
  });
});
