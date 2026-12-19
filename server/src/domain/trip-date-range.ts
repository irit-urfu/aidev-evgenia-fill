import { InvalidTripDateRangeError } from './invalid-trip-date-range-error.ts';

function parseCalendarDate(value: string, field: 'startDate' | 'endDate'): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new InvalidTripDateRangeError(field, 'Некорректная дата');
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new InvalidTripDateRangeError(field, 'Некорректная дата');
  }

  return date;
}

export function getTripDays(startDate: string, endDate: string): string[] {
  const start = parseCalendarDate(startDate, 'startDate');
  const end = parseCalendarDate(endDate, 'endDate');

  if (end.getTime() < start.getTime()) {
    throw new InvalidTripDateRangeError(
      'endDate',
      'Дата окончания не может быть раньше даты начала'
    );
  }

  const days: string[] = [];
  const current = new Date(start.getTime());

  while (current.getTime() <= end.getTime()) {
    days.push(current.toISOString().slice(0, 10));
    current.setUTCDate(current.getUTCDate() + 1);
  }

  return days;
}
