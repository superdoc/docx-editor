import { composeAuthorColorResolver, fallbackAuthorColor } from '@superdoc/contracts';
import { useSuperDocInstance } from '../../composables/use-superdoc-instance';

type CommentAuthor = { name?: string | null; email?: string | null } | null | undefined;

export function useCommentAuthorColor() {
  const { proxy } = useSuperDocInstance();
  return (user: CommentAuthor): string | null => {
    const config = proxy.$superdoc?.config?.modules?.trackChanges?.authorColors;
    if (config?.enabled === false) return null;
    const author = { name: user?.name || undefined, email: user?.email || undefined };
    if (!author.name && !author.email) return null;
    return composeAuthorColorResolver(config)?.(author) ?? fallbackAuthorColor(author);
  };
}
