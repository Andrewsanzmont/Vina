import { afterEach, expect, it, vi } from 'vitest';
import { buildGetMyCalendarRpcParams as params } from '../services/supabase/supabasePersonalCalendarService';

afterEach(() => { vi.useRealTimers(); });

it('abre el calendario sin fechas explícitas usando hoy en Chile', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2027-01-03T01:30:00Z'));
  expect(params({ startDate: null, endDate: null })).toMatchObject({
    p_start_date: '2026-01-02', p_end_date: '2028-01-02', p_include_inactive: false,
  });
});

it('completa intervalos de Inicio, Reemplazos y Disponibilidad', () => {
  expect(params({startDate:'2027-01-02'}).p_end_date).toBe('2028-01-02');
  expect(params({endDate:'2028-01-02'}).p_start_date).toBe('2027-01-02');
});

it('respeta el límite de la RPC y rechaza rangos inválidos', () => {
  expect(params({startDate:'2027-01-01',endDate:'2029-01-01'}).p_end_date).toBe('2029-01-01');
  expect(()=>params({startDate:'2027-01-01',endDate:'2029-01-02'})).toThrow();
  expect(()=>params({startDate:'2027-01-04',endDate:'2027-01-03'})).toThrow();
});
