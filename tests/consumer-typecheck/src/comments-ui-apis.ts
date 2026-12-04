import type { Config, SuperDoc } from 'superdoc';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type AssertEqual<A, B> = Equal<A, B> extends true ? true : never;

declare const sd: SuperDoc;
declare const hostElement: HTMLElement;

type CommentsModuleConfig = Exclude<NonNullable<NonNullable<Config['modules']>['comments']>, false>;
const _readOnlyTypeOk: AssertEqual<CommentsModuleConfig['readOnly'], boolean | undefined> = true;
const _allowResolveTypeOk: AssertEqual<CommentsModuleConfig['allowResolve'], boolean | undefined> = true;
const _readOnlyConfig: Config = {
  selector: '#editor',
  modules: { comments: { readOnly: true, allowResolve: false } },
};

const _addCommentsListParamsOk: AssertEqual<Parameters<SuperDoc['addCommentsList']>, [element: HTMLElement]> = true;
const _addCommentsListReturnOk: AssertEqual<ReturnType<SuperDoc['addCommentsList']>, boolean> = true;
const _mounted: boolean = sd.addCommentsList(hostElement);
void _mounted;

const _removeCommentsListReturnOk: AssertEqual<ReturnType<SuperDoc['removeCommentsList']>, void> = true;

type ScrollOpts = {
  behavior?: ScrollBehavior;
  block?: ScrollLogicalPosition;
};
const _scrollToCommentParamsOk: AssertEqual<
  Parameters<SuperDoc['scrollToComment']>,
  [commentId: string, options?: ScrollOpts]
> = true;
const _scrollToCommentReturnOk: AssertEqual<ReturnType<SuperDoc['scrollToComment']>, boolean> = true;
const _scrolled: boolean = sd.scrollToComment('comment-1', { behavior: 'smooth', block: 'center' });
void _scrolled;
const _scrolledNoOpts: boolean = sd.scrollToComment('comment-2');
void _scrolledNoOpts;

void [
  _addCommentsListParamsOk,
  _addCommentsListReturnOk,
  _removeCommentsListReturnOk,
  _scrollToCommentParamsOk,
  _scrollToCommentReturnOk,
  _readOnlyTypeOk,
  _allowResolveTypeOk,
  _readOnlyConfig,
];
