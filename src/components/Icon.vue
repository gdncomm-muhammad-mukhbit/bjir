<script setup>
// Line icons in the same style as the app's other drawn icons (16 grid, 1.8 stroke, round ends).
const PATHS = {
  back: 'M10 3.5 5.5 8l4.5 4.5',
  chevron: 'M6 3.5 10.5 8 6 12.5',
  down: 'M3.5 6 8 10.5 12.5 6',
  reload: 'M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3',
  sun: 'M10.8 8a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0zM8 1.5V3M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1',
  moon: 'M13.5 9.5A5.5 5.5 0 1 1 6.5 2.5a4.5 4.5 0 0 0 7 7z',
  expand: 'M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9',
  close: 'M4 4l8 8M12 4l-8 8',
  plus: 'M8 3v10M3 8h10',
  code: 'M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5',
  codeblock: 'M2.5 3h11v10h-11zM6.5 6.5 5 8l1.5 1.5M9.5 6.5 11 8l-1.5 1.5',
  bullets: 'M6.5 4h7M6.5 8h7M6.5 12h7M2.75 4h.01M2.75 8h.01M2.75 12h.01',
  numbers: 'M7 4h6.5M7 8h6.5M7 12h6.5M2.5 3l1-.5V5.5M2.3 10.3a1 1 0 0 1 1.9.4c0 .6-1.9 1.4-1.9 1.9h1.9',
  link: 'M7 9a2.5 2.5 0 0 0 3.5 0l2-2A2.5 2.5 0 0 0 9 3.5l-.6.6M9 7a2.5 2.5 0 0 0-3.5 0l-2 2A2.5 2.5 0 0 0 7 12.5l.6-.6',
  quote: 'M3 3.5v9M6 5h7.5M6 8h7.5M6 11h4.5',
  minimize: 'M3.5 8h9',
  maximize: 'M4 4h8v8H4z',
  edit: 'M10.5 3 13 5.5 6 12.5H3.5V10z',
  reply: 'M6.5 4 3 7.5 6.5 11M3 7.5h6a4 4 0 0 1 4 4v.5',
}
// Drawn filled instead of as an outline.
const FILLED = new Set(['moon'])
defineProps({ name: String, size: { type: Number, default: 16 } })
</script>

<template>
  <svg class="glyph" :width="size" :height="size" viewBox="0 0 16 16"
    :fill="FILLED.has(name) ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path :d="PATHS[name]" />
  </svg>
</template>
