export class InvalidPlaceInputError extends Error {
  readonly code: 'INVALID_PLACE_NAME' | 'INVALID_PLACE_ADDRESS';
  readonly field: 'place.name' | 'place.address';

  constructor(field: 'place.name' | 'place.address') {
    super(field === 'place.name' ? 'Введите название места' : 'Некорректный адрес');
    this.name = 'InvalidPlaceInputError';
    this.field = field;
    this.code = field === 'place.name' ? 'INVALID_PLACE_NAME' : 'INVALID_PLACE_ADDRESS';
  }
}
