const prusalink = require('./prusalink');
const bambu = require('./bambu');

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

function combineStatuses(cameras, prusaMap, bambuMap) {
  const out = {};
  if (!Array.isArray(cameras)) return out;
  for (const cam of cameras) {
    if (!cam || !cam.id) continue;
    const p = cam.printer && typeof cam.printer === 'object' ? cam.printer : {};
    if (p.type === 'prusa' && p.url) {
      out[cam.id] = cam.id in prusaMap ? prusaMap[cam.id] : null;
    } else if (p.type === 'bambu' && p.host && p.serial) {
      out[cam.id] = cam.id in bambuMap ? bambuMap[cam.id] : null;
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
  prusalink.startBackgroundPoller(() => filterPrusaCameras(getCamerasFn()));
  try {
    bambu.syncCameras(getCamerasFn());
  } catch {
    // Ignore initial sync errors
  }
}

function getCachedStatuses(cameras) {
  const list = Array.isArray(cameras) ? cameras : [];
  bambu.syncCameras(list);
  const prusaMap = prusalink.getCachedStatuses(filterPrusaCameras(list));
  const bambuMap = bambu.getStatuses(list);
  return combineStatuses(list, prusaMap, bambuMap);
}

async function getFreshStatuses(cameras) {
  const list = Array.isArray(cameras) ? cameras : [];
  bambu.syncCameras(list);
  const prusaMap = await prusalink.getFreshStatuses(filterPrusaCameras(list));
  const bambuMap = bambu.getStatuses(list);
  return combineStatuses(list, prusaMap, bambuMap);
}

function invalidateAndRefresh(cameras) {
  const list = Array.isArray(cameras) ? cameras : [];
  prusalink.invalidateAndRefresh(filterPrusaCameras(list));
  bambu.syncCameras(list);
}

async function testPrinterConnection(cameraId, printerCfg) {
  const type = printerCfg && printerCfg.type ? printerCfg.type : 'prusa';
  if (type === 'bambu') {
    return bambu.testBambuConnection(cameraId, printerCfg);
  }
  return prusalink.fetchPrinterStatus(cameraId, printerCfg);
}

function resetForTesting() {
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
