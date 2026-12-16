"""Public LLM-tools API (Python SDK). Thin layer over the preset registry.

Every call here resolves a preset (defaulting to ``legacy`` for backwards
compat) and delegates to it. Mirrors ``packages/sdk/langs/node/src/tools.ts``.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional, TypedDict, cast

from .presets import (
    DEFAULT_PRESET,
    PresetDescriptor,
    ToolProvider,
    execute_code_unsupported,
    get_preset,
    list_presets,
    register_preset,
    require_execute_code_support,
    tool_name as _tool_name,
    unregister_preset,
)
from .errors import SuperDocError

__all__ = [
    'DEFAULT_PRESET',
    'ToolChooserInput',
    'ToolProvider',
    'choose_tools',
    'create_agent_toolkit',
    'dispatch_superdoc_tool',
    'dispatch_superdoc_tool_async',
    'get_preset',
    'get_mcp_prompt',
    'get_system_prompt',
    'get_tool_catalog',
    'list_presets',
    'list_tools',
    'register_preset',
    'unregister_preset',
]


class ToolChooserInput(TypedDict, total=False):
    provider: ToolProvider
    # Preset ID to load tools from. Defaults to DEFAULT_PRESET ('legacy')
    # for backwards compatibility. Use list_presets() to discover presets.
    preset: str
    # When True, applies provider-specific prompt-cache markers (Anthropic
    # ``cache_control: { type: "ephemeral" }`` on the last tool, etc).
    cache: bool
    # Action names to REMOVE from the advertised action surface (core preset:
    # the superdoc_perform_action enum/description/args shrink together).
    # Unknown names fail. Presets without an action surface ignore it.
    excludeActions: List[str]
    allowExecuteCode: bool
    allow_execute_code: bool


def get_tool_catalog(preset: Optional[str] = None) -> Dict[str, Any]:
    """Return the full tool catalog for a preset (default: legacy)."""
    return get_preset(preset).get_catalog()


def list_tools(provider: ToolProvider, preset: Optional[str] = None) -> List[Dict[str, Any]]:
    """Return the raw tool array for a provider from a preset (default: legacy).

    No cache markers applied. Use :func:`choose_tools` for cache markers and metadata.
    """
    if provider not in ('openai', 'anthropic', 'vercel', 'generic'):
        raise SuperDocError(
            'provider is required.',
            code='INVALID_ARGUMENT',
            details={'provider': provider},
        )
    result = get_preset(preset).get_tools(provider, cache=False)
    tools = result.get('tools') if isinstance(result.get('tools'), list) else []
    return cast(List[Dict[str, Any]], tools)


def _allow_execute_code(input: Dict[str, Any]) -> bool:
    value = input.get('allowExecuteCode')
    if value is None:
        value = input.get('allow_execute_code')
    return value is True


def _advertised_tool_names(tools: Any) -> List[str]:
    names: List[str] = []
    for tool in tools if isinstance(tools, list) else []:
        name = _tool_name(tool)
        if name and name not in names:
            names.append(name)
    return names


def _assert_execute_code_advertised(requested: bool, tools: Any, preset_id: str) -> None:
    if requested is True and 'superdoc_execute_code' not in _advertised_tool_names(tools):
        raise execute_code_unsupported(preset_id)


def _refuse_unadvertised(tool_name: Any, advertised: List[str], preset_id: str) -> None:
    if isinstance(tool_name, str) and tool_name in advertised:
        return
    provided = ', '.join(advertised) or 'no tools'
    message = (f'Unknown tool: {tool_name}. This toolkit provides: {provided}.' if isinstance(tool_name, str)
               else f'The tool name must be a string. This toolkit provides: {provided}.')
    raise SuperDocError(
        message,
        code='TOOL_DISPATCH_NOT_FOUND',
        details={
            'toolName': tool_name if isinstance(tool_name, str) else None,
            'preset': preset_id,
            'availableTools': list(advertised),
            'reason': 'not-advertised',
        },
    )


def choose_tools(input: ToolChooserInput) -> Dict[str, Any]:
    """Select tools for a specific provider from a preset.

    Example::

        # Default — legacy preset.
        result = choose_tools({'provider': 'openai'})

        # Pick a specific preset.
        result = choose_tools({'provider': 'anthropic', 'preset': 'legacy', 'cache': True})
    """
    provider = _require_provider(input.get('provider'))
    preset = get_preset(input.get('preset'))
    options = cast(Dict[str, Any], input)
    return _choose_preset_tools(
        preset, provider, cache=bool(input.get('cache')),
        exclude_actions=options.get('excludeActions') or options.get('exclude_actions'),
        allow_execute_code=_allow_execute_code(options),
    )


def _require_provider(provider: Any) -> ToolProvider:
    if provider not in ('openai', 'anthropic', 'vercel', 'generic'):
        raise SuperDocError('provider is required.', code='INVALID_ARGUMENT', details={'provider': provider})
    return cast(ToolProvider, provider)


def _choose_preset_tools(
    preset: PresetDescriptor,
    provider: ToolProvider,
    *,
    cache: bool,
    exclude_actions: Optional[List[str]],
    allow_execute_code: bool,
) -> Dict[str, Any]:
    # Core-preset exclusion knobs (Node parity: chooseTools({excludeActions,...})).
    # Only forwarded when provided so third-party preset descriptors whose
    # get_tools() lacks the kwargs keep working unchanged.
    extra_kwargs: Dict[str, Any] = {}
    if exclude_actions:
        extra_kwargs['exclude_actions'] = list(exclude_actions)
    if allow_execute_code:
        require_execute_code_support(preset.get_tools, preset.id)
        extra_kwargs['allow_execute_code'] = True
    result = preset.get_tools(provider, cache=cache, **extra_kwargs)
    tools = result.get('tools') if isinstance(result.get('tools'), list) else []
    _assert_execute_code_advertised(allow_execute_code, tools, preset.id)
    cache_strategy = result.get('cacheStrategy', 'disabled')

    return {
        'tools': tools,
        'meta': {
            'provider': provider,
            'preset': preset.id,
            'toolCount': len(tools),
            'cacheStrategy': cache_strategy,
        },
    }


def dispatch_superdoc_tool(
    document_handle: Any,
    tool_name: str,
    args: Optional[Dict[str, Any]] = None,
    invoke_options: Optional[Dict[str, Any]] = None,
    *,
    preset: Optional[str] = None,
    exclude_actions: Optional[List[str]] = None,
    allow_execute_code: bool = False,
) -> Any:
    """Dispatch a tool call against a bound document handle.

    ``preset`` selects the LLM-tools preset (defaults to :data:`DEFAULT_PRESET`,
    currently ``'legacy'``). Pass ``preset='core'`` to route through the
    actions-only core LLM surface proxied to the Node SDK over the CLI.

    ``exclude_actions`` mirrors :func:`choose_tools`: pass the SAME exclusions
    so the dispatch guard refuses actions the narrowed tool surface cannot
    call (core preset; legacy ignores it).

    The handle injects session targeting automatically; arguments should not
    contain ``doc`` or ``sessionId`` — those are stripped if present.
    """
    descriptor = get_preset(preset)
    extra = {}
    if allow_execute_code is True:
        require_execute_code_support(descriptor.dispatch, descriptor.id)
        extra['allow_execute_code'] = True
    return descriptor.dispatch(
        document_handle, tool_name, args, invoke_options,
        exclude_actions=list(exclude_actions) if exclude_actions else None, **extra,
    )


async def dispatch_superdoc_tool_async(
    document_handle: Any,
    tool_name: str,
    args: Optional[Dict[str, Any]] = None,
    invoke_options: Optional[Dict[str, Any]] = None,
    *,
    preset: Optional[str] = None,
    exclude_actions: Optional[List[str]] = None,
    allow_execute_code: bool = False,
) -> Any:
    """Async version of :func:`dispatch_superdoc_tool`."""
    descriptor = get_preset(preset)
    extra = {}
    if allow_execute_code is True:
        require_execute_code_support(descriptor.dispatch_async, descriptor.id)
        extra['allow_execute_code'] = True
    return await descriptor.dispatch_async(
        document_handle, tool_name, args, invoke_options,
        exclude_actions=list(exclude_actions) if exclude_actions else None, **extra,
    )


def create_agent_toolkit(
    input: Dict[str, Any],
) -> Dict[str, Any]:
    """One-call agent surface: tools, system prompt, and pre-bound dispatchers
    that are coherent BY CONSTRUCTION — the same preset and ``excludeActions``
    apply to all three, so an action can never linger in the system prompt
    after being excluded from the tool array (or vice versa).

    Mirrors the Node SDK's ``createAgentToolkit``. Returns a dict with
    ``tools``, ``meta``, ``system_prompt``, ``dispatch`` and
    ``dispatch_async`` (both pre-bound to the preset + exclusions). Both
    dispatchers accept only the tool names in ``tools`` and refuse any other
    name with ``TOOL_DISPATCH_NOT_FOUND``. ``superdoc_execute_code`` is in
    ``tools`` only when ``allowExecuteCode`` is True (core preset).

    The legacy preset ignores exclusion options everywhere (it has no action
    surface); passing ``excludeActions`` with ``preset='legacy'`` is a no-op.
    """
    provider = _require_provider(input.get('provider'))
    preset_arg = input.get('preset')
    exclude_actions = list(input.get('excludeActions') or input.get('exclude_actions') or []) or None

    allow_execute_code = _allow_execute_code(input)

    # One-call custom-actions path: hand your actions to the toolkit and use it.
    # Build an ephemeral extended/composed preset over `base` (default 'core')
    # and drive it directly — no register_preset, no preset id to thread through
    # dispatch. Advanced callers can still extend_preset/compose_preset + preset.
    actions = input.get('actions') or []
    include_core = input.get('includeCoreActions')
    if include_core is None:
        include_core = input.get('include_core_actions')
    if actions or include_core is not None:
        from .presets.custom import extend_preset, compose_preset  # lazy: avoid import cycle
        # `preset` doubles as the base to extend here; `base` wins if both given.
        base_arg = input.get('base')
        base_id = base_arg if base_arg is not None else (preset_arg if preset_arg is not None else 'core')
        if include_core is not None:
            descriptor = compose_preset(id='custom_superdoc_preset', base_id=base_id,
                                        include_core_actions=include_core, actions=actions)
        else:
            descriptor = extend_preset(base_id, id='custom_superdoc_preset', actions=actions)
    else:
        descriptor = get_preset(preset_arg)

    chosen = _choose_preset_tools(
        descriptor, provider, cache=bool(input.get('cache')),
        exclude_actions=exclude_actions, allow_execute_code=allow_execute_code,
    )
    tools, meta = chosen['tools'], chosen['meta']
    prompt_options = {'exclude_actions': list(exclude_actions)} if exclude_actions else {}
    system_prompt = descriptor.get_system_prompt(**prompt_options)
    advertised = _advertised_tool_names(tools)
    if allow_execute_code:
        require_execute_code_support(descriptor.dispatch, descriptor.id)
        require_execute_code_support(descriptor.dispatch_async, descriptor.id)

    def dispatch_policy() -> Dict[str, Any]:
        policy: Dict[str, Any] = {'exclude_actions': list(exclude_actions) if exclude_actions else None}
        if allow_execute_code:
            policy['allow_execute_code'] = True
        return policy

    def dispatch(document_handle: Any, tool_name: str,
                 args: Optional[Dict[str, Any]] = None,
                 invoke_options: Optional[Dict[str, Any]] = None) -> Any:
        _refuse_unadvertised(tool_name, advertised, descriptor.id)
        return descriptor.dispatch(document_handle, tool_name, args, invoke_options, **dispatch_policy())

    async def dispatch_async(document_handle: Any, tool_name: str,
                             args: Optional[Dict[str, Any]] = None,
                             invoke_options: Optional[Dict[str, Any]] = None) -> Any:
        _refuse_unadvertised(tool_name, advertised, descriptor.id)
        return await descriptor.dispatch_async(document_handle, tool_name, args, invoke_options, **dispatch_policy())

    return {
        'tools': tools,
        'meta': meta,
        'system_prompt': system_prompt,
        'dispatch': dispatch,
        'dispatch_async': dispatch_async,
    }


def get_system_prompt(
    preset: Optional[str] = None,
    *,
    exclude_actions: Optional[List[str]] = None,
) -> str:
    """Read the packaged SDK system prompt (default preset: legacy).

    Includes a persona preamble suitable for embedded LLM usage. For MCP
    server instructions, use :func:`get_mcp_prompt` instead.

    ``exclude_actions`` mirrors ``choose_tools``: pass the SAME exclusions so
    the prompt stops documenting actions the narrowed tool surface cannot
    call (core preset; legacy ignores it).
    """
    if exclude_actions:
        return get_preset(preset).get_system_prompt(exclude_actions=list(exclude_actions))
    return get_preset(preset).get_system_prompt()


def get_mcp_prompt(preset: Optional[str] = None) -> str:
    """Read the packaged MCP system prompt for intent tools (default preset: legacy).

    Omits the persona preamble and includes session lifecycle instructions
    (open/save/close) suitable for MCP server ``instructions``.
    """
    return get_preset(preset).get_mcp_prompt()
