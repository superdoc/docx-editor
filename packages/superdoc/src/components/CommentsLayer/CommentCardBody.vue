<script lang="ts">
let bodyCount = 0;
</script>

<script setup lang="ts">
import type { ComponentPublicInstance, PropType } from 'vue';
import FormButton from '@superdoc/common/components/ui/FormButton.vue';
import { useSuperDocI18n } from '../../composables/use-superdoc-i18n.js';
import { useUiLang } from '../../composables/use-ui-lang.js';
import { isFiniteNumber } from '../../helpers/is-finite-number.js';
import { trackedChangeCardSummary, trackedChangeLabelText } from './tracked-change-review-text.js';
import type { TrackedChangeDetailLine } from './comment-params';
import type { CommentModel } from './use-comment';

type BodyRef = (el: Element | ComponentPublicInstance | null) => void;

const props = defineProps({
  comment: {
    type: Object as PropType<CommentModel>,
    required: true,
  },
  html: {
    type: String as PropType<string | undefined>,
    default: undefined,
  },
  editing: {
    type: Boolean,
    default: false,
  },
  bodyClass: {
    type: Object as PropType<Record<string, boolean> | undefined>,
    default: undefined,
  },
  bodyRef: {
    type: Function as PropType<BodyRef | undefined>,
    default: undefined,
  },
  overflowToggle: {
    type: String as PropType<'more' | 'less' | null>,
    default: null,
  },
});

const emit = defineEmits(['toggle-overflow']);
const i18n = useSuperDocI18n();
const { t } = i18n;
const uiLang = useUiLang();
const bodyId = `sd-comment-body-${++bodyCount}`;

const TRACKED_CHANGE_PREVIEW_MAX_PX = 90;

const trackedChangeImagePreviewStyle = (preview: CommentModel['trackedChangeImagePreview']) => {
  const width = isFiniteNumber(preview?.width) ? preview.width : null;
  const height = isFiniteNumber(preview?.height) ? preview.height : null;
  if (!width || !height || width <= 0 || height <= 0) return {};
  const scale = Math.min(TRACKED_CHANGE_PREVIEW_MAX_PX / width, TRACKED_CHANGE_PREVIEW_MAX_PX / height, 1);
  return {
    width: `${Math.max(1, Math.round(width * scale))}px`,
    height: `${Math.max(1, Math.round(height * scale))}px`,
  };
};

const trackedChangeLabel = () =>
  trackedChangeLabelText(i18n, props.comment.trackedChangeLabelMessage, props.comment.trackedChangeLabel);
const detailLineLabelFor = (line: TrackedChangeDetailLine) =>
  trackedChangeLabelText(i18n, line.labelMessage, line.label);
</script>

<template>
  <div class="card-section comment-body sd-comment-card-body">
    <div
      v-if="comment.trackedChange"
      class="tracked-change"
      :class="bodyClass"
      :data-track-change-semantic-color-key="comment.semanticColorKey ?? undefined"
      :id="bodyId"
      :ref="bodyRef"
    >
      <div v-if="comment.trackedChangeLabel">
        <span
          class="change-type tracked-change-label"
          :lang="trackedChangeLabel()?.documentText ? uiLang.documentText : undefined"
          >{{ trackedChangeLabel()?.text }}</span
        >
        <div
          v-if="comment.trackedChangeDetailLines && comment.trackedChangeDetailLines.length"
          class="tracked-change-detail-lines"
        >
          <div
            v-for="(line, lineIndex) in comment.trackedChangeDetailLines"
            :key="lineIndex"
            class="tracked-change-detail-line"
          >
            <span v-if="line.excerpt" class="tracked-change-text" :lang="uiLang.documentText">"{{ line.excerpt }}"</span
            ><span v-if="line.excerpt" class="change-type"> — </span
            ><span
              class="change-type"
              :lang="detailLineLabelFor(line)?.documentText ? uiLang.documentText : undefined"
              >{{ detailLineLabelFor(line)?.text }}</span
            >
          </div>
        </div>
      </div>
      <div v-else-if="trackedChangeCardSummary(i18n, comment)">
        <span
          v-for="(part, partIndex) in trackedChangeCardSummary(i18n, comment)"
          :key="partIndex"
          :class="part.className"
          :lang="part.documentText ? uiLang.documentText : undefined"
          >{{ part.text }}</span
        >
      </div>
      <div
        v-if="comment.trackedChangeImagePreview?.src"
        class="tracked-change-image-preview"
        :data-track-change-image-preview-role="comment.trackedChangeImagePreview.role ?? undefined"
      >
        <img
          class="tracked-change-image-preview__image"
          :src="comment.trackedChangeImagePreview.src"
          :alt="comment.trackedChangeImagePreview.alt || t('trackChanges.imagePreviewAlt')"
          :lang="comment.trackedChangeImagePreview.alt ? uiLang.documentText : undefined"
          :style="trackedChangeImagePreviewStyle(comment.trackedChangeImagePreview)"
          loading="lazy"
          decoding="async"
        />
      </div>
    </div>
    <slot v-else-if="editing" />
    <div
      v-else
      class="comment"
      :id="bodyId"
      :lang="uiLang.documentText"
      :class="bodyClass"
      :ref="bodyRef"
      v-html="html"
    ></div>
    <FormButton
      v-if="overflowToggle && !editing"
      variant="text"
      class="show-more-toggle"
      :aria-expanded="overflowToggle === 'less' ? 'true' : 'false'"
      :aria-controls="bodyId"
      @click.stop.prevent="emit('toggle-overflow')"
    >
      {{ overflowToggle === 'more' ? t('comments.showMore') : t('comments.showLess') }}
    </FormButton>
  </div>
</template>

<style scoped>
.comment {
  font-size: var(--sd-ui-comments-body-size, 14px);
  line-height: 1.5;
  white-space: pre-wrap;
  color: var(--sd-ui-comments-body-text, #212121);
  margin: 4px 0 0 0;
}
.comment :deep(p) {
  margin: 0;
}
.comment :deep(a) {
  color: var(--sd-ui-action, #1354ff);
  text-decoration: underline;
}

.tracked-change {
  font-size: var(--sd-ui-comments-body-size, 14px);
  line-height: 1.5;
  color: var(--sd-ui-comments-body-text, #212121);
  margin: 4px 0 0 0;
}
.change-type {
  color: var(--sd-ui-comments-body-text, #212121);
}
.tracked-change-text {
  color: var(--sd-ui-comments-body-text, #212121);
  white-space: pre-wrap;
}
.tracked-change-text.is-deleted {
  color: var(--sd-ui-comments-delete-text, #cb0e47);
}
.tracked-change-text.is-inserted {
  color: var(--sd-ui-comments-insert-text, #1d69df);
  font-weight: 500;
}
.tracked-change[data-track-change-semantic-color-key='move-from'] .tracked-change-text.is-deleted {
  color: var(--sd-ui-comments-move-from-text, #00803b);
}
.tracked-change[data-track-change-semantic-color-key='move-to'] .tracked-change-text.is-inserted {
  color: var(--sd-ui-comments-move-to-text, #00803b);
}
.tracked-change-detail-lines {
  margin-top: 4px;
}
.tracked-change-detail-line {
  font-size: var(--sd-ui-comments-detail-size, 12px);
  line-height: 1.4;
}
.tracked-change-image-preview {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-top: 6px;
  padding: 2px;
  border: 1px solid var(--sd-ui-comments-border, #dadce0);
  background: var(--sd-ui-comments-bg, #fff);
  max-width: 96px;
  max-height: 96px;
}
.tracked-change-image-preview__image {
  display: block;
  width: auto;
  height: auto;
  max-width: 90px;
  max-height: 90px;
  object-fit: contain;
}

.comment.is-truncated,
.tracked-change.is-truncated {
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  max-height: 4.5em;
  overflow: hidden;
}
.comment.is-scrollable,
.tracked-change.is-scrollable {
  max-height: 220px;
  overflow-y: auto;
  padding-right: 4px;
}
.show-more-toggle {
  display: block;
  padding: 3px 0;
  font: inherit;
  text-align: left;
  font-size: var(--sd-ui-comments-show-more-size, 12px);
  color: var(--sd-ui-action, #1355ff);
  cursor: pointer;
  font-weight: 500;
  margin-top: 1px;
  user-select: none;
}
.show-more-toggle:hover {
  text-decoration: underline;
}
.show-more-toggle:focus-visible {
  outline: 2px solid var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff));
  outline-offset: 2px;
}
</style>
