import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Doc, Map as YMap, applyUpdate, encodeStateAsUpdate, encodeStateVector } from 'yjs';
import { composeRunDefaults, retainRunDefaultBases } from '../src/run-defaults.ts';
import { createFileRoomStore } from '../src/storage/file.ts';
import { connect, startServer, waitFor } from './helpers.ts';

const name = 'sd2/v2.1/defaults';
const initial = '<w:rFonts w:asciiTheme="majorHAnsi"/><w:sz w:val="22"/>';
const clear = (xml: string) => xml.replace(' w:asciiTheme="majorHAnsi"', '');
const resize = (xml: string) => xml.replace('22', '30');

function seed(raw = initial) {
  const doc = new Doc();
  const meta = doc.getMap('meta');
  meta.set('product', 'superdoc-v2');
  meta.set('roomSchemaVersion', { major: 2, minor: 0 });
  meta.set('roomDocumentId', 'defaults');
  meta.set('bootstrapState', 'committed');
  const scope = doc.getMap('content').set('styles', new YMap());
  scope.set('meta', new YMap()).set('shardKind', 'styles');
  scope.set('records', new YMap()).set('documentDefaults', new YMap()).set('rPrDefault', new YMap()).set('raw', raw);
  return encodeStateAsUpdate(doc);
}

function defaults(doc: Doc) {
  return doc.getMap<YMap<any>>('content').get('styles')?.get('records').get('documentDefaults').get('rPrDefault');
}

function write(bytes: Uint8Array, xml: string) {
  const doc = new Doc();
  applyUpdate(doc, bytes);
  const vector = encodeStateVector(doc);
  defaults(doc).set('raw', xml);
  return encodeStateAsUpdate(doc, vector);
}

for (const [first, second] of [[clear, resize], [resize, clear]]) {
  test(`composes concurrent defaults in delivery order starting with ${first.name}`, async t => {
    const directory = await mkdtemp(join(tmpdir(), 'run-defaults-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const roomStore = createFileRoomStore(directory);
    const store = roomStore.coordination!;
    const bytes = seed();
    await store.commit(name, (await store.open(name)).generation, bytes);
    const server = await startServer(t, { storageDirectory: directory, roomStore,
      authorize: ({ token }) => ({ userId: token, readOnly: token === 'reader' }) });
    const a = await connect(server, name, { token: 'a' });
    const b = await connect(server, name, { token: 'b', document: new Doc({ gc: false }) });
    const reader = await connect(server, name, { token: 'reader' });
    applyUpdate(a.document, write(bytes, first(initial)));
    await waitFor(() => defaults(reader.document).get('raw') === first(initial), 'first update');
    applyUpdate(b.document, write(bytes, second(initial)));
    const expected = clear(resize(initial));
    await waitFor(() => [a, b, reader].every(client => defaults(client.document).get('raw') === expected), 'merged update');
    await server.server.stop();
    const reopened = new Doc();
    applyUpdate(reopened, (await store.open(name)).state!);
    assert.equal(defaults(reopened).get('raw'), expected);
  });
}

test('composes an added size with a theme clear in either order and rejects conflicting sizes', () => {
  const fonts = initial.slice(0, initial.indexOf('<w:sz'));
  const bytes = seed(fonts);
  const clearTheme = write(bytes, clear(fonts));
  const addSize = write(bytes, resize(initial));
  for (const order of [[clearTheme, addSize], [addSize, clearTheme]]) {
    const doc = new Doc();
    retainRunDefaultBases(doc);
    applyUpdate(doc, bytes);
    for (const update of order) applyUpdate(doc, composeRunDefaults(doc, update)!);
    assert.equal(defaults(doc).get('raw'), clear(resize(initial)));
    const before = encodeStateAsUpdate(doc);
    assert.throws(() => composeRunDefaults(doc, write(bytes, initial)), { code: 4403 });
    assert.deepEqual(encodeStateAsUpdate(doc), before);
    doc.destroy();
  }
});

function compose(base: string, ...edits: string[]) {
  const bytes = seed(base);
  const doc = new Doc();
  retainRunDefaultBases(doc);
  applyUpdate(doc, bytes);
  try {
    for (const edit of edits) applyUpdate(doc, composeRunDefaults(doc, write(bytes, edit))!);
    return defaults(doc).get('raw');
  } finally {
    doc.destroy();
  }
}

const unfamiliar = {
  'another prefix': '<w14:ligatures w14:val="standard"/>',
  'child elements': '<w14:glow w14:rad="1"><w14:srgbClr w14:val="FF0000"><w14:alpha w14:val="1"/></w14:srgbClr></w14:glow>',
  'nested elements of the same name': '<x:a><x:a/><x:a>t</x:a></x:a>',
  'an empty element with a closing tag': '<x:a ></x:a >',
  'either quote style': `<x:a one='say "hi" > />' two = "it's"/>`,
  'an attribute without a prefix': '<x:a val="1" xmlns:x="urn:example"/>',
  'comments': '<!-- <w:sz w:val="22"> --><x:a/><!--a--><!--a-->',
  'CDATA and instructions': '<x:a><![CDATA[</x:a><w:b/>]]></x:a><?keep <w:i/>?>',
  'repeated elements': '<x:a n="1"/><x:a n="2"/>',
  'surrounding white space': '\n  <x:a>\n </x:a>\n',
};
for (const [label, xml] of Object.entries(unfamiliar)) {
  test(`composes different properties beside ${label}`, () => {
    for (const base of [initial + xml, xml + initial, initial.replace('<w:sz', `${xml}<w:sz`)]) {
      const expected = clear(base).replace('<w:sz w:val="22"/>', '<w:sz w:val="30"/>');
      const larger = base.replace('<w:sz w:val="22"/>', '<w:sz w:val="30"/>');
      assert.equal(compose(base, clear(base), larger), expected);
      assert.equal(compose(base, larger, clear(base)), expected);
      const removed = base.replace(/\s*<w:sz w:val="22"\/>/, '');
      assert.equal(compose(base, clear(base), removed), clear(removed));
      assert.equal(compose(base, removed, clear(base)), clear(removed));
    }
  });
}

test('composes different added properties in schema order', () => {
  const kept = '<w:rFonts w:ascii="Arial"/><w14:glow><w14:srgbClr w14:val="FF0000"/></w14:glow>';
  const add = (xml: string) => kept.replace('<w14:glow>', `${xml}<w14:glow>`);
  const color = '<w:color w:val="FF0000"/>', size = '<w:sz w:val="30"/>';
  assert.equal(compose(kept, add(color), add(size)), add(color + size));
  assert.equal(compose(kept, add(size), add(color)), add(color + size));
  assert.equal(compose('', size, color), color + size);
});

test('rejects different changes to one property with child elements and malformed content', () => {
  const glow = (color: string) => `${initial}<w14:glow><w14:srgbClr w14:val="${color}"/></w14:glow>`;
  assert.throws(() => compose(glow('FF0000'), glow('00FF00'), glow('0000FF')), { code: 4403 });
  assert.equal(compose(glow('FF0000'), glow('00FF00'), glow('00FF00')), glow('00FF00'));
  const pair = (first: string, second: string) => `${initial}<x:a n="${first}"/><x:a n="${second}"/>`;
  assert.throws(() => compose(pair('1', '2'), pair('3', '2'), pair('1', '4')), { code: 4403 });
  for (const xml of ['<x:a>', '</x:a>', '<x:a></x:b>', '<x:a', '<!-- open', '<x:a b=1/>'])
    assert.throws(() => compose(initial + xml, clear(initial) + xml, resize(initial) + xml), { code: 4403 });
});
