<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { ComponentPublicInstance, CSSProperties } from 'vue';
import type {
  TablePropertiesBorderTarget,
  TablePropertiesPatch,
  TablePropertiesScope,
  TablePropertiesState,
} from '../panel-types';
import { createUiTranslator } from '../../helpers/ui-text';
import { v2UiLang, v2UiNumberLocale, type V2UiI18n } from '../../helpers/ui-i18n';
import { tableProperties } from '../../ui-strings/tableProperties';
import { common } from '../../ui-strings/common';
import { colors } from '../../ui-strings/colors';
import { defaultColorPalette } from '../../helpers/color-palette';
import ColorPicker from '../pickers/ColorPicker.vue';
import DialogLayout from '../ui/DialogLayout.vue';
import FormButton from '../ui/FormButton.vue';
import FormCheckbox from '../ui/FormCheckbox.vue';
import FormColorInput from '../ui/FormColorInput.vue';
import FormNumberInput from '../ui/FormNumberInput.vue';
import FormSegmented from '../ui/FormSegmented.vue';
import FormSelect from '../ui/FormSelect.vue';
import FormTextInput from '../ui/FormTextInput.vue';
import Icon from '../ui/Icon.vue';

const props = defineProps<{ state?: TablePropertiesState | null; stateLoading?: boolean; i18n?: V2UiI18n }>();
const t = computed(() => createUiTranslator('tableProperties', tableProperties, props.i18n));
const shared = computed(() => createUiTranslator('common', common, props.i18n));
const DIALOG_CLASSES = {
  header: 'table-properties-dialog__header',
  heading: 'table-properties-dialog__heading',
  headerActions: 'table-properties-dialog__header-actions',
  close: 'table-properties-dialog__close',
  body: 'table-properties-dialog__scroll',
  footer: 'table-properties-dialog__footer',
};
const palette = computed(() => {
  const colorName = createUiTranslator('colors', colors, props.i18n);
  return defaultColorPalette((key) => colorName.string(key));
});
const uiLang = computed(() => v2UiLang(props.i18n));
type TablePropertiesKey = keyof typeof tableProperties;
const pointFormat = computed(() => new Intl.NumberFormat(v2UiNumberLocale(props.i18n)));
const emit = defineEmits<{
  (event: 'submit', value: TablePropertiesPatch): void;
  (event: 'cancel'): void;
}>();

type BorderStyleChoice = 'single' | 'dotted' | 'dashed' | 'double';
type BorderMode = 'set' | 'none' | 'inherit' | 'mixed';
type ShadingChoice = 'inherit' | 'clear' | 'color';
type HorizontalAlignment = 'left' | 'center' | 'right';
type VerticalAlignment = 'top' | 'center' | 'bottom';
type PreviewEdge = 'top' | 'right' | 'bottom' | 'left';
type BorderGroup = {
  value: TablePropertiesBorderTarget;
  labelKey: TablePropertiesKey;
  members: readonly TablePropertiesBorderTarget[];
};

const CELL_EDGES = ['top', 'bottom', 'left', 'right'] as const;
const TABLE_EDGES = ['top', 'bottom', 'left', 'right', 'insideH', 'insideV'] as const;
const EDGE_LABEL_KEYS: Readonly<Record<TablePropertiesBorderTarget, TablePropertiesKey>> = {
  all: 'allBorders',
  outside: 'outsideBorders',
  inside: 'insideBorders',
  top: 'top',
  bottom: 'bottom',
  left: 'left',
  right: 'right',
  insideH: 'insideHorizontal',
  insideV: 'insideVertical',
};
const BORDER_WEIGHTS = ['0.5', '0.75', '1', '1.5', '2.25', '3'] as const;
const ALIGNMENT_LABEL_KEYS: Readonly<Record<`${VerticalAlignment}-${HorizontalAlignment}`, TablePropertiesKey>> = {
  'top-left': 'alignTopLeft',
  'top-center': 'alignTopCenter',
  'top-right': 'alignTopRight',
  'center-left': 'alignCenterLeft',
  'center-center': 'alignCenterCenter',
  'center-right': 'alignCenterRight',
  'bottom-left': 'alignBottomLeft',
  'bottom-center': 'alignBottomCenter',
  'bottom-right': 'alignBottomRight',
};
const HORIZONTAL_GLYPH_CLASSES: Readonly<Record<HorizontalAlignment, readonly string[]>> = {
  left: ['sd-table-properties-dialog__alignment-glyph--h-left', 'h-left'],
  center: ['sd-table-properties-dialog__alignment-glyph--h-center', 'h-center'],
  right: ['sd-table-properties-dialog__alignment-glyph--h-right', 'h-right'],
};
const VERTICAL_GLYPH_CLASSES: Readonly<Record<VerticalAlignment, readonly string[]>> = {
  top: ['sd-table-properties-dialog__alignment-glyph--v-top', 'v-top'],
  center: ['sd-table-properties-dialog__alignment-glyph--v-center', 'v-center'],
  bottom: ['sd-table-properties-dialog__alignment-glyph--v-bottom', 'v-bottom'],
};
const MARGIN_SIDES = ['top', 'right', 'bottom', 'left'] as const;

const edgeTrigger = ref<HTMLElement | null>(null);
const edgeMenu = ref<HTMLElement | null>(null);
const borderColorTrigger = ref<HTMLElement | null>(null);
const shadingColorTrigger = ref<HTMLElement | null>(null);
const elementOf = (part: Element | ComponentPublicInstance | null): HTMLElement | null =>
  ((part as ComponentPublicInstance | null)?.$el as HTMLElement | undefined) ?? null;
const colorPalette = ref<HTMLElement | null>(null);
const edgeMenuPosition = ref<Record<string, string>>({});
const palettePosition = ref<Record<string, string>>({});
const scope = ref<TablePropertiesScope>('cell');
const edgeMenuOpen = ref(false);
const paletteOpen = ref<'border' | 'shading' | null>(null);
const borderMode = ref<BorderMode>('inherit');
const selectedBorderTargets = ref<TablePropertiesBorderTarget[]>([]);
const borderStyle = ref<BorderStyleChoice>('single');
const borderWeight = ref('0.5');
const borderColor = ref('#000000');
const baselineBorder = ref('');
const hasPrefilledFromState = ref(false);
const shadingMode = ref<ShadingChoice>('inherit');
const shadingColor = ref('#FFF2CC');
const baselineShading = ref('');
const padding = ref<Record<'top' | 'right' | 'bottom' | 'left', string | number>>({
  top: '',
  right: '',
  bottom: '',
  left: '',
});
const marginsInherit = ref(false);
const baselineMargins = ref({ top: '', right: '', bottom: '', left: '' });
const baselineMarginsInherit = ref(false);
const baselineAlignment = ref<string | null>(null);
const alignment = ref<{
  horizontal: HorizontalAlignment;
  vertical: VerticalAlignment;
} | null>(null);

const VIEWPORT_MARGIN = 8;
const POPOVER_GAP = 4;

function placePopover(
  anchor: HTMLElement | null,
  popover: HTMLElement | null,
  align: 'left' | 'right',
): Record<string, string> {
  if (!anchor || !popover || typeof window === 'undefined') return {};
  const anchorRect = anchor.getBoundingClientRect();
  const popoverRect = popover.getBoundingClientRect();
  const width = popoverRect.width;
  const height = popoverRect.height;
  const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN);
  const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN);
  const belowTop = anchorRect.bottom + POPOVER_GAP;
  const aboveTop = anchorRect.top - POPOVER_GAP - height;
  const top =
    belowTop + height <= window.innerHeight - VIEWPORT_MARGIN || aboveTop < VIEWPORT_MARGIN
      ? Math.min(belowTop, maxTop)
      : aboveTop;
  const preferredLeft = align === 'right' ? anchorRect.right - width : anchorRect.left;
  const left = Math.max(VIEWPORT_MARGIN, Math.min(preferredLeft, maxLeft));
  return { left: `${left}px`, top: `${Math.max(VIEWPORT_MARGIN, top)}px` };
}

function positionFloatingControls(): void {
  if (edgeMenuOpen.value) {
    edgeMenuPosition.value = placePopover(edgeTrigger.value, edgeMenu.value, 'left');
  }
  if (paletteOpen.value) {
    const anchor = paletteOpen.value === 'border' ? borderColorTrigger.value : shadingColorTrigger.value;
    palettePosition.value = placePopover(anchor, colorPalette.value, 'right');
  }
}

function onDocumentPointerDown(event: PointerEvent): void {
  const target = event.target;
  if (!(target instanceof Node)) return;
  if (edgeMenuOpen.value && !edgeTrigger.value?.contains(target) && !edgeMenu.value?.contains(target)) {
    edgeMenuOpen.value = false;
  }
  const activePaletteTrigger = paletteOpen.value === 'border' ? borderColorTrigger.value : shadingColorTrigger.value;
  if (paletteOpen.value && !activePaletteTrigger?.contains(target) && !colorPalette.value?.contains(target)) {
    paletteOpen.value = null;
  }
}

function closePalette(): void {
  const trigger = paletteOpen.value === 'border' ? borderColorTrigger.value : shadingColorTrigger.value;
  paletteOpen.value = null;
  trigger?.focus();
}

watch(edgeMenuOpen, (open) => {
  if (open) void nextTick(positionFloatingControls);
});
watch(paletteOpen, (open) => {
  if (open) void nextTick(positionFloatingControls);
});

const atomicEdges = computed<readonly TablePropertiesBorderTarget[]>(() =>
  scope.value === 'cell' ? CELL_EDGES : TABLE_EDGES,
);
const inheritLabelKey = computed<TablePropertiesKey>(() => (scope.value === 'cell' ? 'sameAsTable' : 'sameAsStyle'));
const scopeLabelKey = computed<TablePropertiesKey>(() => (scope.value === 'cell' ? 'cell' : 'table'));
const borderGroups = computed<readonly BorderGroup[]>(() =>
  scope.value === 'cell'
    ? [
        {
          value: 'all' as const,
          labelKey: 'allBorders' as const,
          members: [...CELL_EDGES],
        },
      ]
    : [
        {
          value: 'all' as const,
          labelKey: 'allBorders' as const,
          members: [...TABLE_EDGES],
        },
        {
          value: 'outside' as const,
          labelKey: 'outsideBorders' as const,
          members: ['top', 'bottom', 'left', 'right'],
        },
        {
          value: 'inside' as const,
          labelKey: 'insideBorders' as const,
          members: ['insideH', 'insideV'],
        },
      ],
);

function formatInches(points: number): string {
  return String(Number((points / 72).toFixed(3)));
}

function borderSignature(): string {
  return JSON.stringify({
    mode: borderMode.value,
    targets: [...selectedBorderTargets.value].sort(),
    style: borderStyle.value,
    weight: borderWeight.value,
    color: borderColor.value.toUpperCase(),
  });
}

function shadingSignature(): string {
  return JSON.stringify({
    mode: shadingMode.value,
    color: shadingColor.value.toUpperCase(),
  });
}

function prefillFromState(): void {
  const state = props.state;
  const source = state ? (scope.value === 'cell' ? state.cell : state.table) : null;

  borderMode.value = source?.borders?.mode ?? 'inherit';
  selectedBorderTargets.value = borderMode.value === 'set' ? [...(source?.borders?.targets ?? [])] : [];
  const savedStyle = source?.borders?.lineStyle;
  borderStyle.value =
    savedStyle === 'single' || savedStyle === 'dotted' || savedStyle === 'dashed' || savedStyle === 'double'
      ? savedStyle
      : 'single';
  if (typeof source?.borders?.lineWeightPt === 'number') {
    borderWeight.value = String(source.borders.lineWeightPt);
  } else {
    borderWeight.value = '0.5';
  }
  if (typeof source?.borders?.color === 'string' && /^[0-9a-f]{6}$/i.test(source.borders.color)) {
    borderColor.value = `#${source.borders.color.toUpperCase()}`;
  } else {
    borderColor.value = '#000000';
  }

  const shading = source?.shadingColor;
  if (!source?.hasDirectShading) shadingMode.value = 'inherit';
  else if (shading === 'auto') shadingMode.value = 'clear';
  else if (typeof shading === 'string' && /^[0-9a-f]{6}$/i.test(shading)) {
    shadingMode.value = 'color';
    shadingColor.value = `#${shading.toUpperCase()}`;
  } else shadingMode.value = 'inherit';

  marginsInherit.value = scope.value === 'cell' && !!state && !state.cell.hasDirectMargins;
  baselineMarginsInherit.value = marginsInherit.value;
  for (const [side, key] of [
    ['top', 'topPt'],
    ['right', 'rightPt'],
    ['bottom', 'bottomPt'],
    ['left', 'leftPt'],
  ] as const) {
    const value = source?.marginsPt[key];
    padding.value[side] = typeof value === 'number' ? formatInches(value) : '';
    baselineMargins.value[side] = padding.value[side];
  }

  if (scope.value === 'cell' && state) {
    const vertical = state.cell.verticalAlign;
    const horizontal = state.cell.horizontalAlign;
    alignment.value =
      vertical && vertical !== 'mixed' && horizontal && horizontal !== 'mixed' ? { vertical, horizontal } : null;
  } else alignment.value = null;
  baselineAlignment.value = alignment.value ? `${alignment.value.vertical}-${alignment.value.horizontal}` : null;
  baselineBorder.value = borderSignature();
  baselineShading.value = shadingSignature();
  hasPrefilledFromState.value = true;
}

const enteredPadding = computed(() => Object.values(padding.value).filter((value) => String(value).trim() !== ''));
const paddingValid = computed(() =>
  enteredPadding.value.every((value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 && parsed <= 2;
  }),
);
const borderWeightValid = computed(() => {
  if (borderMode.value !== 'set') return true;
  const parsed = Number(borderWeight.value);
  return Number.isFinite(parsed) && parsed > 0 && parsed <= 96;
});
const borderColorValid = computed(() => borderMode.value !== 'set' || /^#[0-9a-f]{6}$/i.test(borderColor.value));
const shadingColorValid = computed(() => shadingMode.value !== 'color' || /^#[0-9a-f]{6}$/i.test(shadingColor.value));
const borderChanged = computed(() => borderSignature() !== baselineBorder.value);
const shadingChanged = computed(() => shadingSignature() !== baselineShading.value);
const marginsChanged = computed(() => {
  if (scope.value === 'cell' && marginsInherit.value) return !baselineMarginsInherit.value;
  return (['top', 'right', 'bottom', 'left'] as const).some(
    (side) => String(padding.value[side]).trim() !== String(baselineMargins.value[side]).trim(),
  );
});
const alignmentChanged = computed(() => {
  if (scope.value !== 'cell') return false;
  const current = alignment.value ? `${alignment.value.vertical}-${alignment.value.horizontal}` : null;
  return current !== null && current !== baselineAlignment.value;
});
const hasChanges = computed(
  () => borderChanged.value || shadingChanged.value || marginsChanged.value || alignmentChanged.value,
);
const canSave = computed(
  () =>
    !props.stateLoading &&
    hasChanges.value &&
    paddingValid.value &&
    borderWeightValid.value &&
    borderColorValid.value &&
    shadingColorValid.value &&
    !(borderMode.value === 'set' && selectedBorderTargets.value.length === 0),
);

watch(
  () => props.state,
  () => {
    if (hasPrefilledFromState.value && hasChanges.value) return;
    prefillFromState();
  },
  { immediate: true },
);
watch(scope, prefillFromState);

const borderTargetSummary = computed<string>(() => {
  if (borderMode.value === 'inherit') return t.value.string(inheritLabelKey.value);
  if (borderMode.value === 'none') return t.value.string('noBorders');
  if (borderMode.value === 'mixed') return t.value.string('mixedBorders');
  const selected = new Set(selectedBorderTargets.value);
  if (atomicEdges.value.every((edge) => selected.has(edge))) return t.value.string('allBorders');
  const outside = ['top', 'bottom', 'left', 'right'] as const;
  if (scope.value === 'table' && selected.size === 4 && outside.every((edge) => selected.has(edge))) {
    return t.value.string('outsideBorders');
  }
  if (scope.value === 'table' && selected.size === 2 && selected.has('insideH') && selected.has('insideV')) {
    return t.value.string('insideBorders');
  }
  const edges = atomicEdges.value
    .filter((target) => selected.has(target))
    .map((target) => t.value.string(EDGE_LABEL_KEYS[target]));
  return edges.length === 0 ? t.value.string('chooseEdges') : edges.join(' + ');
});

const scopeOptions = computed(() =>
  (['cell', 'table'] as const).map((option) => ({
    value: option,
    label: t.value.string(option),
    attrs: { 'data-sd-table-properties-scope': option },
  })),
);

function setScope(value: TablePropertiesScope): void {
  edgeMenuOpen.value = false;
  paletteOpen.value = null;
  scope.value = value;
}

function sameMembers(
  left: readonly TablePropertiesBorderTarget[],
  right: readonly TablePropertiesBorderTarget[],
): boolean {
  return left.length === right.length && left.every((value) => right.includes(value));
}

function chooseBorderMode(mode: 'inherit' | 'none'): void {
  borderMode.value = mode;
  selectedBorderTargets.value = [];
  edgeMenuOpen.value = false;
}

function toggleBorderGroup(members: readonly TablePropertiesBorderTarget[]): void {
  borderMode.value = 'set';
  selectedBorderTargets.value = sameMembers(selectedBorderTargets.value, members) ? [] : [...members];
}

function toggleBorderTarget(target: TablePropertiesBorderTarget): void {
  borderMode.value = 'set';
  selectedBorderTargets.value = selectedBorderTargets.value.includes(target)
    ? selectedBorderTargets.value.filter((value) => value !== target)
    : [...selectedBorderTargets.value, target];
}

function activateBorderAppearance(): void {
  if (borderMode.value !== 'set') borderMode.value = 'set';
  if (selectedBorderTargets.value.length === 0) selectedBorderTargets.value = [...atomicEdges.value];
}

function activateShadingColor(): void {
  shadingMode.value = 'color';
}

function chooseColor(kind: 'border' | 'shading', color: string): void {
  if (kind === 'border') {
    borderColor.value = color;
    activateBorderAppearance();
  } else {
    shadingColor.value = color;
    activateShadingColor();
  }
  paletteOpen.value = null;
}

function chooseAlignment(horizontal: HorizontalAlignment, vertical: VerticalAlignment): void {
  alignment.value = { horizontal, vertical };
}

const previewCells = computed(() => (scope.value === 'cell' ? [0] : [0, 1, 2, 3]));

function previewEdges(cellIndex: number): PreviewEdge[] {
  const selected = new Set(selectedBorderTargets.value);
  if (scope.value === 'cell') return CELL_EDGES.filter((edge) => selected.has(edge));
  return [
    ...(selected.has('top') && cellIndex < 2 ? (['top'] as const) : []),
    ...(selected.has('right') && cellIndex % 2 === 1 ? (['right'] as const) : []),
    ...(selected.has('bottom') && cellIndex >= 2 ? (['bottom'] as const) : []),
    ...(selected.has('left') && cellIndex % 2 === 0 ? (['left'] as const) : []),
    ...(selected.has('insideH') && cellIndex < 2 ? (['bottom'] as const) : []),
    ...(selected.has('insideV') && cellIndex % 2 === 0 ? (['right'] as const) : []),
  ];
}

function previewCellStyle(cellIndex: number): CSSProperties {
  const css: CSSProperties = {};
  if (shadingMode.value === 'clear') css.background = '#ffffff';
  else if (shadingMode.value === 'color') css.background = shadingColor.value;
  if (cellIndex === 0) {
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      const raw = padding.value[side];
      if (raw !== '' && Number.isFinite(Number(raw))) {
        const value = `${Number(raw) * 24}px`;
        if (side === 'top') css.paddingTop = value;
        else if (side === 'right') css.paddingRight = value;
        else if (side === 'bottom') css.paddingBottom = value;
        else css.paddingLeft = value;
      }
    }
  }
  if (alignment.value && cellIndex === 0) {
    css.textAlign = alignment.value.horizontal;
    css.alignItems =
      alignment.value.vertical === 'top' ? 'flex-start' : alignment.value.vertical === 'bottom' ? 'flex-end' : 'center';
    css.justifyContent =
      alignment.value.horizontal === 'left'
        ? 'flex-start'
        : alignment.value.horizontal === 'right'
          ? 'flex-end'
          : 'center';
  }
  if (borderMode.value === 'inherit' || borderMode.value === 'mixed') return css;
  const lineStyle = borderMode.value === 'none' ? 'none' : borderStyle.value === 'single' ? 'solid' : borderStyle.value;
  const lineWidth =
    borderStyle.value === 'double'
      ? Math.max(3, Number(borderWeight.value) * (4 / 3))
      : Math.max(1, Number(borderWeight.value) * (4 / 3));
  const edges = borderMode.value === 'none' ? (['top', 'right', 'bottom', 'left'] as const) : previewEdges(cellIndex);
  for (const edge of edges) {
    const prefix = `border${edge[0].toUpperCase()}${edge.slice(1)}` as
      | 'borderTop'
      | 'borderRight'
      | 'borderBottom'
      | 'borderLeft';
    css[`${prefix}Style`] = lineStyle;
    if (lineStyle !== 'none') {
      css[`${prefix}Color`] = borderColor.value;
      css[`${prefix}Width`] = `${lineWidth}px`;
    }
  }
  return css;
}

function hexWithoutHash(value: string): string {
  return value.replace(/^#/, '').toUpperCase();
}

function submit(): void {
  if (!canSave.value) return;
  const patch: TablePropertiesPatch = { applyTo: scope.value };
  if (borderChanged.value) {
    const allTargets = [...atomicEdges.value];
    if (borderMode.value === 'inherit') patch.border = { applyTo: allTargets, value: { kind: 'inherit' } };
    else if (borderMode.value === 'none') patch.border = { applyTo: allTargets, value: { kind: 'none' } };
    else if (borderMode.value === 'set') {
      patch.border = {
        applyTo: [...selectedBorderTargets.value],
        value: {
          kind: 'set',
          lineStyle: borderStyle.value,
          lineWeightPt: Number(borderWeight.value),
          color: hexWithoutHash(borderColor.value),
        },
      };
    }
  }
  if (shadingChanged.value) {
    if (shadingMode.value === 'inherit') patch.shading = { kind: 'inherit' };
    else if (shadingMode.value === 'clear') patch.shading = { kind: 'none' };
    else
      patch.shading = {
        kind: 'color',
        color: hexWithoutHash(shadingColor.value),
      };
  }
  if (marginsInherit.value && scope.value === 'cell') {
    if (marginsChanged.value) {
      patch.padding = {
        topPt: 'inherit',
        rightPt: 'inherit',
        bottomPt: 'inherit',
        leftPt: 'inherit',
      };
    }
  } else if (marginsChanged.value) {
    const margins: NonNullable<TablePropertiesPatch['padding']> = {};
    for (const [side, key] of [
      ['top', 'topPt'],
      ['right', 'rightPt'],
      ['bottom', 'bottomPt'],
      ['left', 'leftPt'],
    ] as const) {
      const raw = String(padding.value[side]).trim();
      if (raw === '' || raw === String(baselineMargins.value[side]).trim()) continue;
      margins[key] = Number((Number(raw) * 72).toFixed(3));
    }
    if (Object.keys(margins).length > 0) patch.padding = margins;
  }
  if (alignmentChanged.value && alignment.value) {
    patch.horizontalAlign = alignment.value.horizontal;
    patch.verticalAlign = alignment.value.vertical;
  }
  emit('submit', patch);
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown, true);
  window.addEventListener('resize', positionFloatingControls);
  document.addEventListener('scroll', positionFloatingControls, true);
});
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true);
  window.removeEventListener('resize', positionFloatingControls);
  document.removeEventListener('scroll', positionFloatingControls, true);
});
</script>

<template>
  <DialogLayout
    class="sd-table-properties-dialog table-properties-dialog"
    title-id="sd-table-properties-title"
    :classes="DIALOG_CLASSES"
    data-sd-table-properties-dialog
    :lang="uiLang.surface"
    :aria-busy="stateLoading ?? false"
    :title="t.string('title')"
    :subtitle="t.string('description')"
    :close-label="t.string('close')"
    :secondary-label="shared.string('cancel')"
    :primary-label="t.string('save')"
    :primary-disabled="!canSave"
    :primary-attrs="{ class: 'is-primary', 'data-sd-table-properties-save': '' }"
    :secondary-attrs="{ class: 'is-secondary' }"
    flush
    @close="emit('cancel')"
    @secondary="emit('cancel')"
    @primary="submit"
  >
    <template #header-actions>
      <div class="sd-table-properties-dialog__scope table-properties-dialog__scope">
        <span>{{ t.string('applyTo') }}</span>
        <FormSegmented
          :model-value="scope"
          :options="scopeOptions"
          :aria-label="t.string('applyToGroup')"
          :disabled="stateLoading"
          data-sd-table-properties-scope-control
          @update:model-value="setScope($event as TablePropertiesScope)"
        />
      </div>
    </template>
    <fieldset class="sd-table-properties-dialog__body table-properties-dialog__body" :disabled="stateLoading">
      <div class="sd-table-properties-dialog__primary table-properties-dialog__primary">
        <section
          class="sd-table-properties-dialog__section table-properties-dialog__section"
          aria-labelledby="sd-table-properties-border-heading"
        >
          <h3 id="sd-table-properties-border-heading">{{ t.string('border') }}</h3>
          <div class="sd-table-properties-dialog__border-grid table-properties-dialog__border-grid">
            <div class="sd-table-properties-dialog__edge-control table-properties-dialog__edge-control">
              <span class="sd-table-properties-dialog__field-label table-properties-dialog__field-label">{{
                t.string('edges')
              }}</span>
              <FormButton
                :ref="(part) => (edgeTrigger = elementOf(part))"
                variant="text"
                class="sd-table-properties-dialog__edge-trigger table-properties-dialog__edge-trigger"
                :aria-expanded="edgeMenuOpen"
                aria-haspopup="listbox"
                data-sd-table-properties-border-target-trigger
                @click="edgeMenuOpen = !edgeMenuOpen"
              >
                <span>{{ borderTargetSummary }}</span>
                <Icon id="chevron-down" class="sd-table-properties-dialog__chevron" :size="10" />
              </FormButton>
              <div
                v-if="edgeMenuOpen"
                ref="edgeMenu"
                class="sd-table-properties-dialog__edge-menu table-properties-dialog__edge-menu"
                :style="edgeMenuPosition"
                role="listbox"
                :aria-label="t.string('borderEdges')"
                aria-multiselectable="true"
              >
                <FormButton
                  variant="text"
                  role="option"
                  :aria-selected="borderMode === 'inherit'"
                  data-sd-table-properties-border-mode="inherit"
                  @click="chooseBorderMode('inherit')"
                >
                  <span aria-hidden="true">{{ borderMode === 'inherit' ? '✓' : '' }}</span>
                  {{ t.string(inheritLabelKey) }}
                </FormButton>
                <FormButton
                  variant="text"
                  role="option"
                  :aria-selected="borderMode === 'none'"
                  data-sd-table-properties-border-mode="none"
                  @click="chooseBorderMode('none')"
                >
                  <span aria-hidden="true">{{ borderMode === 'none' ? '✓' : '' }}</span>
                  {{ t.string('noBorders') }}
                </FormButton>
                <div class="sd-table-properties-dialog__edge-divider table-properties-dialog__edge-divider" />
                <FormButton
                  v-for="group in borderGroups"
                  :key="group.value"
                  variant="text"
                  role="option"
                  :aria-selected="borderMode === 'set' && sameMembers(selectedBorderTargets, group.members)"
                  :data-sd-table-properties-border-group="group.value"
                  @click="toggleBorderGroup(group.members)"
                >
                  <span aria-hidden="true">{{
                    borderMode === 'set' && sameMembers(selectedBorderTargets, group.members) ? '✓' : ''
                  }}</span>
                  {{ t.string(group.labelKey) }}
                </FormButton>
                <div class="sd-table-properties-dialog__edge-divider table-properties-dialog__edge-divider" />
                <FormButton
                  v-for="target in atomicEdges"
                  :key="target"
                  variant="text"
                  role="option"
                  :aria-selected="borderMode === 'set' && selectedBorderTargets.includes(target)"
                  :data-sd-table-properties-border-target="target"
                  @click="toggleBorderTarget(target)"
                >
                  <span aria-hidden="true">{{
                    borderMode === 'set' && selectedBorderTargets.includes(target) ? '✓' : ''
                  }}</span>
                  {{ t.string(EDGE_LABEL_KEYS[target]) }}
                </FormButton>
              </div>
            </div>
            <label>
              <span>{{ t.string('style') }}</span>
              <FormSelect
                v-model="borderStyle"
                data-sd-table-properties-border-style
                @change="activateBorderAppearance"
              >
                <option value="single">{{ t.string('single') }}</option>
                <option value="dotted">{{ t.string('dotted') }}</option>
                <option value="dashed">{{ t.string('dashed') }}</option>
                <option value="double">{{ t.string('double') }}</option>
              </FormSelect>
            </label>
            <label>
              <span>{{ t.string('width') }}</span>
              <FormSelect
                v-model="borderWeight"
                data-sd-table-properties-border-width
                @change="activateBorderAppearance"
              >
                <option v-for="weight in BORDER_WEIGHTS" :key="weight" :value="weight">
                  {{ t.string('points', { value: pointFormat.format(Number(weight)) }) }}
                </option>
              </FormSelect>
            </label>
            <div class="sd-table-properties-dialog__color-control table-properties-dialog__color-control">
              <span>{{ t.string('color') }}</span>
              <span class="sd-table-properties-dialog__color-field table-properties-dialog__color-field">
                <FormButton
                  :ref="(part) => (borderColorTrigger = elementOf(part))"
                  variant="text"
                  class="sd-table-properties-dialog__color-trigger table-properties-dialog__color-trigger"
                  :aria-label="t.string('openBorderPalette')"
                  :aria-expanded="paletteOpen === 'border'"
                  data-sd-table-properties-border-color-trigger
                  @click="paletteOpen = paletteOpen === 'border' ? null : 'border'"
                >
                  <span :style="{ background: borderColor }" />
                </FormButton>
                <FormTextInput
                  v-model.trim="borderColor"
                  variant="bare"
                  maxlength="7"
                  spellcheck="false"
                  autocomplete="off"
                  :aria-label="t.string('borderColorHex')"
                  :aria-invalid="!borderColorValid"
                  data-sd-table-properties-border-color
                  @input="activateBorderAppearance"
                />
              </span>
              <div
                v-if="paletteOpen === 'border'"
                ref="colorPalette"
                class="sd-table-properties-dialog__palette table-properties-dialog__palette"
                :style="palettePosition"
                @keydown.escape.stop="closePalette"
              >
                <ColorPicker
                  :palette="palette"
                  :selected="borderColor"
                  :label="t.string('openBorderPalette')"
                  autofocus
                  :swatch-attrs="(color) => ({ 'data-sd-table-properties-color-swatch': color ?? '' })"
                  @select="(color) => color && chooseColor('border', color)"
                />
                <label class="sd-table-properties-dialog__more-color table-properties-dialog__more-color">
                  <span>{{ t.string('moreColors') }}</span>
                  <FormColorInput
                    :model-value="borderColorValid ? borderColor : '#000000'"
                    :aria-label="t.string('customBorderColor')"
                    data-sd-table-properties-border-color-picker
                    @update:model-value="chooseColor('border', $event.toUpperCase())"
                  />
                </label>
              </div>
            </div>
          </div>
        </section>

        <section
          class="sd-table-properties-dialog__section table-properties-dialog__section"
          aria-labelledby="sd-table-properties-fill-heading"
        >
          <h3 id="sd-table-properties-fill-heading">{{ t.string('fill') }}</h3>
          <div class="sd-table-properties-dialog__fill-grid table-properties-dialog__fill-grid">
            <label>
              <span>{{ t.string('mode') }}</span>
              <FormSelect v-model="shadingMode" data-sd-table-properties-shading-mode>
                <option value="inherit">{{ t.string(inheritLabelKey) }}</option>
                <option value="clear">{{ t.string('noFill') }}</option>
                <option value="color">{{ t.string('color') }}</option>
              </FormSelect>
            </label>
            <div class="sd-table-properties-dialog__color-control table-properties-dialog__color-control">
              <span>{{ t.string('color') }}</span>
              <span class="sd-table-properties-dialog__color-field table-properties-dialog__color-field">
                <FormButton
                  :ref="(part) => (shadingColorTrigger = elementOf(part))"
                  variant="text"
                  class="sd-table-properties-dialog__color-trigger table-properties-dialog__color-trigger"
                  :aria-label="t.string('openFillPalette')"
                  :aria-expanded="paletteOpen === 'shading'"
                  data-sd-table-properties-shading-color-trigger
                  @click="paletteOpen = paletteOpen === 'shading' ? null : 'shading'"
                >
                  <span :style="{ background: shadingColor }" />
                </FormButton>
                <FormTextInput
                  v-model.trim="shadingColor"
                  variant="bare"
                  maxlength="7"
                  spellcheck="false"
                  autocomplete="off"
                  :aria-label="t.string('fillColorHex')"
                  :aria-invalid="!shadingColorValid"
                  data-sd-table-properties-shading-color
                  @input="activateShadingColor"
                />
              </span>
              <div
                v-if="paletteOpen === 'shading'"
                ref="colorPalette"
                class="sd-table-properties-dialog__palette table-properties-dialog__palette"
                :style="palettePosition"
                @keydown.escape.stop="closePalette"
              >
                <ColorPicker
                  :palette="palette"
                  :selected="shadingColor"
                  :label="t.string('openFillPalette')"
                  autofocus
                  :swatch-attrs="(color) => ({ 'data-sd-table-properties-color-swatch': color ?? '' })"
                  @select="(color) => color && chooseColor('shading', color)"
                />
                <label class="sd-table-properties-dialog__more-color table-properties-dialog__more-color">
                  <span>{{ t.string('moreColors') }}</span>
                  <FormColorInput
                    :model-value="shadingColorValid ? shadingColor : '#000000'"
                    :aria-label="t.string('customFillColor')"
                    data-sd-table-properties-shading-color-picker
                    @update:model-value="chooseColor('shading', $event.toUpperCase())"
                  />
                </label>
              </div>
            </div>
          </div>
        </section>

        <section
          class="sd-table-properties-dialog__section table-properties-dialog__section"
          aria-labelledby="sd-table-properties-margins-heading"
        >
          <div class="sd-table-properties-dialog__section-heading table-properties-dialog__section-heading">
            <h3 id="sd-table-properties-margins-heading">{{ t.string('cellMargins') }}</h3>
            <span>{{ t.string('inches') }}</span>
          </div>
          <FormCheckbox
            v-if="scope === 'cell'"
            v-model="marginsInherit"
            class="sd-table-properties-dialog__inherit-toggle table-properties-dialog__inherit-toggle"
            data-sd-table-properties-margins-inherit
          >
            {{ t.string('sameAsWholeTable') }}
          </FormCheckbox>
          <div
            class="sd-table-properties-dialog__padding-grid table-properties-dialog__padding-grid"
            :data-sd-table-properties-padding-disabled="marginsInherit && scope === 'cell' ? 'true' : undefined"
          >
            <label v-for="side in MARGIN_SIDES" :key="side">
              <span>{{ t.string(EDGE_LABEL_KEYS[side]) }}</span>
              <FormNumberInput
                v-model="padding[side]"
                class="table-properties-dialog__number-control"
                :unit="t.string('inches')"
                :i18n="i18n"
                inputmode="decimal"
                min="0"
                max="2"
                step="0.01"
                :disabled="marginsInherit && scope === 'cell'"
                placeholder="—"
                :aria-label="t.string('marginInInches', { side: t.string(EDGE_LABEL_KEYS[side]) })"
                :data-sd-table-properties-padding="side"
              />
            </label>
          </div>
          <p v-if="!paddingValid" class="sd-table-properties-dialog__error table-properties-dialog__error" role="alert">
            {{ t.string('marginsRange') }}
          </p>
        </section>
      </div>

      <div class="sd-table-properties-dialog__secondary table-properties-dialog__secondary">
        <section
          v-if="scope === 'cell'"
          class="sd-table-properties-dialog__section table-properties-dialog__section"
          aria-labelledby="sd-table-properties-alignment-heading"
        >
          <div class="sd-table-properties-dialog__section-heading table-properties-dialog__section-heading">
            <h3 id="sd-table-properties-alignment-heading">{{ t.string('cellAlignment') }}</h3>
          </div>
          <div
            class="sd-table-properties-dialog__alignment table-properties-dialog__alignment"
            role="group"
            :aria-label="t.string('cellAlignment')"
          >
            <template v-for="vertical in ['top', 'center', 'bottom'] as const" :key="vertical">
              <FormButton
                v-for="horizontal in ['left', 'center', 'right'] as const"
                :key="`${vertical}-${horizontal}`"
                variant="text"
                class="sd-table-properties-dialog__alignment-option"
                :class="
                  alignment?.vertical === vertical && alignment?.horizontal === horizontal
                    ? ['sd-table-properties-dialog__alignment-option--active', 'is-active']
                    : []
                "
                :aria-label="t.string(ALIGNMENT_LABEL_KEYS[`${vertical}-${horizontal}`])"
                :aria-pressed="alignment?.vertical === vertical && alignment?.horizontal === horizontal"
                :data-sd-table-properties-alignment="`${vertical}-${horizontal}`"
                @click="chooseAlignment(horizontal, vertical)"
              >
                <span
                  class="sd-table-properties-dialog__alignment-glyph"
                  :class="[HORIZONTAL_GLYPH_CLASSES[horizontal], VERTICAL_GLYPH_CLASSES[vertical]]"
                  aria-hidden="true"
                >
                  <i /><i /><i />
                </span>
              </FormButton>
            </template>
          </div>
        </section>

        <aside
          class="sd-table-properties-dialog__preview table-properties-dialog__preview"
          :aria-label="t.string('preview')"
        >
          <div class="sd-table-properties-dialog__section-heading table-properties-dialog__section-heading">
            <h3>{{ t.string('preview') }}</h3>
            <span>{{ t.string(scopeLabelKey) }}</span>
          </div>
          <div class="sd-table-properties-dialog__preview-frame table-properties-dialog__preview-frame">
            <div
              class="sd-table-properties-dialog__preview-grid table-properties-dialog__preview-grid"
              :class="scope === 'table' ? ['sd-table-properties-dialog__preview-grid--table', 'is-table'] : []"
            >
              <div
                v-for="cellIndex in previewCells"
                :key="cellIndex"
                class="sd-table-properties-dialog__preview-cell table-properties-dialog__preview-cell"
                :data-sd-table-properties-preview-cell="cellIndex"
                :style="previewCellStyle(cellIndex)"
              >
                {{ cellIndex === 0 ? t.string('previewText') : '' }}
              </div>
            </div>
          </div>
          <p>{{ t.string('previewHint') }}</p>
        </aside>
      </div>
    </fieldset>
  </DialogLayout>
</template>

<style scoped>
.sd-table-properties-dialog__scope {
  display: flex;
  align-items: center;
  gap: 7px;
}
.sd-table-properties-dialog__scope > span {
  color: var(--sd-ui-dialog-text-muted, #667085);
  font-size: var(--sd-ui-font-size-100, 11px);
  font-weight: 550;
  letter-spacing: 0.01em;
}
.sd-table-properties-dialog__body {
  border: 0;
  margin: 0;
  min-width: 0;
  display: grid;
  flex: 1;
  min-height: 0;
  grid-template-columns: minmax(0, 1fr) 190px;
  gap: 0 20px;
  padding: 14px 18px 16px;
}
.sd-table-properties-dialog__primary,
.sd-table-properties-dialog__secondary {
  display: grid;
  align-content: start;
  gap: 12px;
}
.sd-table-properties-dialog__secondary {
  padding-left: 20px;
  border-left: 1px solid var(--sd-ui-dialog-divider, #eef0f4);
}
.sd-table-properties-dialog__section {
  min-width: 0;
  padding: 0 0 12px;
  border-bottom: 1px solid var(--sd-ui-dialog-divider, #eef0f4);
}
.sd-table-properties-dialog__primary > .sd-table-properties-dialog__section:last-child,
.sd-table-properties-dialog__secondary > .sd-table-properties-dialog__section:last-child {
  padding-bottom: 0;
  border-bottom: 0;
}
.sd-table-properties-dialog__preview {
  min-width: 0;
  padding: 10px;
  border: 1px solid var(--sd-ui-dialog-preview-border, #e4e7ec);
  border-radius: var(--sd-ui-dialog-preview-radius, 7px);
  background: var(--sd-ui-dialog-preview-bg, #f7f8fa);
}
.sd-table-properties-dialog__section h3,
.sd-table-properties-dialog__preview h3 {
  margin: 0 0 8px;
  color: var(--sd-ui-dialog-heading-text, #101828);
  font-size: var(--sd-ui-font-size-200, 12px);
  font-weight: 650;
  letter-spacing: 0.01em;
}
.sd-table-properties-dialog__section-heading {
  display: flex;
  min-height: 20px;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.sd-table-properties-dialog__section-heading h3 {
  margin-bottom: 7px;
}
.sd-table-properties-dialog__section-heading > span {
  color: var(--sd-ui-dialog-text-subtle, #667085);
  font-size: var(--sd-ui-font-size-50, 10px);
  letter-spacing: 0.01em;
}
.sd-table-properties-dialog__border-grid {
  display: grid;
  grid-template-columns: minmax(112px, 1.2fr) minmax(96px, 1fr) 80px minmax(98px, 1fr);
  gap: 8px;
}
.sd-table-properties-dialog__border-grid > label:first-child {
  margin-right: 6px;
}
.sd-table-properties-dialog__fill-grid {
  display: grid;
  grid-template-columns: minmax(118px, 1fr) minmax(136px, 1fr);
  gap: 8px;
}
label,
.sd-table-properties-dialog__color-control {
  display: grid;
  gap: 5px;
  color: var(--sd-ui-dialog-label-text, #475467);
  font-size: var(--sd-ui-font-size-100, 11px);
  font-weight: 500;
  letter-spacing: 0.01em;
}
.sd-table-properties-dialog__color-field,
.sd-table-properties-dialog__edge-trigger {
  box-sizing: border-box;
  width: 100%;
  height: 36px;
  border: 1px solid var(--sd-ui-dialog-input-border, #848c99);
  border-radius: var(--sd-ui-input-radius, 6px);
  background: var(--sd-ui-dialog-bg, #fff);
  color: var(--sd-ui-dialog-input-text, #252a33);
  font: inherit;
  font-size: var(--sd-ui-font-size-200, 12px);
}
.sd-table-properties-dialog__edge-control,
.sd-table-properties-dialog__color-control {
  position: relative;
}
.sd-table-properties-dialog__edge-control {
  display: grid;
  gap: 5px;
}
.sd-table-properties-dialog__field-label {
  color: var(--sd-ui-dialog-label-text, #475467);
  font-size: var(--sd-ui-font-size-100, 11px);
  font-weight: 500;
  letter-spacing: 0.01em;
}
.sd-table-properties-dialog__edge-trigger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 0 8px;
  cursor: pointer;
}
.sd-table-properties-dialog__chevron {
  flex: none;
  width: 10px;
  height: 6px;
  color: var(--sd-ui-input-icon-color, var(--sd-ui-text-muted, #667085));
}
.sd-table-properties-dialog__edge-trigger > span:first-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sd-table-properties-dialog__edge-menu {
  position: fixed;
  z-index: 2147483002;
  display: grid;
  width: 190px;
  max-height: 286px;
  overflow: auto;
  padding: 5px;
  border: 1px solid var(--sd-ui-dialog-menu-border, #cfd4dc);
  border-radius: var(--sd-ui-dialog-menu-radius, 7px);
  background: var(--sd-ui-dialog-menu-bg, #fff);
  box-shadow: var(--sd-ui-dialog-menu-shadow, 0 10px 24px rgba(16, 24, 40, 0.16));
}
.sd-table-properties-dialog__edge-menu button {
  display: grid;
  grid-template-columns: 14px 1fr;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  padding: 4px 7px;
  border: 0;
  border-radius: var(--sd-ui-dialog-menu-item-radius, 4px);
  background: transparent;
  color: var(--sd-ui-dialog-menu-text, #344054);
  font: inherit;
  font-size: var(--sd-ui-font-size-100, 11px);
  text-align: left;
  cursor: pointer;
}
.sd-table-properties-dialog__edge-menu button:hover,
.sd-table-properties-dialog__edge-menu button[aria-selected='true'] {
  background: var(--sd-ui-dialog-menu-item-hover-bg, #f2f4f7);
}
.sd-table-properties-dialog__edge-menu button > span {
  color: var(--sd-ui-dialog-accent, #1570ef);
  font-weight: 700;
  text-align: center;
}
.sd-table-properties-dialog__edge-divider {
  height: 1px;
  margin: 4px 2px;
  background: var(--sd-ui-dialog-menu-divider, #eaecf0);
}
.sd-table-properties-dialog__color-field {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 6px;
  padding: 0 8px 0 6px;
}
.sd-table-properties-dialog__color-trigger {
  box-sizing: border-box;
  width: 24px;
  height: 24px;
  flex: none;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--sd-ui-dialog-color-trigger-border, rgba(16, 24, 40, 0.18));
  border-radius: var(--sd-ui-dialog-color-trigger-radius, 4px);
  background: transparent;
  cursor: pointer;
}
.sd-table-properties-dialog__color-trigger > span {
  display: block;
  width: 100%;
  height: 100%;
}
.sd-table-properties-dialog__color-control input[type='text'] {
  width: 100%;
  min-width: 0;
  min-height: 24px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--sd-ui-dialog-input-text, #252a33);
  font-size: var(--sd-ui-font-size-200, 12px);
  text-transform: uppercase;
}
.sd-table-properties-dialog__palette {
  position: fixed;
  --sd-ui-color-picker-swatch-border: 1px solid var(--sd-ui-dialog-swatch-border, rgba(16, 24, 40, 0.16));
  z-index: 2147483003;
  padding: 2px;
  border: 1px solid var(--sd-ui-dialog-menu-border, #cfd4dc);
  border-radius: var(--sd-ui-dialog-menu-radius, 7px);
  background: var(--sd-ui-dialog-menu-bg, #fff);
  box-shadow: var(--sd-ui-dialog-menu-shadow, 0 10px 24px rgba(16, 24, 40, 0.16));
}
.sd-table-properties-dialog__more-color {
  position: relative;
  display: block;
  min-height: 25px;
  margin: 0 5px 5px;
  padding: 7px 0 0;
  border-top: 1px solid var(--sd-ui-dialog-menu-divider, #eaecf0);
  color: var(--sd-ui-dialog-menu-text, #344054);
  font-size: var(--sd-ui-font-size-100, 11px);
  cursor: pointer;
}
.sd-table-properties-dialog__more-color input[type='color'] {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.sd-table-properties-dialog__color-control input[type='text'][aria-invalid='true'] {
  color: var(--sd-ui-danger, #b42318);
}
.sd-table-properties-dialog__padding-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}
.sd-table-properties-dialog__inherit-toggle {
  margin: 0 0 8px;
}
.sd-table-properties-dialog__padding-grid :deep(.sd-form-field:has(input:disabled)) {
  background: var(--sd-ui-dialog-input-inherited-bg, #f9fafb);
}
.sd-table-properties-dialog__error {
  margin: 6px 0 0;
  color: var(--sd-ui-danger, #b42318);
  font-size: var(--sd-ui-font-size-50, 10px);
  line-height: 1.35;
}
.sd-table-properties-dialog__alignment {
  display: grid;
  grid-template-columns: repeat(3, 38px);
  justify-content: start;
  gap: 4px;
}
.sd-table-properties-dialog__alignment button {
  position: relative;
  width: 38px;
  height: 36px;
  padding: 0;
  border: 1px solid var(--sd-ui-dialog-input-border, #848c99);
  border-radius: var(--sd-ui-dialog-alignment-radius, 5px);
  background: var(--sd-ui-dialog-bg, #fff);
  color: var(--sd-ui-dialog-text-subtle, #667085);
  cursor: pointer;
  transition:
    border-color 120ms cubic-bezier(0.4, 0, 0.2, 1),
    background-color 120ms cubic-bezier(0.4, 0, 0.2, 1);
}
.sd-table-properties-dialog__alignment button:hover {
  border-color: var(--sd-ui-dialog-input-hover-border, #98a2b3);
  background: var(--sd-ui-dialog-input-hover-bg, #f7f9fc);
}
.sd-table-properties-dialog__alignment button.sd-table-properties-dialog__alignment-option--active {
  border-color: var(--sd-ui-dialog-selected-border, #3367d6);
  background: var(--sd-ui-dialog-selected-bg, #eaf1ff);
  color: var(--sd-ui-dialog-selected-text, #174ea6);
}
.sd-table-properties-dialog__alignment span {
  position: absolute;
  display: flex;
  flex-direction: column;
  gap: 1.5px;
  width: 16px;
}
.sd-table-properties-dialog__alignment span i {
  height: 1.5px;
  border-radius: var(--sd-ui-dialog-alignment-bar-radius, 1px);
  background: currentColor;
}
.sd-table-properties-dialog__alignment span i:nth-child(2) {
  width: 68%;
}
.sd-table-properties-dialog__alignment-glyph--h-left {
  left: 5px;
  align-items: flex-start;
}
.sd-table-properties-dialog__alignment-glyph--h-center {
  left: 50%;
  align-items: center;
  transform: translateX(-50%);
}
.sd-table-properties-dialog__alignment-glyph--h-right {
  right: 5px;
  align-items: flex-end;
}
.sd-table-properties-dialog__alignment span i:not(:nth-child(2)) {
  width: 100%;
}
.sd-table-properties-dialog__alignment-glyph--v-top {
  top: 5px;
}
.sd-table-properties-dialog__alignment-glyph--v-center {
  top: 50%;
  transform: translateY(-50%);
}
.sd-table-properties-dialog__alignment-glyph--h-center.sd-table-properties-dialog__alignment-glyph--v-center {
  transform: translate(-50%, -50%);
}
.sd-table-properties-dialog__alignment-glyph--v-bottom {
  bottom: 5px;
}
.sd-table-properties-dialog__preview-frame {
  display: grid;
  place-items: center;
  height: 94px;
  margin: 0 0 7px;
  border: 1px solid var(--sd-ui-dialog-preview-frame-border, #d8dce4);
  background: var(--sd-ui-dialog-preview-page-bg, #ffffff);
}
.sd-table-properties-dialog__preview-grid {
  display: grid;
  width: 116px;
  height: 58px;
  grid-template-columns: 1fr;
}
.sd-table-properties-dialog__preview-grid--table {
  grid-template-columns: repeat(2, 1fr);
  grid-template-rows: repeat(2, 1fr);
}
.sd-table-properties-dialog__preview-cell {
  box-sizing: border-box;
  display: flex;
  min-width: 0;
  min-height: 0;
  align-items: flex-start;
  justify-content: flex-start;
  padding: 5px;
  border: 1px solid var(--sd-ui-dialog-preview-cell-border, #98a2b3);
  background: var(--sd-ui-dialog-preview-page-bg, #ffffff);
  font-size: var(--sd-ui-font-size-50, 10px);
}
.sd-table-properties-dialog__preview p {
  margin: 0;
  color: var(--sd-ui-dialog-text-muted, #667085);
  font-size: var(--sd-ui-dialog-preview-hint-font-size, 9.5px);
  line-height: 1.35;
  letter-spacing: 0.01em;
}
.sd-table-properties-dialog__edge-trigger:focus-visible,
.sd-table-properties-dialog__color-trigger:focus-visible,
.sd-table-properties-dialog__more-color:focus-within,
.sd-table-properties-dialog__color-field input:focus-visible,
.sd-table-properties-dialog__alignment button:focus-visible,
.sd-table-properties-dialog__edge-menu button:focus-visible {
  outline: 2px solid var(--sd-ui-dialog-focus-ring, #3367d6);
  outline-offset: 2px;
}
@media (max-width: 720px) {
  .sd-table-properties-dialog__scope > span {
    display: none;
  }
  .sd-table-properties-dialog__body {
    grid-template-columns: 1fr;
  }
  .sd-table-properties-dialog__secondary {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 520px) {
  .sd-table-properties-dialog :deep(.sd-dialog-subtitle) {
    display: none;
  }
  .sd-table-properties-dialog__border-grid,
  .sd-table-properties-dialog__fill-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .sd-table-properties-dialog__secondary {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 360px) {
  .sd-table-properties-dialog__padding-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
