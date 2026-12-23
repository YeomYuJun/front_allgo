<script setup>
import AlgorithmLayout from './ui/AlgorithmLayout.vue'
import { LABS } from '../content/labs.js'

const content = LABS['/bellman-ford-floyd-warshall']
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle" />
</template>
