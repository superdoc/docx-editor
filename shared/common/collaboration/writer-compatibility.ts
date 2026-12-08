export function parseWriterCompatibilityMessage(message: string | null | undefined) {
  if (message === 'Ask your host when this room can upgrade. Wait for current writers to finish and save.') {
    return { reason: 'writer-upgrade-pending' as const, message };
  }
  if (!message) return null;
  const match =
    /^Update SuperDoc to ((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?) before editing this room\.$/.exec(
      message,
    );
  if (!match || match[0] !== message || match[2]?.split('.').some((id) => /^0\d+$/.test(id))) return null;
  return { reason: 'writer-update-required' as const, version: match[1], message };
}
