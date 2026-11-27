const paths={
 bell:'<path d="M5 16c2-2 2-4 2-7a5 5 0 0 1 10 0c0 3 0 5 2 7l1 1H4zM10 20h4"/>',
 tag:'<path d="M3 5h9l9 9-7 7-11-11z"/><circle cx="7.5" cy="8" r="1"/>',
 needle:'<path fill="currentColor" stroke="none" d="m12 1 5 16-5-3-5 3z"/><path d="M12 14v7"/>',
 rotate:'<path d="M20 7a8 8 0 1 0 1 7m-1-7-5 1m5-1V2"/>',
 back:'<path d="m14 5-7 7 7 7"/>',
 city:'<path d="M2 20h20M4 20v-9l5-4 5 4v9m0-8 3-2 4 3v7M8 15h2"/>',
 points:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
 list:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.1M3 12h.1M3 18h.1"/>',
 refresh:'<path d="M20 6v5h-5M4 18v-5h5M5.5 8a7 7 0 0 1 11-3L20 9M4 15l3.5 4a7 7 0 0 0 11-3"/>',
 bookmark:'<path d="M6 4h12v17l-6-4-6 4z"/>',
 compass:'<circle cx="12" cy="12" r="9"/><path d="m16 8-2.7 5.3L8 16l2.7-5.3z"/>',
 map:'<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
 snow:'<path d="M12 2v20M3.4 7l17.2 10M3.4 17 20.6 7M9 4l3 3 3-3M9 20l3-3 3 3M4 10.5l4-1-1-4M20 13.5l-4 1 1 4M7 18.5l1-4-4-1M17 5.5l-1 4 4 1"/>',
 piste:'<path d="m3 17 6-11 3 5 3-8 7 14H3zM3 21c5-3 11 2 18-1M5.5 14l4-2 2.2 1M13 9l2.7-1.8 2.4 2"/>',
 warning:'<path d="m10.4 4.5-8.1 14A1.6 1.6 0 0 0 3.7 21h16.6a1.6 1.6 0 0 0 1.4-2.5l-8.1-14a1.85 1.85 0 0 0-3.2 0Z"/><path d="M12 9v5m0 3v.35"/>',
 globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4.5" ry="9"/><path d="M3 12h18"/>',
 search:'<circle cx="10.5" cy="10.5" r="6.8"/><path d="m16 16 5 5"/>',
 sort:'<path d="M3 6h17M3 12h12M3 18h6"/>',
 chevron:'<path d="m6 9 6 6 6-6"/>',
 layers:'<path d="m3 8 9-5 9 5-9 5zM3.5 12l8.5 4.7 8.5-4.7M3.5 16l8.5 4.7 8.5-4.7"/>',
 temp:'<path d="M9 14.5V5a3 3 0 0 1 6 0v9.5a5 5 0 1 1-6 0zM12 8v9"/><circle cx="12" cy="18" r="1.3"/>',
 wind:'<path d="M2 9h12a3 3 0 1 0-3-3M2 13h17a3 3 0 1 0-2.5-4.5M4 17h7a2.5 2.5 0 1 1-2 4"/>',
 mountain:'<path d="m2 19 7-12 4 6 3-9 6 15zM6 12l3 1 2-2"/>',
 close:'<path d="m6 6 12 12M18 6 6 18"/>', pin:'<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2"/>',
 check:'<path d="m3 12 6 6L21 6"/>',minus:'<path d="M5 12h14"/>'
};
export function svg(name){return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+(paths[name]||paths.mountain)+'</svg>';}
export function icon(name){return '<i data-icon="'+name+'">'+svg(name)+'</i>';}
export function fillIcons(root=document){root.querySelectorAll('i[data-icon]:empty').forEach(e=>e.innerHTML=svg(e.dataset.icon));}
