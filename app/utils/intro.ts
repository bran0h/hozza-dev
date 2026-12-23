export const INTRO_SEEN_KEY = "hozza-dev:unfolded";

/**
 * Runs inline in <head>. Marks <html> with `intro` when the crumpled page should
 * greet the visitor: once per tab session, never for deep links (/#work) and never
 * with reduced motion. If the 3D has not turned up in time, the cover lifts by
 * itself, so a slow or broken script can't keep anyone out.
 */
export const INTRO_GATE = `(function(){try{
if(location.hash||sessionStorage.getItem("${INTRO_SEEN_KEY}")||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
var c=document.documentElement.classList;c.add("intro");
setTimeout(function(){if(!c.contains("intro-ready"))c.remove("intro")},5000);
}catch(e){}})()`;
