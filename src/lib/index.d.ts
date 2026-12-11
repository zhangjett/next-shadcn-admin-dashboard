import type MapTypes from "tmap-gl-types";

import type { AMapNamespace } from "./amap";

declare global {
  interface Window {
    _AMapSecurityConfig: { securityJsCode?: string };
    AMap?: AMapNamespace;
    TMap: MapTypes;
  }
}
