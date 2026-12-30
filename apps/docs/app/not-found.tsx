import type { Metadata } from 'next';
import { NotFoundRecovery } from '@/components/not-found-recovery';

export const metadata: Metadata = {
  title: 'Page not found',
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return (
    <main>
      <h1>Page not found</h1>
      <NotFoundRecovery />
    </main>
  );
}
