export function npmPurl(name: string, version: string): string {
  const encodedName = name.startsWith('@')
    ? `%40${name.slice(1).split('/').map(encodeURIComponent).join('/')}`
    : encodeURIComponent(name);
  return `pkg:npm/${encodedName}@${encodeURIComponent(version)}`;
}

export function cycloneDxName(name: string): { group?: string; name: string } {
  if (!name.startsWith('@')) return { name };
  const [scope, bare] = name.split('/');
  return { group: scope, name: bare };
}

interface PackageIdentity {
  name: string;
  version: string;
}

export function renderEngineInventory(files: Record<string, { packages: readonly PackageIdentity[] }>): string {
  return renderPublishedInventory(
    '@superdoc/docx-engine',
    Object.values(files).flatMap((file) => file.packages),
  );
}

export function renderPublishedInventory(product: string, packages: readonly PackageIdentity[]): string {
  const components = new Map<string, { type: string; name: string; group?: string; version: string; purl: string }>();
  for (const { name, version } of packages) {
    if (name === 'superdoc' || /^@superdoc(?:-dev|-testing)?\//u.test(name)) continue;
    if (!/^(?:@[\w.-]+\/)?[\w.-]+$/u.test(name) || !/^\d+\.\d+\.\d+[\w.+-]*$/u.test(version)) {
      throw new Error(`Invalid bundled npm package identity: ${name}@${version}`);
    }
    const purl = npmPurl(name, version);
    components.set(purl, { type: 'library', ...cycloneDxName(name), version, purl });
  }
  if (!components.size) throw new Error(`No bundled third-party packages recorded for ${product}`);
  const sbom = {
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    version: 1,
    metadata: { component: { type: 'library', ...cycloneDxName(product) } },
    components: [...components.keys()].sort().map((purl) => components.get(purl)),
  };
  return `${JSON.stringify(sbom, null, 2)}\n`;
}
