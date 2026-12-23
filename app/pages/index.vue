<script setup lang="ts">
import { INTRO_GATE } from "~/utils/intro";

// Decided before first paint, or the page would flash up ahead of its own cover.
useHead({ script: [{ key: "intro-gate", innerHTML: INTRO_GATE }] });
</script>

<template>
  <div class="text-fg min-h-screen">
    <SiteNav />
    <main>
      <HomeHeroSection />
      <HomeProjectsSection />
      <HomeHobbyProjectsSection />
      <HomeStackSection />
      <HomeContactSection />
    </main>
    <SiteFooter />
    <HomePaperIntro />
  </div>
</template>
