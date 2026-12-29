<template>
  <div class="ornaments" aria-hidden="true">
    <svg v-for="pos in ['tl', 'tr', 'bl', 'br']" :key="pos" :class="['corner', pos]" viewBox="0 0 56 48" fill="none">
      <path d="M1.5,1.5 L16,1.5 L10.5,5.5 L5.5,10.5 L1.5,16 Z" class="blood-deep" />
      <path d="M4,18 C7,12 12,7 19,4" class="blood-vein" />
      <path d="M1,45 L1,1 L53,1" class="silver-frame" />
      <path d="M4,35 L4,4 L43,4" class="silver-inner" />
      <path d="M7,5 C16,3.2 25,6.8 35,4.2 C42,2.6 47,2.8 53,1.5" class="silver-plume" />
      <path d="M18,5.4 L22,8.4 M29,4.8 L33,7.6 M39,3.2 L43,5.8" class="silver-barb" />
      <path d="M5,7 C3.2,15 6.8,23 4.2,32 C2.8,37 2.8,41 1.5,45" class="silver-plume" />
      <path d="M5.4,17 L8.4,21 M4.8,26 L7.6,30" class="silver-barb" />
      <path d="M2,2 L10.5,2 L8.2,8.2 L2,10.5 Z" class="boss" />
      <circle cx="5.2" cy="5.2" r="1.4" class="boss-dot" />
    </svg>
    <svg class="crest" viewBox="0 0 260 12" fill="none">
      <path d="M0,6 C34,4 66,8 100,6 M160,6 C194,8 226,4 260,6" class="silver-inner" />
      <path d="M100,6 C112,2 121,10 130,2.5 C139,10 148,2 160,6" class="silver-plume" />
      <path d="M119,6 L130,10.5 L141,6 L130,1.5 Z" class="boss" />
      <circle cx="130" cy="6" r="1.4" class="boss-dot" />
    </svg>
  </div>
</template>

<style scoped>
.ornaments { position: fixed; inset: 0; pointer-events: none; z-index: 2; overflow: hidden; }
:global(:root:not([data-theme="ashen"]):not([data-theme="vellum"])) .ornaments { display: none; }
.corner { position: absolute; width: 44px; height: 38px; opacity: 0.88; }
.tl { top: 0; left: 0; }
.tr { top: 0; right: 0; transform: scaleX(-1); }
.bl { bottom: 0; left: 0; transform: scaleY(-1); }
.br { bottom: 0; right: 0; transform: scale(-1, -1); }
.crest { position: absolute; top: 0; left: 50%; transform: translateX(-50%); width: min(240px, 44vw); height: 11px; opacity: 0.88; }
.blood-deep { fill: var(--blood-deep); opacity: 0.65; }
.blood-vein { stroke: var(--blood); stroke-width: 1.5; stroke-linecap: round; opacity: 0.85; }
.silver-frame { stroke: var(--silver); stroke-width: 1.4; }
.silver-inner { stroke: var(--silver-dim); stroke-width: 0.85; opacity: 0.7; }
.silver-plume { stroke: var(--silver-hi); stroke-width: 1.15; stroke-linecap: round; }
.silver-barb { stroke: var(--silver); stroke-width: 0.85; stroke-linecap: round; }
.boss { fill: var(--blood); opacity: 0.82; stroke: var(--silver-hi); stroke-width: 0.9; }
.boss-dot { fill: var(--silver-hi); }
</style>
