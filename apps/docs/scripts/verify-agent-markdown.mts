const origin = new URL(process.argv[2] ?? 'https://superdoc-docs-next.pages.dev').origin;
const pagePath = '/editor/quickstart/';
const markdownHeading = '# Open and edit your first DOCX';
const failures: string[] = [];

async function get(path: string, accept: string) {
  return fetch(`${origin}${path}`, { headers: { Accept: accept }, signal: AbortSignal.timeout(20_000) });
}

const agent = await get(pagePath, 'text/markdown, text/html;q=0.9');
const agentBody = await agent.text();
if (agent.status !== 200) failures.push(`agent ${pagePath}: expected 200, got ${agent.status}`);
if (!agent.headers.get('content-type')?.startsWith('text/markdown')) {
  failures.push(`agent ${pagePath}: expected text/markdown, got ${agent.headers.get('content-type')}`);
}
if (!agentBody.startsWith(markdownHeading)) failures.push(`agent ${pagePath}: the body is not the page's Markdown`);
if (!/accept/iu.test(agent.headers.get('vary') ?? '')) failures.push(`agent ${pagePath}: Vary does not include Accept`);

const browser = await get(pagePath, 'text/html,application/xhtml+xml,*/*;q=0.8');
const browserBody = await browser.text();
if (!browser.headers.get('content-type')?.startsWith('text/html')) {
  failures.push(`browser ${pagePath}: expected text/html, got ${browser.headers.get('content-type')}`);
}
if (!/<link rel="alternate" type="text\/markdown"/u.test(browserBody)) {
  failures.push(`browser ${pagePath}: the page does not link its Markdown`);
}
if (!/accept/iu.test(browser.headers.get('vary') ?? ''))
  failures.push(`browser ${pagePath}: Vary does not include Accept`);

const navigationPayloadPath = '/editor/quickstart/__next._tree.txt';
const navigationPayload = await get(navigationPayloadPath, '*/*');
await navigationPayload.arrayBuffer();
if (navigationPayload.ok && /accept/iu.test(navigationPayload.headers.get('vary') ?? '')) {
  failures.push(`${navigationPayloadPath}: a static file ran the agent Markdown function`);
}

const home = await get('/', 'text/markdown');
if (!home.headers.get('content-type')?.startsWith('text/markdown') || !(await home.text()).startsWith('# SuperDoc')) {
  failures.push('agent /: expected llms.txt as Markdown');
}

for (const failure of failures) process.stdout.write(`  ${failure}\n`);
process.stdout.write(
  failures.length === 0
    ? 'Agents that ask for Markdown get it; browsers get HTML\n'
    : `\n${failures.length} problems\n`,
);
if (failures.length > 0) process.exit(1);
