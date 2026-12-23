<script setup lang="ts">
import type { LifeTower } from "~/three/lifeTower";

const canvasEl = useTemplateRef<HTMLCanvasElement>("canvasEl");
const ready = ref(false);
const failed = ref(false);
const playing = ref(true);

let tower: LifeTower | undefined;
let gone = false;

onMounted(async () => {
  // With reduced motion it stands still until the reader presses Play.
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  playing.value = !calm;
  try {
    const { createLifeTower } = await import("~/three/lifeTower");
    if (gone || !canvasEl.value) return;
    tower = createLifeTower(canvasEl.value, { playing: playing.value, calm });
    ready.value = true;
  } catch {
    // No WebGL, or the chunk never arrived. The page reads fine without it.
    failed.value = true;
  }
});

onBeforeUnmount(() => {
  gone = true;
  tower?.dispose();
});

function togglePlaying() {
  playing.value = !playing.value;
  tower?.setPlaying(playing.value);
}
</script>

<template>
  <figure v-if="!failed" class="tower" :class="{ 'tower--ready': ready }">
    <canvas
      ref="canvasEl"
      class="tower-canvas"
      role="img"
      aria-label="A tower of small cubes: Conway's Game of Life, each generation stacked on the one before it."
    />
    <figcaption class="font-meta text-fg2 text-[0.8125rem] leading-[1.45]">
      <p>Conway's Life, with time as height.</p>
      <p class="mt-1 flex gap-5">
        <button type="button" class="link action" @click="tower?.dropGlider()">
          Drop a glider
        </button>
        <button type="button" class="link action" @click="togglePlaying">
          {{ playing ? "Pause" : "Play" }}
        </button>
      </p>
    </figcaption>
  </figure>
</template>

<style scoped>
.tower {
  visibility: hidden;
  opacity: 0;
  transition: opacity 0.6s ease;
}

.tower--ready {
  visibility: visible;
  opacity: 1;
}

.tower-canvas {
  display: block;
  width: 100%;
  height: 20rem;
  /* Sideways turns the tower, vertical still scrolls the page. */
  touch-action: pan-y;
}

.action {
  min-height: 1.75rem;
  cursor: pointer;
}

@media (min-width: 1024px) {
  .tower-canvas {
    height: 19rem;
  }
}
</style>
