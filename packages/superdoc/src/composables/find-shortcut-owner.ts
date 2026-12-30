let currentOwner: unknown = null;

export function isFindShortcutEvent(e: KeyboardEvent, platform = globalThis.navigator?.platform ?? ''): boolean {
  const isMac = /mac|iphone|ipad|ipod/i.test(platform);
  const command = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  return command && !e.altKey && e.key?.toLowerCase?.() === 'f';
}

export function claimFindShortcut(owner: unknown): void {
  if (owner != null) currentOwner = owner;
}

export function releaseFindShortcut(owner: unknown): void {
  if (currentOwner === owner) currentOwner = null;
}

export function ownsAmbientFindShortcut(owner: unknown): boolean {
  return currentOwner === null || currentOwner === owner;
}

export function shouldHandleFindShortcut(
  event: KeyboardEvent,
  { focusInside, owner }: { focusInside: boolean; owner: unknown },
): boolean {
  if (event.defaultPrevented) return false;
  if (focusInside) return true;
  const active = document.activeElement;
  const ambientFocus = !active || active === document.body || active === document.documentElement;
  return ambientFocus && ownsAmbientFindShortcut(owner);
}
