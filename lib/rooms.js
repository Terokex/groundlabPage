const DEFAULT_ROOM_ID = 'groundlab';

const ROOMS = {
  groundlab: {
    id: 'groundlab',
    defaultName: 'Groundlab',
    dataFileEnv: 'DATA_FILE',
    defaultDataFile: 'groundlab.json',
    counterUrlEnv: 'COUNTER_API_URL',
    counterKeyEnv: 'COUNTER_API_KEY',
    defaultCounterUrl: 'http://127.0.0.1:8787',
    hasFacer: true,
    basePath: '',
    apiPrefix: '/api',
  },
  skylab: {
    id: 'skylab',
    defaultName: 'Skylab',
    dataFileEnv: 'SKYLAB_DATA_FILE',
    defaultDataFile: 'skylab.json',
    counterUrlEnv: 'SKYLAB_COUNTER_API_URL',
    counterKeyEnv: 'SKYLAB_COUNTER_API_KEY',
    defaultCounterUrl: null,
    hasFacer: false,
    basePath: '/skylab',
    apiPrefix: '/api/skylab',
  },
};

const ROOM_IDS = Object.keys(ROOMS);

function isValidRoom(roomId) {
  return typeof roomId === 'string' && Object.prototype.hasOwnProperty.call(ROOMS, roomId);
}

function getRoom(roomId = DEFAULT_ROOM_ID) {
  if (!isValidRoom(roomId)) {
    const err = new Error(`Unknown room: ${roomId}`);
    err.statusCode = 404;
    throw err;
  }
  return ROOMS[roomId];
}

module.exports = {
  DEFAULT_ROOM_ID,
  ROOMS,
  ROOM_IDS,
  isValidRoom,
  getRoom,
};
