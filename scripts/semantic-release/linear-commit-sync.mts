import { spawnSync } from 'node:child_process';
import { isRecord } from '../lib/object-guards.mts';

const LINEAR_API_URL = 'https://api.linear.app/graphql';

interface Commit {
  hash?: string;
  commit?: { long?: string; short?: string };
  message?: string;
  subject?: string;
  body?: string;
  footer?: string;
}

interface Logger {
  log?: (...args: unknown[]) => void;
  warn?: (...args: unknown[]) => void;
}

interface PluginConfig {
  token?: string;
  teamKeys?: unknown;
  addComment?: boolean;
  commentTemplate?: string;
  dryRun?: boolean;
  labelPrefix?: string;
  packageName?: string | null;
  removeOldLabels?: boolean;
}

interface NextRelease {
  version?: string;
  type?: string;
  channel?: string | null;
  gitTag?: string;
}

interface ReleaseOptions {
  dryRun?: boolean;
  repositoryUrl?: string;
}

interface VerifyContext {
  logger?: Logger;
}

interface SuccessContext {
  commits?: readonly Commit[];
  logger?: Logger;
  nextRelease?: NextRelease;
  options?: ReleaseOptions;
  cwd?: string;
}

interface Label {
  id: string;
  name: string;
}

interface Issue {
  id: string;
  labels: { nodes: Label[] };
}

class SemanticReleaseError extends Error {
  code: string;
  details: string | undefined;

  constructor(message: string, code: string, details?: string) {
    super(details ? `${message}: ${details}` : message);
    this.name = 'SemanticReleaseError';
    this.code = code;
    this.details = details;
  }
}

function makeSemanticReleaseError(message: string, code: string, details?: string): SemanticReleaseError {
  return new SemanticReleaseError(message, code, details);
}

function escapeRegex(value: unknown): string {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeTeamKeys(teamKeys: unknown): string[] {
  const keys: readonly unknown[] = Array.isArray(teamKeys) ? teamKeys : [];
  return keys
    .map((key) =>
      String(key || '')
        .trim()
        .toUpperCase(),
    )
    .filter(Boolean);
}

export function extractIssueIdsFromText(text: unknown, teamKeys: unknown = []): string[] {
  const source = String(text || '');
  if (/^Linear-Sync:\s*none\s*$/im.test(source)) {
    return [];
  }
  const normalizedKeys = normalizeTeamKeys(teamKeys).filter((key) => /^[A-Z]+$/.test(key));
  const teamPattern = normalizedKeys.length > 0 ? `(?:${normalizedKeys.map(escapeRegex).join('|')})` : '[A-Z]+';
  const issuePattern = new RegExp(`(^|[^A-Z0-9])(${teamPattern}-\\d+)(?=[^\\d]|$)`, 'gi');
  const issueIds = new Set<string>();
  for (const match of source.matchAll(issuePattern)) {
    issueIds.add(match[2].toUpperCase());
  }
  return [...issueIds];
}

function getCommitHash(commit: Commit | undefined): string {
  return commit?.hash || commit?.commit?.long || commit?.commit?.short || '';
}

function readCommitMessageFromGit(hash: string, cwd: string | undefined): string {
  if (!hash) {
    return '';
  }
  const result = spawnSync('git', ['-C', cwd || process.cwd(), 'log', '-1', '--format=%B', hash], {
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
  return result.status === 0 ? result.stdout.trim() : '';
}

function getCommitText(commit: Commit | undefined, cwd: string | undefined): string {
  const hash = getCommitHash(commit);
  const gitMessage = readCommitMessageFromGit(hash, cwd);
  if (gitMessage) {
    return gitMessage;
  }
  return [commit?.message, commit?.subject, commit?.body, commit?.footer].filter(Boolean).join('\n\n');
}

export function isReleaseAutomationCommit(text: unknown): boolean {
  const subject = String(text || '').split('\n', 1)[0] || '';
  return /^chore(?:\([^)]+\))?: .*\[skip ci\]\s*$/i.test(subject);
}

export function collectIssueIdsFromCommits(
  commits: readonly Commit[] | undefined,
  options: { cwd?: string; teamKeys?: unknown } = {},
): string[] {
  const issueIds = new Set<string>();
  for (const commit of commits || []) {
    const text = getCommitText(commit, options.cwd);
    if (isReleaseAutomationCommit(text)) {
      continue;
    }
    for (const issueId of extractIssueIdsFromText(text, options.teamKeys)) {
      issueIds.add(issueId);
    }
  }
  return [...issueIds];
}

function getAuthHeader(token: string): string {
  return String(token || '').startsWith('lin_api_') ? token : `Bearer ${token}`;
}

function field(value: unknown, ...keys: string[]): unknown {
  let current = value;
  for (const key of keys) {
    if (!isRecord(current)) {
      return undefined;
    }
    current = current[key];
  }
  return current;
}

function parseLabel(value: unknown): Label | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.name !== 'string') {
    return null;
  }
  return { id: value.id, name: value.name };
}

function parseLabels(value: unknown): Label[] {
  return Array.isArray(value) ? value.flatMap((item) => parseLabel(item) ?? []) : [];
}

function parseIssue(value: unknown): Issue | null {
  if (!isRecord(value) || typeof value.id !== 'string') {
    return null;
  }
  return { id: value.id, labels: { nodes: parseLabels(field(value, 'labels', 'nodes')) } };
}

async function linearRequest(token: string, query: string, variables: Record<string, unknown> = {}): Promise<unknown> {
  const response = await fetch(LINEAR_API_URL, {
    method: 'POST',
    headers: {
      Authorization: getAuthHeader(token),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables }),
  });
  const payload: unknown = await response.json();
  if (!response.ok) {
    throw new Error(`Linear API HTTP ${response.status}`);
  }
  const errors = field(payload, 'errors');
  if (Array.isArray(errors) && errors.length) {
    throw new Error(`Linear API error: ${field(errors[0], 'message')}`);
  }
  const data = field(payload, 'data');
  if (!data) {
    throw new Error('Linear API returned no data');
  }
  return data;
}

async function testConnection(token: string): Promise<unknown> {
  const data = await linearRequest(
    token,
    `
    query TestConnection {
      viewer {
        id
        name
      }
    }
  `,
  );
  return field(data, 'viewer');
}

async function ensureLabel(token: string, name: string, color: string): Promise<Label | null> {
  const findLabel = async (): Promise<Label | null> => {
    const existing = await linearRequest(
      token,
      `
      query FindLabel($name: String!) {
        issueLabels(filter: { name: { eq: $name } }) {
          nodes {
            id
            name
          }
        }
      }
    `,
      { name },
    );
    const nodes = field(existing, 'issueLabels', 'nodes');
    return Array.isArray(nodes) ? parseLabel(nodes[0]) : null;
  };

  const label = await findLabel();
  if (label) {
    return label;
  }

  try {
    const created = await linearRequest(
      token,
      `
      mutation CreateLabel($name: String!, $color: String!) {
        issueLabelCreate(input: { name: $name, color: $color }) {
          issueLabel {
            id
            name
          }
        }
      }
    `,
      { name, color },
    );
    return parseLabel(field(created, 'issueLabelCreate', 'issueLabel'));
  } catch (error) {
    const existingAfterRace = await findLabel();
    if (existingAfterRace) {
      return existingAfterRace;
    }
    throw error;
  }
}

async function getIssue(
  token: string,
  identifier: string,
  options: { throwOnError?: boolean } = {},
): Promise<Issue | null> {
  try {
    const data = await linearRequest(
      token,
      `
      query GetIssue($identifier: String!) {
        issue(id: $identifier) {
          id
          identifier
          title
          labels {
            nodes {
              id
              name
            }
          }
        }
      }
    `,
      { identifier },
    );
    return parseIssue(field(data, 'issue'));
  } catch (error) {
    if (options.throwOnError) {
      throw error;
    }
    return null;
  }
}

async function addLabelToIssue(token: string, issueId: string, labelId: string): Promise<unknown> {
  const issue = await getIssue(token, issueId, { throwOnError: true });
  if (!issue) {
    throw new Error(`Linear issue ${issueId} not found while adding label`);
  }
  const existingLabelIds = issue.labels.nodes.map((label) => label.id);
  if (existingLabelIds.includes(labelId)) {
    return issue;
  }
  const labelIds = [...new Set([...existingLabelIds, labelId])];
  const data = await linearRequest(
    token,
    `
    mutation AddLabel($issueId: String!, $labelIds: [String!]!) {
      issueUpdate(id: $issueId, input: { labelIds: $labelIds }) {
        issue {
          id
        }
      }
    }
  `,
    { issueId, labelIds },
  );
  return field(data, 'issueUpdate', 'issue');
}

export function isVersionLabel(labelName: string, labelPrefix: string): boolean {
  return new RegExp(`^${escapeRegex(labelPrefix)}\\d`).test(labelName);
}

async function removeVersionLabels(token: string, issueId: string, labelPrefix: string): Promise<Issue | null> {
  const issue = await getIssue(token, issueId);
  if (!issue) {
    return null;
  }
  const versionLabels = issue.labels.nodes.filter((label) => isVersionLabel(label.name, labelPrefix));
  for (const label of versionLabels) {
    await linearRequest(
      token,
      `
      mutation RemoveLabel($issueId: String!, $labelId: String!) {
        issueRemoveLabel(id: $issueId, labelId: $labelId) {
          issue {
            id
          }
        }
      }
    `,
      { issueId, labelId: label.id },
    );
  }
  return issue;
}

async function addComment(token: string, issueId: string, body: string): Promise<unknown> {
  const data = await linearRequest(
    token,
    `
    mutation AddComment($issueId: String!, $body: String!) {
      commentCreate(input: { issueId: $issueId, body: $body }) {
        comment {
          id
        }
      }
    }
  `,
    { issueId, body },
  );
  return field(data, 'commentCreate', 'comment');
}

function getLabelColor(releaseType: string | undefined): string {
  const colors: Record<string, string> = {
    major: '#F44336',
    premajor: '#E91E63',
    minor: '#FF9800',
    preminor: '#FFC107',
    patch: '#4CAF50',
    prepatch: '#8BC34A',
    prerelease: '#9C27B0',
  };
  return (releaseType !== undefined && colors[releaseType]) || '#4752C4';
}

function buildReleaseUrl(repositoryUrl: string | undefined, gitTag: string | undefined): string {
  if (!repositoryUrl || !gitTag) {
    return '';
  }
  const match = String(repositoryUrl).match(/github\.com[/:]([^/]+)\/([^/.]+)/);
  if (!match) {
    return '';
  }
  return `https://github.com/${match[1]}/${match[2]}/releases/tag/${gitTag}`;
}

export function formatComment(
  template: string | undefined,
  version: string | undefined,
  channel: string | null | undefined,
  packageName: string | null | undefined,
  gitTag: string | undefined,
  repositoryUrl: string | undefined,
): string {
  const channelText = channel ? `(${channel} channel)` : '';
  const packageText = packageName ? `**${packageName}**` : '';
  const releaseUrl = buildReleaseUrl(repositoryUrl, gitTag);
  const releaseLink = releaseUrl ? `[${version}](${releaseUrl})` : version;
  const tpl = template || 'Released in {package} v{releaseLink} {channel}';
  return tpl
    .replace(/{version}/g, String(version))
    .replace(/{channel}/g, channelText)
    .replace(/{package}/g, packageText)
    .replace(/{packageName}/g, packageName || '')
    .replace(/{releaseUrl}/g, releaseUrl)
    .replace(/{releaseLink}/g, String(releaseLink))
    .replace(/{gitTag}/g, String(gitTag))
    .replace(/\s+/g, ' ')
    .trim();
}

export async function verifyConditions(pluginConfig: PluginConfig = {}, context: VerifyContext = {}): Promise<void> {
  const token = pluginConfig.token || process.env.LINEAR_TOKEN;
  if (!token) {
    throw makeSemanticReleaseError(
      'No Linear token found',
      'ENOLINEARTOKEN',
      'Set LINEAR_TOKEN in the release environment.',
    );
  }
  const invalidTeamKeys = normalizeTeamKeys(pluginConfig.teamKeys).filter((key) => !/^[A-Z]+$/.test(key));
  if (invalidTeamKeys.length > 0) {
    throw makeSemanticReleaseError(
      'Invalid team key format',
      'EINVALIDTEAMKEY',
      `Team keys must be uppercase letters. Invalid: ${invalidTeamKeys.join(', ')}`,
    );
  }
  context.logger?.log?.('Verifying Linear API access...');
  await testConnection(token);
  context.logger?.log?.('Linear API access verified');
}

export async function success(pluginConfig: PluginConfig = {}, context: SuccessContext = {}): Promise<void> {
  const { commits = [], logger = console, nextRelease = {}, options = {}, cwd = process.cwd() } = context;
  if (!commits.length) {
    logger.log?.('No commits found in release, skipping Linear updates');
    return;
  }
  const token = pluginConfig.token || process.env.LINEAR_TOKEN;
  if (!token) {
    logger.log?.('No LINEAR_TOKEN found, skipping Linear updates');
    return;
  }
  const teamKeys = normalizeTeamKeys(pluginConfig.teamKeys);
  const issueIds = collectIssueIdsFromCommits(commits, { cwd, teamKeys });
  if (issueIds.length === 0) {
    logger.log?.('No Linear issues found in released commit messages');
    return;
  }

  const {
    addComment: shouldAddComment = false,
    commentTemplate,
    dryRun = false,
    labelPrefix = 'v',
    packageName = null,
    removeOldLabels = true,
  } = pluginConfig;
  const version = nextRelease.version;
  const packagePrefix = packageName ? `${packageName}-` : '';
  const labelName = `${packagePrefix}${labelPrefix}${version}`;

  logger.log?.(`Found ${issueIds.length} Linear issue(s) in released commits: ${issueIds.join(', ')}`);
  if (dryRun || options.dryRun) {
    logger.log?.(`[Dry run] Would apply Linear label ${labelName} to: ${issueIds.join(', ')}`);
    return;
  }

  const label = await ensureLabel(token, labelName, getLabelColor(nextRelease.type));
  const results = await Promise.allSettled(
    issueIds.map(async (issueId) => {
      const issue = await getIssue(token, issueId);
      if (!issue) {
        logger.warn?.(`Issue ${issueId} not found in Linear`);
        return { issueId, status: 'not_found' };
      }
      if (removeOldLabels) {
        await removeVersionLabels(token, issue.id, `${packagePrefix}${labelPrefix}`);
      }
      if (!label) {
        throw new TypeError(`Linear label ${labelName} has no id`);
      }
      await addLabelToIssue(token, issue.id, label.id);
      if (shouldAddComment) {
        await addComment(
          token,
          issue.id,
          formatComment(
            commentTemplate,
            version,
            nextRelease.channel,
            packageName,
            nextRelease.gitTag,
            options.repositoryUrl,
          ),
        );
      }
      logger.log?.(`Updated Linear issue ${issueId}`);
      return { issueId, status: 'updated' };
    }),
  );

  const updated = results.filter(
    (result) => result.status === 'fulfilled' && result.value?.status === 'updated',
  ).length;
  const failed = results.filter((result) => result.status === 'rejected').length;
  const notFound = results.filter(
    (result) => result.status === 'fulfilled' && result.value?.status === 'not_found',
  ).length;
  logger.log?.(`Linear update complete: ${updated} updated, ${failed} failed, ${notFound} not found`);
}
