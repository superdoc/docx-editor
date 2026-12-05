import { readdirSync, readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import {
  BUILT_IN_ICONS,
  builtInIcon,
  menuIconId,
  normalizeIconSvg,
  type IconGlyph,
} from '../../../shared/common/icons/registry.js';
import type { IconGallery, IconGalleryEntry, IconSurface } from '../lib/icon-gallery';

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const publicRoot = resolve(appRoot, '../..');
const commonRoot = resolve(publicRoot, 'shared/common');
const typesPath = resolve(publicRoot, 'packages/superdoc/src/core/types/index.ts');
const uiConfigPath = resolve(publicRoot, 'packages/superdoc/src/core/config/normalize-ui-config.ts');
const toolbarIconsPath = resolve(publicRoot, 'packages/superdoc/src/internal/toolbar/built-in/toolbarIcons.ts');
const iconHostRoots = [resolve(commonRoot, 'components'), resolve(publicRoot, 'packages/superdoc/src')];
const outputPath = resolve(appRoot, 'generated/icon-gallery.json');

function parse(path: string): ts.SourceFile {
  return ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
}

function fail(path: string, message: string): never {
  throw new Error(`${relative(publicRoot, path)}: ${message}`);
}

function unionMembers(source: ts.SourceFile, name: string): string[] {
  const alias = source.statements.find(
    (statement): statement is ts.TypeAliasDeclaration =>
      ts.isTypeAliasDeclaration(statement) && statement.name.text === name,
  );
  if (!alias) fail(source.fileName, `no type ${name}`);
  const members = ts.isUnionTypeNode(alias.type) ? alias.type.types : [alias.type];
  return members.flatMap((member) => {
    if (ts.isLiteralTypeNode(member) && ts.isStringLiteral(member.literal)) return [member.literal.text];
    if (ts.isTypeReferenceNode(member) && ts.isIdentifier(member.typeName))
      return unionMembers(source, member.typeName.text);
    fail(source.fileName, `${name} has a member that is not a string literal: ${member.getText(source)}`);
  });
}

function objectLiteral(source: ts.SourceFile, name: string): ts.ObjectLiteralExpression {
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.name.text !== name) continue;
      let initializer = declaration.initializer;
      if (initializer && ts.isCallExpression(initializer)) initializer = initializer.arguments[0];
      if (initializer && ts.isObjectLiteralExpression(initializer)) return initializer;
    }
  }
  fail(source.fileName, `no object literal ${name}`);
}

function propertyName(property: ts.ObjectLiteralElementLike, source: ts.SourceFile): string {
  const name = property.name;
  if (name && (ts.isIdentifier(name) || ts.isStringLiteral(name))) return name.text;
  fail(source.fileName, `unsupported property ${property.getText(source)}`);
}

function toolbarAliases(): Map<string, string> {
  const source = parse(uiConfigPath);
  return new Map(
    objectLiteral(source, 'TOOLBAR_ICON_ALIASES').properties.map((property) => {
      if (!ts.isPropertyAssignment(property) || !ts.isStringLiteral(property.initializer)) {
        fail(uiConfigPath, `unsupported alias ${property.getText(source)}`);
      }
      return [propertyName(property, source), property.initializer.text];
    }),
  );
}

function toolbarSvgs(): Map<string, string> {
  const source = parse(toolbarIconsPath);
  const files = new Map<string, string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const local = statement.importClause?.name?.text;
    const match = statement.moduleSpecifier.text.match(/^@superdoc\/common\/(.+\.svg)\?raw$/);
    if (local && match) files.set(local, resolve(commonRoot, match[1]));
  }
  return new Map(
    objectLiteral(source, 'toolbarIcons').properties.map((property) => {
      const file =
        ts.isPropertyAssignment(property) && ts.isIdentifier(property.initializer)
          ? files.get(property.initializer.text)
          : undefined;
      if (!file) fail(toolbarIconsPath, `unsupported icon ${property.getText(source)}`);
      return [propertyName(property, source), readFileSync(file, 'utf8').trim()];
    }),
  );
}

function vueFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : vueFiles(path);
    return entry.name.endsWith('.vue') ? [path] : [];
  });
}

const onPageRoot = resolve(commonRoot, 'components/editor');

const hostSurface = (file: string): IconSurface =>
  file.startsWith(`${onPageRoot}${sep}`)
    ? 'on-page'
    : basename(file) === 'FindReplacePopover.vue'
      ? 'find-replace'
      : 'dialog';

function hostIconSurfaces(): Map<string, Set<IconSurface>> {
  const surfaces = new Map<string, Set<IconSurface>>();
  for (const file of iconHostRoots.flatMap(vueFiles)) {
    for (const match of readFileSync(file, 'utf8').matchAll(/<Icon\b[^>]*?\sid="([^"]+)"/g)) {
      surfaces.set(match[1], new Set([...(surfaces.get(match[1]) ?? []), hostSurface(file)]));
    }
  }
  return surfaces;
}

function glyphSvg({
  viewBox,
  paths,
  strokeWidth,
  strokeLinecap = 'round',
  strokeLinejoin = 'round',
}: IconGlyph): string {
  const shapes = paths.map((d) =>
    strokeWidth
      ? `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="${strokeLinecap}" stroke-linejoin="${strokeLinejoin}"/>`
      : `<path d="${d}"/>`,
  );
  return normalizeIconSvg(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" fill="${strokeWidth ? 'none' : 'currentColor'}">${shapes.join('')}</svg>`,
  );
}

const types = parse(typesPath);
const iconIds = unionMembers(types, 'IconId');
const toolbarIds = new Set(unionMembers(types, 'ToolbarIconId'));
const aliases = toolbarAliases();
const toolbar = toolbarSvgs();
const hostSurfaces = hostIconSurfaces();

const unknownRegistryIds = Object.keys(BUILT_IN_ICONS).filter((id) => !iconIds.includes(id));
if (unknownRegistryIds.length) fail(typesPath, `IconId is missing registry icons: ${unknownRegistryIds.join(', ')}`);

const icons = iconIds.map((id): IconGalleryEntry => {
  const toolbarKey = aliases.get(id) ?? id;
  const toolbarSvg = toolbarIds.has(id) ? toolbar.get(toolbarKey) : undefined;
  if (toolbarIds.has(id) && !toolbarSvg) fail(toolbarIconsPath, `no toolbar icon ${toolbarKey} for ${id}`);
  const glyph = builtInIcon(id);
  const surfaces: IconSurface[] = [];
  if (toolbarSvg) surfaces.push('toolbar');
  const hosts = glyph ? hostSurfaces.get(id) : undefined;
  if (glyph && !hosts && menuIconId(id) === id) surfaces.push('context-menu');
  for (const surface of ['dialog', 'find-replace', 'on-page'] as const) if (hosts?.has(surface)) surfaces.push(surface);
  if (!surfaces.length) fail(typesPath, `IconId ${id} has no built-in icon`);
  return {
    id,
    surfaces,
    ...(toolbarSvg ? { toolbar: normalizeIconSvg(toolbarSvg) } : {}),
    ...(glyph ? { shared: glyphSvg(glyph) } : {}),
  };
});

const gallery: IconGallery = { icons };
await writeFile(outputPath, `${JSON.stringify(gallery, null, 2)}\n`, 'utf8');
console.log(`Generated icon gallery: ${icons.length} icons.`);
