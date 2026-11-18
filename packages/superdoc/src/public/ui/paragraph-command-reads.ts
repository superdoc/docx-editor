import type { ListCommandSpec } from './commands.js';
import type { hostMethod, resolveDocOperation } from './command-results.js';
import type { storyLocatorSignature } from './entity-rows.js';
import type { readRecord, readRecordList, LooseRecord, AnyFn } from './loose-record.js';
import { readParagraphLeftIndent, readResolvedParagraphFind } from './paragraph-indentation.js';
import type { paragraphTarget, selectionCellParagraphScope } from './selection-targets.js';

export type ResolvedBlockListState = {
  isListItem: boolean | null;
  seed: 'bullet' | 'ordered' | null;
};

export type ParagraphIndentPlan = {
  kind: 'paragraph';
  routeToCall: string;
  opToCall: AnyFn;
  input: LooseRecord;
};

type ParagraphCommandReadHelpers = {
  resolveDocOperation: typeof resolveDocOperation;
  hostMethod: typeof hostMethod;
  storyLocatorSignature: typeof storyLocatorSignature;
  readRecord: typeof readRecord;
  readRecordList: typeof readRecordList;
  paragraphTarget: typeof paragraphTarget;
  resolveListStateForBlock: (
    doc: LooseRecord | null,
    blockId: string,
    story: LooseRecord,
  ) => ResolvedBlockListState | Promise<ResolvedBlockListState>;
};

export function createParagraphCommandReads({
  resolveDocOperation,
  hostMethod,
  storyLocatorSignature,
  readRecord,
  readRecordList,
  paragraphTarget,
  resolveListStateForBlock,
}: ParagraphCommandReadHelpers) {
  const PARAGRAPH_INDENT_STEP_TWIPS = 720;

  const supportsResolvedIndentationStory = (story: LooseRecord) =>
    story.storyType === 'body' || story.storyType === 'headerFooterPart' || story.storyType === 'headerFooterSlot';

  const resolveCellParagraphIds = async (
    doc: LooseRecord | null,
    scope: NonNullable<ReturnType<typeof selectionCellParagraphScope>>,
  ): Promise<string[] | null> => {
    const find = hostMethod(doc, 'find');
    if (!find) return null;
    const batchSize = 8;
    const tableTarget = { kind: 'block', nodeType: 'table', nodeId: scope.tableId, story: scope.story };
    const getCells = hostMethod(doc?.tables, 'getCells');
    const selectedCells = new Set(scope.cellIds);
    const matchesStory = (story: unknown) =>
      storyLocatorSignature(story ?? { kind: 'story', storyType: 'body' }) === storyLocatorSignature(scope.story);
    const wholeTableFirstParagraphs = async (): Promise<string[] | null> => {
      if (!getCells || scope.cellIds.length < batchSize) return null;
      try {
        const table = readRecord(await getCells({ target: tableTarget }));
        const address = readRecord(table?.address);
        if (
          address?.kind !== 'block' ||
          address.nodeType !== 'table' ||
          address.nodeId !== scope.tableId ||
          !matchesStory(address.story) ||
          !Array.isArray(table?.cells) ||
          table.cells.length !== scope.cellIds.length
        )
          return null;
        const cells = new Set<string>();
        const firstParagraphs: string[] = [];
        for (const cell of readRecordList(table.cells)) {
          const target = readRecord(cell?.address);
          if (
            target?.kind !== 'block' ||
            target.nodeType !== 'tableCell' ||
            typeof target.nodeId !== 'string' ||
            cell?.nodeId !== target.nodeId ||
            !selectedCells.has(target.nodeId) ||
            !matchesStory(target.story ?? address.story) ||
            typeof cell.firstParagraphNodeId !== 'string' ||
            !cell.firstParagraphNodeId
          )
            return null;
          cells.add(target.nodeId);
          firstParagraphs.push(cell.firstParagraphNodeId);
        }
        return cells.size === selectedCells.size ? firstParagraphs : null;
      } catch {
        return null;
      }
    };
    const resolveWithin = async (within: LooseRecord): Promise<string[] | null> => {
      const blockIds = new Set<string>();
      for (const nodeType of ['paragraph', 'heading', 'listItem']) {
        let offset = 0;
        let total: number | undefined;
        do {
          const page = readRecord(
            await find({
              select: { type: 'node', nodeType },
              within,
              in: scope.story,
              offset,
              limit: 100,
            }),
          );
          if (
            !page ||
            typeof page.total !== 'number' ||
            !Number.isSafeInteger(page.total) ||
            page.total < 0 ||
            page.offset !== offset ||
            typeof page.limit !== 'number' ||
            !Number.isSafeInteger(page.limit) ||
            page.limit <= 0 ||
            !Array.isArray(page.items) ||
            page.items.length > page.limit ||
            offset + page.items.length > page.total ||
            (total !== undefined && total !== page.total) ||
            (page.items.length === 0 && offset < page.total)
          )
            return null;
          total = page.total;
          for (const item of readRecordList(page.items)) {
            const target = readRecord(item?.address);
            if (
              target?.kind !== 'block' ||
              target.nodeType !== nodeType ||
              typeof target.nodeId !== 'string' ||
              !target.nodeId ||
              storyLocatorSignature(target.story ?? scope.story) !== storyLocatorSignature(scope.story)
            )
              return null;
            blockIds.add(target.nodeId);
          }
          offset += page.items.length;
        } while (offset < total);
      }
      return blockIds.size ? [...blockIds] : null;
    };
    const firstParagraphs = await wholeTableFirstParagraphs();
    if (firstParagraphs) {
      const ids = await resolveWithin(tableTarget);
      const found = new Set(ids);
      return ids && firstParagraphs.every((id) => found.has(id)) ? ids : null;
    }
    const blockIds = new Set<string>();
    for (let index = 0; index < scope.cellIds.length; index += batchSize) {
      const cells = await Promise.all(
        scope.cellIds
          .slice(index, index + batchSize)
          .map((nodeId) => resolveWithin({ kind: 'block', nodeType: 'tableCell', nodeId, story: scope.story })),
      );
      for (const ids of cells) {
        if (!ids) return null;
        for (const id of ids) blockIds.add(id);
      }
    }
    return [...blockIds];
  };

  const planParagraphIndentation = async (
    increase: boolean,
    blockId: string,
    {
      doc,
      story,
      targetStory,
      requireResolved,
    }: {
      doc: LooseRecord | null;
      story: LooseRecord;
      targetStory: unknown;
      requireResolved: boolean;
    },
  ): Promise<ParagraphIndentPlan | null> => {
    const paragraphSetIndent = resolveDocOperation(doc, 'format.paragraph.setIndentation');
    if (!paragraphSetIndent) return null;
    const find = hostMethod(doc, 'find');
    let current: number | null;
    if ((find || typeof doc?.get === 'function') && supportsResolvedIndentationStory(story)) {
      if (!find) return null;
      const readSource = async (kind: 'paragraph' | 'heading') =>
        readResolvedParagraphFind(
          await find({
            select: { type: 'node', nodeType: kind },
            within: { ...paragraphTarget(blockId, targetStory), nodeType: kind },
            in: story,
            options: { includeResolved: true },
            limit: 2,
            offset: 0,
          }),
          blockId,
          kind,
          story,
        );
      let source = await readSource('paragraph');
      if (source === 'empty') source = await readSource('heading');
      if (typeof source !== 'number') return null;
      current = source;
    } else {
      const getNode = hostMethod(doc, 'getNode');
      if (story.storyType !== 'body' && !getNode) return null;
      try {
        const raw =
          targetStory && getNode
            ? await getNode(paragraphTarget(blockId, targetStory))
            : story.storyType === 'body'
              ? await hostMethod(doc, 'getNodeById')?.({ nodeId: blockId, nodeType: 'paragraph', story })
              : null;
        const node = readRecord(readRecord(raw)?.node);
        if (requireResolved && node?.kind !== 'paragraph' && node?.kind !== 'heading') return null;
        current = readParagraphLeftIndent(raw);
      } catch {
        if (requireResolved) return null;
        current = null;
      }
    }
    const step = increase ? PARAGRAPH_INDENT_STEP_TWIPS : -PARAGRAPH_INDENT_STEP_TWIPS;
    return {
      kind: 'paragraph',
      routeToCall: 'format.paragraph.setIndentation',
      opToCall: paragraphSetIndent,
      input: {
        target: paragraphTarget(blockId, targetStory),
        left: Math.max(0, (current ?? 0) + step),
      },
    };
  };

  const canIndentCellParagraphs = async (
    doc: LooseRecord | null,
    scope: NonNullable<ReturnType<typeof selectionCellParagraphScope>>,
    mode: ListCommandSpec['mode'] | undefined,
    suggesting: boolean,
    paragraphOpAvailable: boolean,
  ): Promise<boolean> => {
    const rangeRoute = mode === 'indent' ? 'lists.indentRange' : 'lists.outdentRange';
    const listRouteAvailable =
      (!suggesting && resolveDocOperation(doc, rangeRoute) != null) ||
      (mode === 'outdent' && resolveDocOperation(doc, 'lists.outdentInStory') != null);
    const ids = await resolveCellParagraphIds(doc, scope);
    if (!ids?.length) return false;
    const story = { ...scope.story };
    const listStates = await Promise.all(ids.map((id) => resolveListStateForBlock(doc, id, story)));
    const canReadIndentation = supportsResolvedIndentationStory(story) || typeof doc?.getNode === 'function';
    return listStates.every(({ isListItem }) =>
      isListItem === true ? listRouteAvailable : isListItem === false && paragraphOpAvailable && canReadIndentation,
    );
  };

  return {
    resolveCellParagraphIds,
    canIndentCellParagraphs,
    planParagraphIndentation,
  };
}
