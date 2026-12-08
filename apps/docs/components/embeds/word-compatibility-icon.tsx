import { createElement } from 'react';
import type { IconShape } from '@/lib/word-compatibility';

export function ShapeIcon({ shapes, size = 16 }: { shapes: readonly IconShape[]; size?: number }) {
  return (
    <svg
      aria-hidden='true'
      fill='none'
      height={size}
      stroke='currentColor'
      strokeLinecap='round'
      strokeLinejoin='round'
      strokeWidth='1.4'
      viewBox='0 0 16 16'
      width={size}
    >
      {shapes.map((shape, index) => createElement(shape.tag, { key: index, ...shape.attributes }))}
    </svg>
  );
}
