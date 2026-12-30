import { isObjectRecord } from '../../helpers/object-guards.js';
import { vueApiDeprecation, type WarnOnce } from '../../helpers/deprecation.js';

const isVueRenderable = (icon: unknown): boolean =>
  typeof icon === 'function' || (typeof icon === 'object' && icon !== null);

/**
 * Warns when an application's custom toolbar dropdown passes a row that only
 * renders through SuperDoc's Vue: an option `icon` that is a Vue VNode or a
 * function, or a `type: 'render'` row. SVG markup icons do not warn.
 */
export function warnAboutVueToolbarOptions(customButtons: unknown, warn: WarnOnce): void {
  if (!Array.isArray(customButtons)) return;
  for (const button of customButtons) {
    if (!isObjectRecord(button) || !Array.isArray(button.options)) continue;
    for (const option of button.options) {
      if (!isObjectRecord(option)) continue;
      if (option.type === 'render') {
        warn(
          'toolbar.customButtons.renderOption',
          vueApiDeprecation(
            "A custom toolbar dropdown row with `type: 'render'`",
            'Use `ui.toolbar.customItems` with `label` and `icon` options, or build your own toolbar with `superdoc.ui`.',
          ),
        );
      } else if (isVueRenderable(option.icon)) {
        warn(
          'toolbar.customButtons.optionIcon',
          vueApiDeprecation(
            'A custom toolbar dropdown option `icon` that is a Vue VNode or a function',
            'Use `ui.toolbar.customItems` and pass SVG markup as each option `icon` instead.',
          ),
        );
      }
    }
  }
}
