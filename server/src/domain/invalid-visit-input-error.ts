export class InvalidVisitInputError extends Error {
  readonly code: 'INVALID_VISIT_DATE' | 'INVALID_VISIT_PLACE';
  readonly field: 'date' | 'place';

  constructor(field: 'date' | 'place') {
    super(field === 'date' ? 'Дата посещения вне диапазона поездки' : 'Укажите место поездки');
    this.name = 'InvalidVisitInputError';
    this.field = field;
    this.code = field === 'date' ? 'INVALID_VISIT_DATE' : 'INVALID_VISIT_PLACE';
  }
}
