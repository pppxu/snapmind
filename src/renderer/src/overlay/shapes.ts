export type Tool = 'rect' | 'arrow' | 'pen' | 'text' | 'mosaic'

export interface Pointer {
  x: number
  y: number
}

export interface RectShape {
  type: 'rect' | 'mosaic'
  x: number
  y: number
  w: number
  h: number
}

export interface ArrowShape {
  type: 'arrow'
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface PenShape {
  type: 'pen'
  points: Pointer[]
}

export interface TextShape {
  type: 'text'
  x: number
  y: number
  text: string
}

export type Shape =
  | { type: 'redact'; boxes: import('../../../shared/types').Rect[] }
  | RectShape
  | ArrowShape
  | PenShape
  | TextShape
