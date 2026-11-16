import * as THREE from 'three';
import { initStarfield } from './starfield.js';
import { initCube } from './cube.js';

/* ————————————————— DOM: scroll reveal + hint ————————————————— */
const io = new IntersectionObserver((es) => {
  for (const e of es) if (e.isIntersecting) { e.target.classList.add('on'); io.unobserve(e.target); }
}, { threshold: 0.12 });
document.querySelectorAll('.rv').forEach((el) => io.observe(el));

const hint = document.getElementById('scrollHint');
addEventListener('scroll', () => {
  hint.style.opacity = scrollY > 80 ? 0 : 1;
}, { passive: true });

initStarfield(document.getElementById('bg'));
initCube(document.getElementById('cubeCv'));
window.__SCENE_READY__ = true;
