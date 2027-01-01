import { describe, it, expect, beforeEach, vi } from 'vite-plus/test';
import { mount } from '@vue/test-utils';
import { nextTick, reactive, toRaw } from 'vue';
import { PERMISSIONS } from '@superdoc/core/collaboration/permissions.js';
import { fallbackAuthorColor } from '@superdoc/contracts';

let commentsStoreStub;
let allowedPermissions;

vi.mock('@superdoc/stores/comments-store', () => ({
  useCommentsStore: () => commentsStoreStub,
}));

vi.mock('@superdoc/composables/useUiFontFamily.js', () => ({
  useUiFontFamily: () => ({ uiFontFamily: 'Test Sans' }),
}));

vi.mock('@superdoc/components/CommentsLayer/Avatar.vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    default: defineComponent({
      name: 'AvatarStub',
      props: ['user', 'color'],
      setup(props) {
        return () => h('div', { class: 'avatar-stub', 'data-color': props.color ?? undefined }, props.user?.name ?? '');
      },
    }),
  };
});

vi.mock('./CommentsDropdown.vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    default: defineComponent({
      name: 'CommentsDropdownStub',
      props: ['options'],
      emits: ['select'],
      setup(props, { slots, emit }) {
        return () =>
          h('div', { class: 'comments-dropdown-stub' }, [
            h(
              'span',
              { class: 'options-labels' },
              (props.options ?? []).map((option) =>
                h(
                  'button',
                  {
                    type: 'button',
                    disabled: option.disabled,
                    ...option.attrs,
                    onClick: () => emit('select', option.key, option),
                  },
                  option.label,
                ),
              ),
            ),
            slots.default?.({ open: false }),
          ]);
      },
    }),
  };
});

import CommentHeader from './CommentHeader.vue';
import { SUPERDOC_I18N_KEY } from '../../composables/use-superdoc-i18n.js';
import { ENGLISH_I18N, loadSuperDocI18n } from '../../core/i18n/create-i18n.js';
import { recordSurfaceText } from '../../test-support/surface-text.js';
import { TRANSLATED_LOCALES } from '../../test-support/bundled-locales.js';

const CREATED_TIME = 1767225600000;

const makeComment = (overrides = {}) => ({
  creatorId: 'alice-id',
  creatorEmail: 'shared@example.com',
  creatorName: 'Alice',
  createdTime: CREATED_TIME,
  resolvedTime: null,
  trackedChange: false,
  parentCommentId: null,
  trackedChangeParentId: null,
  origin: null,
  importedAuthor: null,
  getCommentUser: () => ({ id: 'alice-id', name: 'Alice', email: 'shared@example.com' }),
  ...overrides,
});

const mountHeader = ({
  currentUser,
  comment,
  config = { readOnly: false },
  interactionConfig,
  extraProps = {},
  i18n = ENGLISH_I18N,
  modules,
  resolvePlacement,
  role = 'editor',
  useDefaultPermissions = false,
}) => {
  const permissionResolver = vi.fn(({ permission }) => allowedPermissions.includes(permission));
  const superdoc = {
    interactionConfig,
    uiConfig: resolvePlacement ? { comments: { resolvePlacement } } : undefined,
    config: {
      role,
      isInternal: false,
      user: currentUser,
      permissionResolver: useDefaultPermissions ? undefined : permissionResolver,
      modules,
    },
  };
  const wrapper = mount(CommentHeader, {
    props: {
      config,
      comment,
      isActive: true,
      ...extraProps,
    },
    global: {
      config: {
        globalProperties: {
          $superdoc: superdoc,
        },
      },
      provide: { [SUPERDOC_I18N_KEY]: i18n },
    },
  });
  return { wrapper, permissionResolver, superdoc };
};

function record(value) {
  return JSON.stringify(value, (_key, field) => (typeof field === 'function' ? `[Function ${field.name}]` : field), 2);
}

const describePayloadField = (key, value, inputs) => {
  if (key === 'comment' && toRaw(value) === inputs.comment) return 'the comment prop';
  if (key === 'currentUser' && toRaw(value) === inputs.currentUser) return 'the configured user';
  if (key === 'superdoc' && toRaw(value) === inputs.superdoc) return 'the SuperDoc instance';
  return value;
};

const recordHeader = ({ currentUser, comment }) => {
  const { wrapper, permissionResolver, superdoc } = mountHeader({ currentUser, comment });
  const inputs = { comment, currentUser, superdoc };
  const resolverCalls = [];
  permissionResolver.mock.calls.forEach(([payload], index) => {
    const call = Object.fromEntries(
      Object.entries(payload).map(([key, value]) => [key, describePayloadField(key, value, inputs)]),
    );
    const entry = record({ ...call, returned: permissionResolver.mock.results[index].value });
    if (!resolverCalls.includes(entry)) resolverCalls.push(entry);
  });
  const actions = wrapper.findAll('[data-comment-action]').map((action) => action.attributes('data-comment-action'));
  const overflow = wrapper.find('.options-labels');
  return [
    `role: editor, isInternal: false, allowed permissions: ${allowedPermissions.join(', ')}`,
    `current user: ${record(currentUser)}`,
    `comment: ${record(comment)}`,
    '',
    `resolver calls:\n${resolverCalls.join('\n')}`,
    '',
    `actions: ${actions.join(', ') || '(none)'}`,
    `overflow options: ${
      overflow.exists()
        ? overflow
            .findAll('button')
            .map((option) => option.text())
            .join(',')
        : '(none)'
    }`,
    '',
  ].join('\n');
};

describe('CommentHeader.vue', () => {
  beforeEach(() => {
    commentsStoreStub = {
      pendingComment: null,
    };
    allowedPermissions = [PERMISSIONS.COMMENTS_DELETE_OWN];
  });

  it('renders the date of a tracked change whose time arrives as an ISO string', () => {
    const { wrapper } = mountHeader({
      currentUser: { id: 'alice-id', name: 'Alice', email: 'shared@example.com' },
      comment: makeComment({ createdTime: '2025-01-05T15:05:00', trackedChange: true }),
    });
    expect(wrapper.find('.user-timestamp').text()).toBe('3:05PM Jan 5');
  });

  it('keeps the author name unknown and the IMPORTED tag in the interface lang', async () => {
    const currentUser = { id: 'bob-id', name: 'Bob', email: 'bob@example.com' };
    const comment = makeComment({ createdTime: '2025-01-05T15:05:00', importedAuthor: { name: 'Bruno' } });
    const english = mountHeader({ currentUser, comment }).wrapper;
    const portuguese = mountHeader({ currentUser, comment, i18n: await loadSuperDocI18n({ locale: 'pt-BR' }) }).wrapper;
    const langs = (wrapper) => ({
      name: wrapper.find('.user-name').attributes('lang'),
      imported: wrapper.find('.imported-tag').attributes('lang'),
      timestamp: wrapper.find('.user-timestamp').attributes('lang'),
    });
    expect(portuguese.find('.user-timestamp').text()).toBe('15:05 5 de jan.');
    expect([langs(english), langs(portuguese)]).toEqual([
      { name: undefined, imported: undefined, timestamp: undefined },
      { name: '', imported: 'pt-BR', timestamp: undefined },
    ]);
  });

  it('does not treat same-email different-id comments as own comments', async () => {
    const recording = recordHeader({
      currentUser: { id: 'bob-id', email: 'shared@example.com', name: 'Bob' },
      comment: makeComment(),
    });

    await expect(recording).toMatchFileSnapshot('./__snapshots__/CommentHeader/same-email-different-id.txt');
  });

  it('allows the anonymous default user to edit comments created in the same session', () => {
    const { wrapper } = mountHeader({
      currentUser: { id: null, email: null, name: 'Default SuperDoc user' },
      comment: makeComment({
        creatorId: null,
        creatorEmail: null,
        creatorName: 'Default SuperDoc user',
        getCommentUser: () => ({ id: null, name: 'Default SuperDoc user', email: null }),
      }),
    });

    expect(wrapper.find('.options-labels').text()).toContain('Edit');
  });

  it('keeps the imported tag for a different actor even when emails match', () => {
    const { wrapper } = mountHeader({
      currentUser: { id: 'bob-id', email: 'shared@example.com', name: 'Bob' },
      comment: makeComment({ origin: 'word' }),
    });

    expect(wrapper.find('.imported-tag').exists()).toBe(true);
  });

  it('does not show resolve for legacy tracked-change thread members', () => {
    allowedPermissions = Object.values(PERMISSIONS);
    const { wrapper } = mountHeader({
      currentUser: { id: 'alice-id', email: 'shared@example.com', name: 'Alice' },
      comment: makeComment({
        trackedChangeParentId: 'tc-1',
        trackedChangeType: 'insert',
      }),
      config: { readOnly: false, allowResolve: true },
    });

    expect(wrapper.find('[data-comment-action="resolve"]').exists()).toBe(false);
  });

  describe('read-only review actions (SD-3164)', () => {
    beforeEach(() => {
      allowedPermissions = Object.values(PERMISSIONS);
    });

    it.each([
      ['ordinary comment', makeComment()],
      ['tracked insertion', makeComment({ trackedChange: true, trackedChangeType: 'trackInsert' })],
      ['tracked deletion', makeComment({ trackedChange: true, trackedChangeType: 'trackDelete' })],
    ])('removes every mutation control for a read-only %s', (_label, comment) => {
      const { wrapper } = mountHeader({
        currentUser: { id: 'alice-id', email: 'shared@example.com', name: 'Alice' },
        comment,
        config: { readOnly: true, allowResolve: true },
      });

      expect(wrapper.find('[data-comment-action="resolve"]').exists()).toBe(false);
      expect(wrapper.find('[data-comment-action="reject"]').exists()).toBe(false);
      expect(wrapper.find('[data-comment-action="overflow"]').exists()).toBe(false);
      expect(wrapper.find('[data-comment-reopen]').exists()).toBe(false);
    });

    it('removes reopen for a resolved read-only comment', () => {
      const { wrapper } = mountHeader({
        currentUser: { id: 'alice-id', email: 'shared@example.com', name: 'Alice' },
        comment: makeComment({ resolvedTime: Date.now() }),
        config: { readOnly: true, allowResolve: true },
        extraProps: { reopenSupported: true },
      });

      expect(wrapper.find('[data-comment-reopen]').exists()).toBe(false);
    });

    it('keeps writable capability failures visible but disabled', () => {
      const { wrapper } = mountHeader({
        currentUser: { id: 'alice-id', email: 'shared@example.com', name: 'Alice' },
        comment: makeComment({ trackedChange: true }),
        config: { readOnly: false, allowResolve: true },
        extraProps: {
          resolveDisabledReason: 'review-surface-read-only',
          rejectDisabledReason: 'review-surface-read-only',
        },
      });

      const resolve = wrapper.find('[data-comment-action="resolve"]');
      const reject = wrapper.find('[data-comment-action="reject"]');
      expect(resolve.exists()).toBe(true);
      expect(reject.exists()).toBe(true);
      expect(resolve.attributes('aria-disabled')).toBe('true');
      expect(reject.attributes('aria-disabled')).toBe('true');
    });

    it('honors allowResolve for ordinary lifecycle actions without hiding unrelated writes', () => {
      const { wrapper } = mountHeader({
        currentUser: { id: 'alice-id', email: 'shared@example.com', name: 'Alice' },
        comment: makeComment(),
        config: { readOnly: false, allowResolve: false },
      });

      expect(wrapper.find('[data-comment-action="resolve"]').exists()).toBe(false);
      expect(wrapper.find('[data-comment-action="overflow"]').exists()).toBe(true);
      expect(wrapper.find('.options-labels').text()).toContain('Edit');
      expect(wrapper.find('.options-labels').text()).toContain('Delete');
    });

    it('does not apply allowResolve to tracked-change decisions', () => {
      const { wrapper } = mountHeader({
        currentUser: { id: 'alice-id', email: 'shared@example.com', name: 'Alice' },
        comment: makeComment({ trackedChange: true }),
        config: { readOnly: false, allowResolve: false },
      });

      expect(wrapper.find('[data-comment-action="resolve"]').exists()).toBe(true);
      expect(wrapper.find('[data-comment-action="reject"]').exists()).toBe(true);
    });

    it('keeps tracked-change decisions visible when comment capability is read-only', () => {
      const { wrapper } = mountHeader({
        currentUser: { id: 'alice-id', email: 'shared@example.com', name: 'Alice' },
        comment: makeComment({ trackedChange: true }),
        config: { readOnly: true, allowResolve: false },
        interactionConfig: {
          comments: { level: 'read', readOnly: true, allowResolve: false },
          trackedChanges: { allowDecisions: true },
        },
      });

      expect(wrapper.find('[data-comment-action="resolve"]').exists()).toBe(true);
      expect(wrapper.find('[data-comment-action="reject"]').exists()).toBe(true);
    });

    it('hides tracked-change decisions without hiding writable comment actions', () => {
      const { wrapper } = mountHeader({
        currentUser: { id: 'alice-id', email: 'shared@example.com', name: 'Alice' },
        comment: makeComment({ trackedChange: true }),
        config: { readOnly: false, allowResolve: true },
        interactionConfig: {
          comments: { level: 'resolve', readOnly: false, allowResolve: true },
          trackedChanges: { allowDecisions: false },
        },
      });

      expect(wrapper.find('[data-comment-action="resolve"]').exists()).toBe(false);
      expect(wrapper.find('[data-comment-action="reject"]').exists()).toBe(false);
    });

    it('removes an already-rendered action surface when config flips to read-only', async () => {
      const config = reactive({ readOnly: false, allowResolve: true });
      const { wrapper } = mountHeader({
        currentUser: { id: 'alice-id', email: 'shared@example.com', name: 'Alice' },
        comment: makeComment(),
        config,
      });
      expect(wrapper.find('[data-comment-action="overflow"]').exists()).toBe(true);

      config.readOnly = true;
      await nextTick();

      expect(wrapper.find('[data-comment-action="resolve"]').exists()).toBe(false);
      expect(wrapper.find('[data-comment-action="overflow"]').exists()).toBe(false);
    });
  });

  describe('tracked-change own vs other permissions (SD-3845)', () => {
    const mikeLegalPermissions = [PERMISSIONS.RESOLVE_OTHER, PERMISSIONS.REJECT_OTHER];

    const otherUserTrackedChange = () =>
      makeComment({
        trackedChange: true,
        trackedChangeType: 'trackInsert',
        creatorId: 'alice-id',
        creatorEmail: 'alice@mikelegal.test',
        creatorName: 'Alice',
        getCommentUser: () => ({ id: 'alice-id', name: 'Alice', email: 'alice@mikelegal.test' }),
      });

    const ownTrackedChange = () =>
      makeComment({
        trackedChange: true,
        trackedChangeType: 'trackInsert',
      });

    it('requests OTHER permissions and shows Accept and Reject for another user tracked change', async () => {
      allowedPermissions = mikeLegalPermissions;
      const recording = recordHeader({
        currentUser: { id: 'bob-id', email: 'bob@mikelegal.test', name: 'Bob' },
        comment: otherUserTrackedChange(),
      });

      await expect(recording).toMatchFileSnapshot('./__snapshots__/CommentHeader/other-tracked-change.txt');
    });

    it('hides Accept and Reject for the current user tracked change when OWN is denied', async () => {
      allowedPermissions = mikeLegalPermissions;
      const recording = recordHeader({
        currentUser: { id: 'alice-id', email: 'shared@example.com', name: 'Alice' },
        comment: ownTrackedChange(),
      });

      await expect(recording).toMatchFileSnapshot('./__snapshots__/CommentHeader/own-tracked-change-denied.txt');
    });

    it('hides Reject for another user tracked change when REJECT_OTHER is denied', async () => {
      allowedPermissions = [PERMISSIONS.RESOLVE_OTHER];
      const recording = recordHeader({
        currentUser: { id: 'bob-id', email: 'bob@mikelegal.test', name: 'Bob' },
        comment: otherUserTrackedChange(),
      });

      await expect(recording).toMatchFileSnapshot(
        './__snapshots__/CommentHeader/other-tracked-change-reject-denied.txt',
      );
    });

    it('classifies an unattributed tracked change as OWN when both sides lack id and email', async () => {
      allowedPermissions = mikeLegalPermissions;
      const recording = recordHeader({
        currentUser: { id: null, email: null, name: 'Alice' },
        comment: makeComment({
          trackedChange: true,
          trackedChangeType: 'trackInsert',
          creatorId: null,
          creatorEmail: null,
          creatorName: null,
          getCommentUser: () => ({ id: null, name: null, email: null }),
        }),
      });

      await expect(recording).toMatchFileSnapshot('./__snapshots__/CommentHeader/unattributed-tracked-change.txt');
    });

    it('classifies a name-only imported tracked change as OWN when names match', async () => {
      allowedPermissions = mikeLegalPermissions;
      const recording = recordHeader({
        currentUser: { id: null, email: null, name: 'Alice Owner' },
        comment: makeComment({
          trackedChange: true,
          trackedChangeType: 'trackInsert',
          creatorId: null,
          creatorEmail: null,
          creatorName: 'Alice Owner',
          origin: 'word',
          importedAuthor: { name: 'Alice Owner' },
          getCommentUser: () => ({ id: null, name: 'Alice Owner', email: null }),
        }),
      });

      await expect(recording).toMatchFileSnapshot(
        './__snapshots__/CommentHeader/name-only-imported-tracked-change.txt',
      );
    });
  });

  describe('when allowResolve is omitted from a writable config', () => {
    beforeEach(() => {
      allowedPermissions = [PERMISSIONS.RESOLVE_OWN, PERMISSIONS.RESOLVE_OTHER];
    });

    it('offers resolve and emits it on click', async () => {
      const { wrapper } = mountHeader({
        currentUser: { id: 'alice-id', email: 'shared@example.com', name: 'Alice' },
        comment: makeComment(),
        config: { readOnly: false },
      });

      const resolve = wrapper.find('[data-comment-action="resolve"]');
      expect(resolve.exists()).toBe(true);
      await resolve.trigger('click');
      expect(wrapper.emitted('resolve')).toHaveLength(1);
    });
  });

  describe('Word-style card actions', () => {
    const alice = { id: 'alice-id', email: 'shared@example.com', name: 'Alice' };
    const menuItems = (wrapper) => wrapper.findAll('.options-labels button').map((item) => item.text());

    beforeEach(() => {
      allowedPermissions = Object.values(PERMISSIONS);
    });

    it.each([undefined, 'header'])('keeps Resolve in the card header with resolvePlacement %s', async (placement) => {
      const { wrapper } = mountHeader({ currentUser: alice, comment: makeComment(), resolvePlacement: placement });

      const resolve = wrapper.get('.overflow-menu > [data-comment-action="resolve"]');
      expect(resolve.attributes('aria-label')).toBe('Resolve comment');
      expect(menuItems(wrapper)).toEqual(['Edit', 'Delete']);
      await resolve.trigger('click');
      expect(wrapper.emitted('resolve')).toHaveLength(1);
    });

    it('offers Resolve thread in the card menu instead of a header button when resolvePlacement is menu', async () => {
      const { wrapper } = mountHeader({ currentUser: alice, comment: makeComment(), resolvePlacement: 'menu' });

      expect(wrapper.find('.overflow-menu > [data-comment-action="resolve"]').exists()).toBe(false);
      expect(menuItems(wrapper)).toEqual(['Edit', 'Delete', 'Resolve thread']);
      await wrapper.get('.options-labels [data-comment-action="resolve"]').trigger('click');
      expect(wrapper.emitted('resolve')).toHaveLength(1);
      expect(wrapper.emitted('overflow-select')).toBeUndefined();
    });

    it('keeps the menu Resolve thread disabled with its reason while writes are unavailable', async () => {
      const { wrapper } = mountHeader({
        currentUser: alice,
        comment: makeComment(),
        resolvePlacement: 'menu',
        extraProps: { resolveDisabledReason: 'host-state:saving', writeDisabledReason: 'host-state:saving' },
      });

      const resolve = wrapper.get('.options-labels [data-comment-action="resolve"]');
      expect(menuItems(wrapper)).toEqual(['Resolve thread']);
      expect(resolve.attributes('disabled')).toBeDefined();
      expect(resolve.attributes('data-disabled-reason')).toBe('host-state:saving');
      wrapper.findComponent({ name: 'CommentsDropdownStub' }).vm.$emit('select', 'resolve');
      expect(wrapper.emitted('resolve')).toBeUndefined();
    });

    it('leaves Resolve out of the header and the menu when allowResolve is false', () => {
      const { wrapper } = mountHeader({
        currentUser: alice,
        comment: makeComment(),
        resolvePlacement: 'menu',
        config: { readOnly: false, allowResolve: false },
      });

      expect(menuItems(wrapper)).toEqual(['Edit', 'Delete']);
      expect(wrapper.find('[data-comment-action="resolve"]').exists()).toBe(false);
    });

    it.each([undefined, 'menu'])(
      'labels the tracked-change Accept and Reject actions with resolvePlacement %s',
      (placement) => {
        const { wrapper } = mountHeader({
          currentUser: alice,
          comment: makeComment({ trackedChange: true }),
          resolvePlacement: placement,
        });

        expect(wrapper.get('[data-comment-action="resolve"]').text()).toBe('Accept');
        expect(wrapper.get('[data-comment-action="reject"]').text()).toBe('Reject');
        expect(wrapper.find('[data-comment-action="overflow"]').exists()).toBe(false);
      },
    );

    it.each([
      ['no authorColors config', undefined, fallbackAuthorColor({ name: 'Alice', email: 'shared@example.com' })],
      [
        'an authorColors override',
        { trackChanges: { authorColors: { overrides: { 'shared@example.com': '#123456' } } } },
        '#123456',
      ],
      ['authorColors turned off', { trackChanges: { authorColors: { enabled: false } } }, undefined],
    ])('colors the avatar from the author with %s', (_label, modules, color) => {
      const { wrapper } = mountHeader({ currentUser: alice, comment: makeComment(), modules });

      expect(wrapper.get('.avatar-stub').attributes('data-color')).toBe(color);
    });
  });

  describe('resolved ordinary deletion (SD-10966)', () => {
    const alice = { id: 'alice-id', email: 'shared@example.com', name: 'Alice' };
    const menuLabels = (wrapper) => wrapper.findAll('.options-labels button').map((button) => button.text());

    it.each([null, 'root'])('offers only Delete for an owned resolved row with parent %s', (parentCommentId) => {
      allowedPermissions = Object.values(PERMISSIONS);
      const { wrapper } = mountHeader({
        currentUser: alice,
        comment: makeComment({ resolvedTime: 1, parentCommentId }),
        resolvePlacement: 'menu',
      });
      expect(menuLabels(wrapper)).toEqual(['Delete']);
      expect(wrapper.find('[data-comment-action="resolve"]').exists()).toBe(false);
    });

    it.each([true, false])('uses OTHER permission for imported name-only resolved replies (allowed=%s)', (allowed) => {
      allowedPermissions = allowed ? [PERMISSIONS.COMMENTS_DELETE_OTHER] : [PERMISSIONS.COMMENTS_DELETE_OWN];
      const { wrapper, permissionResolver } = mountHeader({
        currentUser: { name: 'Alice' },
        comment: makeComment({
          creatorId: null,
          creatorEmail: null,
          creatorName: 'Alice',
          origin: 'word',
          importedAuthor: { name: 'Alice' },
          resolvedTime: 1,
          parentCommentId: 'root',
        }),
      });
      expect(menuLabels(wrapper)).toEqual(allowed ? ['Delete'] : []);
      expect(permissionResolver).toHaveBeenCalledWith(
        expect.objectContaining({ permission: PERMISSIONS.COMMENTS_DELETE_OTHER }),
      );
    });

    it.each([
      ['editor', true, true],
      ['editor', false, true],
      ['suggester', true, true],
      ['suggester', false, false],
      ['viewer', true, false],
      ['viewer', false, false],
    ])('preserves default %s permissions for a resolved reply (own=%s)', (role, own, allowed) => {
      const { wrapper } = mountHeader({
        currentUser: own ? alice : { id: 'bob-id', email: 'bob@example.test', name: 'Bob' },
        role,
        useDefaultPermissions: true,
        comment: makeComment({ resolvedTime: 1, parentCommentId: 'root' }),
      });
      expect(menuLabels(wrapper)).toEqual(allowed ? ['Delete'] : []);
    });

    it.each(['readOnly', 'writeDisabledReason', 'pendingComment', 'isPendingInput', 'trackedChange', 'linked'])(
      'keeps resolved Delete unavailable for %s',
      (gate) => {
        allowedPermissions = Object.values(PERMISSIONS);
        if (gate === 'pendingComment') commentsStoreStub.pendingComment = {};
        const { wrapper } = mountHeader({
          currentUser: alice,
          config: { readOnly: gate === 'readOnly' },
          comment: makeComment({
            resolvedTime: 1,
            trackedChange: gate === 'trackedChange',
            trackedChangeThreadParentId: gate === 'linked' ? 'tc' : null,
          }),
          extraProps: {
            writeDisabledReason: gate === 'writeDisabledReason' ? 'host-state:saving' : null,
            isPendingInput: gate === 'isPendingInput',
          },
        });
        expect(menuLabels(wrapper)).toEqual([]);
        expect(wrapper.find('[data-comment-action="overflow"]').exists()).toBe(false);
        expect(wrapper.find('[data-comment-action="resolve"]').exists()).toBe(false);
        expect(wrapper.find('[data-comment-action="reject"]').exists()).toBe(false);
      },
    );
  });

  describe('reopen affordance (row 864)', () => {
    beforeEach(() => {
      allowedPermissions = [PERMISSIONS.RESOLVE_OWN, PERMISSIONS.RESOLVE_OTHER];
    });

    it('exposes a reopen action for a resolved root comment when v2 reopen is supported', () => {
      const { wrapper } = mountHeader({
        currentUser: { id: 'alice-id', email: 'shared@example.com', name: 'Alice' },
        comment: makeComment({ resolvedTime: Date.now() }),
        extraProps: { reopenSupported: true },
      });
      const reopen = wrapper.get('.overflow-menu.is-visible button[data-comment-reopen]');
      expect(reopen.attributes('type')).toBe('button');
      expect(reopen.attributes('aria-label')).toBe('Reopen comment');
    });

    it('emits reopen when the affordance is clicked and not disabled', async () => {
      const { wrapper } = mountHeader({
        currentUser: { id: 'alice-id', email: 'shared@example.com', name: 'Alice' },
        comment: makeComment({ resolvedTime: Date.now() }),
        extraProps: { reopenSupported: true },
      });
      await wrapper.find('[data-comment-reopen]').trigger('click');
      expect(wrapper.emitted('reopen')).toBeTruthy();
    });

    it('does not show reopen for unresolved comments and keeps resolve/delete behavior', () => {
      const { wrapper } = mountHeader({
        currentUser: { id: 'alice-id', email: 'shared@example.com', name: 'Alice' },
        comment: makeComment({ resolvedTime: null }),
        extraProps: { reopenSupported: true },
      });
      expect(wrapper.find('[data-comment-reopen]').exists()).toBe(false);
      expect(wrapper.html()).toContain('overflow-menu');
    });

    it('does not show reopen when reopen is not supported (v1)', () => {
      const { wrapper } = mountHeader({
        currentUser: { id: 'alice-id', email: 'shared@example.com', name: 'Alice' },
        comment: makeComment({ resolvedTime: Date.now() }),
        extraProps: { reopenSupported: false },
      });
      expect(wrapper.find('[data-comment-reopen]').exists()).toBe(false);
    });

    it('does not show reopen for resolved replies', () => {
      const { wrapper } = mountHeader({
        currentUser: { id: 'alice-id', email: 'shared@example.com', name: 'Alice' },
        comment: makeComment({ resolvedTime: Date.now(), parentCommentId: 'root-1' }),
        extraProps: { reopenSupported: true },
      });
      expect(wrapper.find('[data-comment-reopen]').exists()).toBe(false);
    });

    it('does not show reopen for legacy tracked-change thread members', () => {
      const { wrapper } = mountHeader({
        currentUser: { id: 'alice-id', email: 'shared@example.com', name: 'Alice' },
        comment: makeComment({
          resolvedTime: Date.now(),
          trackedChangeParentId: 'tc-1',
          trackedChangeType: 'insert',
        }),
        extraProps: { reopenSupported: true },
      });
      expect(wrapper.find('[data-comment-reopen]').exists()).toBe(false);
    });

    it('renders reopen disabled and does not emit when a disabled reason is set', async () => {
      const { wrapper } = mountHeader({
        currentUser: { id: 'alice-id', email: 'shared@example.com', name: 'Alice' },
        comment: makeComment({ resolvedTime: Date.now() }),
        extraProps: { reopenSupported: true, reopenDisabledReason: 'author-required' },
      });
      const reopen = wrapper.find('[data-comment-reopen]');
      expect(reopen.exists()).toBe(true);
      expect(reopen.classes()).toContain('sd-is-disabled');
      await reopen.trigger('click');
      expect(wrapper.emitted('reopen')).toBeFalsy();
    });
  });

  describe('locale', () => {
    const otherUser = { id: 'bob-id', email: 'bob@example.com', name: 'Bob' };
    const owner = { id: 'alice-id', name: 'Alice', email: 'shared@example.com' };

    it('makes the accept and reject actions native buttons', () => {
      allowedPermissions = [PERMISSIONS.RESOLVE_OTHER, PERMISSIONS.REJECT_OTHER];
      const { wrapper } = mountHeader({ currentUser: otherUser, comment: makeComment({ trackedChange: true }) });
      for (const action of ['resolve', 'reject']) {
        const element = wrapper.find(`[data-comment-action="${action}"]`).element;
        expect(element instanceof HTMLButtonElement && element.type).toBe('button');
      }
    });

    const LOCAL_TIME = new Date(2026, 0, 5, 15, 5).getTime();

    const SCENARIOS = [
      {
        name: 'tracked-change-from-another-user',
        permissions: [PERMISSIONS.RESOLVE_OTHER, PERMISSIONS.REJECT_OTHER],
        currentUser: otherUser,
        comment: () => makeComment({ trackedChange: true, createdTime: LOCAL_TIME }),
      },
      {
        name: 'own-comment',
        permissions: [PERMISSIONS.RESOLVE_OWN, PERMISSIONS.COMMENTS_DELETE_OWN],
        currentUser: owner,
        comment: () => makeComment({ createdTime: LOCAL_TIME }),
      },
      {
        name: 'imported-comment',
        permissions: [PERMISSIONS.RESOLVE_OTHER],
        currentUser: otherUser,
        comment: () => makeComment({ origin: 'word', createdTime: LOCAL_TIME }),
      },
    ];

    it.each(SCENARIOS.flatMap((scenario) => ['en', ...TRANSLATED_LOCALES].map((locale) => ({ ...scenario, locale }))))(
      'records the $name header in $locale',
      async ({ name, permissions, currentUser, comment, locale }) => {
        allowedPermissions = permissions;
        const i18n = locale === 'en' ? ENGLISH_I18N : await loadSuperDocI18n({ locale });
        const { wrapper } = mountHeader({ currentUser, comment: comment(), i18n });
        await expect(recordSurfaceText(wrapper.element)).toMatchFileSnapshot(
          `./__snapshots__/CommentHeader/locale/${name}.${locale}.txt`,
        );
      },
    );
  });
});
