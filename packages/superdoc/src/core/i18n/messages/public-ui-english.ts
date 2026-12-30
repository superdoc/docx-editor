import type { UiStrings } from '@superdoc/common/ui-strings';
import { colors } from '@superdoc/common/ui-strings/colors';
import { comments } from '@superdoc/common/ui-strings/comments';
import { common } from '@superdoc/common/ui-strings/common';
import { linkInput } from '@superdoc/common/ui-strings/linkInput';
import { pageNumber } from '@superdoc/common/ui-strings/pageNumber';
import { passwordPrompt } from '@superdoc/common/ui-strings/passwordPrompt';
import { search } from '@superdoc/common/ui-strings/search';
import { styles } from '@superdoc/common/ui-strings/styles';
import { toolbar } from '@superdoc/common/ui-strings/toolbar';
import { trackChanges } from '@superdoc/common/ui-strings/trackChanges';
import { watermark } from '@superdoc/common/ui-strings/watermark';

export const publicUiEnglish = {
  toolbar,
  comments,
  search,
  passwordPrompt,
  watermark,
  linkInput,
  pageNumber,
  trackChanges,
  common,
  colors,
  styles,
} satisfies Partial<UiStrings>;
