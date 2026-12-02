import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parse, type SFCDescriptor } from 'vue/compiler-sfc';
import { describe, expect, it } from 'vite-plus/test';
import { uiLangFor } from './use-ui-lang.js';

const SRC_ROOT = join(__dirname, '..');
type TemplateAst = NonNullable<NonNullable<SFCDescriptor['template']>['ast']>;
type TemplateNode = TemplateAst['children'][number];
type TemplateElement = Extract<TemplateNode, { tag: string }>;

const HELPER_VALUE = /\buiLang\.(surface|documentText)\b/;
const PER_ELEMENT_LANG = /(^|[^\w$])lang\b/;
const DOCUMENT_TEXT = /\buiLang\.documentText\b/;
const EDITABLE_TAGS = new Set(['input', 'textarea', 'select']);

function isEditable(element: TemplateElement): boolean {
  return (
    EDITABLE_TAGS.has(element.tag) ||
    element.props.some((prop) =>
      'modifiers' in prop
        ? prop.name === 'bind' && prop.arg?.loc.source === 'contenteditable'
        : prop.name === 'contenteditable' && prop.value?.content !== 'false',
    )
  );
}

function elementLangViolations(element: TemplateElement): string[] {
  return element.props.flatMap((prop) => {
    if (!('modifiers' in prop)) return prop.name === 'lang' ? [prop.loc.source] : [];
    if (prop.name !== 'bind' || prop.arg?.loc.source !== 'lang') return [];
    const value = prop.exp?.loc.source ?? '';
    if (!HELPER_VALUE.test(value) || PER_ELEMENT_LANG.test(value)) return [prop.loc.source];
    return isEditable(element) && DOCUMENT_TEXT.test(value) ? [`<${element.tag}> ${prop.loc.source}`] : [];
  });
}

function nodeLangViolations(nodes: readonly TemplateNode[]): string[] {
  return nodes.flatMap((node) =>
    'tag' in node ? [...elementLangViolations(node), ...nodeLangViolations(node.children)] : [],
  );
}

function sfcLangViolations(source: string): string[] {
  return nodeLangViolations(parse(source).descriptor.template?.ast?.children ?? []);
}

const LITERAL_TEXT_ATTRIBUTES = new Set([
  'title',
  'placeholder',
  'alt',
  'aria-label',
  'aria-roledescription',
  'aria-description',
]);
const READABLE_TEXT = /\p{L}{2,}/u;
const HTML_COMMENT = '<!--';
const DEVELOPMENT_APP = 'dev/';

function nodeLiteralText(nodes: readonly TemplateNode[]): string[] {
  return nodes.flatMap((node) => {
    if ('content' in node && typeof node.content === 'string') {
      const isText = !node.loc.source.startsWith(HTML_COMMENT) && READABLE_TEXT.test(node.content);
      return isText ? [JSON.stringify(node.content.trim())] : [];
    }
    if (!('tag' in node)) return [];
    const attributes = node.props.flatMap((prop) =>
      !('modifiers' in prop) && LITERAL_TEXT_ATTRIBUTES.has(prop.name) && READABLE_TEXT.test(prop.value?.content ?? '')
        ? [prop.loc.source]
        : [],
    );
    return [...attributes, ...nodeLiteralText(node.children)];
  });
}

function sfcLiteralText(source: string): string[] {
  return nodeLiteralText(parse(source).descriptor.template?.ast?.children ?? []);
}

function langBindingViolations(template: string): string[] {
  return sfcLangViolations(`<template>${template}</template>`);
}

function vueFiles(): string[] {
  return readdirSync(SRC_ROOT, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.vue'))
    .map((file) => join(SRC_ROOT, file));
}

describe('uiLangFor', () => {
  it('tags surfaces with the resolved locale and document text as unknown', () => {
    expect(uiLangFor('pt-BR')).toEqual({ surface: 'pt-BR', documentText: '' });
  });

  it('adds no lang anywhere without a configured locale', () => {
    expect(uiLangFor(undefined)).toEqual({ surface: undefined, documentText: undefined });
  });
});

describe('interface lang bindings', () => {
  it('accepts only the surface and document-text helpers', () => {
    expect(
      langBindingViolations(
        '<div :lang="uiLang.surface"><span :lang="item.documentText ? uiLang.documentText : undefined"></span></div>',
      ),
    ).toEqual([]);
    expect(
      langBindingViolations('<a :lang="t.lang(\'x\')"></a><b :lang="item.lang"></b><i lang="en"></i><p lang=""></p>'),
    ).toEqual([':lang="t.lang(\'x\')"', ':lang="item.lang"', 'lang="en"', 'lang=""']);
  });

  it('lets fields the viewer types into inherit the interface lang', () => {
    expect(
      langBindingViolations(
        [
          '<div :lang="uiLang.surface">',
          '<textarea :lang="uiLang.documentText" />',
          '<input v-bind:lang="uiLang.documentText">',
          '<select :lang="uiLang.documentText"></select>',
          '<div contenteditable :lang="uiLang.documentText"></div>',
          '<p :contenteditable="editing" :lang="uiLang.documentText"></p>',
          '<span :lang="uiLang.documentText"></span>',
          '<div contenteditable="false" :lang="uiLang.documentText"></div>',
          '<textarea :lang="uiLang.surface" />',
          '</div>',
        ].join(''),
      ),
    ).toEqual([
      '<textarea> :lang="uiLang.documentText"',
      '<input> v-bind:lang="uiLang.documentText"',
      '<select> :lang="uiLang.documentText"',
      '<div> :lang="uiLang.documentText"',
      '<p> :lang="uiLang.documentText"',
    ]);
  });

  it('tags every built-in template through the helpers', () => {
    const violations = vueFiles().flatMap((file) => {
      return sfcLangViolations(readFileSync(file, 'utf8')).map(
        (attribute) => `${relative(SRC_ROOT, file)}: ${attribute}`,
      );
    });
    expect(violations).toEqual([]);
  });
});

describe('interface text in templates', () => {
  it('finds readable literal text and text attributes', () => {
    expect(
      sfcLiteralText(
        '<template><span>Save</span><b title="Close">{{ t(\'x\') }}</b><i aria-label="…">1.5</i><input :placeholder="p" /></template>',
      ),
    ).toEqual(['"Save"', 'title="Close"']);
  });

  it('takes every built-in template string from the catalog', () => {
    const literals = vueFiles()
      .filter((file) => !relative(SRC_ROOT, file).startsWith(DEVELOPMENT_APP))
      .flatMap((file) =>
        sfcLiteralText(readFileSync(file, 'utf8')).map((text) => `${relative(SRC_ROOT, file)}: ${text}`),
      );
    expect(literals).toEqual([]);
  });
});
