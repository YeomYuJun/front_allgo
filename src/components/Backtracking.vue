<script setup>
import AlgorithmLayout from './ui/AlgorithmLayout.vue'
import { LABS } from '../content/labs.js'

const content = LABS['/backtracking']
</script>

<template>
  <AlgorithmLayout :title="content.heading" :subtitle="content.subtitle" />
</template>
