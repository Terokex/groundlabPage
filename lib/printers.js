const prusalink = require('./prusalink');
const bambu = require('./bambu');
const { DEFAULT_ROOM_ID } = require('./rooms');

let getAllRoomsFn = null;
const latestRoomCameras = new Map();

function scopeId(roomId, camId) {
  return `${roomId}:${camId}`;
}

function scopeCamerasForRoom(roomId, cameras) {
  if (!Array.isArray(cameras)) return [];
  return cameras
    .filter((cam) => cam && cam.id)
    .map((cam) => ({ ...cam, id: scopeId(roomId, cam.id) }));
}

function collectAllScopedCameras(overrideRoomId, overrideCameras) {
  const roomMap = new Map();

  if (typeof getAllRoomsFn === 'function') {
    try {
      const provided = getAllRoomsFn();
      if (Array.isArray(provided)) {
        roomMap.set(DEFAULT_ROOM_ID, provided);
      } else if (provided && typeof provided === 'object') {
        for (const [rId, cams] of Object.entries(provided)) {
          if (Array.isArray(cams)) {
            roomMap.set(rId, cams);
          }
        }
      }
    } catch {
      // Ignore config read errors
    }
  }

  for (const [rId, cams] of latestRoomCameras.entries()) {
    if (!roomMap.has(rId)) {
      roomMap.set(rId, cams);
    }
  }

  if (overrideRoomId) {
    const list = Array.isArray(overrideCameras) ? overrideCameras : [];
    latestRoomCameras.set(overrideRoomId, list);
    roomMap.set(overrideRoomId, list);
  }

  const combined = [];
  for (const [rId, cams] of roomMap.entries()) {
    combined.push(...scopeCamerasForRoom(rId, cams));
  }
  return combined;
}

function filterPrusaCameras(cameras) {
  if (!Array.isArray(cameras)) return [];
  return cameras.filter(
    (cam) => cam && cam.printer && cam.printer.type === 'prusa' && cam.printer.url
  );
}

function filterBambuCameras(cameras) {
  if (!Array.isArray(cameras)) return [];
  return cameras.filter(
    (cam) =>
      cam &&
      cam.printer &&
      cam.printer.type === 'bambu' &&
      cam.printer.host &&
      cam.printer.serial
  );
}

function combineStatusesForRoom(roomId, cameras, prusaMap, bambuMap) {
  const out = {};
  if (!Array.isArray(cameras)) return out;
  for (const cam of cameras) {
    if (!cam || !cam.id) continue;
    const key = scopeId(roomId, cam.id);
    const p = cam.printer && typeof cam.printer === 'object' ? cam.printer : {};
    if (p.type === 'prusa' && p.url) {
      const st = key in prusaMap ? prusaMap[key] : null;
      out[cam.id] = st ? { ...st, cameraId: cam.id } : null;
    } else if (p.type === 'bambu' && p.host && p.serial) {
      const st = key in bambuMap ? bambuMap[key] : null;
      out[cam.id] = st ? { ...st, cameraId: cam.id } : null;
    } else {
      out[cam.id] = {
        cameraId: cam.id,
        configured: false,
        online: false,
        state: null,
        tone: null,
      };
    }
  }
  return out;
}

function startManager(getCamerasFn) {
  getAllRoomsFn = getCamerasFn;
  prusalink.startBackgroundPoller(() => filterPrusaCameras(collectAllScopedCameras()));
  try {
    bambu.syncCameras(collectAllScopedCameras());
  } catch {
    // Ignore initial sync errors
  }
}

function getCachedStatuses(cameras, roomId = DEFAULT_ROOM_ID) {
  const list = Array.isArray(cameras) ? cameras : [];
  const allScoped = collectAllScopedCameras(roomId, list);
  bambu.syncCameras(allScoped);
  const prusaMap = prusalink.getCachedStatuses(filterPrusaCameras(allScoped));
  const bambuMap = bambu.getStatuses(allScoped);
  return combineStatusesForRoom(roomId, list, prusaMap, bambuMap);
}

async function getFreshStatuses(cameras, roomId = DEFAULT_ROOM_ID) {
  const list = Array.isArray(cameras) ? cameras : [];
  const allScoped = collectAllScopedCameras(roomId, list);
  bambu.syncCameras(allScoped);
  const prusaMap = await prusalink.getFreshStatuses(filterPrusaCameras(allScoped));
  const bambuMap = bambu.getStatuses(allScoped);
  return combineStatusesForRoom(roomId, list, prusaMap, bambuMap);
}

function invalidateAndRefresh(cameras, roomId = DEFAULT_ROOM_ID) {
  const list = Array.isArray(cameras) ? cameras : [];
  const allScoped = collectAllScopedCameras(roomId, list);
  prusalink.invalidateAndRefresh(filterPrusaCameras(allScoped));
  bambu.syncCameras(allScoped);
}

async function testPrinterConnection(cameraId, printerCfg) {
  const type = printerCfg && printerCfg.type ? printerCfg.type : 'prusa';
  if (type === 'bambu') {
    return bambu.testBambuConnection(cameraId, printerCfg);
  }
  return prusalink.fetchPrinterStatus(cameraId, printerCfg);
}

function resetForTesting() {
  getAllRoomsFn = null;
  latestRoomCameras.clear();
  prusalink.resetCacheForTesting();
  bambu.stopAllForTesting();
}

module.exports = {
  filterPrusaCameras,
  filterBambuCameras,
  startManager,
  getCachedStatuses,
  getFreshStatuses,
  invalidateAndRefresh,
  testPrinterConnection,
  resetForTesting,
};
