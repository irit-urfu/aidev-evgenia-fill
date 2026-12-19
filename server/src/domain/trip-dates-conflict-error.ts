export interface AffectedVisit {
  date: string;
  placeName: string;
}

export class TripDatesConflictError extends Error {
  readonly code = 'VISITS_OUTSIDE_DATES';
  readonly affectedVisits: AffectedVisit[];

  constructor(affectedVisits: AffectedVisit[]) {
    super(`На ${new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${affectedVisits[0].date}T00:00:00Z`))} запланированы посещения. Перенесите или удалите их перед изменением дат`);
    this.name = 'TripDatesConflictError';
    this.affectedVisits = affectedVisits;
  }
}
