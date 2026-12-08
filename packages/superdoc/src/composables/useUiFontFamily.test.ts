import { describe, it, expect } from 'vite-plus/test';
import { defineComponent, h } from 'vue';
import { mount } from '@vue/test-utils';
import { CONFIGURED_UI_FONT_FAMILY_KEY, useUiFontFamily } from './useUiFontFamily.js';

function mountFontFamily(provided?: { value: string | undefined }) {
  const probe: { result?: ReturnType<typeof useUiFontFamily> } = {};
  const Probe = defineComponent({
    setup() {
      probe.result = useUiFontFamily();
      return () => h('div');
    },
  });
  mount(Probe, { global: { provide: provided ? { [CONFIGURED_UI_FONT_FAMILY_KEY]: provided.value } : {} } });
  if (!probe.result) throw new Error('Font family probe did not mount');
  return probe.result;
}

describe('useUiFontFamily', () => {
  it('uses the font the instance was configured with', () => {
    expect(mountFontFamily({ value: 'Inter, sans-serif' })).toEqual({
      uiFontFamily: 'Inter, sans-serif',
      configuredUiFontFamily: 'Inter, sans-serif',
    });
  });

  it('lets CSS decide when no font was configured, falling back to the default font', () => {
    expect(mountFontFamily({ value: undefined })).toEqual({
      uiFontFamily: 'var(--sd-ui-font-family, Arial, Helvetica, sans-serif)',
      configuredUiFontFamily: undefined,
    });
  });

  it('lets CSS decide outside a SuperDoc app', () => {
    expect(mountFontFamily().configuredUiFontFamily).toBeUndefined();
  });
});
