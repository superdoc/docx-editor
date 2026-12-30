import type { DocumentApi } from 'superdoc/ui';

declare const doc: DocumentApi;
const changes = doc.trackChanges.list({ in: 'all' });
for (const change of changes.items) {
  const group = change.reviewGroup;
  if (group?.role !== 'parent') continue;
  if (group.kind !== 'comparison-hunk') continue;
  const kind: 'comparison-hunk' = group.kind;
  const groupOrigin: 'comparison-hunk' = group.groupOrigin;
  const children: readonly string[] = group.childChangeIds;
  for (const id of children) {
    const child = doc.trackChanges.get({ id });
    const childGroup = child.reviewGroup;
    const parentId: string | undefined = childGroup?.kind === 'comparison-hunk' ? childGroup.parentId : undefined;
    const receipt = doc.trackChanges.decide({ decision: 'accept', target: { kind: 'id', id: child.id } });
    const success: boolean = receipt.success;
    void [parentId, success];
  }
  for (const member of group.members) {
    const id: string = member.id;
    const type: 'insertion' | 'deletion' | 'replacement' | 'formatting' | 'move' | 'structural' = member.type;
    const rawId: string | undefined = member.sourceIds.wordIdInsert;
    void [id, type, rawId];
  }
  void [kind, groupOrigin];
}

for (const change of changes.items) {
  const group = change.reviewGroup;
  if (group?.kind !== 'section-topology') continue;
  const policy: 'atomic' = group.decisionPolicy;
  const origin: 'authored-operation' = group.groupOrigin;
  const role: 'parent' | 'child' = group.role;
  const parentId: string | undefined = group.parentId;
  const scope: readonly string[] = [change.revisionGroupId ?? change.id, ...group.childChangeIds];
  for (const member of group.members) {
    const full = doc.trackChanges.get({ id: member.id });
    const receipt = doc.trackChanges.decide({ decision: 'reject', target: { kind: 'id', id: full.id } });
    const success: boolean = receipt.success;
    void success;
  }
  void [policy, origin, role, parentId, scope];
}
