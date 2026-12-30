export type ImageResizeHandleName = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export interface ImageResizeBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ImageResizeHandleRect {
  handle: ImageResizeHandleName;
  x: number;
  y: number;
  size: number;
}

export interface ImageResizeTarget {
  key: string;
  imageId: string;
  box: ImageResizeBox | null;
  handles: readonly ImageResizeHandleRect[];
}

export interface ImageResizeTooltip {
  left: number;
  top: number;
  widthLabel: string;
  heightLabel: string;
}
