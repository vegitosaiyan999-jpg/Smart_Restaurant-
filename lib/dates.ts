const IST_OFFSET_MS = 330 * 60 * 1000;

/** Start of the current calendar day in Asia/Kolkata, independent of host timezone. */
export function startOfDayIST(now = new Date()): Date {
  const shifted = now.getTime() + IST_OFFSET_MS;
  const dayStartShifted = Math.floor(shifted / 86_400_000) * 86_400_000;
  return new Date(dayStartShifted - IST_OFFSET_MS);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

export function atTimeIST(dayStart: Date, hour: number, minute = 0): Date {
  return new Date(dayStart.getTime() + hour * 3_600_000 + minute * 60_000);
}

export function startOfDayISTDaysAgo(daysAgo: number, now = new Date()): Date {
  return addDays(startOfDayIST(now), -daysAgo);
}
