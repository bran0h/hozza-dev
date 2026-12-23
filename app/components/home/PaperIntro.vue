<script setup lang="ts">
import type { Paper } from "~/three/paper";
import { INTRO_SEEN_KEY } from "~/utils/intro";

/**
 * The home page arrives as a crumpled sheet; opening it is how you get in.
 * Whether it shows at all is settled in <head>, see utils/intro.
 */
const canvasEl = useTemplateRef<HTMLCanvasElement>("canvasEl");
const done = ref(false);
const ready = ref(false);
const opening = ref(false);
const leaving = ref(false);

let paper: Paper | undefined;
let page: HTMLElement | null = null;
let gone = false;

function finish() {
  document.documentElement.classList.remove("intro", "intro-ready");
  if (page) page.inert = false;
  window.removeEventListener("wheel", open);
  window.removeEventListener("keydown", onKey);
  paper?.dispose();
  paper = undefined;
  done.value = true;
}

async function open() {
  if (!paper || opening.value) return;
  opening.value = true;
  try {
    sessionStorage.setItem(INTRO_SEEN_KEY, "1");
  } catch {
    /* storage blocked: it will simply greet them again */
  }
  await paper.open();
  if (gone) return;
  leaving.value = true;
  setTimeout(finish, 450);
}

/** Anything that means "let me in" does, not only a click. */
function onKey(e: KeyboardEvent) {
  if (["Enter", " ", "Escape", "ArrowDown", "PageDown"].includes(e.key)) open();
}

onMounted(async () => {
  const root = document.documentElement;
  if (!root.classList.contains("intro")) {
    done.value = true;
    return;
  }
  page = document.getElementById("__nuxt");
  try {
    const [{ createPaper }] = await Promise.all([
      import("~/three/paper"),
      document.fonts.ready,
    ]);
    // The timer in <head> may have let the visitor in while this was loading.
    if (gone || !root.classList.contains("intro")) return finish();
    if (!canvasEl.value || !page) return finish();
    // Un-hides the page beneath the cover, which has to happen before it is printed.
    root.classList.add("intro-ready");
    const made = await createPaper(canvasEl.value, page);
    if (gone) return made.dispose();
    paper = made;
    page.inert = true;
    ready.value = true;
    window.addEventListener("wheel", open, { passive: true });
    window.addEventListener("keydown", onKey);
  } catch {
    finish();
  }
});

onBeforeUnmount(() => {
  gone = true;
  finish();
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="!done"
      class="paper"
      :class="{ 'paper--ready': ready, 'paper--leaving': leaving }"
    >
      <canvas ref="canvasEl" class="paper-canvas" aria-hidden="true" />
      <button
        type="button"
        class="paper-button"
        :disabled="!ready"
        @click="open"
        @pointerenter="paper?.loosen(true)"
        @pointerleave="paper?.loosen(false)"
      >
        <span class="paper-hint" :class="{ 'paper-hint--gone': opening }">
          Click to open
        </span>
      </button>
    </div>
  </Teleport>
</template>

<style>
/* Global: the gate class sits on <html>, set before this component exists. */
.paper {
  display: none;
}

html.intro {
  /* Hold the scrollbar's place, or the page shifts when it comes back. Chrome
     ignores scrollbar-gutter once ::-webkit-scrollbar is styled. */
  overflow: hidden scroll;
  background: var(--bg3);
}

/* Nothing to scroll to, so the bar stays an empty strip of the same colour. */
html.intro body {
  height: 100svh;
  overflow: hidden;
}

/* The window's bar takes its style from body first. */
html.intro body::-webkit-scrollbar-track {
  background: var(--bg3);
}

html.intro .paper {
  display: block;
}

/* Until the cover hydrates there is nothing over the page, so hold it back. */
html.intro:not(.intro-ready) #__nuxt {
  visibility: hidden;
}

html.intro:not(.intro-ready) body {
  background: var(--bg3);
}
</style>

<style scoped>
.paper {
  position: fixed;
  inset: 0;
  z-index: 2000;
  background: var(--bg3);
  transition: opacity 0.45s ease;
}

.paper--leaving {
  opacity: 0;
}

.paper-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  transition: opacity 0.3s ease;
}

.paper--ready .paper-canvas {
  opacity: 1;
}

.paper-button {
  position: absolute;
  inset: 0;
  width: 100%;
  cursor: pointer;
  /* The button is the whole screen; its focus ring is drawn on the hint. */
  /* unslop-anything-ignore focus-removed */
  outline: none;
}

.paper-hint {
  position: absolute;
  bottom: 16%;
  left: 50%;
  transform: translateX(-50%);
  padding: 0.25rem 0.5rem;
  color: var(--fg);
  font-family: var(--font-display);
  font-size: 1.5rem;
  white-space: nowrap;
  opacity: 0;
  transition: opacity 0.2s ease;
}

.paper--ready .paper-hint {
  opacity: 1;
  /* With reduced motion the intro never shows. unslop-anything-ignore reduced-motion */
  animation: blink 1.4s steps(1) infinite;
}

.paper--ready .paper-hint--gone {
  opacity: 0;
  animation: none;
}

@keyframes blink {
  0%,
  100% {
    opacity: 1;
  }
  60% {
    opacity: 0;
  }
}

/* Beside the paper where there is room, under it where there isn't. */
@media (min-width: 768px) and (orientation: landscape) {
  .paper-hint {
    bottom: auto;
    top: 50%;
    left: calc(50% + 14vw + 6rem);
    transform: translateY(-50%);
  }
}

.paper-button:focus-visible .paper-hint {
  outline: 2px solid var(--primary);
  outline-offset: 3px;
}
</style>
