<script setup lang="ts">
import { useLocalization } from '../localization/locale'

defineProps<{
  id: string
}>()

const localization = useLocalization()
</script>

<template>
  <p :id="id" class="map-presentation__polar-note" role="note">
    <span class="map-presentation__polar-swatch" aria-hidden="true"></span>
    <span>{{ localization.translate('map.polarNoData') }}</span>
  </p>
</template>
