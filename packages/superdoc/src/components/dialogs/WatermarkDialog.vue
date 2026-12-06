<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type {
  WatermarkDialogModel,
  WatermarkDraft,
  WatermarkPageVariant,
} from '../../public/ui/watermark-dialog-state.js';
import { fileToDataUri, IMAGE_PICKER_ACCEPT, isSupportedImageFile } from '../../internal/toolbar/image-upload.js';
import { ENGLISH_WATERMARK_STRINGS, type WatermarkStrings } from '../../public/ui/watermark-strings.js';
import { uiLangFor } from '../../core/i18n/ui-lang.js';
import FormButton from '@superdoc/common/components/ui/FormButton.vue';
import FormNativeCheckbox from '@superdoc/common/components/ui/FormNativeCheckbox.vue';
import FormColorInput from '@superdoc/common/components/ui/FormColorInput.vue';
import FormControlledInput from '@superdoc/common/components/ui/FormControlledInput.vue';
import FormFileInput from '@superdoc/common/components/ui/FormFileInput.vue';
import FormRadio from '@superdoc/common/components/ui/FormRadio.vue';
import FormRange from '@superdoc/common/components/ui/FormRange.vue';
import FormNativeSelect from '@superdoc/common/components/ui/FormNativeSelect.vue';
import FormTextInput from '@superdoc/common/components/ui/FormTextInput.vue';
import Icon from '@superdoc/common/components/ui/Icon.vue';

const props = withDefaults(
  defineProps<{
    model: WatermarkDialogModel;
    strings?: WatermarkStrings;
    titleId?: string;
    surfaceId?: string;
    mode?: string;
    request?: object;
    resolve?: (value?: unknown) => void;
    close?: (reason?: string) => void;
  }>(),
  { surfaceId: '', close: () => {}, strings: () => ENGLISH_WATERMARK_STRINGS },
);

const snapshot = shallowRef(props.model.getSnapshot());
const fileInput = ref<InstanceType<typeof FormFileInput> | null>(null);
const filePending = ref(false);
const localError = ref('');
let fileGeneration = 0;
let unsubscribe: (() => void) | undefined;
const { t } = props.strings;
const uiLang = uiLangFor(props.strings.lang);
const presets = [t('watermark.presetDraft'), t('watermark.presetConfidential'), t('watermark.presetDoNotCopy')];
const types = [
  { value: 'none', label: t('watermark.typeNone') },
  { value: 'text', label: t('watermark.typeText') },
  { value: 'picture', label: t('watermark.typePicture') },
] as const;
const autoSizeLabel = t('watermark.sizeAuto');
const busy = computed(() => snapshot.value.phase === 'loading' || snapshot.value.phase === 'applying');
const editable = computed(() => !busy.value && !snapshot.value.readonlyReason);
const canApply = computed(() => snapshot.value.canApply && !busy.value && !filePending.value && !snapshot.value.stale);
const error = computed(() => localError.value || snapshot.value.error);
const status = computed(() => {
  if (filePending.value) return t('watermark.statusPreparingPicture');
  if (snapshot.value.phase === 'loading') return t('watermark.statusLoading');
  if (snapshot.value.phase === 'applying') return t('watermark.statusApplying');
  if (snapshot.value.phase === 'previewing') return t('watermark.statusPreviewing');
  return snapshot.value.dirty ? t('watermark.statusDirty') : t('watermark.statusClean');
});
const fontOptions = computed(() => {
  const { fonts, draft } = snapshot.value;
  return fonts.some((font) => font.value === draft.fontFamily)
    ? fonts
    : [{ value: draft.fontFamily, label: draft.fontFamily }, ...fonts];
});

function isAutoSize(value: string) {
  const normalized = value.trim().toLowerCase();
  return normalized === 'auto' || normalized === autoSizeLabel.toLowerCase();
}

function cancelPreparation() {
  fileGeneration += 1;
  filePending.value = false;
}

function patch(patch: Partial<WatermarkDraft>) {
  if (!editable.value) return;
  localError.value = '';
  props.model.patchDraft(patch);
}

function changeScope(value: string, field: 'section' | 'variant') {
  cancelPreparation();
  props.model.setScope(
    field === 'section' ? value || null : snapshot.value.sectionId,
    field === 'variant' ? (value as WatermarkPageVariant) : snapshot.value.variant,
  );
}

function selectWatermark(id: string, checked: boolean) {
  cancelPreparation();
  const selected = new Set(snapshot.value.selectedIds);
  if (checked) selected.add(id);
  else selected.delete(id);
  props.model.selectWatermarks([...selected]);
}

async function choosePicture(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file || !editable.value) return;
  cancelPreparation();
  localError.value = '';
  if (!isSupportedImageFile(file)) {
    localError.value = t('watermark.pictureUnsupported');
    return;
  }
  const generation = fileGeneration;
  filePending.value = true;
  try {
    const src = await fileToDataUri(file);
    if (generation !== fileGeneration) return;
    patch({ src, pictureName: file.name, kind: 'picture' });
  } catch {
    if (generation === fileGeneration) localError.value = t('watermark.pictureReadFailed');
  } finally {
    if (generation === fileGeneration) filePending.value = false;
  }
}

async function apply() {
  if (!canApply.value) return;
  try {
    await props.model.apply();
  } catch {
    localError.value = t('watermark.applyFailed');
  }
}

async function reload() {
  cancelPreparation();
  localError.value = '';
  try {
    await props.model.reload();
  } catch {
    localError.value = t('watermark.loadFailed');
  }
}

function close() {
  cancelPreparation();
  props.close('user-cancelled');
}

watch(
  [
    () => snapshot.value.draft.kind,
    () => snapshot.value.sectionId,
    () => snapshot.value.variant,
    () => snapshot.value.selectedIds.join('\0'),
  ],
  cancelPreparation,
);
onMounted(() => {
  unsubscribe = props.model.subscribe((value) => {
    snapshot.value = value;
  });
  snapshot.value = props.model.getSnapshot();
});
onBeforeUnmount(() => {
  cancelPreparation();
  unsubscribe?.();
});
</script>

<template>
  <form class="sd-watermark sd-dialog-content" :lang="uiLang.surface" @submit.prevent="apply">
    <header class="sd-watermark__header sd-dialog-header">
      <h2 :id="titleId">{{ t('watermark.dialogTitle') }}</h2>
      <FormButton variant="icon" class="sd-dialog-close" :aria-label="t('watermark.closeAriaLabel')" @click="close">
        <Icon id="close" :size="16" />
      </FormButton>
    </header>
    <div class="sd-watermark__body">
      <div class="sd-watermark__settings">
        <fieldset class="sd-watermark__scope" :disabled="busy">
          <legend class="sd-watermark__sr-only">{{ t('watermark.scopeLegend') }}</legend>
          <label class="sd-watermark__field">
            <span>{{ t('watermark.applyTo') }}</span>
            <FormNativeSelect
              :aria-label="t('watermark.applyTo')"
              :model-value="snapshot.sectionId ?? ''"
              @update:model-value="changeScope(String($event), 'section')"
            >
              <option value="">{{ t('watermark.entireDocument') }}</option>
              <option v-for="section in snapshot.sections" :key="section.id" :value="section.id">
                {{ section.label }}
              </option>
            </FormNativeSelect>
          </label>
          <label class="sd-watermark__field">
            <span>{{ t('watermark.pageType') }}</span>
            <FormNativeSelect
              :aria-label="t('watermark.pageType')"
              :model-value="snapshot.variant"
              @update:model-value="changeScope(String($event), 'variant')"
            >
              <option value="all">{{ t('watermark.pageTypeAll') }}</option>
              <option value="default">{{ t('watermark.pageTypeDefault') }}</option>
              <option value="first">{{ t('watermark.pageTypeFirst') }}</option>
              <option value="even">{{ t('watermark.pageTypeEven') }}</option>
            </FormNativeSelect>
          </label>
        </fieldset>

        <fieldset v-if="snapshot.items.length > 1" class="sd-watermark__selection" :disabled="busy">
          <legend>{{ t('watermark.selectionLegend') }}</legend>
          <div class="sd-watermark__selection-list">
            <label v-for="item in snapshot.items" :key="item.id" class="sd-watermark__check">
              <FormNativeCheckbox
                :value="item.id"
                :model-value="snapshot.selectedIds.includes(item.id)"
                @update:model-value="selectWatermark(item.id, $event)"
              />
              <span
                >{{ item.label }}<small>{{ item.locations }}</small></span
              >
            </label>
          </div>
          <FormButton :disabled="!editable" @click="model.selectWatermarks([])">
            {{ t('watermark.addWatermark') }}
          </FormButton>
          <p v-if="snapshot.selectedIds.length > 1" class="sd-watermark__notice">
            {{ t('watermark.multipleSelectedNotice', { count: snapshot.selectedIds.length }) }}
          </p>
        </fieldset>

        <p v-if="snapshot.readonlyReason" class="sd-watermark__notice">{{ snapshot.readonlyReason }}</p>
        <fieldset
          class="sd-watermark__draft"
          :class="{ 'sd-watermark__draft--text': snapshot.draft.kind === 'text' }"
          :disabled="!editable"
        >
          <legend class="sd-watermark__sr-only">{{ t('watermark.settingsLegend') }}</legend>
          <fieldset class="sd-watermark__types">
            <legend class="sd-watermark__sr-only">{{ t('watermark.typeLegend') }}</legend>
            <label
              v-for="type in types"
              :key="type.value"
              :class="{ 'is-selected': snapshot.draft.kind === type.value }"
            >
              <FormRadio
                :name="`watermark-type-${surfaceId}`"
                :value="type.value"
                :model-value="snapshot.draft.kind"
                @update:model-value="patch({ kind: type.value })"
              />
              <span>{{
                type.value === 'none' && snapshot.items.length > 1 && snapshot.selectedIds.length
                  ? t('watermark.removeSelected')
                  : type.label
              }}</span>
            </label>
          </fieldset>

          <template v-if="snapshot.draft.kind === 'text'">
            <label class="sd-watermark__field">
              <span>{{ t('watermark.textField') }}</span>
              <FormTextInput
                variant="bare"
                :aria-label="t('watermark.textAriaLabel')"
                :model-value="snapshot.draft.text"
                @input="patch({ text: ($event.target as HTMLInputElement).value })"
              />
            </label>
            <div class="sd-watermark__presets" role="group" :aria-label="t('watermark.presetsAriaLabel')">
              <FormButton
                v-for="(preset, index) in presets"
                :key="index"
                size="compact"
                @click="patch({ text: preset })"
              >
                {{ preset }}
              </FormButton>
            </div>
            <div class="sd-watermark__font-row">
              <label class="sd-watermark__field">
                <span>{{ t('watermark.font') }}</span>
                <FormNativeSelect
                  :aria-label="t('watermark.font')"
                  :model-value="snapshot.draft.fontFamily"
                  @update:model-value="patch({ fontFamily: String($event) })"
                >
                  <option v-for="font in fontOptions" :key="font.value" :value="font.value">{{ font.label }}</option>
                </FormNativeSelect>
              </label>
              <label class="sd-watermark__field sd-watermark__size">
                <span>{{ t('watermark.size') }}</span>
                <FormControlledInput
                  :aria-label="t('watermark.fontSizeAriaLabel')"
                  :list="`watermark-sizes-${surfaceId}`"
                  :value="snapshot.draft.fontSize === 'auto' ? autoSizeLabel : snapshot.draft.fontSize"
                  @change="
                    patch({
                      fontSize: isAutoSize(($event.target as HTMLInputElement).value)
                        ? 'auto'
                        : Number(($event.target as HTMLInputElement).value),
                    })
                  "
                />
                <datalist :id="`watermark-sizes-${surfaceId}`">
                  <option :value="autoSizeLabel" />
                  <option v-for="size in [24, 36, 48, 72, 96]" :key="size" :value="size" />
                </datalist>
              </label>
              <div class="sd-watermark__styles">
                <FormButton
                  variant="text"
                  :aria-label="t('watermark.bold')"
                  :aria-pressed="snapshot.draft.bold"
                  @click="patch({ bold: !snapshot.draft.bold })"
                >
                  <b>B</b>
                </FormButton>
                <FormButton
                  variant="text"
                  :aria-label="t('watermark.italic')"
                  :aria-pressed="snapshot.draft.italic"
                  @click="patch({ italic: !snapshot.draft.italic })"
                >
                  <i>I</i>
                </FormButton>
              </div>
            </div>
            <label class="sd-watermark__field sd-watermark__font-color">
              <span>{{ t('watermark.fontColor') }}</span>
              <span class="sd-watermark__color">
                <FormColorInput
                  :aria-label="t('watermark.chooseFontColor')"
                  :model-value="snapshot.draft.color"
                  @update:model-value="patch({ color: $event })"
                />
                <FormTextInput
                  variant="bare"
                  :aria-label="t('watermark.fontColor')"
                  :model-value="snapshot.draft.color"
                  spellcheck="false"
                  @input="patch({ color: ($event.target as HTMLInputElement).value })"
                />
              </span>
            </label>
          </template>

          <template v-if="snapshot.draft.kind === 'picture'">
            <div class="sd-watermark__picture">
              <img v-if="snapshot.draft.src" :src="snapshot.draft.src" :alt="t('watermark.selectedPictureAlt')" />
              <div>
                <strong>{{ snapshot.draft.pictureName || t('watermark.noPictureSelected') }}</strong
                ><small>{{ t('watermark.pictureFormats') }}</small>
              </div>
              <FormButton @click="fileInput?.open()">
                {{ snapshot.draft.pictureName ? t('watermark.replacePicture') : t('watermark.choosePicture') }}
              </FormButton>
              <FormFileInput
                ref="fileInput"
                :accept="IMAGE_PICKER_ACCEPT"
                :aria-label="t('watermark.choosePictureAriaLabel')"
                hidden
                @change="choosePicture"
              />
            </div>
            <label class="sd-watermark__field">
              <span>{{ t('watermark.scale') }}</span>
              <FormNativeSelect
                :aria-label="t('watermark.scaleAriaLabel')"
                :model-value="snapshot.draft.customSize ? 'custom' : snapshot.draft.scalePercent"
                @update:model-value="
                  patch({
                    scalePercent: $event === 'auto' ? 'auto' : (Number($event) as WatermarkDraft['scalePercent']),
                  })
                "
              >
                <option v-if="snapshot.draft.customSize" value="custom" disabled>
                  {{ t('watermark.customSizeRetained') }}
                </option>
                <option value="auto">{{ t('watermark.scaleAuto') }}</option>
                <option v-for="scale in [50, 100, 150, 200, 500]" :key="scale" :value="scale">{{ scale }}%</option>
              </FormNativeSelect>
            </label>
            <label class="sd-watermark__check"
              ><FormNativeCheckbox
                :model-value="snapshot.draft.lockAspectRatio"
                @update:model-value="patch({ lockAspectRatio: $event })"
              /><span>{{ t('watermark.preserveAspectRatio') }}</span></label
            >
            <label class="sd-watermark__check"
              ><FormNativeCheckbox
                :model-value="snapshot.draft.washout"
                @update:model-value="patch({ washout: $event })"
              /><span
                >{{ t('watermark.washout') }}<small>{{ t('watermark.washoutHint') }}</small></span
              ></label
            >
          </template>

          <div v-if="snapshot.draft.kind !== 'none'" class="sd-watermark__field sd-watermark__transparency">
            <label :for="`watermark-transparency-${surfaceId}`">{{ t('watermark.transparency') }}</label>
            <div class="sd-watermark__range">
              <FormRange
                :id="`watermark-transparency-${surfaceId}`"
                min="0"
                max="100"
                step="1"
                :aria-label="t('watermark.transparency')"
                :model-value="snapshot.draft.transparency"
                @update:model-value="patch({ transparency: $event })"
              />
              <label
                ><FormControlledInput
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  :aria-label="t('watermark.transparencyPercentAriaLabel')"
                  :value="snapshot.draft.transparency"
                  @input="patch({ transparency: Number(($event.target as HTMLInputElement).value) })"
                /><span>%</span></label
              >
            </div>
            <small>{{ t('watermark.transparencyHint') }}</small>
          </div>

          <fieldset v-if="snapshot.draft.kind !== 'none'" class="sd-watermark__orientation">
            <legend>{{ t('watermark.orientation') }}</legend>
            <label v-for="orientation in ['horizontal', 'diagonal'] as const" :key="orientation">
              <FormRadio
                :name="`watermark-orientation-${surfaceId}`"
                :value="orientation"
                :model-value="snapshot.draft.customOrientation ? null : snapshot.draft.orientation"
                @update:model-value="patch({ orientation })"
              />
              <span>{{ orientation === 'horizontal' ? t('watermark.horizontal') : t('watermark.diagonal') }}</span>
            </label>
          </fieldset>
          <p v-if="snapshot.draft.customPlacement" class="sd-watermark__notice">
            {{ t('watermark.customPlacementRetained') }}
          </p>
          <p v-if="snapshot.draft.kind === 'none'" class="sd-watermark__notice">
            {{ snapshot.selectedIds.length ? t('watermark.removeOnApplyNotice') : t('watermark.chooseTypeNotice') }}
          </p>
        </fieldset>
      </div>

      <aside
        class="sd-watermark__preview"
        :aria-label="t('watermark.previewAriaLabel')"
        :aria-busy="snapshot.phase === 'previewing'"
      >
        <h3>{{ t('watermark.previewTitle') }}</h3>
        <div class="sd-watermark__page">
          <img
            v-if="snapshot.preview"
            :src="snapshot.preview.url"
            :width="snapshot.preview.width"
            :height="snapshot.preview.height"
            :alt="t('watermark.previewAlt')"
          />
          <p v-else>
            {{
              snapshot.phase === 'loading' || snapshot.phase === 'previewing'
                ? t('watermark.previewPreparing')
                : snapshot.draft.kind === 'none'
                  ? t('watermark.previewNone')
                  : t('watermark.previewUnavailable')
            }}
          </p>
        </div>
        <p class="sd-watermark__caption">{{ t('watermark.previewCaption') }}</p>
        <p class="sd-watermark__impact">{{ snapshot.impact }}</p>
        <details v-if="snapshot.impactDetails?.length" class="sd-watermark__impact-details">
          <summary>{{ t('watermark.viewAffectedLocations', { count: snapshot.impactDetails.length }) }}</summary>
          <ul>
            <li v-for="location in snapshot.impactDetails" :key="location">{{ location }}</li>
          </ul>
        </details>
      </aside>
    </div>

    <div v-if="error || snapshot.stale" class="sd-watermark__error" role="alert">
      <p>{{ error || t('watermark.staleFallback') }}</p>
      <FormButton v-if="snapshot.stale || snapshot.error" :disabled="busy" @click="reload">
        {{ t('watermark.reviewLatest') }}
      </FormButton>
    </div>
    <footer class="sd-watermark__footer sd-dialog-footer">
      <p role="status" aria-live="polite">{{ status }}</p>
      <div class="sd-watermark__actions">
        <FormButton class="sd-dialog-secondary" @click="close">{{ t('watermark.cancel') }}</FormButton>
        <FormButton type="submit" variant="primary" class="sd-watermark__apply sd-dialog-primary" :disabled="!canApply">
          {{
            snapshot.phase === 'applying'
              ? t('watermark.applying')
              : snapshot.draft.kind === 'none'
                ? snapshot.items.length > 1
                  ? t('watermark.removeSelectedWatermark')
                  : t('watermark.removeWatermark')
                : t('watermark.applyWatermark')
          }}
        </FormButton>
      </div>
    </footer>
  </form>
</template>

<style scoped>
.sd-watermark {
  height: 640px;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  color: var(--sd-ui-text, #212121);
  font: 13px/1.4 var(--sd-ui-font-family, Arial, sans-serif);
  container-type: inline-size;
}
.sd-watermark *,
.sd-watermark *::before,
.sd-watermark *::after {
  box-sizing: border-box;
}
.sd-watermark fieldset {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
.sd-watermark button:where(:not(.sd-form-button)),
.sd-watermark input,
.sd-watermark select {
  font: inherit;
  color: inherit;
}
.sd-watermark button:where(:not(.sd-form-button)),
.sd-watermark select,
.sd-watermark input:not([type='radio'], [type='checkbox'], [type='range'], [type='file']) {
  min-height: 32px;
  border: 1px solid var(--sd-ui-border, #dbdbdb);
  border-radius: var(--sd-radius-100, 6px);
  background: var(--sd-ui-bg, #fff);
  padding: 5px 8px;
}
.sd-watermark input,
.sd-watermark select {
  min-width: 0;
  max-width: 100%;
  accent-color: var(--sd-ui-action, #1355ff);
}
.sd-watermark button:where(:not(.sd-form-button)) {
  cursor: pointer;
}
.sd-watermark button:where(:not(.sd-form-button)):hover:not(:disabled) {
  background: color-mix(in srgb, var(--sd-ui-action, #1355ff) 6%, var(--sd-ui-bg, #fff));
}
.sd-watermark :focus-visible {
  outline: 2px solid var(--sd-ui-action, #1355ff);
  outline-offset: 2px;
}
.sd-watermark button:where(:not(.sd-form-button)):disabled,
.sd-watermark fieldset:disabled {
  opacity: 0.55;
}
.sd-watermark button:where(:not(.sd-form-button)):disabled {
  cursor: not-allowed;
}
.sd-watermark__body {
  display: grid;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  align-items: start;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  padding: 16px;
}
.sd-watermark__settings {
  display: flex;
  height: 100%;
  overflow: auto;
  flex-direction: column;
  gap: 12px;
  padding: 2px 20px 12px 0;
}
.sd-watermark__settings > * {
  flex-shrink: 0;
}
.sd-watermark__scope {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 12px;
}
.sd-watermark__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.sd-watermark__field > span:first-child,
.sd-watermark legend,
.sd-watermark__field > label {
  font-size: var(--sd-ui-font-size-200, 12px);
  font-weight: 600;
}
.sd-watermark__draft {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 12px;
}
.sd-watermark__draft > * {
  grid-column: 1 / -1;
}
.sd-watermark__draft--text .sd-watermark__font-color,
.sd-watermark__draft--text .sd-watermark__transparency {
  grid-column: auto;
}
.sd-watermark__types {
  display: flex;
  padding: 3px !important;
  border: 1px solid var(--sd-ui-border, #dbdbdb) !important;
  border-radius: var(--sd-radius-200, 8px);
  background: var(--sd-ui-watermark-canvas, var(--sd-ui-watermark-segmented-bg, #f5f5f5));
  gap: 3px;
}
.sd-watermark__types label {
  flex: 1;
  position: relative;
  text-align: center;
  padding: 6px 4px;
  border-radius: var(--sd-ui-watermark-segmented-option-radius, 5px);
  cursor: pointer;
  white-space: nowrap;
}
.sd-watermark__types input {
  position: absolute;
  opacity: 0;
  width: 1px;
  height: 1px;
}
.sd-watermark__types label:has(:focus-visible) {
  outline: 2px solid var(--sd-ui-action, #1355ff);
  outline-offset: 2px;
}
.sd-watermark__types .is-selected {
  color: var(--sd-ui-action, #1355ff);
  background: var(--sd-ui-bg, #fff);
  box-shadow: var(--sd-ui-watermark-segmented-active-shadow, 0 1px 3px #00000012);
  font-weight: 600;
}
.sd-watermark__presets {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: -6px;
}
.sd-watermark__presets button {
  min-height: 26px;
  font-size: var(--sd-ui-font-size-50, 10px);
  padding: 3px 7px;
}
.sd-watermark__font-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 108px auto;
  gap: 8px;
}
.sd-watermark__styles {
  display: flex;
  gap: 4px;
  align-items: end;
}
.sd-watermark__styles button {
  min-width: 32px;
  padding: 5px;
}
.sd-watermark__styles button[aria-pressed='true'] {
  color: var(--sd-ui-action, #1355ff);
  border-color: var(--sd-ui-action, #1355ff);
}
.sd-watermark__color {
  display: flex;
  align-items: center;
  gap: 6px;
}
.sd-watermark__color input[type='color'] {
  width: 32px;
  flex-shrink: 0;
  padding: 4px;
}
.sd-watermark__color input[type='text'] {
  flex: 1;
}
.sd-watermark__range {
  display: flex;
  gap: 6px;
  align-items: center;
}
.sd-watermark__range > input {
  flex: 1;
  width: 100%;
}
.sd-watermark__range label {
  display: flex;
  align-items: center;
  gap: 4px;
}
.sd-watermark__range input[type='number'] {
  width: 60px;
}
.sd-watermark small,
.sd-watermark__caption,
.sd-watermark__notice {
  color: var(--sd-ui-text-muted, #666);
  font-size: var(--sd-ui-font-size-100, 11px);
  font-weight: 400;
}
.sd-watermark small {
  display: block;
}
.sd-watermark__orientation {
  display: flex;
  gap: 12px;
}
.sd-watermark__orientation legend {
  margin-bottom: 6px;
}
.sd-watermark__orientation label {
  display: flex;
  gap: 6px;
  align-items: center;
  flex: 1;
  border: 1px solid var(--sd-ui-border, #dbdbdb);
  border-radius: var(--sd-radius-100, 6px);
  padding: 6px 8px;
}
.sd-watermark__check {
  display: flex;
  gap: 8px;
  align-items: start;
}
.sd-watermark__check input {
  margin-top: 3px;
}
.sd-watermark__selection-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 112px;
  overflow: auto;
}
.sd-watermark__selection legend {
  margin-bottom: 8px;
}
.sd-watermark__selection button {
  margin-top: 8px;
}
.sd-watermark__selection .sd-watermark__notice {
  margin-top: 8px;
}
.sd-watermark__picture {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border: 1px solid var(--sd-ui-border, #dbdbdb);
  border-radius: var(--sd-radius-100, 6px);
}
.sd-watermark__picture img {
  width: 48px;
  height: 48px;
  object-fit: contain;
}
.sd-watermark__picture > div {
  flex: 1;
  min-width: 100px;
  overflow-wrap: anywhere;
}
.sd-watermark__picture strong {
  font-size: var(--sd-ui-font-size-200, 12px);
  font-weight: 500;
}
.sd-watermark__preview {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  padding: 2px 0 12px 20px;
  border-left: 1px solid var(--sd-ui-border, #dbdbdb);
  min-width: 0;
}
.sd-watermark__preview h3 {
  font-size: var(--sd-ui-font-size-200, 12px);
  font-weight: 600;
  margin: 0 0 12px;
}
.sd-watermark__page {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  min-height: 0;
  max-height: 340px;
  /* Keep fractional image edges inside WebKit's integer-rounded overflow clip. */
  padding: 1px;
  background: var(--sd-ui-watermark-canvas, var(--sd-color-gray-50, #fafafa));
  border: 1px solid var(--sd-ui-border, #dbdbdb);
  overflow: hidden;
}
.sd-watermark__page img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.sd-watermark__page p {
  padding: 16px;
  color: var(--sd-ui-text-muted, #666);
  font-size: var(--sd-ui-font-size-200, 12px);
}
.sd-watermark__caption {
  text-align: center;
  margin: 8px 0 12px;
}
.sd-watermark__impact {
  font-size: var(--sd-ui-font-size-100, 11px);
  line-height: 1.6;
  margin: 0;
}
.sd-watermark__impact-details {
  flex-shrink: 0;
  margin-top: 6px;
  font-size: var(--sd-ui-font-size-100, 11px);
}
.sd-watermark__impact-details summary {
  cursor: pointer;
}
.sd-watermark__impact-details ul {
  max-height: 4.5em;
  overflow: auto;
  margin: 6px 0 0;
  padding: 0 0 2px 18px;
}
.sd-watermark__notice {
  margin: 0;
}
.sd-watermark__error {
  flex-shrink: 0;
  padding: 12px 16px;
  border-top: 1px solid var(--sd-ui-border, #dbdbdb);
  color: var(--sd-color-red-500, #ed4337);
  font-size: var(--sd-ui-font-size-300, 13px);
}
.sd-watermark__error p {
  margin: 0 0 8px;
}
.sd-watermark__footer p {
  flex: 1;
  font-size: var(--sd-ui-font-size-200, 12px);
  color: var(--sd-ui-text-muted, #666);
  margin: 0;
}
.sd-watermark__actions {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}
.sd-watermark__sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
@container (max-width: 560px) {
  .sd-watermark button,
  .sd-watermark select,
  .sd-watermark input:not([type='radio'], [type='checkbox'], [type='range'], [type='file']) {
    min-height: 40px;
  }
  .sd-watermark__types label,
  .sd-watermark__orientation label {
    min-height: 40px;
  }
  .sd-watermark__draft--text .sd-watermark__font-color,
  .sd-watermark__draft--text .sd-watermark__transparency {
    grid-column: 1 / -1;
  }
  .sd-watermark__body {
    overflow: auto;
    align-content: start;
    grid-template-columns: 1fr;
    grid-template-rows: none;
  }
  .sd-watermark__settings {
    height: auto;
    overflow: visible;
    padding-right: 0;
  }
  .sd-watermark__preview {
    display: block;
    height: auto;
    border-left: 0;
    border-top: 1px solid var(--sd-ui-border, #dbdbdb);
    padding: 20px 0;
  }
  .sd-watermark__page {
    max-width: 220px;
    margin: auto;
    min-height: 150px;
  }
  .sd-watermark__page img {
    height: auto;
  }
  .sd-watermark__footer {
    flex-wrap: wrap;
  }
  .sd-watermark__actions {
    margin-left: auto;
  }
}
</style>
