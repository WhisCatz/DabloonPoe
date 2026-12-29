<template>
  <div class="ornaments" aria-hidden="true">
    <svg v-for="pos in ['tl', 'tr', 'bl', 'br']" :key="pos" :class="['corner', pos]" viewBox="0 0 126 102" fill="none">
      <path d="M2,2 L44,2 C32,12 22,16 14,28 C8,38 6,52 2,64 Z" class="blood-deep" />
      <path d="M6,44 C14,32 22,22 36,14 C48,7 64,8 78,4" class="blood-vein" />
      <path d="M6,68 C10,54 16,42 26,30" class="blood-vein-thin" />
      <path d="M1,94 L1,1 L118,1" class="silver-frame" />
      <path d="M5,78 L5,5 L98,5" class="silver-inner" />
      <path d="M8,8 C22,6 32,16 48,12 C64,8 76,2 96,5 C106,6 114,4 122,2" class="silver-plume" />
      <path d="M16,14 C28,18 40,22 56,16 C68,12 80,10 92,12" class="silver-plume-sub" />
      <path d="M40,12 L46,19 M54,11 L61,16 M68,7 L75,13 M82,5 L88,10" class="silver-barb" />
      <path d="M8,8 C6,24 16,34 11,50 C7,64 3,76 5,92" class="silver-plume" />
      <path d="M14,18 C18,30 22,42 15,56 C11,64 10,74 11,84" class="silver-plume-sub" />
      <path d="M12,34 L19,40 M12,48 L18,54 M8,62 L14,68 M6,76 L11,81" class="silver-barb" />
      <path d="M4,4 L18,4 L14,14 L4,18 Z" class="boss" />
      <circle cx="9" cy="9" r="2.2" class="boss-dot" />
    </svg>
    <svg class="crest" viewBox="0 0 310 16" fill="none">
      <path d="M0,8 C36,5 68,11 108,8 M202,8 C242,11 274,5 310,8" class="silver-inner" />
      <path d="M108,8 C122,2 134,14 155,3 C176,14 188,2 202,8" class="silver-plume" />
      <path d="M137,8 L155,14 L173,8 L155,2 Z" class="boss" />
      <circle cx="155" cy="8" r="1.8" class="boss-dot" />
    </svg>
  </div>
</template>

<style scoped>
.ornaments { position: fixed; inset: 0; pointer-events: none; z-index: 20; overflow: hidden; }
:global(:root:not([data-theme="ashen"]):not([data-theme="vellum"])) .ornaments { display: none; }
.corner { position: absolute; width: 112px; height: 90px; }
.tl { top: 0; left: 0; }
.tr { top: 0; right: 0; transform: scaleX(-1); }
.bl { bottom: 0; left: 0; transform: scaleY(-1); }
.br { bottom: 0; right: 0; transform: scale(-1, -1); }
.crest { position: absolute; top: 1px; left: 50%; transform: translateX(-50%); width: min(290px, 52vw); height: 15px; }
.blood-deep { fill: var(--blood-deep); opacity: 0.62; }
.blood-vein { stroke: var(--blood); stroke-width: 2.1; stroke-linecap: round; opacity: 0.85; }
.blood-vein-thin { stroke: var(--blood); stroke-width: 1.5; stroke-linecap: round; opacity: 0.75; }
.silver-frame { stroke: var(--silver); stroke-width: 1.7; }
.silver-inner { stroke: var(--silver-dim); stroke-width: 0.95; opacity: 0.7; }
.silver-plume { stroke: var(--silver-hi); stroke-width: 1.35; stroke-linecap: round; }
.silver-plume-sub { stroke: var(--silver); stroke-width: 1.05; stroke-linecap: round; opacity: 0.84; }
.silver-barb { stroke: var(--silver); stroke-width: 0.95; stroke-linecap: round; }
.boss { fill: var(--blood); opacity: 0.78; stroke: var(--silver-hi); stroke-width: 1; }
.boss-dot { fill: var(--silver-hi); }
</style>
