const { DEFAULT_ROOM_ID, getRoom } = require('./rooms');

function createDefaultConfig(roomId = DEFAULT_ROOM_ID) {
  const room = getRoom(roomId);
  return {
    timezone: 'Europe/Riga',
    autoCloseLatvianHolidays: true,
    site: {
      name: room.defaultName,
      offers: [
        '3D printing',
        'CO2 lasering',
        'Large format printing',
        'Soldering',
        'Basic tools',
        'Cool people!',
      ],
    },
    announcement: {
      enabled: false,
      text: '',
    },
    override: {
      mode: 'auto',
      reason: '',
      expiresAt: null,
    },
    weeklyHours: {
      mon: { open: true, start: '14:30', end: '18:30' },
      tue: { open: true, start: '14:30', end: '18:30' },
      wed: { open: true, start: '14:30', end: '18:30' },
      thu: { open: true, start: '14:30', end: '18:30' },
      fri: { open: true, start: '14:30', end: '18:30' },
      sat: { open: false, start: '14:30', end: '18:30' },
      sun: { open: false, start: '14:30', end: '18:30' },
    },
    exceptions: [],
    linkGroups: [
      {
        id: 'services',
        label: 'Services',
        layout: 'grid',
        items: [
          {
            id: 'cameras',
            label: 'Cameras',
            meta: 'Admin only',
            url: 'https://cams.groundlab.space',
            icon: 'camera',
          },
          {
            id: 'files',
            label: 'Files',
            meta: 'Shared storage',
            url: 'http://files.groundlab.space/public/share/-el8ptzn3aCYhYnoHdCFVA',
            icon: 'folder',
          },
        ],
      },
      {
        id: 'workspace',
        label: 'Workspace & Tools',
        layout: 'grid',
        items: [
          {
            id: 'portal',
            label: 'The LAB portal',
            meta: '',
            url: 'https://docs.google.com/spreadsheets/d/1Oxk6vz1EwHDvbe5CbyLrEwX2u0do0rQXUoV6jNQ3Pv0/edit?gid=1406766610#gid=1406766610',
            icon: 'table',
          },
          {
            id: 'calculator',
            label: 'LAB Price calculator',
            meta: '',
            url: 'https://rtucloud1-my.sharepoint.com/:x:/g/personal/thelab_rtu_lv/IQABqJfOKbwhR7dy_YVy-0xfAcMM8U8gLcJrLL0ClRWBz8s?e=IPKj1A&nav=MTVfezA0MzkzQjNBLUUwNjQtNEM0Qi05RTBELTI0MThCMThCOTQxQn0',
            icon: 'calculator',
          },
        ],
      },
    ],
    cameras: [
      {
        id: 'firstPrinter',
        name: 'First Prusa',
        src: '/go2rtc/stream.html?src=firstPrinter&mode=mse&media=video',
        printer: {
          type: 'none',
          url: '',
          authType: 'digest',
          username: 'maker',
          password: '',
          apiKey: '',
          host: '',
          port: 8883,
          serial: '',
          accessCode: '',
        },
      },
      {
        id: 'middlePrinter',
        name: 'Middle Prusa',
        src: '/go2rtc/stream.html?src=middlePrinter&mode=mse&media=video',
        printer: {
          type: 'none',
          url: '',
          authType: 'digest',
          username: 'maker',
          password: '',
          apiKey: '',
          host: '',
          port: 8883,
          serial: '',
          accessCode: '',
        },
      },
      {
        id: 'youngestPrinter',
        name: 'Youngest Prusa',
        src: '/go2rtc/stream.html?src=youngestPrinter&mode=mse&media=video',
        printer: {
          type: 'none',
          url: '',
          authType: 'digest',
          username: 'maker',
          password: '',
          apiKey: '',
          host: '',
          port: 8883,
          serial: '',
          accessCode: '',
        },
      },
    ],
  };
}

module.exports = { createDefaultConfig };
