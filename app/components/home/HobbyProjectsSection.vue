<script setup lang="ts">
import type { SpecimenKind } from "~/three/specimens";

type Project = {
  title: string;
  /** The small 3D model beside the row; see three/specimens. */
  model: SpecimenKind;
  desc: string;
  tags: string[];
  url: string;
};

const projects: Project[] = [
  {
    title: "Opti-Music",
    model: "pinch",
    desc: "Play music with your hands. The webcam tracks your fingers through MediaPipe, the distance between them becomes a note. No instrument required.",
    tags: ["Nuxt", "MediaPipe", "Tone.js"],
    url: "https://opti-music.hozza.dev/",
  },
  {
    title: "Quantumania",
    model: "bloch",
    desc: "Learn and try quantum computing straight from the browser — gates, circuits and state vectors you can poke at.",
    tags: ["Nuxt", "TypeScript"],
    url: "https://quantumania.hozza.dev/",
  },
  {
    title: "Better Mahjong",
    model: "tile",
    desc: "A Balatro-style roguelike built on mahjong solitaire. Beat the blinds with pairs, chows and pongs, collect relics and upgrade your tiles to break the score.",
    tags: ["Nuxt", "TypeScript"],
    url: "https://bm.hozza.dev/",
  },
  {
    title: "Farmtastic",
    model: "crops",
    desc: "A Farmville-style pixel-art farming game that runs in the browser. Plant crops, run machines and level up your farm.",
    tags: ["Rust", "Bevy", "Axum"],
    url: "https://farmtastic.hozza.dev/",
  },
  {
    title: "Forge",
    model: "splitter",
    desc: "A Satisfactory production planner. Pick what you want to build and get the machines, splitter and merger wiring, a step-by-step build guide and a parts list.",
    tags: ["Nuxt", "TypeScript"],
    url: "https://satisfactory-planner-one.vercel.app/",
  },
  {
    title: "PDF Tools",
    model: "press",
    desc: "A personal PDF toolbox. Compress, OCR, convert Office files to PDF and PDF to Word, with the light tools running right in the browser.",
    tags: ["Nuxt", "AdonisJS", "Supabase"],
    url: "https://pdf.hozza.dev/",
  },
];

const listEl = useTemplateRef<HTMLElement>("listEl");
const { failed, run } = useSpecimens(
  listEl,
  projects.map((p) => p.model),
);
</script>

<template>
  <section id="play" class="shell scroll-mt-24 pt-20 sm:pt-28">
    <SectionHead meta="Live">Things I made for fun</SectionHead>

    <ul ref="listEl">
      <li v-for="(project, i) in projects" :key="project.title" v-reveal>
        <a
          :href="project.url"
          target="_blank"
          rel="noopener noreferrer"
          class="row border-rule grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-x-6 gap-y-2 border-b py-6 no-underline lg:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_8rem] lg:gap-x-10 lg:py-4"
          @pointerenter="run(i)"
          @pointerleave="run(-1)"
          @focus="run(i)"
          @blur="run(-1)"
        >
          <h3 class="text-[1.5rem] leading-tight sm:text-[1.75rem]">
            <span class="row-title">{{ project.title }}</span>
            <span class="arrow text-fg3 ml-1.5 text-[0.6em]">↗</span>
          </h3>

          <canvas
            v-if="!failed"
            class="aspect-square w-full lg:order-last"
            aria-hidden="true"
          />

          <div class="col-span-2 lg:col-span-1">
            <p class="text-fg2 leading-[1.6]">{{ project.desc }}</p>
            <p
              class="font-meta text-fg3 mt-2 text-[0.78125rem] leading-[1.55] tracking-wide text-balance"
            >
              {{ tagList(project.tags) }}
            </p>
          </div>
        </a>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.row-title,
.arrow {
  transition:
    color 0.15s ease,
    transform 0.2s ease;
}

.arrow {
  display: inline-block;
}

.row:hover .row-title,
.row:hover .arrow {
  color: var(--primary);
}

.row:hover .arrow {
  transform: translate(2px, -2px);
}
</style>
