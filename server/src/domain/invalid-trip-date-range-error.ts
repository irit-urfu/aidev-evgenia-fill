export class InvalidTripDateRangeError extends Error {
  readonly code = 'INVALID_DATE_RANGE';
  readonly field: 'startDate' | 'endDate';

  constructor(field: 'startDate' | 'endDate', message: string) {
    super(message);
    this.name = 'InvalidTripDateRangeError';
    this.field = field;
  }
}
