const fs = require('fs');
const path = require('path');
const { createDefaultConfig } = require('./defaultConfig');
const { DEFAULT_ROOM_ID, getRoom } = require('./rooms');

const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ALLOWED_ICONS = new Set([
  'camera',
  'folder',
  'table',
  'calculator',
  'link',
  'wrench',
  'book',
  'globe',
]);

const fileCache = new Map();

function getDataFilePath(roomId = DEFAULT_ROOM_ID) {
  const room = getRoom(roomId);
  const envVal = process.env[room.dataFileEnv];
  if (envVal) {
    return path.resolve(envVal);
  }
  return path.join(__dirname, '..', 'data', room.defaultDataFile);
}

function isValidHttpUrl(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isValidHost(host) {
  if (typeof host !== 'string') return false;
  const trimmed = host.trim();
  if (!trimmed || trimmed.length > 128) return false;
  if (/[\s/?#@\\]/.test(trimmed) || trimmed.includes('://')) return false;
  const hostForUrl =
    trimmed.includes(':') && !trimmed.startsWith('[') ? `[${trimmed}]` : trimmed;
  try {
    const parsed = new URL(`http://${hostForUrl}`);
    return Boolean(parsed.hostname) && !parsed.port;
  } catch {
    return false;
  }
}

function isSafeUrl(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isValidTime(value) {
  return typeof value === 'string' && TIME_RE.test(value.trim());
}

function isValidDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value.trim())) return false;
  const [y, m, d] = value.trim().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function toMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function validateAndNormalizeConfig(input, { strict = true, roomId = DEFAULT_ROOM_ID } = {}) {
  const defaults = createDefaultConfig(roomId);
  const src = input && typeof input === 'object' ? input : {};
  const errors = [];

  let timezone = typeof src.timezone === 'string' && src.timezone.trim()
    ? src.timezone.trim()
    : defaults.timezone;
  try {
    Intl.DateTimeFormat('en-GB', { timeZone: timezone }).format(new Date());
  } catch {
    if (strict) errors.push(`Invalid timezone: ${timezone}`);
    timezone = defaults.timezone;
  }

  const autoCloseLatvianHolidays =
    src.autoCloseLatvianHolidays !== undefined
      ? Boolean(src.autoCloseLatvianHolidays)
      : defaults.autoCloseLatvianHolidays;

  const rawSite = src.site && typeof src.site === 'object' ? src.site : {};
  const site = {
    name:
      typeof rawSite.name === 'string' && rawSite.name.trim()
        ? rawSite.name.trim().slice(0, 60)
        : defaults.site.name,
    offers: Array.isArray(rawSite.offers)
      ? rawSite.offers
          .map((item) => (typeof item === 'string' ? item.trim().slice(0, 80) : ''))
          .filter(Boolean)
      : defaults.site.offers,
  };

  const rawAnnouncement =
    src.announcement && typeof src.announcement === 'object' ? src.announcement : {};
  const announcement = {
    enabled: Boolean(rawAnnouncement.enabled),
    text:
      typeof rawAnnouncement.text === 'string'
        ? rawAnnouncement.text.trim().slice(0, 300)
        : '',
  };

  const rawOverride =
    src.override && typeof src.override === 'object' ? src.override : {};
  let overrideMode = ['auto', 'open', 'closed'].includes(rawOverride.mode)
    ? rawOverride.mode
    : 'auto';
  if (strict && rawOverride.mode !== undefined && !['auto', 'open', 'closed'].includes(rawOverride.mode)) {
    errors.push(`Invalid override mode: ${rawOverride.mode}`);
  }
  let expiresAt = null;
  if (rawOverride.expiresAt) {
    const parsedExp = new Date(rawOverride.expiresAt);
    if (Number.isNaN(parsedExp.getTime())) {
      if (strict) errors.push('Invalid override expiresAt timestamp');
    } else {
      expiresAt = parsedExp.toISOString();
    }
  }
  const override = {
    mode: overrideMode,
    reason:
      typeof rawOverride.reason === 'string'
        ? rawOverride.reason.trim().slice(0, 200)
        : '',
    expiresAt: overrideMode === 'auto' ? null : expiresAt,
  };

  const rawWeekly =
    src.weeklyHours && typeof src.weeklyHours === 'object' ? src.weeklyHours : {};
  const weeklyHours = {};
  for (const dayKey of DAY_KEYS) {
    const defDay = defaults.weeklyHours[dayKey];
    const rawDay = rawWeekly[dayKey] && typeof rawWeekly[dayKey] === 'object' ? rawWeekly[dayKey] : {};
    const open = rawDay.open !== undefined ? Boolean(rawDay.open) : defDay.open;
    let start = typeof rawDay.start === 'string' ? rawDay.start.trim() : defDay.start;
    let end = typeof rawDay.end === 'string' ? rawDay.end.trim() : defDay.end;

    if (!isValidTime(start)) {
      if (strict) errors.push(`Invalid start time for ${dayKey}`);
      start = defDay.start;
    }
    if (!isValidTime(end)) {
      if (strict) errors.push(`Invalid end time for ${dayKey}`);
      end = defDay.end;
    }
    if (open && toMinutes(start) >= toMinutes(end)) {
      if (strict) errors.push(`End time must be after start time for ${dayKey}`);
    }
    weeklyHours[dayKey] = { open, start, end };
  }

  const exceptions = [];
  if (Array.isArray(src.exceptions)) {
    for (let i = 0; i < src.exceptions.length; i += 1) {
      const exc = src.exceptions[i];
      if (!exc || typeof exc !== 'object') continue;
      const startDate = typeof exc.startDate === 'string' ? exc.startDate.trim() : '';
      const endDate =
        typeof exc.endDate === 'string' && exc.endDate.trim()
          ? exc.endDate.trim()
          : startDate;
      const type =
        exc.type === 'custom'
          ? 'custom'
          : exc.type === 'tentative'
            ? 'tentative'
            : 'closed';
      if (
        strict &&
        exc.type !== undefined &&
        exc.type !== 'closed' &&
        exc.type !== 'custom' &&
        exc.type !== 'tentative'
      ) {
        errors.push(`Exception ${i + 1}: invalid type`);
      }
      if (!isValidDate(startDate) || !isValidDate(endDate)) {
        if (strict) errors.push(`Exception ${i + 1}: invalid date`);
        continue;
      }
      if (startDate > endDate) {
        if (strict) errors.push(`Exception ${i + 1}: startDate must be on or before endDate`);
        continue;
      }
      let start = typeof exc.start === 'string' && exc.start.trim() ? exc.start.trim() : '14:30';
      let end = typeof exc.end === 'string' && exc.end.trim() ? exc.end.trim() : '18:30';
      const allDay = type === 'closed' ? (exc.allDay === undefined ? true : Boolean(exc.allDay)) : false;
      if (type === 'custom' || type === 'tentative' || (type === 'closed' && !allDay)) {
        if (!isValidTime(start) || !isValidTime(end)) {
          if (strict) errors.push(`Exception ${i + 1}: invalid ${type} hours`);
          continue;
        }
        if (toMinutes(start) >= toMinutes(end)) {
          if (strict) errors.push(`Exception ${i + 1}: end time must be after start time`);
          continue;
        }
      } else {
        if (!isValidTime(start)) start = '14:30';
        if (!isValidTime(end)) end = '18:30';
      }
      exceptions.push({
        id:
          typeof exc.id === 'string' && exc.id.trim()
            ? exc.id.trim().slice(0, 64)
            : `exc_${startDate}_${i}`,
        startDate,
        endDate,
        type,
        allDay,
        start,
        end,
        reason: typeof exc.reason === 'string' ? exc.reason.trim().slice(0, 160) : '',
      });
    }
  }
  exceptions.sort((a, b) => a.startDate.localeCompare(b.startDate) || a.endDate.localeCompare(b.endDate));

  let linkGroups = defaults.linkGroups;
  if (Array.isArray(src.linkGroups)) {
    linkGroups = [];
    for (let g = 0; g < src.linkGroups.length; g += 1) {
      const grp = src.linkGroups[g];
      if (!grp || typeof grp !== 'object') continue;
      const label = typeof grp.label === 'string' && grp.label.trim()
        ? grp.label.trim().slice(0, 60)
        : `Group ${g + 1}`;
      const layout = grp.layout === 'grid' ? 'grid' : 'stack';
      const id =
        typeof grp.id === 'string' && grp.id.trim()
          ? grp.id.trim().slice(0, 48)
          : `group_${g + 1}`;
      const items = [];
      if (Array.isArray(grp.items)) {
        for (let k = 0; k < grp.items.length; k += 1) {
          const item = grp.items[k];
          if (!item || typeof item !== 'object') continue;
          const itemLabel = typeof item.label === 'string' ? item.label.trim().slice(0, 80) : '';
          const url = typeof item.url === 'string' ? item.url.trim() : '';
          if (!itemLabel) {
            if (strict) errors.push(`Link in "${label}" is missing a label`);
            continue;
          }
          if (!isSafeUrl(url)) {
            if (strict) errors.push(`Link "${itemLabel}" has an invalid or unsafe URL`);
            continue;
          }
          const icon = ALLOWED_ICONS.has(item.icon) ? item.icon : 'link';
          items.push({
            id:
              typeof item.id === 'string' && item.id.trim()
                ? item.id.trim().slice(0, 48)
                : `link_${g}_${k}`,
            label: itemLabel,
            meta: typeof item.meta === 'string' ? item.meta.trim().slice(0, 80) : '',
            url,
            icon,
          });
        }
      }
      linkGroups.push({ id, label, layout, items });
    }
  }

  let cameras = defaults.cameras;
  if (Array.isArray(src.cameras)) {
    cameras = [];
    for (let c = 0; c < src.cameras.length; c += 1) {
      const cam = src.cameras[c];
      if (!cam || typeof cam !== 'object') continue;
      const name = typeof cam.name === 'string' ? cam.name.trim().slice(0, 60) : '';
      const camSrc = typeof cam.src === 'string' ? cam.src.trim() : '';
      if (!name) {
        if (strict) errors.push(`Camera ${c + 1} is missing a name`);
        continue;
      }
      if (!isSafeUrl(camSrc)) {
        if (strict) errors.push(`Camera "${name}" has an invalid or unsafe stream URL`);
        continue;
      }

      const rawPrinter = cam.printer && typeof cam.printer === 'object' ? cam.printer : {};
      let printerUrl =
        typeof rawPrinter.url === 'string' ? rawPrinter.url.trim().replace(/\/+$/, '') : '';
      if (printerUrl && !isValidHttpUrl(printerUrl)) {
        if (strict) errors.push(`Camera "${name}" has an invalid PrusaLink URL`);
        printerUrl = '';
      }

      let host =
        typeof rawPrinter.host === 'string' ? rawPrinter.host.trim().slice(0, 128) : '';
      if (host && !isValidHost(host)) {
        if (strict) errors.push(`Camera "${name}" has an invalid Bambu Lab host/IP`);
        host = '';
      }

      const rawPort =
        rawPrinter.port !== undefined && rawPrinter.port !== '' && rawPrinter.port !== null
          ? Number(rawPrinter.port)
          : 8883;
      const portValid = Number.isInteger(rawPort) && rawPort >= 1 && rawPort <= 65535;
      const port = portValid ? rawPort : 8883;

      const rawSerial =
        typeof rawPrinter.serial === 'string' ? rawPrinter.serial.trim().slice(0, 64) : '';
      const serialValid = !rawSerial || /^[A-Za-z0-9_-]+$/.test(rawSerial);
      const serial = serialValid ? rawSerial : '';

      let printerType = ['none', 'prusa', 'bambu'].includes(rawPrinter.type)
        ? rawPrinter.type
        : printerUrl
          ? 'prusa'
          : host
            ? 'bambu'
            : 'none';

      if (strict) {
        if (printerType === 'prusa' && !printerUrl) {
          errors.push(`Camera "${name}" is missing a PrusaLink URL`);
        }
        if (printerType === 'bambu') {
          if (!host) errors.push(`Camera "${name}" is missing a Bambu Lab host/IP`);
          if (!portValid) errors.push(`Camera "${name}" has an invalid Bambu Lab port`);
          if (!rawSerial) {
            errors.push(`Camera "${name}" is missing a Bambu Lab serial number`);
          } else if (!serialValid) {
            errors.push(`Camera "${name}" has an invalid Bambu Lab serial number`);
          }
        }
      }

      const authType = ['digest', 'apiKey', 'none'].includes(rawPrinter.authType)
        ? rawPrinter.authType
        : 'digest';
      const username =
        typeof rawPrinter.username === 'string' && rawPrinter.username.trim()
          ? rawPrinter.username.trim().slice(0, 64)
          : 'maker';
      const password =
        typeof rawPrinter.password === 'string' ? rawPrinter.password.slice(0, 128) : '';
      const apiKey =
        typeof rawPrinter.apiKey === 'string' ? rawPrinter.apiKey.slice(0, 128) : '';
      const accessCode =
        typeof rawPrinter.accessCode === 'string'
          ? rawPrinter.accessCode.trim().slice(0, 64)
          : '';

      cameras.push({
        id:
          typeof cam.id === 'string' && cam.id.trim()
            ? cam.id.trim().slice(0, 48)
            : `cam_${c + 1}`,
        name,
        src: camSrc,
        printer: {
          type: printerType,
          url: printerUrl,
          authType,
          username,
          password,
          apiKey,
          host,
          port,
          serial,
          accessCode,
        },
      });
    }
  }

  if (strict && errors.length > 0) {
    const err = new Error(errors.join('; '));
    err.statusCode = 400;
    err.validationErrors = errors;
    throw err;
  }

  return {
    timezone,
    autoCloseLatvianHolidays,
    site,
    announcement,
    override,
    weeklyHours,
    exceptions,
    linkGroups,
    cameras,
  };
}

function writeAtomic(filePath, config) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, filePath);
  const stat = fs.statSync(filePath);
  fileCache.set(filePath, { mtimeMs: stat.mtimeMs, config });
}

function ensureDataFile(roomId = DEFAULT_ROOM_ID) {
  const filePath = getDataFilePath(roomId);
  if (!fs.existsSync(filePath)) {
    const initial = createDefaultConfig(roomId);
    writeAtomic(filePath, initial);
  }
  return filePath;
}

function readConfig(roomId = DEFAULT_ROOM_ID) {
  const filePath = ensureDataFile(roomId);
  const stat = fs.statSync(filePath);
  const cached = fileCache.get(filePath);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.config) {
    return JSON.parse(JSON.stringify(cached.config));
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    const normalized = validateAndNormalizeConfig(parsed, { strict: false, roomId });
    fileCache.set(filePath, { mtimeMs: stat.mtimeMs, config: normalized });
    return JSON.parse(JSON.stringify(normalized));
  } catch (err) {
    console.error(`[store:${roomId}] Failed to read config, falling back to defaults:`, err.message);
    return createDefaultConfig(roomId);
  }
}

function writeConfig(newConfig, roomId = DEFAULT_ROOM_ID) {
  const filePath = ensureDataFile(roomId);
  const normalized = validateAndNormalizeConfig(newConfig, { strict: true, roomId });
  writeAtomic(filePath, normalized);
  return JSON.parse(JSON.stringify(normalized));
}

function sanitizeCamerasForPublic(cameras) {
  if (!Array.isArray(cameras)) return [];
  return cameras.map((cam) => {
    const p = cam.printer && typeof cam.printer === 'object' ? cam.printer : {};
    const hasPrinter = Boolean(
      (p.type === 'prusa' && p.url) ||
        (p.type === 'bambu' && p.host && p.serial)
    );
    return {
      id: cam.id,
      name: cam.name,
      src: cam.src,
      hasPrinter,
    };
  });
}

function sanitizeConfigForAdmin(config) {
  const cloned = JSON.parse(JSON.stringify(config));
  if (Array.isArray(cloned.cameras)) {
    cloned.cameras = cloned.cameras.map((cam) => {
      const p = cam.printer && typeof cam.printer === 'object' ? cam.printer : {};
      const type = ['none', 'prusa', 'bambu'].includes(p.type)
        ? p.type
        : p.url
          ? 'prusa'
          : p.host
            ? 'bambu'
            : 'none';
      return {
        ...cam,
        printer: {
          type,
          url: p.url || '',
          authType: ['digest', 'apiKey', 'none'].includes(p.authType) ? p.authType : 'digest',
          username: p.username || 'maker',
          password: '',
          apiKey: '',
          hasPassword: Boolean(p.password),
          hasApiKey: Boolean(p.apiKey),
          host: p.host || '',
          port: Number.isInteger(p.port) ? p.port : 8883,
          serial: p.serial || '',
          accessCode: '',
          hasAccessCode: Boolean(p.accessCode),
        },
      };
    });
  }
  return cloned;
}

function mergePreservedSecrets(incomingConfig, existingConfig) {
  if (!incomingConfig || typeof incomingConfig !== 'object') return incomingConfig;
  const cloned = JSON.parse(JSON.stringify(incomingConfig));
  const existingMap = new Map();
  if (existingConfig && Array.isArray(existingConfig.cameras)) {
    for (const cam of existingConfig.cameras) {
      if (cam && cam.id) existingMap.set(cam.id, cam);
    }
  }

  if (Array.isArray(cloned.cameras)) {
    cloned.cameras = cloned.cameras.map((cam) => {
      if (!cam || typeof cam !== 'object') return cam;
      const prev = cam.id ? existingMap.get(cam.id) : null;
      const prevPrinter = prev && prev.printer ? prev.printer : {};
      const nextPrinter = cam.printer && typeof cam.printer === 'object' ? { ...cam.printer } : {};

      if (!nextPrinter.password && !nextPrinter.clearPassword && prevPrinter.password) {
        nextPrinter.password = prevPrinter.password;
      }
      if (!nextPrinter.apiKey && !nextPrinter.clearApiKey && prevPrinter.apiKey) {
        nextPrinter.apiKey = prevPrinter.apiKey;
      }
      if (!nextPrinter.accessCode && !nextPrinter.clearAccessCode && prevPrinter.accessCode) {
        nextPrinter.accessCode = prevPrinter.accessCode;
      }
      delete nextPrinter.clearPassword;
      delete nextPrinter.clearApiKey;
      delete nextPrinter.clearAccessCode;
      delete nextPrinter.hasPassword;
      delete nextPrinter.hasApiKey;
      delete nextPrinter.hasAccessCode;

      return { ...cam, printer: nextPrinter };
    });
  }
  return cloned;
}

function resetCache(roomId) {
  if (roomId) {
    fileCache.delete(getDataFilePath(roomId));
    return;
  }
  fileCache.clear();
}

module.exports = {
  DAY_KEYS,
  isSafeUrl,
  isValidHttpUrl,
  isValidHost,
  isValidTime,
  isValidDate,
  validateAndNormalizeConfig,
  sanitizeCamerasForPublic,
  sanitizeConfigForAdmin,
  mergePreservedSecrets,
  ensureDataFile,
  readConfig,
  writeConfig,
  resetCache,
  getDataFilePath,
};
