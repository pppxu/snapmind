import { createElement, type ComponentProps } from 'react'

// Let Chromium manage the keyboard, selection and top-layer popup. An explicit
// selectedcontent container lets long values ellipsize without moving the arrow.
export function Select({ children, ...props }: ComponentProps<'select'>) {
  return (
    <select {...props}>
      <button type="button">{createElement('selectedcontent')}</button>
      {children}
    </select>
  )
}
