import {
  COMMAND_CATALOG,
  DOCUMENT_API_MEMBER_PATHS,
  OPERATION_DESCRIPTION_MAP,
  OPERATION_EXPECTED_RESULT_MAP,
  OPERATION_IDS,
  OPERATION_MEMBER_PATH_MAP,
  REFERENCE_OPERATION_ALIASES,
  createDocumentApi,
  isValidOperationIdFormat,
  type DocumentApiAdapters,
} from '../src/index.js';
import { OPERATION_DEFINITIONS } from '../src/contract/operation-definitions.js';
import { OPERATION_REFERENCE_DOC_PATH_MAP } from '../src/contract/reference-doc-map.js';
import { buildDispatchTable } from '../src/invoke/invoke.js';

const META_MEMBER_PATHS = ['invoke', ...REFERENCE_OPERATION_ALIASES.map((alias) => alias.memberPath)];

function collectFunctionMemberPaths(value: unknown, prefix = '', seen = new Set<object>()): string[] {
  if (!value || (typeof value !== 'object' && typeof value !== 'function')) return [];
  if (seen.has(value as object)) return [];
  seen.add(value as object);

  const paths: string[] = [];
  const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) => left.localeCompare(right));

  for (const [key, member] of entries) {
    if (member === value) continue;
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof member === 'function') {
      paths.push(path);
      paths.push(...collectFunctionMemberPaths(member, path, seen));
      continue;
    }
    if (member && typeof member === 'object') {
      paths.push(...collectFunctionMemberPaths(member, path, seen));
    }
  }

  return paths;
}

function createNoopAdapters(): DocumentApiAdapters {
  return {
    find: {
      find: () => ({ evaluatedRevision: '', total: 0, items: [], page: { limit: 50, offset: 0, returned: 0 } }),
    },
    getNode: {
      getNode: () => ({ kind: 'block', nodeType: 'paragraph', properties: {} }),
      getNodeById: () => ({ kind: 'block', nodeType: 'paragraph', properties: {} }),
    },
    getText: {
      getText: () => '',
    },
    info: {
      info: () => ({
        counts: {
          words: 0,
          characters: 0,
          paragraphs: 0,
          headings: 0,
          tables: 0,
          images: 0,
          comments: 0,
          trackedChanges: 0,
          sdtFields: 0,
          lists: 0,
        },
        outline: [],
        capabilities: { canFind: true, canGetNode: true, canComment: true, canReplace: true },
        revision: '0',
      }),
    },
    capabilities: {
      get: () => ({
        global: {
          trackChanges: { enabled: false },
          comments: { enabled: false },
          lists: { enabled: false },
          dryRun: { enabled: false },
        },
        format: {
          supportedInlineProperties: {} as ReturnType<
            DocumentApiAdapters['capabilities']['get']
          >['format']['supportedInlineProperties'],
        },
        operations: {} as ReturnType<DocumentApiAdapters['capabilities']['get']>['operations'],
        planEngine: {
          supportedStepOps: [],
          supportedNonUniformStrategies: [],
          supportedSetMarks: [],
          regex: { maxPatternLength: 1024, maxExecutionMs: 100 },
        },
      }),
    },
    comments: {
      add: () => ({ success: true }),
      edit: () => ({ success: true }),
      reply: () => ({ success: true }),
      move: () => ({ success: true }),
      resolve: () => ({ success: true }),
      remove: () => ({ success: true }),
      setInternal: () => ({ success: true }),
      setActive: () => ({ success: true }),
      goTo: () => ({ success: true }),
      get: () => ({
        address: { kind: 'entity', entityType: 'comment', entityId: 'comment-1' },
        commentId: 'comment-1',
        status: 'open',
      }),
      list: () => ({ evaluatedRevision: '', total: 0, items: [], page: { limit: 50, offset: 0, returned: 0 } }),
    },
    write: {
      write: () => ({
        success: true,
        resolution: {
          target: { kind: 'text', blockId: 'p1', range: { start: 0, end: 0 } },
          range: { from: 1, to: 1 },
          text: '',
        },
      }),
    },
    trackChanges: {
      list: () => ({ evaluatedRevision: '', total: 0, items: [], page: { limit: 50, offset: 0, returned: 0 } }),
      get: ({ id }) => ({
        address: { kind: 'entity', entityType: 'trackedChange', entityId: id },
        id,
        type: 'insert',
      }),
      accept: () => ({ success: true }),
      reject: () => ({ success: true }),
      acceptAll: () => ({ success: true }),
      rejectAll: () => ({ success: true }),
    },
    create: {
      paragraph: () => ({
        success: true,
        paragraph: { kind: 'block', nodeType: 'paragraph', nodeId: 'p2' },
        insertionPoint: { kind: 'text', blockId: 'p2', range: { start: 0, end: 0 } },
      }),
    },
    lists: {
      list: () => ({ evaluatedRevision: '', total: 0, items: [], page: { limit: 50, offset: 0, returned: 0 } }),
      get: () => ({
        address: { kind: 'block', nodeType: 'listItem', nodeId: 'li-1' },
        listId: 'list-1',
      }),
      insert: () => ({
        success: true,
        item: { kind: 'block', nodeType: 'listItem', nodeId: 'li-2' },
        insertionPoint: { kind: 'text', blockId: 'li-2', range: { start: 0, end: 0 } },
      }),
      indent: () => ({
        success: true,
        item: { kind: 'block', nodeType: 'listItem', nodeId: 'li-1' },
      }),
      outdent: () => ({
        success: true,
        item: { kind: 'block', nodeType: 'listItem', nodeId: 'li-1' },
      }),
      create: () => ({
        success: true,
        listId: 'list-new',
        item: { kind: 'block', nodeType: 'listItem', nodeId: 'li-new' },
      }),
      attach: () => ({
        success: true,
        item: { kind: 'block', nodeType: 'listItem', nodeId: 'li-1' },
      }),
      detach: () => ({
        success: true,
        paragraph: { kind: 'block', nodeType: 'paragraph', nodeId: 'p3' },
      }),
      join: () => ({
        success: true,
        listId: 'list-1',
      }),
      canJoin: () => ({ canJoin: true }),
      separate: () => ({
        success: true,
        listId: 'list-new',
        numId: 2,
      }),
      setLevel: () => ({
        success: true,
        item: { kind: 'block', nodeType: 'listItem', nodeId: 'li-1' },
      }),
      setValue: () => ({
        success: true,
        item: { kind: 'block', nodeType: 'listItem', nodeId: 'li-1' },
      }),
      continuePrevious: () => ({
        success: true,
        item: { kind: 'block', nodeType: 'listItem', nodeId: 'li-1' },
      }),
      canContinuePrevious: () => ({ canContinue: true }),
      setLevelRestart: () => ({
        success: true,
        item: { kind: 'block', nodeType: 'listItem', nodeId: 'li-1' },
      }),
      convertToText: () => ({
        success: true,
        paragraph: { kind: 'block', nodeType: 'paragraph', nodeId: 'p3' },
      }),
      applyTemplate: () => ({
        success: true,
        item: { kind: 'block', nodeType: 'listItem', nodeId: 'li-1' },
      }),
      applyPreset: () => ({
        success: true,
        item: { kind: 'block', nodeType: 'listItem', nodeId: 'li-1' },
      }),
      captureTemplate: () => ({
        success: true,
        template: { version: 1, levels: [] },
      }),
      setLevelNumbering: () => ({
        success: true,
        item: { kind: 'block', nodeType: 'listItem', nodeId: 'li-1' },
      }),
      setLevelBullet: () => ({
        success: true,
        item: { kind: 'block', nodeType: 'listItem', nodeId: 'li-1' },
      }),
      setLevelPictureBullet: () => ({
        success: true,
        item: { kind: 'block', nodeType: 'listItem', nodeId: 'li-1' },
      }),
      setLevelAlignment: () => ({
        success: true,
        item: { kind: 'block', nodeType: 'listItem', nodeId: 'li-1' },
      }),
      setLevelIndents: () => ({
        success: true,
        item: { kind: 'block', nodeType: 'listItem', nodeId: 'li-1' },
      }),
      setLevelTrailingCharacter: () => ({
        success: true,
        item: { kind: 'block', nodeType: 'listItem', nodeId: 'li-1' },
      }),
      setLevelMarkerFont: () => ({
        success: true,
        item: { kind: 'block', nodeType: 'listItem', nodeId: 'li-1' },
      }),
      clearLevelOverrides: () => ({
        success: true,
        item: { kind: 'block', nodeType: 'listItem', nodeId: 'li-1' },
      }),
    },
    headerFooters: {
      list: () => ({ evaluatedRevision: '', total: 0, items: [], page: { limit: 250, offset: 0, returned: 0 } }),
      get: () => ({
        section: { kind: 'section', sectionId: 's0' },
        sectionIndex: 0,
        kind: 'header',
        variant: 'default',
        refId: null,
        isExplicit: false,
      }),
      resolve: () => ({ status: 'none' }),
      refs: {
        set: () => ({ success: true, section: { kind: 'section', sectionId: 's0' } }),
        clear: () => ({ success: true, section: { kind: 'section', sectionId: 's0' } }),
        setLinkedToPrevious: () => ({ success: true, section: { kind: 'section', sectionId: 's0' } }),
      },
      parts: {
        list: () => ({ evaluatedRevision: '', total: 0, items: [], page: { limit: 250, offset: 0, returned: 0 } }),
        create: () => ({ success: true, refId: 'rId99', partPath: 'word/header99.xml' }),
        delete: () => ({ success: true, refId: 'rId99', partPath: 'word/header99.xml' }),
      },
    },
  };
}

function diff(left: string[], right: string[]) {
  const rightSet = new Set(right);
  return left.filter((value) => !rightSet.has(value));
}

function run(): void {
  const errors: string[] = [];
  const operationIds = [...OPERATION_IDS];
  const catalogKeys = Object.keys(COMMAND_CATALOG);
  const mappedKeys = Object.keys(OPERATION_MEMBER_PATH_MAP);
  const aliasMemberPaths = REFERENCE_OPERATION_ALIASES.map((alias) => alias.memberPath);

  const invalidFormatIds = operationIds.filter((operationId) => !isValidOperationIdFormat(operationId));
  if (invalidFormatIds.length > 0) {
    errors.push(`Invalid operationId format: ${invalidFormatIds.join(', ')}`);
  }

  const missingFromCatalog = diff(operationIds, catalogKeys);
  const extraInCatalog = diff(catalogKeys, operationIds);
  if (missingFromCatalog.length > 0 || extraInCatalog.length > 0) {
    errors.push(
      `COMMAND_CATALOG parity failed (missing: ${missingFromCatalog.join(', ') || 'none'}, extra: ${extraInCatalog.join(', ') || 'none'})`,
    );
  }

  const missingFromMap = diff(operationIds, mappedKeys);
  const extraInMap = diff(mappedKeys, operationIds);
  if (missingFromMap.length > 0 || extraInMap.length > 0) {
    errors.push(
      `operation-map key parity failed (missing: ${missingFromMap.join(', ') || 'none'}, extra: ${extraInMap.join(', ') || 'none'})`,
    );
  }

  const api = createDocumentApi(createNoopAdapters());
  const metaPathSet = new Set<string>(META_MEMBER_PATHS);
  const runtimeMemberPaths = collectFunctionMemberPaths(api)
    .filter((path) => !metaPathSet.has(path))
    .sort();
  const declaredMemberPaths = [...DOCUMENT_API_MEMBER_PATHS].sort();

  const missingRuntimeMembers = diff(declaredMemberPaths, runtimeMemberPaths);
  const extraRuntimeMembers = diff(runtimeMemberPaths, declaredMemberPaths);
  if (missingRuntimeMembers.length > 0 || extraRuntimeMembers.length > 0) {
    errors.push(
      `DocumentApi member-path parity failed (missing runtime: ${missingRuntimeMembers.join(', ') || 'none'}, extra runtime: ${extraRuntimeMembers.join(', ') || 'none'})`,
    );
  }

  const dispatchKeys = Object.keys(buildDispatchTable(api)).sort();
  const missingDispatch = diff(operationIds, dispatchKeys);
  const extraDispatch = diff(dispatchKeys, operationIds);
  if (missingDispatch.length > 0 || extraDispatch.length > 0) {
    errors.push(
      `invoke dispatch table parity failed (missing: ${missingDispatch.join(', ') || 'none'}, extra: ${extraDispatch.join(', ') || 'none'})`,
    );
  }

  const mappedMemberPaths = Object.values(OPERATION_MEMBER_PATH_MAP).sort();
  const missingMapMembers = diff(declaredMemberPaths, mappedMemberPaths);
  const extraMapMembers = diff(mappedMemberPaths, declaredMemberPaths);
  if (missingMapMembers.length > 0 || extraMapMembers.length > 0) {
    errors.push(
      `operation-map value parity failed (missing map values: ${missingMapMembers.join(', ') || 'none'}, extra map values: ${extraMapMembers.join(', ') || 'none'})`,
    );
  }

  for (const operationId of operationIds) {
    const memberPath = OPERATION_MEMBER_PATH_MAP[operationId];
    if (!declaredMemberPaths.includes(memberPath)) {
      errors.push(`operationId "${operationId}" maps to undeclared member path "${memberPath}".`);
    }
    if (!runtimeMemberPaths.includes(memberPath)) {
      errors.push(`operationId "${operationId}" maps to runtime-missing member path "${memberPath}".`);
    }
  }

  const duplicateAliasPaths = aliasMemberPaths.filter((path, index) => aliasMemberPaths.indexOf(path) !== index);
  if (duplicateAliasPaths.length > 0) {
    errors.push(`reference alias parity failed (duplicate alias member paths: ${duplicateAliasPaths.join(', ')})`);
  }

  for (const alias of REFERENCE_OPERATION_ALIASES) {
    if (!operationIds.includes(alias.canonicalOperationId)) {
      errors.push(
        `reference alias "${alias.memberPath}" targets unknown canonical operation "${alias.canonicalOperationId}".`,
      );
    }

    if (!collectFunctionMemberPaths(api).includes(alias.memberPath)) {
      errors.push(`reference alias "${alias.memberPath}" is missing from runtime DocumentApi member paths.`);
    }

    if (declaredMemberPaths.includes(alias.memberPath)) {
      errors.push(`reference alias "${alias.memberPath}" must not appear in canonical DOCUMENT_API_MEMBER_PATHS.`);
    }
  }

  const definitionKeys = Object.keys(OPERATION_DEFINITIONS).sort();
  const sortedOperationIds = [...operationIds].sort();
  if (definitionKeys.join('|') !== sortedOperationIds.join('|')) {
    errors.push(
      `OPERATION_DEFINITIONS keys do not match OPERATION_IDS (definitions: ${definitionKeys.length}, ops: ${sortedOperationIds.length})`,
    );
  }

  for (const id of operationIds) {
    const defEntry = OPERATION_DEFINITIONS[id];
    if (COMMAND_CATALOG[id] !== defEntry.metadata) {
      errors.push(`COMMAND_CATALOG['${id}'] is not the same object as OPERATION_DEFINITIONS['${id}'].metadata`);
    }
    if (OPERATION_MEMBER_PATH_MAP[id] !== defEntry.memberPath) {
      errors.push(`OPERATION_MEMBER_PATH_MAP['${id}'] !== OPERATION_DEFINITIONS['${id}'].memberPath`);
    }
    if (OPERATION_REFERENCE_DOC_PATH_MAP[id] !== defEntry.referenceDocPath) {
      errors.push(`OPERATION_REFERENCE_DOC_PATH_MAP['${id}'] !== OPERATION_DEFINITIONS['${id}'].referenceDocPath`);
    }
    if (OPERATION_DESCRIPTION_MAP[id] !== defEntry.description) {
      errors.push(`OPERATION_DESCRIPTION_MAP['${id}'] !== OPERATION_DEFINITIONS['${id}'].description`);
    }
    if (OPERATION_EXPECTED_RESULT_MAP[id] !== defEntry.expectedResult) {
      errors.push(`OPERATION_EXPECTED_RESULT_MAP['${id}'] !== OPERATION_DEFINITIONS['${id}'].expectedResult`);
    }
  }

  if (errors.length > 0) {
    console.error('contract parity check failed:\n');
    for (const error of errors) {
      console.error(`- ${error}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log(
    `contract parity check passed (${operationIds.length} operations, ${declaredMemberPaths.length} API members).`,
  );
}

run();
