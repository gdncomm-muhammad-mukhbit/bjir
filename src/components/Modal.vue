<script setup>
import Icon from './Icon.vue'

// The dialog frame: backdrop, title, close button and Esc, with the actions in the foot slot.
// Attributes (class, listeners) go on the dialog box itself.
defineOptions({ inheritAttrs: false })
defineProps({ title: String })
const emit = defineEmits(['close'])
</script>

<template>
  <Teleport to="body">
    <div class="modal-backdrop" @mousedown.self="emit('close')">
      <div class="modal" role="dialog" v-bind="$attrs" @keydown.esc.stop="emit('close')">
        <div class="modal-head">
          <h2>{{ title }}</h2>
          <button class="modal-x" title="Close (Esc)" @click="emit('close')"><Icon name="close" :size="18" /></button>
        </div>
        <slot />
        <div class="modal-foot"><slot name="foot" /></div>
      </div>
    </div>
  </Teleport>
</template>
