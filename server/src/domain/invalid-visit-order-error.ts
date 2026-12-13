export class InvalidVisitOrderError extends Error {
  readonly code = 'INVALID_VISIT_ORDER';
  readonly field = 'visitIds';

  constructor() {
    super('Укажите все посещения выбранного дня без повторов');
    this.name = 'InvalidVisitOrderError';
  }
}
