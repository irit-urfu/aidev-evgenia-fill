import { getTripDays } from './trip-date-range.ts';
import type { Trip } from './trip.ts';
import { InvalidVisitInputError } from './invalid-visit-input-error.ts';

export function validateTripDay(date: string, trip: Trip): void {
  try {
    getTripDays(date, date);
  } catch {
    throw new InvalidVisitInputError('date');
  }
  if (date < trip.startDate || date > trip.endDate) {
    throw new InvalidVisitInputError('date');
  }
}
