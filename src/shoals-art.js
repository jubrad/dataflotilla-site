// Original vector markers. The small grid beside each animal shows its footprint.
const art=body=>'<svg class="fish" aria-hidden="true" viewBox="0 0 80 58" fill="currentColor">'+body+'</svg>';
const eye=(x,y)=>`<circle cx="${x}" cy="${y}" r="4" fill="white"/><circle cx="${x-1}" cy="${y}" r="2.4" fill="#133644"/>`;
export const animals=[
  art(`<path d="M8 33C9 12 38 6 49 23Q62 41 66 20L57 8Q68 7 70 13Q73 8 79 8L73 23C72 47 49 53 27 51Q7 50 8 33Z"/>
    <path fill="white" opacity=".8" d="M9 38Q21 53 58 43Q45 54 22 50Q12 47 9 38"/>
    <path d="M35 36Q46 33 52 49Q36 48 35 36"/>${eye(22,31)}
    <path stroke="currentColor" stroke-width="3" stroke-linecap="round" fill="none" d="M30 10Q26 3 20 5M31 10Q33 2 40 4"/>`),
  art(`<path d="M3 33Q11 22 30 20Q33 10 48 5L44 21L63 28L78 12L74 31L78 46L63 36L47 40L53 52L31 43Q9 42 3 33Z"/>
    <path d="M6 35Q25 38 60 34L42 40L47 47L30 42Q14 42 6 35" fill="white"/>
    <path stroke="white" stroke-width="2" d="M29 26l-2 7M33 26l-2 7"/>${eye(17,29)}`),
  art([[7,9],[39,22],[10,34]].map(([x,y])=>`<g transform="translate(${x} ${y})"><path d="M0 9Q9 -6 25 6L34 0V18L25 12Q10 24 0 9Z"/><circle cx="9" cy="8" r="2.5" fill="white"/></g>`).join(''))
];
export const wave='<svg class="wave" aria-hidden="true" viewBox="0 0 32 12"><path d="M1 7Q5 11 9 6T17 6T25 6Q28 9 31 6" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2"/></svg>';
export const ripple='<svg aria-hidden="true" viewBox="0 0 32 24" fill="none" stroke="currentColor" stroke-width="1.8"><ellipse cx="16" cy="14" rx="14" ry="6"/><ellipse cx="16" cy="12" rx="7" ry="3"/><circle cx="16" cy="6" r="2" fill="currentColor"/></svg>';
export const shapeIcon=points=>`<svg class="shape" viewBox="0 0 36 33" aria-hidden="true" fill="currentColor">${points.map(([x,y])=>`<rect x="${x*11+1}" y="${y*11+1}" width="9" height="9" rx="2"/>`).join('')}</svg>`;
