<script setup>
import Icon from './Icon.vue'

// A panel that slides in from the right over a dimmed page; clicking the dim or the close button
// emits close. Extra buttons go in the "bar" slot, before close; classes go on the panel.
defineOptions({ inheritAttrs: false })
defineProps({ open: Boolean })
const emit = defineEmits(['close'])
</script>

<template>
  <Transition name="fade">
    <div v-if="open" class="drawer-backdrop" @click="emit('close')" />
  </Transition>
  <Transition name="drawer">
    <div v-if="open" class="drawer" v-bind="$attrs">
      <div class="drawer-bar">
        <slot name="bar" />
        <button title="Close (Esc)" @click="emit('close')"><Icon name="close" /></button>
      </div>
      <slot />
    </div>
  </Transition>
</template>
