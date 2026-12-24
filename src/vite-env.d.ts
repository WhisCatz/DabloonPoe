/// <reference types="vite/client" />

declare module "*.vue" {
  import type { DefineComponent } from "vue";
  const component: DefineComponent<{}, {}, any>;
  export default component;
}

/** "Beta" when built from the beta branch, "" otherwise (vite.config.ts). */
declare const __EDITION__: string;
