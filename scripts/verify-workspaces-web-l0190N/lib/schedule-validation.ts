const ISO_WITH_OFFSET = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$/;

export function parseScheduleDate(value: unknown) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new Error("计划时间必须包含明确的 UTC 或带偏移量的 ISO 时间");
  const match = ISO_WITH_OFFSET.exec(value);
  if (!match) throw new Error("计划时间必须使用带 Z 或时区偏移量的 ISO 时间");
  const [, year, month, day, hour, minute, second = "0", fraction = "", offset] = match;
  const numericMonth = Number(month);
  const numericDay = Number(day);
  const numericHour = Number(hour);
  const numericMinute = Number(minute);
  const numericSecond = Number(second);
  const offsetMatch = offset === "Z" ? null : /^([+-])(\d{2}):(\d{2})$/.exec(offset);
  const numericYear = Number(year);
  const daysInMonth = [31, (numericYear % 4 === 0 && (numericYear % 100 !== 0 || numericYear % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][numericMonth - 1] ?? 0;
  if (numericMonth < 1 || numericMonth > 12 || numericDay < 1 || numericDay > daysInMonth || numericHour > 23 || numericMinute > 59 || numericSecond > 59 || (offsetMatch && (Number(offsetMatch[2]) > 23 || Number(offsetMatch[3]) > 59))) {
    throw new Error("计划时间不是有效的日历时间");
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new Error("计划时间不是有效的时间");
  // Keep the lexical validation above separate from Date parsing: Date may normalize invalid dates in some runtimes.
  void fraction;
  return parsed;
}

export function validateSchedulePair(start: Date | null, end: Date | null) {
  if (start && end && end.getTime() <= start.getTime()) throw new Error("模块结束时间必须晚于开始时间");
}
