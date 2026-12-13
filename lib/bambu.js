const crypto = require('crypto');
const path = require('path');
const tls = require('tls');

const CONNECT_TIMEOUT_MS = 5000;
const KEEPALIVE_SEC = 25;
const PING_INTERVAL_MS = 20000;
const RECONNECT_DELAYS_MS = [5000, 10000, 15000, 30000];
const IDLE_FALLBACK_MS = 3000;

const MQTT_CONNECT = 1;
const MQTT_CONNACK = 2;
const MQTT_PUBLISH = 3;
const MQTT_SUBSCRIBE = 8;
const MQTT_SUBACK = 9;
const MQTT_PINGREQ = 12;
const MQTT_PINGRESP = 13;
const MQTT_DISCONNECT = 14;

function encodeRemainingLength(len) {
  const bytes = [];
  let x = len;
  do {
    let digit = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) digit |= 0x80;
    bytes.push(digit);
  } while (x > 0);
  return Buffer.from(bytes);
}

function encodeUtf8(str) {
  const body = Buffer.from(String(str ?? ''), 'utf8');
  const lenBuf = Buffer.allocUnsafe(2);
  lenBuf.writeUInt16BE(body.length, 0);
  return Buffer.concat([lenBuf, body]);
}

function buildPacket(typeAndFlags, body) {
  const rem = encodeRemainingLength(body.length);
  return Buffer.concat([Buffer.from([typeAndFlags]), rem, body]);
}

function buildConnectPacket({ clientId, username, password, keepAlive = KEEPALIVE_SEC }) {
  const protoName = encodeUtf8('MQTT');
  const protoLevel = Buffer.from([0x04]); // MQTT 3.1.1
  let flags = 0x02; // Clean session
  if (username !== undefined && username !== null && username !== '') flags |= 0x80;
  if (password !== undefined && password !== null && password !== '') flags |= 0x40;

  const keepAliveBuf = Buffer.allocUnsafe(2);
  keepAliveBuf.writeUInt16BE(keepAlive, 0);

  const parts = [protoName, protoLevel, Buffer.from([flags]), keepAliveBuf, encodeUtf8(clientId)];
  if (flags & 0x80) parts.push(encodeUtf8(username));
  if (flags & 0x40) parts.push(encodeUtf8(password));

  return buildPacket(MQTT_CONNECT << 4, Buffer.concat(parts));
}

function buildSubscribePacket(packetId, topic) {
  const idBuf = Buffer.allocUnsafe(2);
  idBuf.writeUInt16BE(packetId, 0);
  const body = Buffer.concat([idBuf, encodeUtf8(topic), Buffer.from([0x00])]);
  return buildPacket((MQTT_SUBSCRIBE << 4) | 0x02, body);
}

function buildPublishPacket(topic, payloadStr) {
  const payload = Buffer.isBuffer(payloadStr)
    ? payloadStr
    : Buffer.from(String(payloadStr ?? ''), 'utf8');
  const body = Buffer.concat([encodeUtf8(topic), payload]);
  return buildPacket(MQTT_PUBLISH << 4, body);
}

function buildPingReqPacket() {
  return Buffer.from([MQTT_PINGREQ << 4, 0x00]);
}

function buildDisconnectPacket() {
  return Buffer.from([MQTT_DISCONNECT << 4, 0x00]);
}

class MqttDecoder {
  constructor(onPacket) {
    this.buf = Buffer.alloc(0);
    this.onPacket = onPacket;
  }

  push(chunk) {
    if (!chunk || !chunk.length) return;
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;

    while (this.buf.length >= 2) {
      const headerByte = this.buf[0];
      const type = (headerByte >> 4) & 0x0f;
      const flags = headerByte & 0x0f;

      let multiplier = 1;
      let remLen = 0;
      let offset = 1;
      let complete = false;

      while (offset < this.buf.length) {
        const encodedByte = this.buf[offset];
        offset += 1;
        remLen += (encodedByte & 0x7f) * multiplier;
        if ((encodedByte & 0x80) === 0) {
          complete = true;
          break;
        }
        multiplier *= 128;
        if (multiplier > 128 * 128 * 128) {
          throw new Error('Malformed MQTT remaining length');
        }
      }

      if (!complete || this.buf.length < offset + remLen) {
        break;
      }

      const payload = this.buf.subarray(offset, offset + remLen);
      this.buf = this.buf.subarray(offset + remLen);
      this.onPacket({ type, flags, payload });
    }
  }
}

function parsePublishPacket(flags, payload) {
  if (payload.length < 2) return null;
  const topicLen = payload.readUInt16BE(0);
  if (payload.length < 2 + topicLen) return null;
  const topic = payload.toString('utf8', 2, 2 + topicLen);
  let pos = 2 + topicLen;
  const qos = (flags >> 1) & 0x03;
  if (qos > 0) {
    if (payload.length < pos + 2) return null;
    pos += 2;
  }
  return { topic, data: payload.subarray(pos) };
}

function toFiniteNumber(val) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function extractJobName(rawPrint) {
  if (!rawPrint || typeof rawPrint !== 'object') return null;
  if (typeof rawPrint.subtask_name === 'string' && rawPrint.subtask_name.trim()) {
    return rawPrint.subtask_name.trim();
  }
  if (typeof rawPrint.gcode_file === 'string' && rawPrint.gcode_file.trim()) {
    const cleaned = rawPrint.gcode_file.trim().replace(/\\/g, '/');
    const base = path.posix.basename(cleaned);
    if (base) return base;
  }
  return null;
}

function mapBambuPrintState(cameraId, rawPrint, updatedAt) {
  const p = rawPrint && typeof rawPrint === 'object' ? rawPrint : {};
  const rawState = typeof p.gcode_state === 'string' ? p.gcode_state.trim().toUpperCase() : '';

  let state = 'IDLE';
  let tone = 'ready';

  if (rawState === 'RUNNING') {
    state = 'PRINTING';
    tone = 'printing';
  } else if (rawState === 'PREPARE' || rawState === 'SLICING') {
    state = 'PREPARING';
    tone = 'printing';
  } else if (rawState === 'PAUSE') {
    state = 'PAUSED';
    tone = 'amber';
  } else if (rawState === 'FINISH') {
    state = 'FINISHED';
    tone = 'amber';
  } else if (rawState === 'FAILED') {
    state = 'FAILED';
    tone = 'error';
  }

  let error = null;
  const printError = toFiniteNumber(p.print_error);
  if (printError !== null && printError !== 0) {
    state = 'ERROR';
    tone = 'error';
    const hex = (printError >>> 0).toString(16).toUpperCase().padStart(8, '0');
    error = `Print error (0x${hex})`;
  }

  const isIdle = state === 'IDLE';
  const rawProgress = isIdle ? null : toFiniteNumber(p.mc_percent);
  const progress = rawProgress !== null ? Math.max(0, Math.min(100, rawProgress)) : null;

  const rawRemMin = isIdle ? null : toFiniteNumber(p.mc_remaining_time);
  const timeRemainingSec =
    rawRemMin !== null && rawRemMin >= 0 ? Math.round(rawRemMin * 60) : null;

  const jobName = isIdle ? null : extractJobName(p);

  return {
    cameraId,
    configured: true,
    online: true,
    state,
    tone,
    progress,
    timeRemainingSec,
    jobName,
    tempNozzle: toFiniteNumber(p.nozzle_temper),
    targetNozzle: toFiniteNumber(p.nozzle_target_temper),
    tempBed: toFiniteNumber(p.bed_temper),
    targetBed: toFiniteNumber(p.bed_target_temper),
    updatedAt: updatedAt || new Date().toISOString(),
    error,
  };
}

function buildOfflineStatus(cameraId, errorMessage) {
  return {
    cameraId,
    configured: true,
    online: false,
    state: 'OFFLINE',
    tone: 'error',
    progress: null,
    timeRemainingSec: null,
    jobName: null,
    tempNozzle: null,
    targetNozzle: null,
    tempBed: null,
    targetBed: null,
    updatedAt: new Date().toISOString(),
    error: errorMessage || 'Printer unreachable',
  };
}

class BambuConnection {
  constructor(cameraId, printerCfg) {
    this.cameraId = cameraId;
    this.host = printerCfg.host;
    this.port = printerCfg.port || 8883;
    this.serial = printerCfg.serial;
    this.accessCode = printerCfg.accessCode || '';
    this.signature = `${this.host}|${this.port}|${this.serial}|${this.accessCode}`;

    this.socket = null;
    this.pingTimer = null;
    this.connectTimer = null;
    this.idleTimer = null;
    this.reconnectTimer = null;
    this.reconnectAttempt = 0;
    this.stopped = false;
    this.lastError = null;
    this.rawPrint = {};
    this.status = null;
  }

  start() {
    if (this.stopped) return;
    this.connect();
  }

  clearTimers() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.connectTimer) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  destroySocket() {
    if (this.socket) {
      try {
        this.socket.removeAllListeners();
        this.socket.destroy();
      } catch {
        // Ignore socket teardown errors
      }
      this.socket = null;
    }
  }

  stop() {
    this.stopped = true;
    this.clearTimers();
    if (this.socket && !this.socket.destroyed) {
      try {
        this.socket.write(buildDisconnectPacket());
      } catch {
        // Ignore write errors on shutdown
      }
    }
    this.destroySocket();
  }

  scheduleReconnect() {
    if (this.stopped || this.reconnectTimer) return;
    const delay =
      RECONNECT_DELAYS_MS[Math.min(this.reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)];
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.stopped) this.connect();
    }, delay);
    if (typeof this.reconnectTimer.unref === 'function') {
      this.reconnectTimer.unref();
    }
  }

  markOffline(errorMessage) {
    this.lastError = errorMessage || 'Printer unreachable';
    this.status = buildOfflineStatus(this.cameraId, this.lastError);
  }

  connect() {
    if (this.stopped) return;
    this.clearTimers();
    this.destroySocket();
    this.lastError = null;

    const decoder = new MqttDecoder((pkt) => this.handlePacket(pkt));
    const socket = tls.connect({
      host: this.host,
      port: this.port,
      rejectUnauthorized: false,
    });
    this.socket = socket;

    this.connectTimer = setTimeout(() => {
      if (this.socket === socket) {
        this.markOffline('Connection timed out');
        this.destroySocket();
        this.scheduleReconnect();
      }
    }, CONNECT_TIMEOUT_MS);
    if (typeof this.connectTimer.unref === 'function') {
      this.connectTimer.unref();
    }

    socket.on('secureConnect', () => {
      if (this.stopped || this.socket !== socket) return;
      const clientId = `groundlab_${crypto.randomBytes(4).toString('hex')}`;
      socket.write(
        buildConnectPacket({
          clientId,
          username: 'bblp',
          password: this.accessCode,
          keepAlive: KEEPALIVE_SEC,
        })
      );
    });

    socket.on('data', (chunk) => {
      if (this.stopped || this.socket !== socket) return;
      try {
        decoder.push(chunk);
      } catch (err) {
        this.markOffline(err.message || 'Invalid MQTT packet');
        this.destroySocket();
        this.scheduleReconnect();
      }
    });

    socket.on('error', (err) => {
      if (this.stopped || this.socket !== socket) return;
      if (!this.lastError) {
        this.markOffline((err && err.message) || 'Printer unreachable');
      }
    });

    socket.on('close', () => {
      if (this.socket !== socket) return;
      this.clearTimers();
      this.socket = null;
      if (!this.stopped) {
        if (!this.lastError) {
          this.markOffline('MQTT connection closed');
        }
        this.scheduleReconnect();
      }
    });
  }

  handlePacket(pkt) {
    if (this.stopped) return;

    if (pkt.type === MQTT_CONNACK) {
      if (this.connectTimer) {
        clearTimeout(this.connectTimer);
        this.connectTimer = null;
      }
      const returnCode = pkt.payload.length >= 2 ? pkt.payload[1] : 1;
      if (returnCode !== 0) {
        const msg =
          returnCode === 4 || returnCode === 5
            ? 'Authentication failed (check Access Code)'
            : `MQTT rejected (code ${returnCode})`;
        this.markOffline(msg);
        this.destroySocket();
        this.scheduleReconnect();
        return;
      }

      this.reconnectAttempt = 0;
      const reportTopic = `device/${this.serial}/report`;
      const requestTopic = `device/${this.serial}/request`;
      this.socket.write(buildSubscribePacket(1, reportTopic));
      this.socket.write(
        buildPublishPacket(
          requestTopic,
          JSON.stringify({ pushing: { sequence_id: '0', command: 'pushall' } })
        )
      );

      this.pingTimer = setInterval(() => {
        if (this.socket && !this.socket.destroyed) {
          try {
            this.socket.write(buildPingReqPacket());
          } catch {
            // Socket close handler will reconnect
          }
        }
      }, PING_INTERVAL_MS);
      if (typeof this.pingTimer.unref === 'function') {
        this.pingTimer.unref();
      }

      this.idleTimer = setTimeout(() => {
        this.idleTimer = null;
        if (!this.stopped && this.socket && !this.status) {
          this.status = mapBambuPrintState(this.cameraId, this.rawPrint);
        }
      }, IDLE_FALLBACK_MS);
      if (typeof this.idleTimer.unref === 'function') {
        this.idleTimer.unref();
      }
      return;
    }

    if (pkt.type === MQTT_PUBLISH) {
      const parsedPub = parsePublishPacket(pkt.flags, pkt.payload);
      if (!parsedPub) return;
      if (parsedPub.topic !== `device/${this.serial}/report`) return;

      let json;
      try {
        json = JSON.parse(parsedPub.data.toString('utf8'));
      } catch {
        return;
      }
      if (json && json.print && typeof json.print === 'object') {
        if (this.idleTimer) {
          clearTimeout(this.idleTimer);
          this.idleTimer = null;
        }
        Object.assign(this.rawPrint, json.print);
        this.status = mapBambuPrintState(this.cameraId, this.rawPrint);
      }
    }
  }
}

const connections = new Map();

function syncCameras(cameras) {
  const list = Array.isArray(cameras) ? cameras : [];
  const desired = new Map();

  for (const cam of list) {
    if (!cam || !cam.id || !cam.printer || cam.printer.type !== 'bambu') continue;
    const p = cam.printer;
    if (!p.host || !p.serial) continue;
    desired.set(cam.id, p);
  }

  for (const [camId, conn] of Array.from(connections.entries())) {
    const nextCfg = desired.get(camId);
    const nextSig = nextCfg
      ? `${nextCfg.host}|${nextCfg.port || 8883}|${nextCfg.serial}|${nextCfg.accessCode || ''}`
      : null;
    if (!nextSig || conn.signature !== nextSig) {
      conn.stop();
      connections.delete(camId);
    }
  }

  for (const [camId, cfg] of desired.entries()) {
    if (!connections.has(camId)) {
      const conn = new BambuConnection(camId, cfg);
      connections.set(camId, conn);
      conn.start();
    }
  }
}

function getStatuses(cameras) {
  const out = {};
  if (!Array.isArray(cameras)) return out;
  for (const cam of cameras) {
    if (!cam || !cam.id || !cam.printer || cam.printer.type !== 'bambu') continue;
    const conn = connections.get(cam.id);
    out[cam.id] = conn ? conn.status : null;
  }
  return out;
}

function testBambuConnection(cameraId, printerCfg, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const host = printerCfg && printerCfg.host;
    const port = (printerCfg && printerCfg.port) || 8883;
    const serial = printerCfg && printerCfg.serial;
    const accessCode = (printerCfg && printerCfg.accessCode) || '';

    if (!host || !serial) {
      resolve(buildOfflineStatus(cameraId, 'Host and serial number are required'));
      return;
    }

    let settled = false;
    let socket = null;
    let timer = null;
    let connackOk = false;
    const rawPrint = {};

    const finish = (statusObj) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (socket) {
        try {
          if (!socket.destroyed) socket.write(buildDisconnectPacket());
        } catch {
          // Ignore disconnect errors
        }
        try {
          socket.removeAllListeners();
          socket.destroy();
        } catch {
          // Ignore teardown errors
        }
      }
      resolve(statusObj);
    };

    timer = setTimeout(() => {
      if (connackOk) {
        finish(mapBambuPrintState(cameraId, rawPrint));
      } else {
        finish(buildOfflineStatus(cameraId, 'Connection timed out'));
      }
    }, timeoutMs);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }

    const decoder = new MqttDecoder((pkt) => {
      if (pkt.type === MQTT_CONNACK) {
        const returnCode = pkt.payload.length >= 2 ? pkt.payload[1] : 1;
        if (returnCode !== 0) {
          const msg =
            returnCode === 4 || returnCode === 5
              ? 'Authentication failed (check Access Code)'
              : `MQTT rejected (code ${returnCode})`;
          finish(buildOfflineStatus(cameraId, msg));
          return;
        }
        connackOk = true;
        socket.write(buildSubscribePacket(1, `device/${serial}/report`));
        socket.write(
          buildPublishPacket(
            `device/${serial}/request`,
            JSON.stringify({ pushing: { sequence_id: '0', command: 'pushall' } })
          )
        );
        return;
      }

      if (pkt.type === MQTT_PUBLISH) {
        const parsedPub = parsePublishPacket(pkt.flags, pkt.payload);
        if (!parsedPub || parsedPub.topic !== `device/${serial}/report`) return;
        let json;
        try {
          json = JSON.parse(parsedPub.data.toString('utf8'));
        } catch {
          return;
        }
        if (json && json.print && typeof json.print === 'object') {
          Object.assign(rawPrint, json.print);
          if (
            rawPrint.gcode_state !== undefined ||
            rawPrint.nozzle_temper !== undefined ||
            rawPrint.bed_temper !== undefined
          ) {
            finish(mapBambuPrintState(cameraId, rawPrint));
          }
        }
      }
    });

    socket = tls.connect({
      host,
      port,
      rejectUnauthorized: false,
    });

    socket.on('secureConnect', () => {
      const clientId = `groundlab_test_${crypto.randomBytes(4).toString('hex')}`;
      socket.write(
        buildConnectPacket({
          clientId,
          username: 'bblp',
          password: accessCode,
          keepAlive: KEEPALIVE_SEC,
        })
      );
    });

    socket.on('data', (chunk) => {
      try {
        decoder.push(chunk);
      } catch (err) {
        finish(buildOfflineStatus(cameraId, (err && err.message) || 'Invalid MQTT packet'));
      }
    });

    socket.on('error', (err) => {
      finish(buildOfflineStatus(cameraId, (err && err.message) || 'Printer unreachable'));
    });

    socket.on('close', () => {
      if (!settled) {
        finish(
          connackOk
            ? mapBambuPrintState(cameraId, rawPrint)
            : buildOfflineStatus(cameraId, 'MQTT connection closed')
        );
      }
    });
  });
}

function stopAllForTesting() {
  for (const conn of connections.values()) {
    conn.stop();
  }
  connections.clear();
}

module.exports = {
  MqttDecoder,
  buildConnectPacket,
  buildSubscribePacket,
  buildPublishPacket,
  buildPingReqPacket,
  buildDisconnectPacket,
  parsePublishPacket,
  mapBambuPrintState,
  syncCameras,
  getStatuses,
  testBambuConnection,
  stopAllForTesting,
};
