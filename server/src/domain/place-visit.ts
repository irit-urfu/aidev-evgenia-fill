import { validateTripDay } from './validate-trip-day.ts';
import type { Trip } from './trip.ts';
import { InvalidPlaceInputError } from './invalid-place-input-error.ts';
import { InvalidVisitInputError } from './invalid-visit-input-error.ts';

export interface PlaceInput {
  name: string;
  address?: string;
}

export interface Place extends PlaceInput {
  id: string;
  tripId: string;
}

export interface Visit {
  id: string;
  placeId: string;
  date: string;
  position: number;
}

export interface VisitView extends Visit {
  place: Place;
}

export interface VisitInput {
  date: string;
  placeId?: string;
  place?: PlaceInput;
}

function parsePlace(value: unknown): PlaceInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new InvalidPlaceInputError('place.name');
  }
  const place = value as Record<string, unknown>;
  if (typeof place.name !== 'string' || !place.name.trim()) {
    throw new InvalidPlaceInputError('place.name');
  }
  if (place.address !== undefined && typeof place.address !== 'string') {
    throw new InvalidPlaceInputError('place.address');
  }
  const address = (place.address as string | undefined)?.trim();
  return { name: place.name.trim(), ...(address ? { address } : {}) };
}

export function validateVisitInput(value: unknown, trip: Trip): VisitInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new InvalidVisitInputError('place');
  }
  const input = value as Record<string, unknown>;
  const hasId = input.placeId !== undefined;
  const hasPlace = input.place !== undefined;
  if (hasId === hasPlace) {
    throw new InvalidVisitInputError('place');
  }
  if (typeof input.date !== 'string') {
    throw new InvalidVisitInputError('date');
  }
  validateTripDay(input.date, trip);
  if (hasId) {
    if (typeof input.placeId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.placeId)) {
      throw new InvalidVisitInputError('place');
    }
    return { date: input.date, placeId: input.placeId };
  }
  return { date: input.date, place: parsePlace(input.place) };
}
