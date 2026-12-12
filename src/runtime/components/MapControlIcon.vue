<script setup lang="ts">
defineProps<{ name: 'map' | 'layers' | 'features' | 'chevron' | 'up' | 'down' | 'check' | 'home' | 'expand' | 'shrink' | 'plus' | 'minus' | 'close' }>()
</script>

<template>
  <svg class="map-control-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <path v-if="name === 'map'" d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3ZM9 3v15m6-12v15" />
    <path v-else-if="name === 'layers'" d="m3 8 9-5 9 5-9 5Zm0 4 9 5 9-5m-18 4 9 5 9-5" />
    <template v-else-if="name === 'features'">
      <circle cx="7" cy="7" r="3" /><rect x="14" y="13" width="6" height="6" rx=".8" /><path d="m4 20 7-6 3 1" />
    </template>
    <path v-else-if="name === 'chevron'" d="m6 9 6 6 6-6" />
    <path v-else-if="name === 'up'" d="M12 19V5m-5 5 5-5 5 5" />
    <path v-else-if="name === 'down'" d="M12 5v14m-5-5 5 5 5-5" />
    <path v-else-if="name === 'check'" d="m5 12 4 4 10-10" />
    <path v-else-if="name === 'plus'" d="M5 12h14M12 5v14" />
    <path v-else-if="name === 'minus'" d="M5 12h14" />
    <path v-else-if="name === 'home'" d="M3 11 12 3l9 8M5 10v11h5v-7h4v7h5V10" />
    <path v-else-if="name === 'expand'" d="M4 10V4h6m4 0h6v6M4 14v6h6m4 0h6v-6" />
    <path v-else-if="name === 'shrink'" d="M10 4v6H4m10-6v6h6M4 14h6v6m4 0v-6h6" />
    <path v-else d="m6 6 12 12M18 6 6 18" />
  </svg>
</template>
