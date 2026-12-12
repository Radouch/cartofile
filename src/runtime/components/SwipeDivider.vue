<script setup lang="ts">
import { computed, ref } from 'vue'

import { useLocalization } from '../localization/locale'

const props = defineProps<{
  modelValue: number
  disabled?: boolean
  leftLabel?: string
  rightLabel?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: number]
}>()

const localization = useLocalization()

const dragging = ref(false)
const roundedValue = computed(() => Math.round(props.modelValue))
const valueText = computed(
  () =>
    localization.value.translate('swipe.valueText', {
      leftPercent: localization.value.formatPercent(props.modelValue / 100),
      leftLabel: props.leftLabel || localization.value.translate('swipe.left'),
      rightPercent: localization.value.formatPercent((100 - props.modelValue) / 100),
      rightLabel: props.rightLabel || localization.value.translate('swipe.right'),
    }),
)

function updateFromPointer(event: PointerEvent) {
  const divider = event.currentTarget as HTMLElement
  const container = divider.parentElement
  if (!container) return

  const bounds = container.getBoundingClientRect()
  if (bounds.width === 0) return

  emit('update:modelValue', clamp(((event.clientX - bounds.left) / bounds.width) * 100))
}

function onPointerDown(event: PointerEvent) {
  if (props.disabled || (event.pointerType === 'mouse' && event.button !== 0)) return

  const divider = event.currentTarget as HTMLElement
  dragging.value = true
  divider.focus()
  divider.setPointerCapture(event.pointerId)
  updateFromPointer(event)
  event.preventDefault()
}

function onPointerMove(event: PointerEvent) {
  if (!dragging.value) return
  updateFromPointer(event)
}

function onPointerEnd(event: PointerEvent) {
  if (!dragging.value) return
  dragging.value = false

  const divider = event.currentTarget as HTMLElement
  if (divider.hasPointerCapture(event.pointerId)) {
    divider.releasePointerCapture(event.pointerId)
  }
}

function onKeyDown(event: KeyboardEvent) {
  if (props.disabled) return

  const step = event.shiftKey ? 10 : 2
  let nextValue: number | undefined

  switch (event.key) {
    case 'ArrowLeft':
      nextValue = props.modelValue - step
      break
    case 'ArrowRight':
      nextValue = props.modelValue + step
      break
    case 'Home':
      nextValue = 0
      break
    case 'End':
      nextValue = 100
      break
  }

  if (nextValue === undefined) return
  emit('update:modelValue', clamp(nextValue))
  event.preventDefault()
}

function clamp(value: number): number {
  return Math.min(100, Math.max(0, value))
}
</script>

<template>
  <div
    class="swipe-divider"
    :class="{
      'is-dragging': dragging,
      'is-disabled': disabled,
      'is-at-start': modelValue === 0,
      'is-at-end': modelValue === 100,
    }"
    :style="{ left: `${modelValue}%`, '--left-width': `${modelValue}cqw`, '--right-width': `${100 - modelValue}cqw` }"
    role="separator"
    :aria-label="localization.translate('swipe.divider')"
    aria-orientation="vertical"
    aria-valuemin="0"
    aria-valuemax="100"
    :aria-valuenow="roundedValue"
    :aria-valuetext="valueText"
    :aria-disabled="disabled"
    :tabindex="disabled ? -1 : 0"
    @keydown="onKeyDown"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerEnd"
    @pointercancel="onPointerEnd"
  >
    <span class="swipe-divider__handle" aria-hidden="true">
      <span class="swipe-divider__arrow">&lsaquo;</span>
      <span class="swipe-divider__arrow">&rsaquo;</span>
    </span>
    <span v-if="leftLabel" class="swipe-divider__side-label swipe-divider__side-label--left" aria-hidden="true">{{ leftLabel }}</span>
    <span v-if="rightLabel" class="swipe-divider__side-label swipe-divider__side-label--right" aria-hidden="true">{{ rightLabel }}</span>
  </div>
</template>
