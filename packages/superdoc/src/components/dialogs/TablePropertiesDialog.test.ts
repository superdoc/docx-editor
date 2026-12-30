import { describe, expect, it } from 'vite-plus/test';
import { mount } from '@vue/test-utils';
import TablePropertiesDialog from '@superdoc/common/components/dialogs/TablePropertiesDialog.vue';

describe('TablePropertiesDialog', () => {
  it('waits for the initial formatting read before accepting a border or fill choice', async () => {
    const wrapper = mount(TablePropertiesDialog, { props: { stateLoading: true } });
    try {
      for (const selector of [
        '[data-sd-table-properties-scope="table"]',
        '[data-sd-table-properties-border-target-trigger]',
        '[data-sd-table-properties-border-style]',
        '[data-sd-table-properties-shading-mode]',
      ]) {
        expect(wrapper.get(selector).element.closest(':disabled')).not.toBeNull();
      }
      expect(wrapper.get('.sd-dialog-secondary').element.closest(':disabled')).toBeNull();
      await wrapper.setProps({
        stateLoading: false,
        state: {
          cellCount: 1,
          cell: {
            marginsPt: {},
            hasDirectMargins: false,
            hasDirectBorders: false,
            hasDirectShading: true,
            shadingColor: 'auto',
          },
          table: { marginsPt: {}, hasDirectMargins: false, hasDirectBorders: false, hasDirectShading: false },
        },
      });
      const fill = wrapper.get('[data-sd-table-properties-shading-mode]');
      expect(fill.element.closest(':disabled')).toBeNull();
      expect((fill.element as HTMLSelectElement).value).toBe('clear');
      await fill.setValue('inherit');
      await wrapper.get('[data-sd-table-properties-save]').trigger('click');
      expect(wrapper.emitted('submit')?.[0]).toEqual([{ applyTo: 'cell', shading: { kind: 'inherit' } }]);
    } finally {
      wrapper.unmount();
    }
  });

  it('allows formatting after an initial prefill read fails', async () => {
    const wrapper = mount(TablePropertiesDialog, { props: { stateLoading: true } });
    try {
      const fill = wrapper.get('[data-sd-table-properties-shading-mode]');
      expect(fill.element.closest(':disabled')).not.toBeNull();
      await wrapper.setProps({ stateLoading: false });
      expect(fill.element.closest(':disabled')).toBeNull();
      await fill.setValue('clear');
      await wrapper.get('[data-sd-table-properties-save]').trigger('click');
      expect(wrapper.emitted('submit')?.[0]).toEqual([{ applyTo: 'cell', shading: { kind: 'none' } }]);
    } finally {
      wrapper.unmount();
    }
  });

  it('keeps implicit unchanged state out of every visible control', () => {
    const wrapper = mount(TablePropertiesDialog);

    expect(wrapper.text()).not.toContain('Keep current');
    expect(
      wrapper
        .get('[data-sd-table-properties-border-style]')
        .findAll('option')
        .map((option) => option.text()),
    ).toEqual(['Single', 'Dotted', 'Dashed', 'Double']);
  });

  it('leaves modal semantics and chrome to the shared shell', () => {
    const wrapper = mount(TablePropertiesDialog);

    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    expect(wrapper.find('[data-sd-table-properties-backdrop]').exists()).toBe(false);
    expect(wrapper.get('[data-sd-table-properties-dialog]').classes()).toContain('sd-dialog-content');
    expect(wrapper.find('.sd-dialog-header').exists()).toBe(true);
    expect(wrapper.find('.sd-dialog-footer').exists()).toBe(true);
  });

  it('supports cumulative border edge selection in one operation', async () => {
    const wrapper = mount(TablePropertiesDialog);

    await wrapper.get('[data-sd-table-properties-border-target-trigger]').trigger('click');
    await wrapper.get('[data-sd-table-properties-border-target="top"]').trigger('click');
    await wrapper.get('[data-sd-table-properties-border-target="bottom"]').trigger('click');
    await wrapper.get('[data-sd-table-properties-border-style]').setValue('double');
    await wrapper.get('[data-sd-table-properties-save]').trigger('click');

    expect(wrapper.get('[data-sd-table-properties-border-target-trigger]').text()).toContain('Top + Bottom');
    expect(wrapper.emitted('submit')).toEqual([
      [
        {
          applyTo: 'cell',
          border: {
            applyTo: ['top', 'bottom'],
            value: {
              kind: 'set',
              lineStyle: 'double',
              lineWeightPt: 0.5,
              color: '000000',
            },
          },
        },
      ],
    ]);
  });

  for (const scope of ['cell', 'table'] as const) {
    for (const edge of ['top', 'bottom', 'left', 'right'] as const) {
      it(`selects only ${edge} from a prefilled No borders ${scope}`, async () => {
        const noBorders = {
          marginsPt: {},
          hasDirectMargins: false,
          hasDirectBorders: true,
          hasDirectShading: false,
          borders: { mode: 'none' as const, targets: ['top', 'bottom', 'left', 'right'] as const },
        };
        const wrapper = mount(TablePropertiesDialog, {
          props: {
            state: {
              cellCount: 1,
              cell: {
                ...noBorders,
                borders: { ...noBorders.borders, targets: [...noBorders.borders.targets] },
              },
              table: {
                ...noBorders,
                borders: { ...noBorders.borders, targets: [...noBorders.borders.targets] },
              },
            },
          },
        });
        if (scope === 'table') await wrapper.get('[data-sd-table-properties-scope="table"]').trigger('click');
        await wrapper.get('[data-sd-table-properties-border-target-trigger]').trigger('click');
        expect(wrapper.get('[data-sd-table-properties-border-target-trigger]').text()).toContain('No borders');
        await wrapper.get(`[data-sd-table-properties-border-target="${edge}"]`).trigger('click');
        expect(
          wrapper
            .findAll('[role="option"][aria-selected="true"]')
            .map((option) => option.attributes('data-sd-table-properties-border-target')),
        ).toEqual([edge]);
        await wrapper.get('[data-sd-table-properties-save]').trigger('click');
        expect(wrapper.emitted('submit')?.[0]).toEqual([
          {
            applyTo: scope,
            border: {
              applyTo: [edge],
              value: { kind: 'set', lineStyle: 'single', lineWeightPt: 0.5, color: '000000' },
            },
          },
        ]);
        wrapper.unmount();
      });
    }
  }

  for (const scope of ['cell', 'table'] as const) {
    for (const choice of ['left', 'all'] as const) {
      it(`selects ${choice} on the first click from prefilled mixed borders for ${scope}`, async () => {
        const cellTargets = ['top', 'bottom', 'left', 'right'] as const;
        const tableTargets = [...cellTargets, 'insideH', 'insideV'] as const;
        const source = (targets: readonly (typeof tableTargets)[number][]) => ({
          marginsPt: {},
          hasDirectMargins: false,
          hasDirectBorders: true,
          hasDirectShading: false,
          borders: { mode: 'mixed' as const, targets: [...targets] },
        });
        const wrapper = mount(TablePropertiesDialog, {
          props: {
            state: { cellCount: 1, cell: source(cellTargets), table: source(tableTargets) },
          },
        });
        try {
          if (scope === 'table') await wrapper.get('[data-sd-table-properties-scope="table"]').trigger('click');
          await wrapper.get('[data-sd-table-properties-border-target-trigger]').trigger('click');
          const option = wrapper.get(
            `[data-sd-table-properties-border-${choice === 'all' ? 'group' : 'target'}="${choice}"]`,
          );
          expect(option.attributes('aria-selected')).toBe('false');
          await option.trigger('click');
          expect(option.attributes('aria-selected')).toBe('true');
          const selected = wrapper
            .findAll('[data-sd-table-properties-border-target][aria-selected="true"]')
            .map((edge) => edge.attributes('data-sd-table-properties-border-target'))
            .sort();
          expect(selected).toEqual(
            choice === 'left' ? ['left'] : [...(scope === 'cell' ? cellTargets : tableTargets)].sort(),
          );
          if (choice === 'all') {
            await option.trigger('click');
            expect(option.attributes('aria-selected')).toBe('false');
          } else {
            await wrapper.get('[data-sd-table-properties-save]').trigger('click');
            expect(wrapper.emitted('submit')?.[0]).toEqual([
              {
                applyTo: scope,
                border: {
                  applyTo: ['left'],
                  value: { kind: 'set', lineStyle: 'single', lineWeightPt: 0.5, color: '000000' },
                },
              },
            ]);
          }
        } finally {
          wrapper.unmount();
        }
      });
    }
  }

  it('edits margins in inches, previews them, and submits points', async () => {
    const wrapper = mount(TablePropertiesDialog, {
      props: {
        state: {
          cellCount: 1,
          cell: {
            marginsPt: {
              topPt: 7.2,
              rightPt: 14.4,
              bottomPt: 7.2,
              leftPt: 14.4,
            },
            hasDirectMargins: true,
            hasDirectBorders: false,
            hasDirectShading: false,
          },
          table: {
            marginsPt: {},
            hasDirectMargins: false,
            hasDirectBorders: false,
            hasDirectShading: false,
          },
        },
      },
    });

    const top = wrapper.get<HTMLInputElement>('[data-sd-table-properties-padding="top"]');
    expect(top.element.value).toBe('0.1');
    expect(top.attributes('aria-label')).toBe('Top margin in inches');
    expect(wrapper.text()).toContain('in');

    await top.setValue('0.25');

    expect(wrapper.get('[data-sd-table-properties-preview-cell="0"]').attributes('style')).toContain('padding');
    await wrapper.get('[data-sd-table-properties-save]').trigger('click');
    expect(wrapper.emitted('submit')).toEqual([[{ applyTo: 'cell', padding: { topPt: 18 } }]]);
  });

  it('offers toolbar palette colors and a full color picker', async () => {
    const wrapper = mount(TablePropertiesDialog);

    await wrapper.get('[data-sd-table-properties-border-color-trigger]').trigger('click');

    expect(wrapper.findAll('.sd-color-picker__swatch').length).toBeGreaterThan(40);
    expect(wrapper.find('[data-sd-table-properties-border-color-picker]').exists()).toBe(true);

    await wrapper.get('.sd-color-picker__swatch[aria-label="blue"]').trigger('click');
    expect(wrapper.get<HTMLInputElement>('[data-sd-table-properties-border-color]').element.value).toBe('#0A60C5');
  });

  it('closes the border edge menu when the pointer is pressed on another control', async () => {
    const wrapper = mount(TablePropertiesDialog, { attachTo: document.body });

    await wrapper.get('[data-sd-table-properties-border-target-trigger]').trigger('click');
    expect(wrapper.find('.sd-table-properties-dialog__edge-menu').exists()).toBe(true);

    await wrapper.get('[data-sd-table-properties-border-style]').trigger('pointerdown');

    expect(wrapper.find('.sd-table-properties-dialog__edge-menu').exists()).toBe(false);
    expect(wrapper.find('[data-sd-table-properties-dialog]').exists()).toBe(true);
    wrapper.unmount();
  });

  it('closes a color palette when the pointer is pressed outside it', async () => {
    const wrapper = mount(TablePropertiesDialog, { attachTo: document.body });

    await wrapper.get('[data-sd-table-properties-shading-color-trigger]').trigger('click');
    expect(wrapper.find('.sd-table-properties-dialog__palette').exists()).toBe(true);

    await wrapper.get('[data-sd-table-properties-scope="table"]').trigger('pointerdown');

    expect(wrapper.find('.sd-table-properties-dialog__palette').exists()).toBe(false);
    expect(wrapper.find('[data-sd-table-properties-dialog]').exists()).toBe(true);
    wrapper.unmount();
  });

  it.each([
    ['border', '[data-sd-table-properties-border-color-trigger]'],
    ['shading', '[data-sd-table-properties-shading-color-trigger]'],
  ])('closes only the %s palette on Escape and keeps the dialog open', async (_kind, triggerSelector) => {
    const host = document.createElement('div');
    document.body.append(host);
    const dialogEscapes: KeyboardEvent[] = [];
    host.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') dialogEscapes.push(event);
    });
    const wrapper = mount(TablePropertiesDialog, { attachTo: host });
    try {
      await wrapper.get(triggerSelector).trigger('click');
      await new Promise((resolve) => setTimeout(resolve));
      const focused = document.activeElement as HTMLElement;
      expect(focused.classList.contains('sd-color-picker__swatch')).toBe(true);

      focused.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await wrapper.vm.$nextTick();

      expect(wrapper.find('.sd-table-properties-dialog__palette').exists()).toBe(false);
      expect(dialogEscapes).toHaveLength(0);
      expect(document.activeElement).toBe(wrapper.get(triggerSelector).element);
    } finally {
      wrapper.unmount();
      host.remove();
    }
  });

  it('reflects saved border edges and line properties when reopened', () => {
    const wrapper = mount(TablePropertiesDialog, {
      props: {
        state: {
          cellCount: 1,
          cell: {
            marginsPt: {},
            hasDirectMargins: false,
            hasDirectBorders: true,
            hasDirectShading: false,
            borders: {
              mode: 'set',
              targets: ['top', 'bottom'],
              lineStyle: 'double',
              lineWeightPt: 1.5,
              color: '1F4E78',
            },
          },
          table: {
            marginsPt: {},
            hasDirectMargins: false,
            hasDirectBorders: false,
            hasDirectShading: false,
          },
        },
      },
    });

    expect(wrapper.get('[data-sd-table-properties-border-target-trigger]').text()).toContain('Top + Bottom');
    expect(wrapper.get<HTMLSelectElement>('[data-sd-table-properties-border-style]').element.value).toBe('double');
    expect(wrapper.get<HTMLSelectElement>('[data-sd-table-properties-border-width]').element.value).toBe('1.5');
    expect(wrapper.get<HTMLInputElement>('[data-sd-table-properties-border-color]').element.value).toBe('#1F4E78');
    expect(wrapper.get('[data-sd-table-properties-save]').attributes('disabled')).toBeDefined();
  });

  it('uses one compact surface with an inline Cell/Table scope control', async () => {
    const wrapper = mount(TablePropertiesDialog);

    expect(wrapper.find('[role="tablist"]').exists()).toBe(false);
    expect(wrapper.get('[data-sd-table-properties-scope-control]').attributes('aria-label')).toBe('Apply changes to');
    expect(wrapper.get('[data-sd-table-properties-scope="cell"]').attributes('aria-pressed')).toBe('true');

    await wrapper.get('[data-sd-table-properties-scope="table"]').trigger('click');

    expect(wrapper.get('[data-sd-table-properties-scope="table"]').attributes('aria-pressed')).toBe('true');
    expect(wrapper.get('[data-sd-table-properties-scope="cell"]').attributes('aria-pressed')).toBe('false');
  });

  it('makes color controls actionable without requiring a separate mode change', async () => {
    const wrapper = mount(TablePropertiesDialog);

    const borderColor = wrapper.get('[data-sd-table-properties-border-color]');
    const shadingColor = wrapper.get('[data-sd-table-properties-shading-color]');
    expect(borderColor.attributes('disabled')).toBeUndefined();
    expect(shadingColor.attributes('disabled')).toBeUndefined();

    await borderColor.setValue('#1f4e78');
    expect(wrapper.get('[data-sd-table-properties-border-style]').element).toHaveProperty('value', 'single');

    await shadingColor.setValue('#fff2cc');
    expect(wrapper.get('[data-sd-table-properties-shading-mode]').element).toHaveProperty('value', 'color');
    expect(wrapper.get('[data-sd-table-properties-save]').attributes('disabled')).toBeUndefined();
  });

  it('keeps picker and hex color values in sync', async () => {
    const wrapper = mount(TablePropertiesDialog);

    await wrapper.get('[data-sd-table-properties-border-color-trigger]').trigger('click');
    await wrapper.get('[data-sd-table-properties-border-color-picker]').setValue('#1f4e78');
    await wrapper.get('[data-sd-table-properties-shading-color-trigger]').trigger('click');
    await wrapper.get('[data-sd-table-properties-shading-color-picker]').setValue('#fff2cc');

    expect(wrapper.get<HTMLInputElement>('[data-sd-table-properties-border-color]').element.value).toBe('#1F4E78');
    expect(wrapper.get<HTMLInputElement>('[data-sd-table-properties-shading-color]').element.value).toBe('#FFF2CC');
    expect(wrapper.get<HTMLSelectElement>('[data-sd-table-properties-border-style]').element.value).toBe('single');
    expect(wrapper.get<HTMLSelectElement>('[data-sd-table-properties-shading-mode]').element.value).toBe('color');
  });

  it('does not submit an invalid active hex color', async () => {
    const wrapper = mount(TablePropertiesDialog);
    const borderColor = wrapper.get('[data-sd-table-properties-border-color]');

    await borderColor.setValue('#12345');

    expect(borderColor.attributes('aria-invalid')).toBe('true');
    expect(wrapper.get('[data-sd-table-properties-save]').attributes('disabled')).toBeDefined();
    await wrapper.get('[data-sd-table-properties-save]').trigger('click');
    expect(wrapper.emitted('submit')).toBeUndefined();
  });

  it.each([
    { cellCount: 1, horizontalAlign: undefined, expected: [] },
    { cellCount: 1, horizontalAlign: 'left', expected: ['center-left'] },
    { cellCount: 2, horizontalAlign: 'left', expected: ['center-left'] },
    { cellCount: 2, horizontalAlign: 'mixed', expected: [] },
    { cellCount: 2, horizontalAlign: undefined, expected: [] },
  ] as const)(
    'prefills vertical center for $cellCount cell(s) with horizontal alignment $horizontalAlign',
    ({ cellCount, horizontalAlign, expected }) => {
      const formatting = {
        marginsPt: {},
        hasDirectMargins: false,
        hasDirectBorders: false,
        hasDirectShading: false,
      };
      const wrapper = mount(TablePropertiesDialog, {
        props: {
          state: {
            cellCount,
            cell: { ...formatting, verticalAlign: 'center', horizontalAlign },
            table: formatting,
          },
        },
      });
      try {
        const pressed = wrapper.findAll('[data-sd-table-properties-alignment][aria-pressed="true"]');
        expect(pressed.map((button) => button.attributes('data-sd-table-properties-alignment'))).toEqual(expected);
        expect(wrapper.get('[data-sd-table-properties-save]').attributes('disabled')).toBeDefined();
      } finally {
        wrapper.unmount();
      }
    },
  );

  it('submits Left after inherited Center prefill', async () => {
    const formatting = {
      marginsPt: {},
      hasDirectMargins: false,
      hasDirectBorders: false,
      hasDirectShading: false,
    };
    const wrapper = mount(TablePropertiesDialog, {
      props: {
        state: {
          cellCount: 1,
          cell: { ...formatting, verticalAlign: 'center', horizontalAlign: 'center' },
          table: formatting,
        },
      },
    });
    try {
      expect(wrapper.get('[data-sd-table-properties-alignment="center-center"]').attributes('aria-pressed')).toBe(
        'true',
      );
      await wrapper.get('[data-sd-table-properties-alignment="center-left"]').trigger('click');
      await wrapper.get('[data-sd-table-properties-save]').trigger('click');
      expect(wrapper.emitted('submit')).toEqual([
        [
          {
            applyTo: 'cell',
            horizontalAlign: 'left',
            verticalAlign: 'center',
          },
        ],
      ]);
    } finally {
      wrapper.unmount();
    }
  });

  it('keeps the selected alignment active without a visible keep-current control', async () => {
    const wrapper = mount(TablePropertiesDialog);
    const alignment = wrapper.get('[data-sd-table-properties-alignment="center-right"]');

    await alignment.trigger('click');
    expect(alignment.attributes('aria-pressed')).toBe('true');

    await alignment.trigger('click');
    expect(alignment.attributes('aria-pressed')).toBe('true');
    expect(wrapper.find('[data-sd-table-properties-alignment="keep"]').exists()).toBe(false);
    expect(wrapper.get('[data-sd-table-properties-save]').attributes('disabled')).toBeUndefined();
  });

  it.each([
    ['top-left', 'flex-start', 'flex-start'],
    ['top-center', 'flex-start', 'center'],
    ['top-right', 'flex-start', 'flex-end'],
    ['center-left', 'center', 'flex-start'],
    ['center-center', 'center', 'center'],
    ['center-right', 'center', 'flex-end'],
    ['bottom-left', 'flex-end', 'flex-start'],
    ['bottom-center', 'flex-end', 'center'],
    ['bottom-right', 'flex-end', 'flex-end'],
  ])(
    'previews %s alignment on the correct vertical and horizontal axes',
    async (alignment, expectedAlignItems, expectedJustifyContent) => {
      const wrapper = mount(TablePropertiesDialog);

      await wrapper.get(`[data-sd-table-properties-alignment="${alignment}"]`).trigger('click');

      const style = wrapper.get('[data-sd-table-properties-preview-cell="0"]').attributes('style');
      expect(style).toContain(`align-items: ${expectedAlignItems}`);
      expect(style).toContain(`justify-content: ${expectedJustifyContent}`);
    },
  );

  it('previews only the selected border edge', async () => {
    const wrapper = mount(TablePropertiesDialog);
    await wrapper.get('[data-sd-table-properties-border-target-trigger]').trigger('click');
    await wrapper.get('[data-sd-table-properties-border-target="bottom"]').trigger('click');
    await wrapper.get('[data-sd-table-properties-border-style]').setValue('double');

    const preview = wrapper.get('[data-sd-table-properties-preview-cell="0"]');
    expect(preview.attributes('style')).toContain('border-bottom-style: double');
    expect(preview.attributes('style')).not.toContain('border-top-style: double');

    await wrapper.get('[data-sd-table-properties-border-style]').setValue('single');
    expect(preview.attributes('style')).toContain('border-bottom-style: solid');
  });

  it('submits only the cell properties the user changed', async () => {
    const wrapper = mount(TablePropertiesDialog, { attachTo: document.body });
    const save = wrapper.get('[data-sd-table-properties-save]');
    expect(save.attributes('disabled')).toBeDefined();

    await wrapper.get('[data-sd-table-properties-border-target-trigger]').trigger('click');
    await wrapper.get('[data-sd-table-properties-border-target="bottom"]').trigger('click');
    await wrapper.get('[data-sd-table-properties-border-style]').setValue('double');
    await wrapper.get('[data-sd-table-properties-border-width]').setValue('1.5');
    await wrapper.get('[data-sd-table-properties-border-color]').setValue('#1f4e78');
    await wrapper.get('[data-sd-table-properties-shading-mode]').setValue('color');
    await wrapper.get('[data-sd-table-properties-shading-color]').setValue('#fff2cc');
    for (const [side, value] of Object.entries({
      top: '0.05',
      right: '0.1',
      bottom: '0.05',
      left: '0.1',
    })) {
      await wrapper.get(`[data-sd-table-properties-padding="${side}"]`).setValue(value);
    }
    await wrapper.get('[data-sd-table-properties-alignment="center-right"]').trigger('click');
    await save.trigger('click');

    expect(wrapper.emitted('submit')).toEqual([
      [
        {
          applyTo: 'cell',
          border: {
            applyTo: ['bottom'],
            value: {
              kind: 'set',
              lineStyle: 'double',
              lineWeightPt: 1.5,
              color: '1F4E78',
            },
          },
          shading: { kind: 'color', color: 'FFF2CC' },
          padding: { topPt: 3.6, rightPt: 7.2, bottomPt: 3.6, leftPt: 7.2 },
          horizontalAlign: 'right',
          verticalAlign: 'center',
        },
      ],
    ]);
    wrapper.unmount();
  });

  it('switches to table scope, removes cell alignment, and supports explicit border/fill clearing', async () => {
    const wrapper = mount(TablePropertiesDialog);
    await wrapper.get('[data-sd-table-properties-scope="table"]').trigger('click');

    expect(wrapper.find('[data-sd-table-properties-alignment]').exists()).toBe(false);
    expect(wrapper.find('[data-sd-table-properties-border-target="insideH"]').exists()).toBe(false);

    await wrapper.get('[data-sd-table-properties-border-target-trigger]').trigger('click');
    expect(wrapper.find('[data-sd-table-properties-border-group="outside"]').exists()).toBe(true);
    expect(wrapper.find('[data-sd-table-properties-border-group="inside"]').exists()).toBe(true);
    await wrapper.get('[data-sd-table-properties-border-mode="none"]').trigger('click');
    await wrapper.get('[data-sd-table-properties-shading-mode]').setValue('clear');
    await wrapper.get('[data-sd-table-properties-save]').trigger('click');

    expect(wrapper.emitted('submit')).toEqual([
      [
        {
          applyTo: 'table',
          border: {
            applyTo: ['top', 'bottom', 'left', 'right', 'insideH', 'insideV'],
            value: { kind: 'none' },
          },
          shading: { kind: 'none' },
        },
      ],
    ]);
  });

  it("accepts a single margin side, the way Word's prefilled Cell Options does", async () => {
    const wrapper = mount(TablePropertiesDialog);
    await wrapper.get('[data-sd-table-properties-padding="top"]').setValue('0.5');

    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(wrapper.get('[data-sd-table-properties-save]').attributes('disabled')).toBeUndefined();

    await wrapper.get('[data-sd-table-properties-save]').trigger('click');
    expect(wrapper.emitted('submit')).toEqual([[{ applyTo: 'cell', padding: { topPt: 36 } }]]);
  });

  it('rejects an out-of-range margin', async () => {
    const wrapper = mount(TablePropertiesDialog);
    await wrapper.get('[data-sd-table-properties-padding="top"]').setValue('3');

    expect(wrapper.get('[role="alert"]').text()).toContain('0 and 2');
    expect(wrapper.get('[data-sd-table-properties-save]').attributes('disabled')).toBeDefined();
  });

  it('prefills the margins and the inherit checkbox from the current formatting', async () => {
    const wrapper = mount(TablePropertiesDialog, {
      props: {
        state: {
          cellCount: 1,
          cell: {
            marginsPt: { topPt: 12, leftPt: 18 },
            hasDirectMargins: true,
            hasDirectBorders: false,
            hasDirectShading: false,
          },
          table: {
            marginsPt: { topPt: 5.4 },
            hasDirectMargins: true,
            hasDirectBorders: false,
            hasDirectShading: false,
          },
        },
      },
    });

    expect((wrapper.get('[data-sd-table-properties-padding="top"]').element as HTMLInputElement).value).toBe('0.167');
    expect((wrapper.get('[data-sd-table-properties-padding="left"]').element as HTMLInputElement).value).toBe('0.25');
    expect((wrapper.get('[data-sd-table-properties-margins-inherit]').element as HTMLInputElement).checked).toBe(false);
    expect(wrapper.get('[data-sd-table-properties-save]').attributes('disabled')).toBeDefined();
  });

  it('accepts a late prefill while pristine without overwriting later user edits', async () => {
    const wrapper = mount(TablePropertiesDialog);
    const state = {
      cellCount: 1,
      cell: {
        marginsPt: {},
        hasDirectMargins: false,
        hasDirectBorders: true,
        hasDirectShading: false,
        borders: {
          mode: 'set' as const,
          targets: ['top' as const],
          lineStyle: 'dashed' as const,
          lineWeightPt: 0.5,
          color: '000000',
        },
      },
      table: {
        marginsPt: {},
        hasDirectMargins: false,
        hasDirectBorders: false,
        hasDirectShading: false,
      },
    };

    await wrapper.setProps({ state });
    const borderStyle = wrapper.get('[data-sd-table-properties-border-style]');
    expect((borderStyle.element as HTMLSelectElement).value).toBe('dashed');

    await borderStyle.setValue('double');
    await wrapper.setProps({
      state: {
        ...state,
        cell: {
          ...state.cell,
          borders: { ...state.cell.borders, lineStyle: 'single' },
        },
      },
    });

    expect((borderStyle.element as HTMLSelectElement).value).toBe('double');
    expect(wrapper.get('[data-sd-table-properties-preview-cell="0"]').attributes('style')).toContain(
      'border-top-style: double',
    );
  });

  it('keeps an open border menu open during a late pristine prefill', async () => {
    const wrapper = mount(TablePropertiesDialog);
    const trigger = wrapper.get('[data-sd-table-properties-border-target-trigger]');

    await trigger.trigger('click');
    expect(trigger.attributes('aria-expanded')).toBe('true');

    await wrapper.setProps({
      state: {
        cellCount: 1,
        cell: {
          marginsPt: {},
          hasDirectMargins: false,
          hasDirectBorders: false,
          hasDirectShading: false,
        },
        table: {
          marginsPt: {},
          hasDirectMargins: false,
          hasDirectBorders: false,
          hasDirectShading: false,
        },
      },
    });

    expect(trigger.attributes('aria-expanded')).toBe('true');
    expect(wrapper.find('[data-sd-table-properties-border-group="all"]').exists()).toBe(true);
  });

  it('checks the inherit box when the cell has no direct margins', async () => {
    const wrapper = mount(TablePropertiesDialog, {
      props: {
        state: {
          cellCount: 1,
          cell: {
            marginsPt: { topPt: 5.4 },
            hasDirectMargins: false,
            hasDirectBorders: false,
            hasDirectShading: false,
          },
          table: {
            marginsPt: { topPt: 5.4 },
            hasDirectMargins: true,
            hasDirectBorders: false,
            hasDirectShading: false,
          },
        },
      },
    });

    const inherit = wrapper.get('[data-sd-table-properties-margins-inherit]');
    expect((inherit.element as HTMLInputElement).checked).toBe(true);

    await inherit.setValue(false);
    await wrapper.get('[data-sd-table-properties-save]').trigger('click');

    expect(wrapper.emitted('submit')).toBeUndefined();
  });

  it('hands the cell margins back to the table when the inherit box is checked', async () => {
    const wrapper = mount(TablePropertiesDialog, {
      props: {
        state: {
          cellCount: 1,
          cell: {
            marginsPt: { topPt: 20 },
            hasDirectMargins: true,
            hasDirectBorders: false,
            hasDirectShading: false,
          },
          table: {
            marginsPt: {},
            hasDirectMargins: false,
            hasDirectBorders: false,
            hasDirectShading: false,
          },
        },
      },
    });

    await wrapper.get('[data-sd-table-properties-margins-inherit]').setValue(true);
    await wrapper.get('[data-sd-table-properties-save]').trigger('click');

    expect(wrapper.emitted('submit')).toEqual([
      [
        {
          applyTo: 'cell',
          padding: {
            topPt: 'inherit',
            rightPt: 'inherit',
            bottomPt: 'inherit',
            leftPt: 'inherit',
          },
        },
      ],
    ]);
  });

  it('offers a border and fill choice that hands the value back', async () => {
    const wrapper = mount(TablePropertiesDialog, {
      props: {
        state: {
          cellCount: 1,
          cell: {
            marginsPt: {},
            hasDirectMargins: false,
            hasDirectBorders: true,
            hasDirectShading: true,
            shadingColor: 'FFF2CC',
            borders: {
              mode: 'set',
              targets: ['top'],
              lineStyle: 'single',
              lineWeightPt: 0.5,
              color: '000000',
            },
          },
          table: {
            marginsPt: {},
            hasDirectMargins: false,
            hasDirectBorders: false,
            hasDirectShading: false,
          },
        },
      },
    });
    await wrapper.get('[data-sd-table-properties-border-target-trigger]').trigger('click');
    await wrapper.get('[data-sd-table-properties-border-mode="inherit"]').trigger('click');
    await wrapper.get('[data-sd-table-properties-shading-mode]').setValue('inherit');
    await wrapper.get('[data-sd-table-properties-save]').trigger('click');

    expect(wrapper.emitted('submit')).toEqual([
      [
        {
          applyTo: 'cell',
          border: {
            applyTo: ['top', 'bottom', 'left', 'right'],
            value: { kind: 'inherit' },
          },
          shading: { kind: 'inherit' },
        },
      ],
    ]);
  });
});
