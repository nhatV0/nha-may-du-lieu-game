export const ASSET_BASE_URL: string = import.meta.env.BASE_URL || './';
export const ASSET_VERSION = '1.0.2';

export function assetUrl(relativePath: string): string {
  const base = ASSET_BASE_URL.endsWith('/') ? ASSET_BASE_URL : `${ASSET_BASE_URL}/`;
  const clean = relativePath.replace(/^\/+/, '');
  return `${base}${clean}?v=${ASSET_VERSION}`;
}

export const ASSETS = {
  bg: {
    worldMap25d: assetUrl('assets/bg/world_map_25d.webp'),
  },
  characters: {
    pybotRigged: assetUrl('assets/characters/pybot10_rigged.svg'),
    states: {
      idle: assetUrl('assets/characters/pybot10_states/idle.svg'),
      thinking: assetUrl('assets/characters/pybot10_states/thinking.svg'),
      working: assetUrl('assets/characters/pybot10_states/working.svg'),
      step_scan: assetUrl('assets/characters/pybot10_states/step_scan.svg'),
      panic: assetUrl('assets/characters/pybot10_states/panic.svg'),
      happy: assetUrl('assets/characters/pybot10_states/happy.svg'),
    },
  },
  crates: {
    int: assetUrl('assets/crates/crate_int.svg'),
    float: assetUrl('assets/crates/crate_float.svg'),
    str: assetUrl('assets/crates/crate_str.svg'),
    bool: assetUrl('assets/crates/crate_bool.svg'),
    listTray: assetUrl('assets/crates/crate_list_tray.svg'),
    defChip: assetUrl('assets/crates/crate_def_chip.svg'),
  },
  factory: {
    conveyorBelt: assetUrl('assets/factory/conveyor_belt.svg'),
    dispenserNozzle: assetUrl('assets/factory/dispenser_nozzle.svg'),
    batteryTank: assetUrl('assets/factory/battery_tank.svg'),
    pressureGauge: assetUrl('assets/factory/pressure_gauge.svg'),
    sensorGateIf: assetUrl('assets/factory/sensor_gate_if.svg'),
    emergencyStopBtn: assetUrl('assets/factory/emergency_stop_btn.svg'),
  },
  ui: {
    starFilled: assetUrl('assets/ui/icon_star_filled.svg'),
    starEmpty: assetUrl('assets/ui/icon_star_empty.svg'),
    lightbulb: assetUrl('assets/ui/icon_lightbulb.svg'),
    traceTable: assetUrl('assets/ui/icon_trace_table.svg'),
    pwaIcon: assetUrl('assets/ui/pwa_icon.svg'),
  },
} as const;

export interface LoadedAssetCache {
  images: Record<string, HTMLImageElement>;
  failed: string[];
}

function loadSingleImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** Preloads every runtime Canvas sprite asset used 1-to-1 in WorldMapView & LessonView */
export async function preloadRuntimeAssets(
  onProgress?: (loaded: number, total: number) => void
): Promise<LoadedAssetCache> {
  const entries: Array<[string, string]> = [
    ['worldMap25d', ASSETS.bg.worldMap25d],
    ['crate_int', ASSETS.crates.int],
    ['crate_float', ASSETS.crates.float],
    ['crate_str', ASSETS.crates.str],
    ['crate_bool', ASSETS.crates.bool],
    ['crate_list', ASSETS.crates.listTray],
    ['crate_def', ASSETS.crates.defChip],
    ['factory_belt', ASSETS.factory.conveyorBelt],
    ['factory_nozzle', ASSETS.factory.dispenserNozzle],
    ['factory_tank', ASSETS.factory.batteryTank],
    ['factory_gauge', ASSETS.factory.pressureGauge],
    ['factory_gate', ASSETS.factory.sensorGateIf],
    ['factory_stop', ASSETS.factory.emergencyStopBtn],
  ];

  const images: Record<string, HTMLImageElement> = {};
  const failed: string[] = [];
  let count = 0;

  await Promise.all(
    entries.map(async ([key, url]) => {
      const img = await loadSingleImage(url);
      if (img) {
        images[key] = img;
      } else {
        failed.push(url);
      }
      count += 1;
      onProgress?.(count, entries.length);
    })
  );

  return { images, failed };
}
