import type { SpecimenKind, SpecimenStage } from "~/three/specimens";

/**
 * Draws the small 3D models into the canvases of a project list, one per row and
 * in the same order as `kinds`. Loads nothing until the list is close.
 */
export function useSpecimens(
  listEl: Readonly<Ref<HTMLElement | null>>,
  kinds: SpecimenKind[],
) {
  const failed = ref(false);

  let stage: SpecimenStage | undefined;
  let cleanup: (() => void) | undefined;
  let gone = false;
  let calm = false;

  function run(index: number) {
    if (!calm) stage?.setActive(index);
  }

  /** Touch has no hover, so the row crossing the middle of the screen runs. */
  function followScroll(list: HTMLElement) {
    const middle = new IntersectionObserver(
      (entries) => {
        const rows = [...list.children];
        const hit = entries.find((e) => e.isIntersecting);
        if (hit) run(rows.indexOf(hit.target));
        else if (entries.length < rows.length) {
          const box = list.getBoundingClientRect();
          const half = window.innerHeight / 2;
          if (box.top > half || box.bottom < half) run(-1);
        }
      },
      { rootMargin: "-50% 0px -50% 0px" },
    );
    for (const row of list.children) middle.observe(row);
    return () => middle.disconnect();
  }

  onMounted(() => {
    const list = listEl.value;
    if (!list) return;
    calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const near = new IntersectionObserver(
      async ([entry]) => {
        if (!entry?.isIntersecting) return;
        near.disconnect();
        try {
          const { createSpecimenStage } = await import("~/three/specimens");
          if (gone) return;
          stage = createSpecimenStage(
            [...list.querySelectorAll("canvas")],
            kinds,
          );
          if (window.matchMedia("(hover: none)").matches)
            cleanup = followScroll(list);
        } catch {
          failed.value = true;
        }
      },
      { rootMargin: "600px 0px" },
    );
    near.observe(list);
    cleanup = () => near.disconnect();
  });

  onBeforeUnmount(() => {
    gone = true;
    cleanup?.();
    stage?.dispose();
  });

  return { failed, run };
}
