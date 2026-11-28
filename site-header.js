import './analytics.js';
import {fillIcons} from './icons.js';

export function readImperial() {
  try {return JSON.parse(localStorage.getItem('sr-imperial')) === true;} catch {return false;}
}
let imperial = readImperial();
function display() {
  document.getElementById('unit-c').classList.toggle('active', !imperial);
  document.getElementById('unit-f').classList.toggle('active', imperial);
  document.getElementById('units').setAttribute('aria-label','Switch to '+(imperial?'metric':'imperial')+' units');
}
function updateWatchCount() {
  try {
    const ids = JSON.parse(localStorage.getItem('sr-watch'));
    document.getElementById('watch-count').textContent = Array.isArray(ids) ? new Set(ids).size : 0;
  } catch {}
}
function notify() {
  display();
  window.dispatchEvent(new CustomEvent('snowreport-units',{detail:imperial}));
}
fillIcons(document.querySelector('.mast'));
display();
updateWatchCount();
document.getElementById('units').addEventListener('click',()=>{
  imperial=!imperial;
  try {localStorage.setItem('sr-imperial',JSON.stringify(imperial));} catch {}
  notify();
});
window.addEventListener('pageshow',()=>{imperial=readImperial();notify();updateWatchCount();});
window.addEventListener('storage',e=>{
  if(e.key==='sr-watch')updateWatchCount();
  if(e.key==='sr-imperial'){imperial=readImperial();notify();}
});
