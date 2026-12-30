import type {
  Config,
  HyperlinkActivationContext,
  HyperlinkActivationHandler,
  HyperlinkActivationResult,
  HyperlinkRenderContext,
  HyperlinkTarget,
  HyperlinksConfig,
  LinkPopoverConfig,
  LinkPopoverResolver,
  SuperDocExceptionHyperlinkPayload,
} from 'superdoc';

const onActivate: HyperlinkActivationHandler = (context: HyperlinkActivationContext): HyperlinkActivationResult => {
  const _defaultAction: 'edit' | 'navigate' = context.defaultAction;
  const _documentTarget: Promise<HyperlinkTarget | null> = context.getDocumentTarget();
  void _documentTarget;
  if (context.isAnchorLink) return { type: 'default' };
  if (context.href.startsWith('https://app.example.com/')) return { type: 'suppress' };
  return {
    type: 'render',
    render: ({ container, href, close }: HyperlinkRenderContext) => {
      container.textContent = href;
      const button = document.createElement('button');
      button.addEventListener('click', close);
      container.append(button);
      return { destroy: () => button.removeEventListener('click', close) };
    },
  };
};

const observeActivation: HyperlinkActivationHandler = (context) => {
  void context.href;
  return undefined;
};
declare const activationContext: HyperlinkActivationContext;
const _activationResult: HyperlinkActivationResult | null | undefined = observeActivation(activationContext);

const _options: HyperlinksConfig = { onActivate };
const _observerOptions: HyperlinksConfig = { onActivate: observeActivation };

const _canonical: Config = {
  selector: '#editor',
  hyperlinks: { onActivate },
  onException: (payload) => {
    if ('source' in payload) {
      const _hyperlinkError: SuperDocExceptionHyperlinkPayload = payload;
      void _hyperlinkError;
    }
  },
};

const _disabled: Config = {
  selector: '#editor',
  hyperlinks: false,
};

const legacyResolver: LinkPopoverResolver = () => ({ type: 'default' });
const _legacyOptions: LinkPopoverConfig = { popoverResolver: legacyResolver };
const _legacyActivationResult: HyperlinkActivationResult = { type: 'none' };
const _legacy: Config = {
  selector: '#editor',
  ui: { linkPopover: _legacyOptions },
  modules: { links: { popoverResolver: legacyResolver } },
};

void [_activationResult, _options, _observerOptions, _canonical, _disabled, _legacyActivationResult, _legacy];
