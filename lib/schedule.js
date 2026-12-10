const DAY_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_LABELS = {
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
  sun: 'Sun',
};

const WEEKDAY_MAP = {
  mon: 'mon',
  tue: 'tue',
  wed: 'wed',
  thu: 'thu',
  fri: 'fri',
  sat: 'sat',
  sun: 'sun',
};

function toMinutes(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return h * 60 + m;
}

function fromMinutes(mins) {
  const clamped = Math.max(0, Math.min(1440, mins));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function getDateParts(date = new Date(), timeZone = 'Europe/Riga') {
  const dtf = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = {};
  for (const part of dtf.formatToParts(date)) {
    if (part.type !== 'literal') {
      parts[part.type] = part.value;
    }
  }
  const hour = Number(parts.hour === '24' ? 0 : parts.hour);
  const minute = Number(parts.minute);
  const weekdayShort = String(parts.weekday || '').slice(0, 3).toLowerCase();
  const dayKey = WEEKDAY_MAP[weekdayShort] || 'mon';
  const dateStr = `${parts.year}-${parts.month}-${parts.day}`;
  const timeStr = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    dateStr,
    dayKey,
    hour,
    minute,
    minutesNow: hour * 60 + minute,
    timeStr,
  };
}

function addDaysToDateStr(dateStr, offsetDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  const jsDay = dt.getUTCDay(); // 0=Sun..6=Sat
  const dayKey = DAY_ORDER[(jsDay + 6) % 7];
  return { dateStr: `${yy}-${mm}-${dd}`, dayKey };
}

function daysBetween(startDate, endDate) {
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const s = Date.UTC(sy, sm - 1, sd);
  const e = Date.UTC(ey, em - 1, ed);
  return Math.round((e - s) / 86400000);
}

const holidayCache = new Map();

function getLatvianHolidayMap(year) {
  const y = Number(year);
  if (!holidayCache.has(y)) {
    const map = new Map();
    for (const h of getLatvianHolidays(y)) {
      map.set(h.date, h);
    }
    holidayCache.set(y, map);
  }
  return holidayCache.get(y);
}

function pickBestException(list) {
  let chosen = list[0];
  let bestSpan = daysBetween(chosen.startDate, chosen.endDate);
  for (let i = 1; i < list.length; i += 1) {
    const candidate = list[i];
    const span = daysBetween(candidate.startDate, candidate.endDate);
    if (span <= bestSpan) {
      chosen = candidate;
      bestSpan = span;
    }
  }
  return chosen;
}

function exceptionInterval(exc) {
  const isAllDayClosed =
    exc.type !== 'custom' && exc.type !== 'tentative' && exc.allDay !== false;
  if (isAllDayClosed) {
    return { startMin: 0, endMin: 1440 };
  }
  return {
    startMin: toMinutes(exc.start || '14:30'),
    endMin: toMinutes(exc.end || '18:30'),
  };
}

function formatDaySummary(segments, isFullDayHoliday, holidayReason) {
  const openSegs = segments.filter((s) => s.state === 'open');
  const maybeSegs = segments.filter((s) => s.state === 'tentative');
  const closedExcSegs = segments.filter(
    (s) => s.state === 'closed' && s.isException && !(s.startMin === 0 && s.endMin === 1440)
  );

  if (openSegs.length === 0 && maybeSegs.length === 0) {
    if (isFullDayHoliday && holidayReason) {
      return `Closed (${holidayReason})`;
    }
    return 'Closed';
  }

  const parts = [];
  if (openSegs.length > 0) {
    parts.push(`Open ${openSegs.map((s) => `${s.start}–${s.end}`).join(', ')}`);
  }
  if (maybeSegs.length > 0) {
    parts.push(`Maybe ${maybeSegs.map((s) => `${s.start}–${s.end}`).join(', ')}`);
  }
  if (closedExcSegs.length > 0) {
    parts.push(`Closed ${closedExcSegs.map((s) => `${s.start}–${s.end}`).join(', ')}`);
  }
  return parts.join(' · ');
}

function resolveDaySchedule(config, dateStr, dayKey) {
  const exceptions = Array.isArray(config.exceptions) ? config.exceptions : [];
  const matches = exceptions.filter(
    (exc) => exc && exc.startDate <= dateStr && dateStr <= exc.endDate
  );

  const closedMatches = matches
    .filter((exc) => exc.type !== 'custom' && exc.type !== 'tentative')
    .map((exc) => ({ exc, ...exceptionInterval(exc) }));
  const tentativeMatches = matches
    .filter((exc) => exc.type === 'tentative')
    .map((exc) => ({ exc, ...exceptionInterval(exc) }));
  const customMatches = matches
    .filter((exc) => exc.type === 'custom')
    .map((exc) => ({ exc, ...exceptionInterval(exc) }));

  let autoHoliday = null;
  if (config.autoCloseLatvianHolidays !== false) {
    const year = Number(String(dateStr).slice(0, 4));
    if (Number.isInteger(year)) {
      autoHoliday = getLatvianHolidayMap(year).get(dateStr) || null;
    }
  }

  const regular =
    (config.weeklyHours && config.weeklyHours[dayKey]) || {
      open: false,
      start: '14:30',
      end: '18:30',
    };
  const regularStartMin = toMinutes(regular.start || '14:30');
  const regularEndMin = toMinutes(regular.end || '18:30');
  const useRegularOpen =
    Boolean(regular.open) &&
    customMatches.length === 0 &&
    !autoHoliday &&
    regularStartMin < regularEndMin;

  const boundaries = new Set([0, 1440]);
  for (const item of [...closedMatches, ...tentativeMatches, ...customMatches]) {
    boundaries.add(item.startMin);
    boundaries.add(item.endMin);
  }
  if (useRegularOpen) {
    boundaries.add(regularStartMin);
    boundaries.add(regularEndMin);
  }

  const sortedPoints = Array.from(boundaries).sort((a, b) => a - b);
  const rawSegments = [];

  for (let i = 0; i < sortedPoints.length - 1; i += 1) {
    const a = sortedPoints[i];
    const b = sortedPoints[i + 1];
    if (a >= b) continue;

    const coveringClosed = closedMatches.filter((m) => m.startMin <= a && b <= m.endMin);
    const coveringTentative = tentativeMatches.filter((m) => m.startMin <= a && b <= m.endMin);
    const coveringCustom = customMatches.filter((m) => m.startMin <= a && b <= m.endMin);

    let seg;
    if (coveringClosed.length > 0) {
      const chosen = pickBestException(coveringClosed.map((m) => m.exc));
      seg = {
        startMin: a,
        endMin: b,
        start: fromMinutes(a),
        end: fromMinutes(b),
        state: 'closed',
        isException: true,
        isHoliday: false,
        reason: chosen.reason || '',
      };
    } else if (autoHoliday && coveringCustom.length === 0 && customMatches.length === 0) {
      seg = {
        startMin: a,
        endMin: b,
        start: fromMinutes(a),
        end: fromMinutes(b),
        state: 'closed',
        isException: true,
        isHoliday: true,
        reason: autoHoliday.reason,
      };
    } else if (coveringTentative.length > 0) {
      const chosen = pickBestException(coveringTentative.map((m) => m.exc));
      seg = {
        startMin: a,
        endMin: b,
        start: fromMinutes(a),
        end: fromMinutes(b),
        state: 'tentative',
        isException: true,
        isHoliday: false,
        reason: chosen.reason || '',
      };
    } else if (coveringCustom.length > 0) {
      const chosen = pickBestException(coveringCustom.map((m) => m.exc));
      seg = {
        startMin: a,
        endMin: b,
        start: fromMinutes(a),
        end: fromMinutes(b),
        state: 'open',
        isException: true,
        isHoliday: false,
        reason: chosen.reason || '',
      };
    } else if (useRegularOpen && regularStartMin <= a && b <= regularEndMin) {
      seg = {
        startMin: a,
        endMin: b,
        start: fromMinutes(a),
        end: fromMinutes(b),
        state: 'open',
        isException: false,
        isHoliday: false,
        reason: '',
      };
    } else {
      seg = {
        startMin: a,
        endMin: b,
        start: fromMinutes(a),
        end: fromMinutes(b),
        state: 'closed',
        isException: false,
        isHoliday: false,
        reason: '',
      };
    }

    const prev = rawSegments[rawSegments.length - 1];
    if (
      prev &&
      prev.endMin === seg.startMin &&
      prev.state === seg.state &&
      prev.isException === seg.isException &&
      prev.isHoliday === seg.isHoliday &&
      prev.reason === seg.reason
    ) {
      prev.endMin = seg.endMin;
      prev.end = seg.end;
    } else {
      rawSegments.push(seg);
    }
  }

  const openSegs = rawSegments.filter((s) => s.state === 'open');
  const tentativeSegs = rawSegments.filter((s) => s.state === 'tentative');
  const closedExcSegs = rawSegments.filter((s) => s.state === 'closed' && s.isException);
  const activeSegs = rawSegments.filter((s) => s.state === 'open' || s.state === 'tentative');

  const isException = rawSegments.some((s) => s.isException);
  const isHoliday =
    openSegs.length === 0 &&
    tentativeSegs.length === 0 &&
    closedExcSegs.length > 0 &&
    closedExcSegs.every((s) => s.isHoliday);

  let status = 'closed';
  if (tentativeSegs.length > 0) {
    status = 'tentative';
  } else if (openSegs.length > 0) {
    status = 'open';
  }

  const start = activeSegs.length > 0 ? activeSegs[0].start : regular.start || '14:30';
  const end =
    activeSegs.length > 0 ? activeSegs[activeSegs.length - 1].end : regular.end || '18:30';

  const reasonCandidate =
    closedExcSegs.find((s) => !s.isHoliday && s.reason) ||
    tentativeSegs.find((s) => s.reason) ||
    openSegs.find((s) => s.isException && s.reason) ||
    closedExcSegs.find((s) => s.reason);
  const reason = reasonCandidate ? reasonCandidate.reason : '';

  const summary = formatDaySummary(
    rawSegments,
    isHoliday,
    autoHoliday ? autoHoliday.reason : ''
  );

  return {
    status,
    isException,
    isHoliday,
    open: openSegs.length > 0,
    tentative: tentativeSegs.length > 0,
    start,
    end,
    reason,
    summary,
    openSegmentCount: openSegs.length,
    segments: rawSegments,
  };
}

function formatRegularHoursSummary(weeklyHours) {
  if (!weeklyHours) return '';
  const groups = [];
  for (const key of DAY_ORDER) {
    const day = weeklyHours[key];
    const sig = day && day.open ? `${day.start}–${day.end}` : 'closed';
    const last = groups[groups.length - 1];
    if (last && last.sig === sig) {
      last.days.push(key);
    } else {
      groups.push({ sig, days: [key] });
    }
  }

  const openGroups = groups.filter((g) => g.sig !== 'closed');
  if (openGroups.length === 0) return 'Closed all week';

  return openGroups
    .map((g) => {
      const first = DAY_LABELS[g.days[0]];
      const last = DAY_LABELS[g.days[g.days.length - 1]];
      const range =
        g.days.length === 1
          ? first
          : g.days.length === 2
            ? `${first}, ${last}`
            : `${first}–${last}`;
      return `${range}, ${g.sig}`;
    })
    .join(' · ');
}

function getTimeZoneOffsetMs(date, timeZone) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const p = {};
  for (const part of dtf.formatToParts(date)) {
    if (part.type !== 'literal') p[part.type] = part.value;
  }
  const asUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour === '24' ? 0 : p.hour),
    Number(p.minute),
    Number(p.second)
  );
  return asUtc - date.getTime();
}

function endOfTodayRigaIso(now = new Date(), timeZone = 'Europe/Riga') {
  const parts = getDateParts(now, timeZone);
  const next = addDaysToDateStr(parts.dateStr, 1);
  const [ny, nm, nd] = next.dateStr.split('-').map(Number);
  const approxMidnightUtc = new Date(Date.UTC(ny, nm - 1, nd, 0, 0, 0));
  const offset = getTimeZoneOffsetMs(approxMidnightUtc, timeZone);
  return new Date(approxMidnightUtc.getTime() - offset).toISOString();
}

function computeStatus(config, now = new Date()) {
  const timezone = config.timezone || 'Europe/Riga';
  const parts = getDateParts(now, timezone);
  const today = resolveDaySchedule(config, parts.dateStr, parts.dayKey);

  const rawOverride = config.override || { mode: 'auto', reason: '', expiresAt: null };
  const overrideNotExpired =
    !rawOverride.expiresAt || new Date(rawOverride.expiresAt).getTime() > now.getTime();
  const overrideActive =
    (rawOverride.mode === 'open' || rawOverride.mode === 'closed') && overrideNotExpired;

  let isOpen = false;
  let isTentative = false;
  let state = 'closed';
  let source = today.isException ? 'exception' : 'regular';
  let reason = '';

  if (overrideActive) {
    isOpen = rawOverride.mode === 'open';
    state = isOpen ? 'open' : 'closed';
    source = 'override';
    reason =
      rawOverride.reason ||
      (isOpen ? 'Manually opened by staff' : 'Temporarily closed by staff');
  } else {
    const currentSeg =
      today.segments.find(
        (seg) => seg.startMin <= parts.minutesNow && parts.minutesNow < seg.endMin
      ) || today.segments[0];

    state = currentSeg ? currentSeg.state : 'closed';
    isOpen = state === 'open';
    isTentative = state === 'tentative';
    source = (currentSeg && currentSeg.isException) || today.isException ? 'exception' : 'regular';
    if (currentSeg && currentSeg.reason) {
      reason = currentSeg.reason;
    } else if (state === 'tentative') {
      reason = 'May or may not be open';
    } else if (today.reason) {
      reason = today.reason;
    }
  }

  const weekSchedule = [];
  for (let offset = 0; offset < 7; offset += 1) {
    const dayInfo =
      offset === 0
        ? { dateStr: parts.dateStr, dayKey: parts.dayKey }
        : addDaysToDateStr(parts.dateStr, offset);
    const resolved = resolveDaySchedule(config, dayInfo.dateStr, dayInfo.dayKey);
    weekSchedule.push({
      dateStr: dayInfo.dateStr,
      dayKey: dayInfo.dayKey,
      dayLabel: DAY_LABELS[dayInfo.dayKey],
      isToday: offset === 0,
      status: resolved.status,
      open: resolved.open,
      tentative: Boolean(resolved.tentative),
      start: resolved.start,
      end: resolved.end,
      isException: resolved.isException,
      isHoliday: Boolean(resolved.isHoliday),
      reason: resolved.reason,
      summary: resolved.summary,
    });
  }

  return {
    state,
    isOpen,
    isTentative,
    source,
    reason,
    today: {
      dateStr: parts.dateStr,
      dayKey: parts.dayKey,
      dayLabel: DAY_LABELS[parts.dayKey],
      timeStr: parts.timeStr,
      status: today.status,
      open: today.open,
      tentative: Boolean(today.tentative),
      start: today.start,
      end: today.end,
      isException: today.isException,
      isHoliday: Boolean(today.isHoliday),
      reason: today.reason,
      summary: today.summary,
      segments: today.segments,
    },
    overrideActive,
    override: overrideActive
      ? {
          mode: rawOverride.mode,
          reason: rawOverride.reason || '',
          expiresAt: rawOverride.expiresAt || null,
        }
      : { mode: 'auto', reason: '', expiresAt: null },
    announcement: {
      enabled: Boolean(config.announcement && config.announcement.enabled && config.announcement.text),
      text: (config.announcement && config.announcement.text) || '',
    },
    regularHoursSummary: formatRegularHoursSummary(config.weeklyHours),
    timezone,
    weekSchedule,
    evaluatedAt: now.toISOString(),
  };
}

function computeMonthCalendar(config, year, month, now = new Date()) {
  const timezone = config.timezone || 'Europe/Riga';
  const todayParts = getDateParts(now, timezone);
  const y = Number(year);
  const m = Number(month);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const firstJsDay = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const firstWeekdayIndex = (firstJsDay + 6) % 7; // 0 = Mon .. 6 = Sun

  const monthLabel = new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, 1)));

  const days = [];
  for (let d = 1; d <= daysInMonth; d += 1) {
    const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const jsDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const dayKey = DAY_ORDER[(jsDay + 6) % 7];
    const resolved = resolveDaySchedule(config, dateStr, dayKey);
    days.push({
      dateStr,
      day: d,
      dayKey,
      dayLabel: DAY_LABELS[dayKey],
      isToday: dateStr === todayParts.dateStr,
      isPast: dateStr < todayParts.dateStr,
      status: resolved.status,
      open: resolved.open,
      tentative: Boolean(resolved.tentative),
      start: resolved.start,
      end: resolved.end,
      isException: resolved.isException,
      isHoliday: Boolean(resolved.isHoliday),
      reason: resolved.reason,
      summary: resolved.summary,
      openSegmentCount: resolved.openSegmentCount,
    });
  }

  return {
    year: y,
    month: m,
    monthKey: `${y}-${String(m).padStart(2, '0')}`,
    monthLabel,
    timezone,
    todayDateStr: todayParts.dateStr,
    firstWeekdayIndex,
    days,
  };
}

function getEasterSundayUtc(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

function formatUtcDate(dt) {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addObservedHolidayIfWeekend(list, year, month, day, baseReason) {
  const dt = new Date(Date.UTC(year, month - 1, day));
  const dow = dt.getUTCDay(); // 0=Sun, 6=Sat
  if (dow === 6 || dow === 0) {
    const offset = dow === 6 ? 2 : 1;
    const observed = new Date(dt.getTime() + offset * 86400000);
    const observedDate = formatUtcDate(observed);
    if (!list.some((item) => item.date === observedDate)) {
      list.push({ date: observedDate, reason: `${baseReason} (observed)` });
    }
  }
}

function getLatvianHolidays(year) {
  const y = Number(year);
  const easter = getEasterSundayUtc(y);
  const goodFriday = new Date(easter.getTime() - 2 * 86400000);
  const easterMonday = new Date(easter.getTime() + 1 * 86400000);

  const list = [
    { date: `${y}-01-01`, reason: "New Year's Day (LV)" },
    { date: formatUtcDate(goodFriday), reason: 'Good Friday (LV)' },
    { date: formatUtcDate(easterMonday), reason: 'Easter Monday (LV)' },
    { date: `${y}-05-01`, reason: 'Labour Day (LV)' },
    { date: `${y}-05-04`, reason: 'Restoration of Independence Day (LV)' },
    { date: `${y}-06-23`, reason: 'Līgo Day (LV)' },
    { date: `${y}-06-24`, reason: 'Jāņi / Midsummer Day (LV)' },
    { date: `${y}-11-18`, reason: 'Proclamation Day of Latvia (LV)' },
    { date: `${y}-12-24`, reason: 'Christmas Eve (LV)' },
    { date: `${y}-12-25`, reason: 'Christmas Day (LV)' },
    { date: `${y}-12-26`, reason: 'Second Day of Christmas (LV)' },
    { date: `${y}-12-31`, reason: "New Year's Eve (LV)" },
  ];

  // Latvian statutory observed-Monday rule for May 4 and Nov 18
  addObservedHolidayIfWeekend(list, y, 5, 4, 'Restoration of Independence Day (LV)');
  addObservedHolidayIfWeekend(list, y, 11, 18, 'Proclamation Day of Latvia (LV)');

  list.sort((a, b) => a.date.localeCompare(b.date));
  return list;
}

module.exports = {
  DAY_ORDER,
  DAY_LABELS,
  getDateParts,
  resolveDaySchedule,
  formatRegularHoursSummary,
  endOfTodayRigaIso,
  computeStatus,
  computeMonthCalendar,
  getLatvianHolidays,
};
