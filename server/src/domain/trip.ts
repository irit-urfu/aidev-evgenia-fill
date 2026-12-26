import { getTripDays } from './trip-date-range.ts';

export interface TripInput {
  name: string;
  startDate: string;
  endDate: string;
  destination?: string;
}

export interface Trip extends TripInput {
  id: string;
}

export interface TripDay {
  date: string;
  visits: [];
}

export class InvalidTripNameError extends Error {
  readonly code = 'INVALID_TRIP_NAME';
  readonly field = 'name';

  constructor() {
    super('Введите название поездки');
    this.name = 'InvalidTripNameError';
  }
}

export class InvalidTripDestinationError extends Error {
  readonly code = 'INVALID_DESTINATION';
  readonly field = 'destination';

  constructor() {
    super('Некорректное направление');
    this.name = 'InvalidTripDestinationError';
  }
}

export function validateTripInput(value: unknown): TripInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new InvalidTripNameError();
  }

  const input = value as Record<string, unknown>;
  if (typeof input.name !== 'string' || !input.name.trim()) {
    throw new InvalidTripNameError();
  }

  if (input.destination !== undefined && typeof input.destination !== 'string') {
    throw new InvalidTripDestinationError();
  }

  getTripDays(input.startDate as string, input.endDate as string);

  const destination = (input.destination as string | undefined)?.trim();
  return {
    name: input.name.trim(),
    startDate: input.startDate as string,
    endDate: input.endDate as string,
    ...(destination ? { destination } : {})
  };
}

export function projectTripDays(trip: Trip): TripDay[] {
  return getTripDays(trip.startDate, trip.endDate).map(date => ({ date, visits: [] }));
}
