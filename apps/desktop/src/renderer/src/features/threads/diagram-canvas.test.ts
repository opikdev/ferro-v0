import { expect, test } from 'vitest'

import { diagramSize, zoomIn, zoomOut } from './diagram-canvas'

test('a diagram is as large as its viewBox says', () => {
  expect(diagramSize('<svg viewBox="-8 -8 640.5 320" width="100%">')).toEqual({
    width: 640.5,
    height: 320,
  })
})

test('a drawing with no size to read has none', () => {
  expect(diagramSize('<svg width="100%">')).toBeNull()
  expect(diagramSize('<svg viewBox="0 0 0 320">')).toBeNull()
})

test('zoom steps up and down between the fitted view and six times it', () => {
  expect(zoomIn(1)).toBe(1.5)
  expect(zoomOut(1.5)).toBe(1)
  expect(zoomOut(1)).toBe(1)
  expect(zoomIn(5)).toBe(6)
})
