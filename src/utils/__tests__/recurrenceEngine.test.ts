import { describe, it, expect } from 'vitest';
import {
  evaluarOcurrenciaEnFecha,
  construirRRuleRFC5545,
  construirEventoGoogleCalendarV3,
  construirUrlGoogleCalendar,
  generarArchivoICS,
  normalizarFechaIso,
  extraerCountDeRegla,
  aplicarCountEnRegla,
  contarOcurrenciasAntesDeFecha
} from '../recurrenceEngine';
import {
  formatearFechaDdMmYyyy,
  formatearFechaDdMm,
  parsearFechaDdMmYyyyAIso
} from '../timeFormatters';

describe('Motor Unificado de Recurrencias y Estándar RFC-5545 [REQ-UI-38-EXEC]', () => {
  describe('evaluarOcurrenciaEnFecha', () => {
    it('proyecta actividad puntual únicamente en su fecha_programada', () => {
      const puntual = {
        tipo_compromiso: 'PUNTUAL',
        frecuencia_ciclo: 'NINGUNA',
        fecha_programada: '2026-11-12'
      };
      expect(evaluarOcurrenciaEnFecha(puntual, '2026-11-11')).toBe(false);
      expect(evaluarOcurrenciaEnFecha(puntual, '2026-11-12')).toBe(true);
      expect(evaluarOcurrenciaEnFecha(puntual, '2026-11-13')).toBe(false);
    });

    it('respeta fecha_programada (inicio), fecha_fin (término) y excepciones_fechas', () => {
      const diaria = {
        tipo_compromiso: 'HABITUAL',
        frecuencia_ciclo: 'DIARIA',
        fecha_programada: '2026-11-10',
        fecha_fin: '2026-11-15',
        excepciones_fechas: ['2026-11-12']
      };
      expect(evaluarOcurrenciaEnFecha(diaria, '2026-11-09')).toBe(false);
      expect(evaluarOcurrenciaEnFecha(diaria, '2026-11-10')).toBe(true);
      expect(evaluarOcurrenciaEnFecha(diaria, '2026-11-12')).toBe(false);
      expect(evaluarOcurrenciaEnFecha(diaria, '2026-11-15')).toBe(true);
      expect(evaluarOcurrenciaEnFecha(diaria, '2026-11-16')).toBe(false);
    });

    it('distingue DIARIA_LABORAL (L-V) y FIN_SEMANA (S-D)', () => {
      const laboral = {
        tipo_compromiso: 'HABITUAL',
        frecuencia_ciclo: 'DIARIA_LABORAL',
        fecha_programada: '2026-11-09' // Lunes
      };
      // 2026-11-13 Viernes, 2026-11-14 Sábado, 2026-11-15 Domingo
      expect(evaluarOcurrenciaEnFecha(laboral, '2026-11-13')).toBe(true);
      expect(evaluarOcurrenciaEnFecha(laboral, '2026-11-14')).toBe(false);
      expect(evaluarOcurrenciaEnFecha(laboral, '2026-11-15')).toBe(false);

      const finde = {
        tipo_compromiso: 'HABITUAL',
        frecuencia_ciclo: 'FIN_SEMANA',
        fecha_programada: '2026-11-09'
      };
      expect(evaluarOcurrenciaEnFecha(finde, '2026-11-13')).toBe(false);
      expect(evaluarOcurrenciaEnFecha(finde, '2026-11-14')).toBe(true);
      expect(evaluarOcurrenciaEnFecha(finde, '2026-11-15')).toBe(true);
    });

    it('proyecta SEMANAL con días específicos e intervalos INTERVALO:N:SEMANAS', () => {
      const quincenal = {
        tipo_compromiso: 'HABITUAL',
        frecuencia_ciclo: 'SEMANAL',
        regla_repeticion: 'INTERVALO:2:SEMANAS;DIAS:LU,JU',
        fecha_programada: '2026-11-02' // Lunes semana 0
      };
      // Semana 0: Jue 2026-11-05 -> sí; Mar 2026-11-03 -> no
      expect(evaluarOcurrenciaEnFecha(quincenal, '2026-11-02')).toBe(true);
      expect(evaluarOcurrenciaEnFecha(quincenal, '2026-11-03')).toBe(false);
      expect(evaluarOcurrenciaEnFecha(quincenal, '2026-11-05')).toBe(true);
      // Semana 1 (intermedia): Lun 2026-11-09 -> no
      expect(evaluarOcurrenciaEnFecha(quincenal, '2026-11-09')).toBe(false);
      // Semana 2: Lun 2026-11-16 y Jue 2026-11-19 -> sí
      expect(evaluarOcurrenciaEnFecha(quincenal, '2026-11-16')).toBe(true);
      expect(evaluarOcurrenciaEnFecha(quincenal, '2026-11-19')).toBe(true);
    });

    it('proyecta QUINCENAL, MENSUAL e INTERVALO:N:DIAS correctamente', () => {
      const cadaTresDias = {
        tipo_compromiso: 'HABITUAL',
        frecuencia_ciclo: 'DIARIA',
        regla_repeticion: 'INTERVALO:3:DIAS',
        fecha_programada: '2026-11-01'
      };
      expect(evaluarOcurrenciaEnFecha(cadaTresDias, '2026-11-01')).toBe(true);
      expect(evaluarOcurrenciaEnFecha(cadaTresDias, '2026-11-02')).toBe(false);
      expect(evaluarOcurrenciaEnFecha(cadaTresDias, '2026-11-04')).toBe(true);

      const mensual31 = {
        tipo_compromiso: 'HABITUAL',
        frecuencia_ciclo: 'MENSUAL',
        fecha_programada: '2026-10-31'
      };
      expect(evaluarOcurrenciaEnFecha(mensual31, '2026-11-30')).toBe(true);
      expect(evaluarOcurrenciaEnFecha(mensual31, '2026-11-29')).toBe(false);

      const quincenal = {
        tipo_compromiso: 'HABITUAL',
        frecuencia_ciclo: 'QUINCENAL',
        fecha_programada: '2026-11-05' // Jueves
      };
      expect(evaluarOcurrenciaEnFecha(quincenal, '2026-11-12')).toBe(false);
      expect(evaluarOcurrenciaEnFecha(quincenal, '2026-11-19')).toBe(true);
    });
  });

  describe('RRULE RFC-5545, Google Calendar API v3, URL e ICS', () => {
    it('retorna null en RRULE para actividades puntuales', () => {
      expect(
        construirRRuleRFC5545({
          tipo_compromiso: 'PUNTUAL',
          frecuencia_ciclo: 'NINGUNA',
          fecha_programada: '2026-11-12'
        })
      ).toBeNull();
    });

    it('construye RRULE RFC-5545 exacto con BYDAY, INTERVAL y UNTIL', () => {
      const rrule = construirRRuleRFC5545({
        tipo_compromiso: 'HABITUAL',
        frecuencia_ciclo: 'SEMANAL',
        regla_repeticion: 'INTERVALO:2:SEMANAS;DIAS:LU,MI,VI',
        fecha_programada: '2026-11-12',
        fecha_fin: '2026-12-31'
      });
      const [fy, fm, fd] = '2026-12-31'.split('-').map(Number);
      const limiteDateLima = new Date(fy, fm - 1, fd, 23, 59, 59);
      const expectedUntil = limiteDateLima.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
      expect(rrule).toBe(`RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR;UNTIL=${expectedUntil}`);
    });

    it('construye evento Google Calendar v3 con zona America/Lima, recurrence y EXDATE', () => {
      const ev = construirEventoGoogleCalendarV3({
        id: 'act-uuid-1',
        codigo_legado: 'ACT-010',
        nombre_actividad: 'Entrenamiento 10K',
        categoria_vida: 'SALUD_DEPORTE',
        tipo_compromiso: 'HABITUAL',
        frecuencia_ciclo: 'DIARIA_LABORAL',
        fecha_programada: '2026-11-12',
        hora_inicio: '06:30',
        duracion_horas: 1.5,
        excepciones_fechas: ['2026-11-18']
      });

      expect(ev.summary).toBe('Entrenamiento 10K');
      expect(ev.start).toEqual({
        dateTime: '2026-11-12T06:30:00-05:00',
        timeZone: 'America/Lima'
      });
      expect(ev.end).toEqual({
        dateTime: '2026-11-12T08:00:00-05:00',
        timeZone: 'America/Lima'
      });
      expect(ev.recurrence).toEqual([
        'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
        'EXDATE;TZID=America/Lima:20261118T063000'
      ]);
      expect(ev.reminders).toEqual({
        useDefault: false,
        overrides: [{ method: 'popup', minutes: 10 }]
      });

      // Override de minutos de recordatorio explícito
      const evCustom = construirEventoGoogleCalendarV3({
        nombre_actividad: 'Reunión Estratégica',
        fecha_programada: '2026-11-12',
        recordatorio_minutos: 15
      });
      expect(evCustom.reminders).toEqual({
        useDefault: false,
        overrides: [{ method: 'popup', minutes: 15 }]
      });
      // Duración 0 / omitida usa 1 min representativo (REQ-FIX-CALENDARIO-DURACION-1MIN)
      expect(evCustom.start.dateTime).toBe('2026-11-12T08:00:00-05:00');
      expect(evCustom.end.dateTime).toBe('2026-11-12T08:01:00-05:00');

      const evMicroExplicito = construirEventoGoogleCalendarV3({
        nombre_actividad: 'Tomar vitaminas',
        fecha_programada: '2026-11-12',
        hora_inicio: '08:00',
        duracion_horas: 0
      });
      expect(evMicroExplicito.start.dateTime).toBe('2026-11-12T08:00:00-05:00');
      expect(evMicroExplicito.end.dateTime).toBe('2026-11-12T08:01:00-05:00');
    });

    it('construye URL estándar Google Calendar TEMPLATE y archivo .ics válidos', () => {
      const act = {
        id: 'act-url-1',
        codigo_legado: 'ACT-020',
        nombre_actividad: 'Estudio PMP',
        tipo_compromiso: 'HABITUAL',
        frecuencia_ciclo: 'DIARIA',
        fecha_programada: '2026-11-12',
        hora_inicio: '20:00',
        duracion_horas: 1
      };

      const url = construirUrlGoogleCalendar(act);
      expect(url).toContain('https://calendar.google.com/calendar/render?');
      expect(url).toContain('action=TEMPLATE');
      expect(url).toContain('ctz=America%2FLima');
      expect(url).toContain('dates=20261112T200000%2F20261112T210000');
      expect(url).toContain('recur=RRULE%3AFREQ%3DDAILY');

      const ics = generarArchivoICS(act);
      expect(ics).toContain('BEGIN:VCALENDAR');
      expect(ics).toContain('DTSTART;TZID=America/Lima:20261112T200000');
      expect(ics).toContain('DTEND;TZID=America/Lima:20261112T210000');
      expect(ics).toContain('RRULE:FREQ=DAILY');
      expect(ics).toContain('BEGIN:VALARM');
      expect(ics).toContain('ACTION:DISPLAY');
      expect(ics).toContain('TRIGGER:-PT10M');
      expect(ics).toContain('END:VALARM');
      expect(ics).toContain('END:VCALENDAR');
    });
  });

  describe('Normalización de Fechas y Formateo DD/MM/AAAA [REQ-SYNC-45-EXEC]', () => {
    it('normaliza fechas DD/MM/AAAA a ISO YYYY-MM-DD sin transponer día y mes (evita 400 en Google Calendar)', () => {
      // Caso crítico: 15/11/2026 antes fallaba como mes 15 -> 2026-15-11
      expect(normalizarFechaIso('15/11/2026')).toBe('2026-11-15');
      expect(normalizarFechaIso('05/11/2026')).toBe('2026-11-05');
      expect(normalizarFechaIso('15-11-2026')).toBe('2026-11-15');
      expect(normalizarFechaIso('2026-11-15')).toBe('2026-11-15');
      expect(normalizarFechaIso('2026-11-15T14:30:00.000Z')).toBe('2026-11-15');
      expect(normalizarFechaIso(undefined)).toBe('');
      expect(normalizarFechaIso(null)).toBe('');
    });

    it('formatea fechas a estándar latinoamericano DD/MM/AAAA con formatearFechaDdMmYyyy', () => {
      expect(formatearFechaDdMmYyyy('2026-11-15')).toBe('15/11/2026');
      expect(formatearFechaDdMmYyyy('2026-11-15T09:00:00')).toBe('15/11/2026');
      expect(formatearFechaDdMmYyyy('15/11/2026')).toBe('15/11/2026');
      expect(formatearFechaDdMmYyyy('', '-')).toBe('-');
      expect(formatearFechaDdMmYyyy(undefined)).toBe('-');
      expect(formatearFechaDdMmYyyy(null)).toBe('-');
    });

    it('formatea fechas cortas DD/MM con formatearFechaDdMm', () => {
      expect(formatearFechaDdMm('2026-11-15')).toBe('15/11');
      expect(formatearFechaDdMm('15/11/2026')).toBe('15/11');
      expect(formatearFechaDdMm(undefined, 'S/F')).toBe('S/F');
    });

    it('parsea strings DD/MM/AAAA hacia ISO YYYY-MM-DD con parsearFechaDdMmYyyyAIso', () => {
      expect(parsearFechaDdMmYyyyAIso('15/11/2026')).toBe('2026-11-15');
      expect(parsearFechaDdMmYyyyAIso('2026-11-15')).toBe('2026-11-15');
      expect(parsearFechaDdMmYyyyAIso('')).toBe('');
    });
  });

  describe('Límite por Repeticiones (COUNT=N) y Exclusión Mutua con UNTIL [REQ-UX-RECURRENCIA-07]', () => {
    it('proyecta exactamente 30 ocurrencias diarias (sesión #30 true, #31 false) y genera RRULE sin UNTIL', () => {
      const serie30 = {
        tipo_compromiso: 'HABITUAL',
        frecuencia_ciclo: 'DIARIA',
        regla_repeticion: aplicarCountEnRegla('DIAS:LU,MA,MI,JU,VI,SA,DO', 30),
        fecha_programada: '2026-12-01',
        // Incluso si hubiera fecha_fin residual, COUNT tiene precedencia y nunca se mezcla con UNTIL en RRULE
        fecha_fin: '2027-06-01',
        hora_inicio: '07:00',
        duracion_horas: 0.5
      };

      expect(extraerCountDeRegla(serie30.regla_repeticion)).toBe(30);
      expect(evaluarOcurrenciaEnFecha(serie30, '2026-11-30')).toBe(false);
      expect(evaluarOcurrenciaEnFecha(serie30, '2026-12-01')).toBe(true); // #1
      expect(evaluarOcurrenciaEnFecha(serie30, '2026-12-05')).toBe(true); // #5
      expect(evaluarOcurrenciaEnFecha(serie30, '2026-12-30')).toBe(true); // #30
      expect(evaluarOcurrenciaEnFecha(serie30, '2026-12-31')).toBe(false); // #31

      expect(contarOcurrenciasAntesDeFecha(serie30, '2026-12-05')).toBe(4);

      const rrule = construirRRuleRFC5545(serie30);
      expect(rrule).toBe('RRULE:FREQ=DAILY;COUNT=30');
      expect(rrule).not.toContain('UNTIL=');

      const evGcal = construirEventoGoogleCalendarV3(serie30);
      expect(evGcal.recurrence).toEqual(['RRULE:FREQ=DAILY;COUNT=30']);
    });

    it('respeta COUNT en series semanales con días específicos (ej. Lun/Mié/Vie x 5 sesiones)', () => {
      // 2026-12-02 es Miércoles: #1 Mié 2, #2 Vie 4, #3 Lun 7, #4 Mié 9, #5 Vie 11, #6 Lun 14 (false)
      const semanal5 = {
        tipo_compromiso: 'HABITUAL',
        frecuencia_ciclo: 'SEMANAL',
        regla_repeticion: 'DIAS:LU,MI,VI;COUNT=5',
        fecha_programada: '2026-12-02'
      };

      expect(evaluarOcurrenciaEnFecha(semanal5, '2026-12-02')).toBe(true); // #1
      expect(evaluarOcurrenciaEnFecha(semanal5, '2026-12-03')).toBe(false); // Jueves no aplica
      expect(evaluarOcurrenciaEnFecha(semanal5, '2026-12-04')).toBe(true); // #2
      expect(evaluarOcurrenciaEnFecha(semanal5, '2026-12-11')).toBe(true); // #5
      expect(evaluarOcurrenciaEnFecha(semanal5, '2026-12-14')).toBe(false); // #6 fuera de COUNT=5
      expect(construirRRuleRFC5545(semanal5)).toBe('RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;COUNT=5');
    });
  });
});

