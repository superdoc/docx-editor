'use client';

import { ChevronDown } from 'lucide-react';
import { type CSSProperties, type ReactNode, useId, useState } from 'react';

type CollapsibleEditorPreviewProps = {
  children: ReactNode;
  className?: string;
  contentClassName?: string;
  defaultExpanded?: boolean;
  expandedMaxHeight?: CSSProperties['maxHeight'];
  onCollapse?: () => void;
  onExpandedChange?: (expanded: boolean) => void;
  toggleDisabled?: boolean;
};

export function CollapsibleEditorPreview({
  children,
  className = '',
  contentClassName = '',
  defaultExpanded = false,
  expandedMaxHeight,
  onCollapse,
  onExpandedChange,
  toggleDisabled = false,
}: CollapsibleEditorPreviewProps) {
  const contentId = useId();
  const [expanded, setExpanded] = useState(defaultExpanded);

  function toggle() {
    if (expanded) onCollapse?.();
    setExpanded((current) => {
      onExpandedChange?.(!current);
      return !current;
    });
  }

  return (
    <div className={`sd-editor-preview ${className}`.trim()} data-expanded={expanded}>
      <div
        className={`sd-editor-preview-content ${contentClassName}`.trim()}
        id={contentId}
        inert={!expanded}
        style={expanded && expandedMaxHeight !== undefined ? { maxHeight: expandedMaxHeight } : undefined}
      >
        {children}
      </div>
      <div className='sd-editor-preview-fade' aria-hidden='true' />
      <button
        className='sd-editor-preview-toggle'
        type='button'
        aria-controls={contentId}
        aria-expanded={expanded}
        disabled={toggleDisabled}
        onClick={toggle}
      >
        <ChevronDown aria-hidden='true' />
        {expanded ? 'Collapse' : 'Expand'}
      </button>
    </div>
  );
}
