import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getTripDays } from '../src/domain/trip-date-range.ts';
import { InvalidTripDateRangeError } from '../src/domain/invalid-trip-date-range-error.ts';

describe('getTripDays — FR-2.2, FR-2.6', () => {
  it('TC-01: возвращает все три Дня включительно', () => {
    assert.deepEqual(getTripDays('2026-11-07', '2026-11-09'), [
      '2026-11-07', '2026-11-08', '2026-11-09'
    ]);
  });

  it('TC-02: начальная дата равна конечной', () => {
    assert.deepEqual(getTripDays('2026-11-07', '2026-11-07'), ['2026-11-07']);
  });

  it('TC-03: переход на новый месяц', () => {
    assert.deepEqual(getTripDays('2026-11-30', '2026-12-02'), [
      '2026-11-30', '2026-12-01', '2026-12-02'
    ]);
  });

  it('TC-04: переход на новый год', () => {
    assert.deepEqual(getTripDays('2027-12-31', '2028-01-02'), [
      '2027-12-31', '2028-01-01', '2028-01-02'
    ]);
  });

  it('TC-05: 29 февраля в високосный год', () => {
    assert.deepEqual(getTripDays('2028-02-28', '2028-03-01'), [
      '2028-02-28', '2028-02-29', '2028-03-01'
    ]);
  });

  it('TC-06: отклоняет обратный диапазон с указанным полем и текстом', () => {
    assert.throws(
      () => getTripDays('2026-11-09', '2026-11-07'),
      error => error instanceof InvalidTripDateRangeError &&
        error.code === 'INVALID_DATE_RANGE' &&
        error.field === 'endDate' &&
        error.message === 'Дата окончания не может быть раньше даты начала'
    );
  });

  it('TC-07: отклоняет невозможную дату 30 февраля', () => {
    assert.throws(
      () => getTripDays('2026-02-30', '2026-03-02'),
      error => error instanceof InvalidTripDateRangeError &&
        error.code === 'INVALID_DATE_RANGE' &&
        error.field === 'startDate' && error.message === 'Некорректная дата'
    );
  });

  it('TC-08: требует двузначный день в YYYY-MM-DD', () => {
    assert.throws(
      () => getTripDays('2026-11-07', '2026-11-7'),
      error => error instanceof InvalidTripDateRangeError &&
        error.code === 'INVALID_DATE_RANGE' &&
        error.field === 'endDate' && error.message === 'Некорректная дата'
    );
  });

  it('TC-09: отклоняет пустую начальную дату', () => {
    assert.throws(
      () => getTripDays('', '2026-11-08'),
      error => error instanceof InvalidTripDateRangeError &&
        error.code === 'INVALID_DATE_RANGE' &&
        error.field === 'startDate' && error.message === 'Некорректная дата'
    );
  });

  it('TC-10: на смене года не меняет календарную дату из-за часового пояса', () => {
    assert.deepEqual(getTripDays('2026-12-31', '2027-01-01'), [
      '2026-12-31', '2027-01-01'
    ]);
  });
});
