import { describe, it, expect } from 'vitest';
import {
  avanzarFechaRecurrencia,
  calcularFechasPendientesMaterializar,
  calcularEquivalenteMensualPen,
  generarClaveOcurrencia
} from '../recurrenciaFinancieraHelpers';

describe('recurrenciaFinancieraHelpers (REQ-FINANZAS-04)', () => {
  it('avanzarFechaRecurrencia maneja MENSUAL con diaObjetivo=31 pasando por febrero (28/29), marzo (31) y cruce de año', () => {
    // 2026 no bisiesto: 31 Ene -> 28 Feb -> 31 Mar
    const feb2026 = avanzarFechaRecurrencia('2026-01-31', 'MENSUAL', 31);
    expect(feb2026).toBe('2026-02-28');
    const mar2026 = avanzarFechaRecurrencia(feb2026, 'MENSUAL', 31);
    expect(mar2026).toBe('2026-03-31');

    // 2028 bisiesto: 31 Ene -> 29 Feb -> 31 Mar
    const feb2028 = avanzarFechaRecurrencia('2028-01-31', 'MENSUAL', 31);
    expect(feb2028).toBe('2028-02-29');

    // Cruce de año: 31 Dic 2026 -> 31 Ene 2027
    expect(avanzarFechaRecurrencia('2026-12-31', 'MENSUAL', 31)).toBe('2027-01-31');
  });

  it('avanzarFechaRecurrencia calcula correctamente SEMANAL, QUINCENAL, BIMESTRAL y ANUAL', () => {
    expect(avanzarFechaRecurrencia('2026-12-01', 'SEMANAL')).toBe('2026-12-08');
    expect(avanzarFechaRecurrencia('2026-12-01', 'QUINCENAL')).toBe('2026-12-16');
    expect(avanzarFechaRecurrencia('2026-11-30', 'BIMESTRAL', 30)).toBe('2027-01-30');
    expect(avanzarFechaRecurrencia('2028-02-29', 'ANUAL', 29)).toBe('2029-02-28');
  });

  it('calcularFechasPendientesMaterializar respeta el horizonte de meses y fecha_fin', () => {
    const fechasConHorizonte = calcularFechasPendientesMaterializar(
      {
        frecuencia: 'MENSUAL',
        dia_del_mes: 15,
        fecha_inicio: '2026-12-15',
        fecha_fin: null,
        proxima_fecha_generacion: '2026-12-15',
        horizonte_meses: 3,
        activa: true
      },
      '2026-12-13',
      3
    );
    // Horizonte 3 meses desde 2026-12-13 => hasta 2027-03-13 => 2026-12-15, 2027-01-15, 2027-02-15
    expect(fechasConHorizonte).toEqual(['2026-12-15', '2027-01-15', '2027-02-15']);

    const fechasConFin = calcularFechasPendientesMaterializar(
      {
        frecuencia: 'MENSUAL',
        dia_del_mes: 15,
        fecha_inicio: '2026-12-15',
        fecha_fin: '2027-01-20',
        proxima_fecha_generacion: '2026-12-15',
        horizonte_meses: 3,
        activa: true
      },
      '2026-12-13',
      3
    );
    expect(fechasConFin).toEqual(['2026-12-15', '2027-01-15']);

    const fechasInactiva = calcularFechasPendientesMaterializar(
      {
        frecuencia: 'MENSUAL',
        dia_del_mes: 15,
        fecha_inicio: '2026-12-15',
        fecha_fin: null,
        proxima_fecha_generacion: '2026-12-15',
        horizonte_meses: 3,
        activa: false
      },
      '2026-12-13',
      3
    );
    expect(fechasInactiva).toEqual([]);
  });

  it('generarClaveOcurrencia deduplica de forma idempotente y calcularEquivalenteMensualPen anualiza/mensualiza en PEN', () => {
    expect(generarClaveOcurrencia('rec-1', '2026-12-15')).toBe('rec-1::2026-12-15');
    expect(generarClaveOcurrencia('rec-1', '2026-12-15T09:00:00Z')).toBe('rec-1::2026-12-15');

    expect(
      calcularEquivalenteMensualPen({ monto_original: 100, moneda_original: 'PEN', frecuencia: 'SEMANAL' }, 3.75, 4.10)
    ).toBe(433);
    expect(
      calcularEquivalenteMensualPen({ monto_original: 100, moneda_original: 'PEN', frecuencia: 'QUINCENAL' }, 3.75, 4.10)
    ).toBe(200);
    expect(
      calcularEquivalenteMensualPen({ monto_original: 20, moneda_original: 'USD', frecuencia: 'MENSUAL' }, 3.75, 4.10)
    ).toBe(75);
    expect(
      calcularEquivalenteMensualPen({ monto_original: 240, moneda_original: 'PEN', frecuencia: 'BIMESTRAL' }, 3.75, 4.10)
    ).toBe(120);
    expect(
      calcularEquivalenteMensualPen({ monto_original: 1200, moneda_original: 'PEN', frecuencia: 'ANUAL' }, 3.75, 4.10)
    ).toBe(100);
  });
});
