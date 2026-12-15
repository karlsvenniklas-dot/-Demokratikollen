// Common 24px line icons. Adjacent labels carry their meaning.
const paths={
  kommun:'M2 21h20M4 21V10h16v11M8 21V6l4-3 4 3v15M10.5 21v-4h3v4M12 3V1M6 13v1m0 2v1m12-4v1m0 2v1M11 13h2 M14 9a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  region:'M9 22 2 19V4l7 3 6-3 7 3v15l-7-3zM9 7v15m6-18v15',
  stat:'M2 9h20L12 3 2 9Zm2 9h16M2 21h20M5 12v6m4.7-6v6m4.6-6v6m4.7-6v6',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5',
  menu:'M3 5.5h18M3 12h18M3 18.5h18',
  save:'M6 3h12a1 1 0 0 1 1 1v17l-7-4.5L5 21V4a1 1 0 0 1 1-1z',
  pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0zM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  document:'M5 2h9l5 5v15H5zM14 2v6h5M9 12h6m-6 4h6',
  list:'M9 6h12M9 12h12M9 18h12M3 6h1m-1 6h1m-1 6h1',
  review:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  clock:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0zM12 6v6l4 2',
  link:'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2m3 4a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
  close:'m6 6 12 12M6 18 18 6',
  filter:'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Zm7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
  info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0zM12 11v5m0-9v.4',
  print:'M6 8V3h12v5M6 17H3V8h18v9h-3M6 13h12v8H6z',
  calendar:'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18',
};
const icon=(name,size=20)=>`<svg aria-hidden="true" focusable="false" class="icon i-${name}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
const logo=`<svg aria-hidden="true" width="38" height="38" viewBox="0 0 40 40"><path fill="#123966" d="M2 3h17a17 17 0 1 1 0 34H2z"/><path fill="#fff" d="m7 15 11-6 11 6v1H7zm2 3h3v9H9zm7.5 0h3v9h-3zM24 18h3v9h-3zM7 29h22v2H7z"/></svg>`;

// Decorative cityscape. All buildings are stylised, no geographical data.
// Served as its own file, /stadssiluett.svg, and shown with an empty alt text.
function skyline(){
 const repeat=(n,draw)=>Array.from({length:n},(_,i)=>draw(i)).join('');
 const windows=(x,y,n,m,dx=14,dy=19,w=5,h=10,color='#5683a6')=>`<g fill="${color}">${repeat(m,j=>repeat(n,i=>`<rect x="${x+dx*i}" y="${y+dy*j}" width="${w}" height="${h}" rx=".7"/>`))}</g>`;
 const trees=(xs)=>xs.map(([x,y,s,c])=>`<use href="#tree" transform="translate(${x} ${y}) scale(${s})" color="${c}"/>`).join('');
 const cottage=(x,y,s,wall,roof)=>`<g transform="translate(${x} ${y}) scale(${s})"><path fill="${wall}" d="M0 0v-48l18-20 17 20v48z"/><path fill="#9abed5" d="M35 0v-48h46V0z"/><path fill="${roof}" d="M-3-47l21-24h47l19 24H34L18-65 1-47zM57-64v-10h6v10"/>${windows(7,-41,2,2,14,18,6,10)}${windows(41,-41,3,2,14,18,6,10,'#517b9d')}<path fill="#6185a3" d="M15-54h5v8h-5z"/></g>`;
 return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 850 360" fill="none" preserveAspectRatio="xMaxYMax meet">
 <defs>
 <linearGradient id="lake" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#b3d5e7"/><stop offset="1" stop-color="#e4f2fa"/></linearGradient>
 <g id="tree"><path fill="currentColor" d="M0-12C-18-10-25-23-18-33c-4-10 3-15 6-16 0-14 19-16 22-4q11 1 8 16c13 10 4 27-18 25"/><path stroke="#214c72" stroke-width="2" d="M0 0v-42m0 23-10-12M0-26l9-10"/></g>
 <g id="arch"><path fill="#315b80" d="M0 0h123v34h-8C105 3 20 3 8 34H0z"/><path fill="#769eb9" d="M0 0h123v29h-10C97 0 24 0 9 29H0z"/><path d="M5 28C22-2 101-3 117 28" stroke="#f1f8fd" stroke-width="3"/></g>
 </defs>
 <circle cx="613" cy="127" r="73" fill="#ffe2aa"/>
 <g fill="#fff" opacity=".8"><path d="M120 144h223q-4-10-38-11c-8-26-37-23-47-17-23-31-59-19-64 4q-27-4-32 14-38-1-42 10M516 102h164q-8-8-37-8-15-21-37-10c-12-25-50-19-54 7q-20-2-36 11M691 59h157q-12-10-34-10-6-15-25-11c-7-21-42-17-50 2q-22-3-29 12z"/></g>
 <path fill="#c6deec" d="M0 241q90-61 155-47c63 16 66-29 135-29s120 48 200 11 76-5 147-10 118-74 213-41v178H0"/>
 <path fill="#adcfe2" d="M0 256q95-43 169-33c77 11 168-40 220-29s103 21 183 0 133 12 178-10 79-34 100-31v158H0"/>
 <g fill="#93b9d2">${repeat(24,i=>`<path transform="translate(${130+i*33} 252) scale(1 ${.5+(i*7%13)/17})" d="M0 0v-46l12-12 12 12v-13h12V0z"/>`)}</g>
 <path d="M663 220v-60l11-38 10 38v60M669 141l5-54 5 54" fill="#6a96b7"/>
 ${trees([[233,252,.96,'#84aecd'],[262,255,.7,'#74a0be'],[585,258,1.4,'#7ba7c0'],[707,237,1.2,'#729fc0']])}
 ${cottage(259,256,.87,'#dfeef4','#5888aa')}${cottage(552,254,.89,'#ffefd3','#557e9e')}${cottage(617,261,1,'#e3eff5','#567fa3')}
 <g transform="translate(316 0)">
 <path fill="#fbf8ed" d="M0 151h244v108H0z"/><path fill="#a2c2d7" d="M244 151h38v108h-38z"/>
 <path fill="#3c678e" d="M-6 154 18 119h241l28 35z"/><path fill="#254e73" d="m241 154 18-35 28 35z"/>
 ${repeat(7,i=>`<path fill="#dae9ee" transform="translate(${20+i*33},143)" d="M-5 0v-9l5-4 5 4v9z"/><path stroke="#325c82" stroke-width="4" d="M${20+i*33} 142v-7"/>`)}
 <path fill="#96bad2" d="M0 158h244v4H0zm0 28h244v4H0zm0 38h244v3H0zm0 24h244v12H0z"/>
 ${windows(9,167,15,1,16,19,7,13,'#537795')}${windows(9,197,15,1,16,19,7,20,'#315a7e')}${windows(9,232,15,1,16,19,7,13)}${windows(250,167,2,1,16,19,7,13,'#426e94')}${windows(250,197,2,1,16,19,7,20,'#315a7e')}
 <path fill="#c2dae8" d="M81 167h84v93H81z"/><path fill="#eaf3f8" d="M88 166v-66h61v66z"/><path fill="#a8c6da" d="M149 101h10v67h-10z"/>
 <path fill="#214d75" d="M81 104c17-15 18-22 23-34h30q1 14 29 34zM106 70V50h26v20zM101 51q16-10 18-30 2 21 18 30z"/>
 <path fill="#658fac" d="M83 100q18-17 21-30h10l-9 30m1-51q10-8 13-27l-4 27"/><path d="M119 10v19" stroke="#315979" stroke-width="2"/><circle cx="119" cy="12" r="2.5" fill="#315979"/>
 ${windows(110,55,3,1,7,10,4,11,'#dcebf0')}
 <circle cx="119" cy="125" r="16" fill="#467195"/><circle cx="119" cy="125" r="12" fill="#fff8e4"/><path stroke="#254a73" stroke-width="2" d="m112 121 7 4 5-8"/>
 <path fill="#426d93" d="m69 170 50-30 51 30z"/><path fill="#fffdf3" d="m74 168 45-25 46 25zM75 170h88v9H75z"/><path fill="#b3cedd" d="m84 165 35-18 35 18z"/>
 <path fill="#426586" d="M104 253v-28a15 15 0 0 1 30 0v28z"/>
 ${repeat(6,i=>`<path transform="translate(${78+i*15} 179)" d="M0 0h9v5H7l1 59h2v5H0v-5h1l1-59H0z" fill="#fffdf4"/>`)}
 <path d="M69 257h100m-93-6h87" stroke="#799eba" stroke-width="5"/>
 </g>
 ${cottage(708,263,1.33,'#f3f5f2','#305e85')}${cottage(778,261,1.54,'#dae9f3','#2f577b')}
 <path fill="url(#lake)" d="M0 251h850v109H0z"/>
 <path fill="#729dbb" d="M183 251h667v13H170z"/><path fill="#456f94" d="M171 260h679v7H171z"/>
 <path fill="#80a9c5" opacity=".35" d="M322 267h281l-27 4 37 2-25 2v4l-114 1-5 19-36 15-17-27-104-6 47-5-42-3zM680 267h170v65l-74-21-47-4 47-6-52-6 29-8-55-3z"/>
 ${trees([[268,257,.73,'#5686a3'],[313,258,1.26,'#487a9c'],[334,258,.76,'#689bb4'],[548,258,1.09,'#5789a6'],[584,258,1.38,'#407491'],[611,258,1,'#699db1'],[677,258,1.27,'#4e83a3'],[711,258,1.54,'#396a8c'],[819,258,2,'#2d597a']])}
 <g transform="translate(0 257)"><use href="#arch"/><use href="#arch" x="123"/><use href="#arch" x="246"/><path fill="#2f587a" d="M0-4h369v6H0zM0-13h369v2H0z"/>${repeat(37,i=>`<rect x="${i*10}" y="-11" fill="#3a6385" width="1.7" height="8"/>`)}<path fill="#537d99" d="M362-6h27v43h-27zm-123 33h14v10h-14zm-123 0h14v10h-14z"/></g>
 <g fill="#fff" opacity=".83">${repeat(43,i=>`<rect x="${85+i*113%732}" y="${274+i*31%83}" width="${10+i*41%81}" height="${i%3===0?2:1.2}" rx="1"/>`)}</g>
 <path fill="#fdfcf4" d="M524 308q27-14 44-66v66zM572 262v46h23z"/><path stroke="#325e80" stroke-width="1.7" d="M569 312v-75"/><path fill="#305b7d" d="m518 311 84-1-11 9h-61z"/>
 <path fill="#5a8bb0" opacity=".5" d="M519 323h82l-5 3-47 1 33 4-50-3z"/>
 <path stroke="#426988" stroke-width="2" stroke-linecap="round" d="M235 73q11 0 16 8 5-11 16-11m-65 22q6-1 10 5 3-6 10-6m69-44q8 0 12 6 3-7 11-8m351 74q8-1 12 6 1-6 9-7"/>
 <path fill="#345e7e" d="M637 360q51-30 78-31t48-12q24-18 87-20v63z"/>
 ${trees([[727,342,1.08,'#467694'],[765,334,1.59,'#335e7d'],[788,328,.95,'#5485a1'],[838,337,2.52,'#234e70']])}
 <path fill="#234e70" d="M683 360q27-28 55-16 9-21 34-11 6-18 23-11 8-20 35-10l20-15v63z"/>
 </svg>`;
}
