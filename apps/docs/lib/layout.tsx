import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: <span className='sd-sidebar-title'>Documentation</span>,
      url: '/',
      transparentMode: 'none',
    },
  };
}
