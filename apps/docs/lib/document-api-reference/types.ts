export type JsonSchema = {
  [keyword: string]: unknown;
  properties?: Partial<Record<string, JsonSchema>>;
  required?: readonly string[];
  items?: JsonSchema;
  allOf?: JsonSchema[];
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  then?: JsonSchema;
  else?: JsonSchema;
};

export type ReferenceMetadata = {
  mutates: boolean;
  idempotency: string;
  supportsDryRun: boolean;
  trackedSupport?: string;
  supportsTrackedMode: boolean;
  supportsConditionalTrackedMode?: boolean;
  deterministicTargetResolution: boolean;
  returnsPromise?: boolean;
  possibleFailureCodes: string[];
  throws: { preApply: string[]; postApplyForbidden: boolean };
  remediationHints?: string[];
};

export type ReferenceOperation = {
  operationId: string;
  groupKey: string;
  memberPath: string;
  description: string;
  expectedResult: string;
  path: string;
  metadata: ReferenceMetadata;
  schemas: {
    input: JsonSchema;
    output: JsonSchema;
    success?: JsonSchema;
    failure?: JsonSchema;
  };
};

export type ReferenceGroup = {
  key: string;
  title: string;
  description: string;
  path: string;
  operationIds: string[];
};

export type DocumentApiReferenceModel = {
  contractVersion: string;
  sourceHash: string;
  schemaDialect: string;
  definitions: Record<string, JsonSchema>;
  groups: ReferenceGroup[];
  operations: Record<string, ReferenceOperation>;
  examples: Record<string, ReferenceExample>;
};

export type ReferenceExample = {
  label: string;
  provenance: string;
  sourcePath: string;
  code: string;
};

export type ReferenceOperationSummary = Pick<
  ReferenceOperation,
  'operationId' | 'groupKey' | 'memberPath' | 'description' | 'path' | 'metadata'
>;
