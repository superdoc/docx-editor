import { isVNode, type App, type ComponentInternalInstance, type VNode } from 'vue';
import type { VueWrapper } from '@vue/test-utils';

function rootInstance(root: VueWrapper | App | null | undefined): ComponentInternalInstance | null {
  if (!root) return null;
  if ('vm' in root) return root.vm.$;
  return root._instance;
}

export function renderedComponentFiles(root: VueWrapper | App | null | undefined): string[] {
  const files = new Set<string>();
  const visitInstance = (instance: ComponentInternalInstance) => {
    if (instance.type.__file) files.add(instance.type.__file);
    visitNode(instance.subTree);
  };
  const visitNode = (vnode: VNode) => {
    if (vnode.component) visitInstance(vnode.component);
    if (vnode.suspense?.activeBranch) visitNode(vnode.suspense.activeBranch);
    if (Array.isArray(vnode.children)) visitChildren(vnode.children);
  };
  const visitChildren = (children: readonly unknown[]) => {
    for (const child of children) {
      if (Array.isArray(child)) visitChildren(child);
      else if (isVNode(child)) visitNode(child);
    }
  };
  const instance = rootInstance(root);
  if (instance) visitInstance(instance);
  return [...files];
}
