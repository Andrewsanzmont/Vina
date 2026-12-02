import { addDays, addMonths, format, parseISO } from 'date-fns';
import type {
  Assignment,
  Event,
  EventMinistry,
  EventSeries,
  EventType,
  RecurrenceFrequency,
  UUID,
} from '../types/domain';
import { createUuid } from '../lib/uuid';
import { addMinutesLocal, localSantiagoToUtcIso } from '../utils/datetime';

export interface RecurrenceGenerationInput {
  organizationId: UUID;
  createdBy: UUID;
  title: string;
  eventType: EventType;
  location: string;
  description?: string;
  instructions?: string;
  startDateLocal: string; // YYYY-MM-DD
  endDateLocal: string; // YYYY-MM-DD
  frequency: RecurrenceFrequency;
  intervalDays?: number;
  weekdays: number[]; // 0=Dom ... 6=Sáb
  startTimesLocal: string[]; // ['09:30', '12:30']
  durationMinutes: number;
  exceptionDatesLocal: string[];
  participatingMinistryIds: UUID[];
  defaultArrivalMinutesBefore?: number;
  seriesId?: UUID;
}

export interface GeneratedOccurrencePreview {
  dateLocal: string;
  startTimeLocal: string;
  endTimeLocal: string;
  startsAtUtc: string;
  endsAtUtc: string;
  alreadyExists: boolean;
}

export function previewRecurringOccurrences(
  input: RecurrenceGenerationInput,
  existingEvents: Event[]
): GeneratedOccurrencePreview[] {
  if (
    !input.startDateLocal ||
    !input.endDateLocal ||
    input.startDateLocal > input.endDateLocal ||
    input.startTimesLocal.length === 0
  ) {
    return [];
  }

  const exceptions = new Set(input.exceptionDatesLocal);
  const existingKeys = new Set(
    existingEvents
      .filter((e) => e.status !== 'cancelled')
      .map((e) => `${e.date_local}|${e.start_time_local}|${e.title.trim().toLowerCase()}`)
  );

  const selectedDates: string[] = [];
  const startDate = parseISO(`${input.startDateLocal}T12:00:00Z`);
  const endDate = parseISO(`${input.endDateLocal}T12:00:00Z`);

  if (input.frequency === 'weekly' || input.frequency === 'biweekly') {
    const stepDays = input.frequency === 'biweekly' ? 14 : 7;
    const weekdays = input.weekdays.length > 0 ? input.weekdays : [startDate.getUTCDay()];
    // Iterar semana a semana desde la semana inicial
    let cursor = startDate;
    // Retroceder al inicio de semana para cubrir todos los días de la primera semana, o avanzar día por día
    while (cursor <= endDate) {
      const daysSinceStart = Math.round(
        (cursor.getTime() - startDate.getTime()) / (86400 * 1000)
      );
      const weekIndex = Math.floor(daysSinceStart / 7);
      const matchesWeek = input.frequency === 'weekly' || weekIndex % (stepDays / 7) === 0;
      if (matchesWeek && weekdays.includes(cursor.getUTCDay())) {
        const dStr = format(cursor, 'yyyy-MM-dd');
        if (!exceptions.has(dStr)) {
          selectedDates.push(dStr);
        }
      }
      cursor = addDays(cursor, 1);
    }
  } else if (input.frequency === 'monthly') {
    let cursor = startDate;
    while (cursor <= endDate) {
      const dStr = format(cursor, 'yyyy-MM-dd');
      if (!exceptions.has(dStr)) {
        selectedDates.push(dStr);
      }
      cursor = addMonths(cursor, 1);
    }
  } else {
    const interval = Math.max(1, input.intervalDays ?? 7);
    let cursor = startDate;
    while (cursor <= endDate) {
      const dStr = format(cursor, 'yyyy-MM-dd');
      if (!exceptions.has(dStr)) {
        selectedDates.push(dStr);
      }
      cursor = addDays(cursor, interval);
    }
  }

  const normalizedTimes = Array.from(new Set(input.startTimesLocal)).sort();
  const previews: GeneratedOccurrencePreview[] = [];

  for (const dateLocal of selectedDates) {
    for (const startTimeLocal of normalizedTimes) {
      const startsAtUtc = localSantiagoToUtcIso(dateLocal, startTimeLocal);
      const end = addMinutesLocal(dateLocal, startTimeLocal, input.durationMinutes);
      const dupKey = `${dateLocal}|${startTimeLocal}|${input.title.trim().toLowerCase()}`;
      previews.push({
        dateLocal,
        startTimeLocal,
        endTimeLocal: end.timeLocal,
        startsAtUtc,
        endsAtUtc: end.utcIso,
        alreadyExists: existingKeys.has(dupKey),
      });
    }
  }

  return previews;
}

export function generateRecurringEventsBatch(
  input: RecurrenceGenerationInput,
  existingEvents: Event[]
): {
  series: EventSeries;
  events: Event[];
  eventMinistries: EventMinistry[];
  skippedDuplicatesCount: number;
} {
  const nowIso = new Date().toISOString();
  const seriesId = input.seriesId ?? createUuid();
  const arrivalOffset = input.defaultArrivalMinutesBefore ?? 60;

  const series: EventSeries = {
    id: seriesId,
    organization_id: input.organizationId,
    title: input.title,
    event_type: input.eventType,
    location: input.location,
    description: input.description,
    instructions: input.instructions,
    start_date_local: input.startDateLocal,
    end_date_local: input.endDateLocal,
    frequency: input.frequency,
    interval_days: input.intervalDays,
    weekdays: input.weekdays,
    start_times_local: input.startTimesLocal,
    duration_minutes: input.durationMinutes,
    exception_dates_local: input.exceptionDatesLocal,
    participating_ministry_ids: input.participatingMinistryIds,
    created_by: input.createdBy,
    created_at: nowIso,
  };

  const previews = previewRecurringOccurrences(input, existingEvents);
  const events: Event[] = [];
  const eventMinistries: EventMinistry[] = [];
  let skippedDuplicatesCount = 0;

  for (const occ of previews) {
    if (occ.alreadyExists) {
      skippedDuplicatesCount += 1;
      continue;
    }

    const eventId = createUuid();
    const ev: Event = {
      id: eventId,
      organization_id: input.organizationId,
      series_id: seriesId,
      title: input.title,
      event_type: input.eventType,
      date_local: occ.dateLocal,
      start_time_local: occ.startTimeLocal,
      end_time_local: occ.endTimeLocal,
      starts_at_utc: occ.startsAtUtc,
      ends_at_utc: occ.endsAtUtc,
      location: input.location,
      description: input.description,
      instructions: input.instructions,
      status: 'scheduled',
      created_by: input.createdBy,
      created_at: nowIso,
      updated_at: nowIso,
    };
    events.push(ev);

    const arrival = addMinutesLocal(occ.dateLocal, occ.startTimeLocal, -arrivalOffset);
    for (const ministryId of input.participatingMinistryIds) {
      eventMinistries.push({
        id: createUuid(),
        event_id: eventId,
        ministry_id: ministryId,
        arrival_time_local: arrival.timeLocal,
        arrival_at_utc: arrival.utcIso,
      });
    }
  }

  return { series, events, eventMinistries, skippedDuplicatesCount };
}

export type SeriesEditScope = 'single' | 'this_and_following' | 'future_series';

export function applyEventUpdateWithScope(params: {
  targetEvent: Event;
  scope: SeriesEditScope;
  todayLocal: string;
  patch: Partial<
    Pick<
      Event,
      'title' | 'date_local' | 'start_time_local' | 'end_time_local' | 'location' | 'description' | 'instructions'
    >
  >;
  events: Event[];
  assignments: Assignment[];
}): {
  updatedEvents: Event[];
  updatedAssignments: Assignment[];
  affectedConfirmedAssignmentIds: UUID[];
} {
  const { targetEvent, scope, todayLocal, patch, events, assignments } = params;
  const nowIso = new Date().toISOString();
  const affectedConfirmedAssignmentIds: UUID[] = [];

  const targetIds = new Set<UUID>();
  for (const ev of events) {
    if (ev.id === targetEvent.id) {
      if (ev.date_local >= todayLocal || scope === 'single') {
        targetIds.add(ev.id);
      }
      continue;
    }
    if (scope === 'single' || !targetEvent.series_id || ev.series_id !== targetEvent.series_id) {
      continue;
    }
    // Nunca modificar automáticamente eventos pasados
    if (ev.date_local < todayLocal) continue;

    if (scope === 'this_and_following' && ev.date_local >= targetEvent.date_local) {
      targetIds.add(ev.id);
    } else if (scope === 'future_series') {
      targetIds.add(ev.id);
    }
  }

  const materialTimeOrPlaceChanged = (before: Event, after: Event): boolean =>
    before.date_local !== after.date_local ||
    before.start_time_local !== after.start_time_local ||
    before.end_time_local !== after.end_time_local ||
    before.location !== after.location;

  const changedMaterialEvents = new Map<UUID, Event>();

  const updatedEvents = events.map((ev) => {
    if (!targetIds.has(ev.id)) return ev;
    const nextDate = scope === 'single' && patch.date_local ? patch.date_local : ev.date_local;
    const nextStart = patch.start_time_local ?? ev.start_time_local;
    const nextEnd = patch.end_time_local ?? ev.end_time_local;
    const nextEvent: Event = {
      ...ev,
      title: patch.title ?? ev.title,
      date_local: nextDate,
      start_time_local: nextStart,
      end_time_local: nextEnd,
      starts_at_utc: localSantiagoToUtcIso(nextDate, nextStart),
      ends_at_utc: localSantiagoToUtcIso(nextDate, nextEnd),
      location: patch.location ?? ev.location,
      description: patch.description ?? ev.description,
      instructions: patch.instructions ?? ev.instructions,
      updated_at: nowIso,
    };
    if (materialTimeOrPlaceChanged(ev, nextEvent)) {
      changedMaterialEvents.set(ev.id, nextEvent);
    }
    return nextEvent;
  });

  const updatedAssignments = assignments.map((a) => {
    const changedEv = changedMaterialEvents.get(a.event_id);
    if (!changedEv) return a;

    const nextAssignment: Assignment = {
      ...a,
      start_time_local: changedEv.start_time_local,
      end_time_local: changedEv.end_time_local,
      starts_at_utc: changedEv.starts_at_utc,
      ends_at_utc: changedEv.ends_at_utc,
      version: a.version + 1,
      updated_at: nowIso,
    };

    if (a.confirmation_status === 'confirmed' && !a.is_draft) {
      nextAssignment.confirmation_status = 'pending';
      nextAssignment.confirmed_at = null;
      affectedConfirmedAssignmentIds.push(a.id);
    }
    return nextAssignment;
  });

  return { updatedEvents, updatedAssignments, affectedConfirmedAssignmentIds };
}
