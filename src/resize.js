// Drag-to-resize for a panel edge. The width lives in a CSS variable (--<name>-w) and in
// localStorage; double-clicking the edge puts it back to the default.
// sign: 1 when dragging right widens the panel (its right edge), -1 for a left edge.
function resizer(name, def, min, max, sign) {
  const key = `width-${name}`
  const set = (px) => document.documentElement.style.setProperty(`--${name}-w`, `${px}px`)
  let width = Number(localStorage.getItem(key)) || def
  set(width)
  return {
    start(e) {
      const x0 = e.clientX
      const w0 = width
      const move = (ev) => {
        width = Math.min(max, Math.max(min, w0 + sign * (ev.clientX - x0)))
        set(width)
      }
      const up = () => {
        removeEventListener('mousemove', move)
        removeEventListener('mouseup', up)
        document.body.classList.remove('resizing')
        localStorage.setItem(key, width)
      }
      addEventListener('mousemove', move)
      addEventListener('mouseup', up)
      document.body.classList.add('resizing')
      e.preventDefault()
    },
    reset() {
      width = def
      set(width)
      localStorage.removeItem(key)
    },
  }
}

export const tabsWidth = resizer('tabs', 240, 180, 480, 1)
export const sideWidth = resizer('side', 320, 260, 640, -1)
