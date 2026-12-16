import asyncio
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

import superdoc.presets.core as core_module  # noqa: E402
import superdoc.tools_api as tools_api  # noqa: E402
from superdoc import SuperDocError, create_agent_toolkit, define_action, register_preset, unregister_preset  # noqa: E402

PROVIDERS = ('openai', 'anthropic', 'vercel', 'generic')
UNADVERTISED_CANDIDATES = (
    'superdoc_execute_code',
    'agent_apply',
    'agent_verify',
    'agent_operation',
    'superdoc_api_call',
    'not_a_tool',
)


def _tool(provider, name):
    if provider == 'openai':
        return {'type': 'function', 'function': {'name': name, 'parameters': {'type': 'object'}}}
    return {'name': name, 'parameters': {'type': 'object'}}


def _names(tools):
    return [(tool.get('function') or tool)['name'] for tool in tools]


class _RecordingPreset:
    def __init__(self, preset_id, base_tools, supports_execute_code=True):
        self.id = preset_id
        self.description = 'fake'
        self.supports_cache_control = True
        self.base_tools = base_tools
        self.supports_execute_code = supports_execute_code
        self.dispatched = []
        self.tool_kwargs = []

    def get_tools(self, provider, *, cache=False, **kwargs):
        self.tool_kwargs.append(kwargs)
        names = list(self.base_tools)
        if kwargs.get('allow_execute_code') and self.supports_execute_code:
            names.append('superdoc_execute_code')
        return {'tools': [_tool(provider, name) for name in names], 'cacheStrategy': 'disabled'}

    def get_catalog(self):
        return {'tools': []}

    def get_system_prompt(self, **_kwargs):
        return 'PROMPT'

    def get_mcp_prompt(self):
        return 'MCP'

    def dispatch(self, document_handle, tool_name, args=None, invoke_options=None, **_policy):
        self.dispatched.append((tool_name, args))
        return {'ran': tool_name}

    async def dispatch_async(self, document_handle, tool_name, args=None, invoke_options=None, **_policy):
        return self.dispatch(document_handle, tool_name, args, invoke_options)


FAKE_PRESETS = {
    'core': ('superdoc_inspect', 'superdoc_perform_action'),
    'legacy': ('superdoc_search', 'superdoc_edit'),
}


def _install(monkeypatch, preset):
    monkeypatch.setattr(tools_api, 'get_preset', lambda preset_id=None: preset)


def _assert_refused(error, tool_name, preset_id, advertised):
    assert error.code == 'TOOL_DISPATCH_NOT_FOUND'
    assert error.details == {
        'toolName': tool_name,
        'preset': preset_id,
        'availableTools': advertised,
        'reason': 'not-advertised',
    }


@pytest.mark.parametrize('provider', PROVIDERS)
@pytest.mark.parametrize('preset_id', sorted(FAKE_PRESETS))
def test_toolkit_refuses_every_unadvertised_tool(monkeypatch, preset_id, provider):
    preset = _RecordingPreset(preset_id, FAKE_PRESETS[preset_id])
    _install(monkeypatch, preset)
    kit = create_agent_toolkit({'provider': provider, 'preset': preset_id})
    advertised = _names(kit['tools'])
    for tool_name in UNADVERTISED_CANDIDATES:
        if tool_name in advertised:
            continue
        with pytest.raises(SuperDocError) as sync_error:
            kit['dispatch'](object(), tool_name, {'code': 'return 1'})
        _assert_refused(sync_error.value, tool_name, preset_id, advertised)
        with pytest.raises(SuperDocError) as async_error:
            asyncio.run(kit['dispatch_async'](object(), tool_name, {'code': 'return 1'}))
        _assert_refused(async_error.value, tool_name, preset_id, advertised)
    assert preset.dispatched == []
    assert kit['dispatch'](object(), advertised[0], {}) == {'ran': advertised[0]}


def test_real_legacy_toolkit_refuses_unadvertised_tools():
    kit = create_agent_toolkit({'provider': 'generic', 'preset': 'legacy'})
    advertised = _names(kit['tools'])
    assert 'superdoc_execute_code' not in advertised
    for tool_name in ('superdoc_execute_code', 'agent_apply'):
        with pytest.raises(SuperDocError) as error:
            kit['dispatch'](object(), tool_name, {})
        _assert_refused(error.value, tool_name, 'legacy', advertised)


@pytest.fixture
def fake_base():
    base = _RecordingPreset('toolkit-surface-fake-base', FAKE_PRESETS['core'])
    register_preset(base)
    yield base
    unregister_preset(base.id)


def _note_action():
    return define_action(
        name='demo.note',
        description='Add a note paragraph.',
        steps=[{'action': 'insert_paragraphs', 'args': {'texts': ['note']}}],
    )


def test_custom_actions_toolkit_refuses_unadvertised_tools(fake_base):
    kit = create_agent_toolkit({'provider': 'openai', 'base': fake_base.id, 'actions': [_note_action()]})
    advertised = _names(kit['tools'])
    for tool_name in UNADVERTISED_CANDIDATES:
        with pytest.raises(SuperDocError) as error:
            kit['dispatch'](object(), tool_name, {'code': 'return 1'})
        _assert_refused(error.value, tool_name, 'custom_superdoc_preset', advertised)
    assert fake_base.dispatched == []


def test_custom_actions_toolkit_keeps_execute_code_behind_the_opt_in(fake_base):
    kit = create_agent_toolkit({
        'provider': 'openai', 'base': fake_base.id, 'actions': [_note_action()], 'allowExecuteCode': True,
    })
    assert 'superdoc_execute_code' in _names(kit['tools'])
    assert fake_base.tool_kwargs[-1] == {'allow_execute_code': True}
    assert kit['dispatch'](object(), 'superdoc_execute_code', {'code': 'return 1'}) == {
        'ran': 'superdoc_execute_code',
    }


@pytest.mark.parametrize('key', ['allowExecuteCode', 'allow_execute_code'])
def test_allow_execute_code_advertises_and_dispatches(monkeypatch, key):
    preset = _RecordingPreset('core', FAKE_PRESETS['core'])
    _install(monkeypatch, preset)
    kit = create_agent_toolkit({'provider': 'anthropic', 'preset': 'core', key: True})
    assert preset.tool_kwargs == [{'allow_execute_code': True}]
    assert _names(kit['tools'])[-1] == 'superdoc_execute_code'
    assert kit['dispatch'](object(), 'superdoc_execute_code', {'code': 'return 1'}) == {
        'ran': 'superdoc_execute_code',
    }
    assert asyncio.run(kit['dispatch_async'](object(), 'superdoc_execute_code', {'code': 'return 1'})) == {
        'ran': 'superdoc_execute_code',
    }


@pytest.mark.parametrize('value', [None, False, 'true', 1])
def test_only_true_opts_in(monkeypatch, value):
    preset = _RecordingPreset('core', FAKE_PRESETS['core'])
    _install(monkeypatch, preset)
    kit = create_agent_toolkit({'provider': 'openai', 'preset': 'core', 'allowExecuteCode': value})
    assert preset.tool_kwargs == [{}]
    assert 'superdoc_execute_code' not in _names(kit['tools'])
    with pytest.raises(SuperDocError) as error:
        kit['dispatch'](object(), 'superdoc_execute_code', {'code': 'return 1'})
    assert error.value.details['reason'] == 'not-advertised'
    assert preset.dispatched == []


def test_opt_in_fails_when_the_preset_cannot_advertise_the_tool(monkeypatch):
    _install(monkeypatch, _RecordingPreset('legacy', FAKE_PRESETS['legacy'], supports_execute_code=False))
    with pytest.raises(SuperDocError) as error:
        create_agent_toolkit({'provider': 'openai', 'preset': 'legacy', 'allowExecuteCode': True})
    assert error.value.code == 'INVALID_ARGUMENT'
    assert error.value.details == {'allowExecuteCode': True, 'preset': 'legacy'}


class _RecordingRuntime:
    def __init__(self):
        self.calls = []

    def invoke(self, operation_id, params=None, **_kwargs):
        self.calls.append((operation_id, dict(params or {})))
        return {'tools': [], 'cacheStrategy': 'disabled'}

    def dispose(self):
        pass


def test_core_get_tools_forwards_only_a_true_opt_in_to_the_host(monkeypatch):
    runtime = _RecordingRuntime()
    monkeypatch.setattr(core_module, '_stateless_runtime', lambda: runtime)
    for value in (False, 'false', 'true', 1, None):
        core_module._core_get_tools('openai', allow_execute_code=value)
    core_module._core_get_tools('openai', allow_execute_code=True)
    assert [params.get('allowExecuteCode') for _, params in runtime.calls] == [None] * 5 + [True]


class _DispatchRuntime:
    def __init__(self):
        self.calls = []

    def invoke(self, operation_id, params=None, **_kwargs):
        self.calls.append((operation_id, dict(params or {})))
        return {'result': {'ok': True}}


def _bound_document():
    from types import SimpleNamespace

    from superdoc.client import _BoundSyncRuntime

    runtime = _DispatchRuntime()
    return runtime, SimpleNamespace(_bound_runtime=_BoundSyncRuntime(runtime, 'surface-session'))


@pytest.mark.parametrize('value', [None, False, 'true', 1])
def test_standalone_dispatch_does_not_forward_a_non_true_opt_in(value):
    from superdoc import dispatch_superdoc_tool, get_preset

    runtime, document = _bound_document()
    kwargs = {} if value is None else {'allow_execute_code': value}
    dispatch_superdoc_tool(document, 'superdoc_execute_code', {'code': 'return 1'}, preset='core', **kwargs)
    get_preset('core').dispatch(document, 'superdoc_execute_code', {'code': 'return 1'}, **kwargs)
    assert [params.get('allowExecuteCode') for _, params in runtime.calls] == [None, None]


def test_standalone_dispatch_forwards_a_true_opt_in():
    from superdoc import dispatch_superdoc_tool, dispatch_superdoc_tool_async

    runtime, document = _bound_document()
    dispatch_superdoc_tool(document, 'superdoc_execute_code', {'code': 'return 1'}, preset='core',
                           allow_execute_code=True)
    asyncio.run(dispatch_superdoc_tool_async(document, 'superdoc_execute_code', {'code': 'return 1'},
                                             preset='core', allow_execute_code=True))
    assert [params.get('allowExecuteCode') for _, params in runtime.calls] == [True, True]


def test_toolkit_refuses_non_string_tool_names(monkeypatch):
    preset = _RecordingPreset('core', FAKE_PRESETS['core'])
    _install(monkeypatch, preset)
    kit = create_agent_toolkit({'provider': 'openai', 'preset': 'core'})
    for tool_name in ({'toString': None}, 42, None, ['superdoc_inspect']):
        with pytest.raises(SuperDocError) as error:
            kit['dispatch'](object(), tool_name, {})
        assert error.value.code == 'TOOL_DISPATCH_NOT_FOUND'
        assert str(error.value) == (
            'The tool name must be a string. This toolkit provides: superdoc_inspect, superdoc_perform_action.'
        )
        assert error.value.details['toolName'] is None
    assert preset.dispatched == []


def test_preset_methods_can_consume_exclusions_without_changing_later_calls(monkeypatch):
    class Preset(_RecordingPreset):
        def get_system_prompt(self, *, exclude_actions):
            return exclude_actions.pop()

        def dispatch(self, *args, exclude_actions, **kwargs):
            return exclude_actions.pop()

        async def dispatch_async(self, *args, **kwargs):
            return self.dispatch(*args, **kwargs)

    preset = Preset('copy-options', ['first_tool'])
    _install(monkeypatch, preset)
    kit = create_agent_toolkit({'provider': 'generic', 'preset': preset.id, 'excludeActions': ['edit']})
    assert kit['system_prompt'] == 'edit'
    assert kit['dispatch'](object(), 'first_tool') == 'edit'
    assert asyncio.run(kit['dispatch_async'](object(), 'first_tool')) == 'edit'
    assert kit['dispatch'](object(), 'first_tool') == 'edit'


def test_toolkit_uses_one_preset_when_the_registry_changes_during_selection(monkeypatch):
    original = _RecordingPreset('toolkit-selection', ['first_tool'])
    replacement = _RecordingPreset(original.id, ['second_tool'])
    monkeypatch.setattr(replacement, 'get_system_prompt', lambda: 'SECOND PROMPT')
    lookup = tools_api.get_preset

    def replace_after_lookup(preset_id):
        selected = lookup(preset_id)
        register_preset(replacement)
        return selected

    register_preset(original)
    try:
        monkeypatch.setattr(tools_api, 'get_preset', replace_after_lookup)
        kit = create_agent_toolkit({'provider': 'openai', 'preset': original.id})
        assert _names(kit['tools']) == ['first_tool']
        assert kit['system_prompt'] == 'PROMPT'
        kit['dispatch'](object(), 'first_tool', {})
        asyncio.run(kit['dispatch_async'](object(), 'first_tool', {}))
        assert original.dispatched == [('first_tool', {}), ('first_tool', {})]
        assert replacement.dispatched == []
    finally:
        unregister_preset(original.id)


def test_toolkit_keeps_the_preset_it_was_built_with():
    original = _RecordingPreset('toolkit-binding-probe', FAKE_PRESETS['core'])
    replacement = _RecordingPreset('toolkit-binding-probe', FAKE_PRESETS['core'])
    register_preset(original)
    try:
        kit = create_agent_toolkit({'provider': 'openai', 'preset': original.id})
        register_preset(replacement)
        kit['dispatch'](object(), 'superdoc_inspect', {})
        assert original.dispatched == [('superdoc_inspect', {})]
        assert replacement.dispatched == []
    finally:
        unregister_preset(original.id)


class _StrictPreset:
    id = 'toolkit-strict-preset'
    description = 'fake'
    supports_cache_control = True

    def get_tools(self, provider, *, cache=False, exclude_actions=None):
        return {'tools': [_tool(provider, 'superdoc_inspect')], 'cacheStrategy': 'disabled'}

    def get_catalog(self):
        return {'tools': []}

    def get_system_prompt(self, *, exclude_actions=None):
        return 'PROMPT'

    def get_mcp_prompt(self):
        return 'MCP'

    def dispatch(self, document_handle, tool_name, args=None, invoke_options=None, *, exclude_actions=None):
        return {'ran': tool_name}

    async def dispatch_async(self, document_handle, tool_name, args=None, invoke_options=None, *,
                             exclude_actions=None):
        return {'ran': tool_name}


def test_presets_without_the_option_refuse_the_opt_in_with_invalid_argument():
    from superdoc import choose_tools, dispatch_superdoc_tool, dispatch_superdoc_tool_async

    strict = _StrictPreset()
    register_preset(strict)
    try:
        attempts = (
            lambda: choose_tools({'provider': 'openai', 'preset': strict.id, 'allowExecuteCode': True}),
            lambda: create_agent_toolkit({'provider': 'openai', 'preset': strict.id, 'allowExecuteCode': True}),
            lambda: create_agent_toolkit({
                'provider': 'openai', 'base': strict.id, 'actions': [_note_action()], 'allowExecuteCode': True,
            }),
            lambda: dispatch_superdoc_tool(object(), 'superdoc_inspect', {}, preset=strict.id,
                                           allow_execute_code=True),
            lambda: asyncio.run(dispatch_superdoc_tool_async(object(), 'superdoc_inspect', {}, preset=strict.id,
                                                             allow_execute_code=True)),
        )
        for attempt in attempts:
            with pytest.raises(SuperDocError) as error:
                attempt()
            assert error.value.code == 'INVALID_ARGUMENT'
            assert error.value.details == {'allowExecuteCode': True, 'preset': strict.id}
        assert dispatch_superdoc_tool(object(), 'superdoc_inspect', {}, preset=strict.id) == {
            'ran': 'superdoc_inspect',
        }
    finally:
        unregister_preset(strict.id)


class _AdvertiseOnlyPreset(_StrictPreset):
    id = 'toolkit-advertise-only-preset'

    def get_tools(self, provider, *, cache=False, exclude_actions=None, allow_execute_code=False):
        names = ['superdoc_inspect'] + (['superdoc_execute_code'] if allow_execute_code is True else [])
        return {'tools': [_tool(provider, name) for name in names], 'cacheStrategy': 'disabled'}


@pytest.mark.parametrize('custom_actions', [False, True])
def test_toolkit_refuses_the_opt_in_when_dispatch_cannot_take_it(custom_actions):
    preset = _AdvertiseOnlyPreset()
    register_preset(preset)
    try:
        toolkit_input = {'provider': 'openai', 'preset': preset.id, 'allowExecuteCode': True}
        if custom_actions:
            toolkit_input = {**toolkit_input, 'base': preset.id, 'actions': [_note_action()]}
        with pytest.raises(SuperDocError) as error:
            create_agent_toolkit(toolkit_input)
        assert error.value.code == 'INVALID_ARGUMENT'
        assert error.value.details == {'allowExecuteCode': True, 'preset': preset.id}
    finally:
        unregister_preset(preset.id)
