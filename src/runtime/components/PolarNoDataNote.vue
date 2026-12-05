<script setup lang="ts">
import { useLocalization } from '../localization/locale'

defineProps<{
  id: string
}>()

const emit = defineEmits<{ dismiss: [] }>()

const localization = useLocalization()
</script>

<template>
  <div class="map-presentation__polar-note" role="note">
    <span class="map-presentation__polar-swatch" aria-hidden="true"></span>
    <span :id="id" class="map-presentation__polar-text">{{ localization.translate('map.polarNoData') }}</span>
    <button
      type="button"
      class="map-presentation__warning-close map-presentation__polar-close"
      :aria-label="localization.translate('map.dismissPolarNote')"
      @click="emit('dismiss')"
    >
      <span aria-hidden="true">×</span>
    </button>
  </div>
</template>
