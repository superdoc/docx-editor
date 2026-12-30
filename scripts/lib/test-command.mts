export function resolveTestCommand(
  command: string,
  args: string[],
  { platform = process.platform, node = process.execPath, pnpmEntry = process.env.npm_execpath } = {},
): [string, string[]] {
  if (platform !== 'win32' || command !== 'pnpm') return [command, args];
  if (pnpmEntry && /\.exe$/iu.test(pnpmEntry)) return [pnpmEntry, args];
  if (pnpmEntry && /\.[cm]?js$/iu.test(pnpmEntry)) return [node, [pnpmEntry, ...args]];
  throw new Error('On Windows, launch SuperDoc tests through pnpm so its executable entry point is available.');
}
