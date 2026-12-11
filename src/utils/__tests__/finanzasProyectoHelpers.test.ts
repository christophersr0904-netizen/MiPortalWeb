import { describe, it, expect } from 'vitest';
import {
  esIngresoDeProyecto,
  resumirIngresosProyecto,
  calcularRentabilidadProyecto
} from '../finanzasProyectoHelpers';
import type { IngresoRecord } from '../../types';

describe('REQ-PORTAFOLIO-04: finanzasProyectoHelpers (Ingresos, Balance Neto, Margen y ROI)', () => {
  it('rechaza ingresos con id_origen_vinculado vacío aunque tipo_origen sea PROYECTO (regresión startsWith(""))', () => {
    const ingresoSinVinculo: Partial<IngresoRecord> = {
      tipo_origen: 'PROYECTO',
      id_origen_vinculado: '',
      id_proyecto: ''
    };

    expect(esIngresoDeProyecto(ingresoSinVinculo, 'uuid-proy-1', 'PRO-001')).toBe(false);
    expect(esIngresoDeProyecto(ingresoSinVinculo, 'uuid-proy-2', 'PRO-002')).toBe(false);
  });

  it('vincula correctamente por id_proyecto UUID o código e id_origen_vinculado sin falsos positivos', () => {
    expect(
      esIngresoDeProyecto(
        { tipo_origen: 'PROYECTO', id_proyecto: 'uuid-proy-1', id_origen_vinculado: '' },
        'uuid-proy-1',
        'PRO-001'
      )
    ).toBe(true);

    expect(
      esIngresoDeProyecto(
        { tipo_origen: 'PROYECTO', id_origen_vinculado: 'PRO-001' },
        'uuid-proy-1',
        'PRO-001'
      )
    ).toBe(true);

    expect(
      esIngresoDeProyecto(
        { tipo_origen: 'PROYECTO', id_origen_vinculado: 'PRO-002' },
        'uuid-proy-1',
        'PRO-001'
      )
    ).toBe(false);
  });

  it('separa correctamente ingresos COBRADO vs PENDIENTE', () => {
    const lista: IngresoRecord[] = [
      {
        id: 'ing-1',
        user_id: 'u-1',
        codigo_legado: 'ING-001',
        tipo_origen: 'PROYECTO',
        id_proyecto: 'uuid-proy-1',
        id_origen_vinculado: 'PRO-001',
        categoria_ingreso: 'Honorarios',
        fecha_ingreso: '2026-12-01',
        descripcion_ingreso: 'Hito 1',
        moneda_original: 'PEN',
        monto_original: 1500,
        tipo_cambio: 1,
        monto_pen: 1500,
        estado_cobro: 'COBRADO',
        updated_at: '2026-12-01T00:00:00Z',
        sync_status: 'pending'
      },
      {
        id: 'ing-2',
        user_id: 'u-1',
        codigo_legado: 'ING-002',
        tipo_origen: 'PROYECTO',
        id_proyecto: 'uuid-proy-1',
        id_origen_vinculado: 'PRO-001',
        categoria_ingreso: 'Honorarios',
        fecha_ingreso: '2026-12-15',
        descripcion_ingreso: 'Hito 2',
        moneda_original: 'PEN',
        monto_original: 500,
        tipo_cambio: 1,
        monto_pen: 500,
        estado_cobro: 'PENDIENTE',
        updated_at: '2026-12-01T00:00:00Z',
        sync_status: 'pending'
      }
    ];

    expect(resumirIngresosProyecto(lista)).toEqual({
      ingresosCobrados: 1500,
      ingresosPendientes: 500
    });
  });

  it('calcula balanceNetoReal, balanceNetoProyectado, margenPct y roiPct correctamente', () => {
    const res = calcularRentabilidadProyecto({
      ac: 1000,
      ingresosCobrados: 1500,
      ingresosPendientes: 500
    });

    expect(res).toEqual({
      ingresosTotales: 2000,
      ingresosCobrados: 1500,
      ingresosPendientes: 500,
      balanceNetoReal: 500,
      balanceNetoProyectado: 1000,
      margenPct: 33.3,
      roiPct: 50
    });
  });

  it('protege estrictamente contra división por cero (ac === 0 e ingresosCobrados === 0)', () => {
    const sinCosto = calcularRentabilidadProyecto({
      ac: 0,
      ingresosCobrados: 800,
      ingresosPendientes: 200
    });
    expect(sinCosto.roiPct).toBeNull();
    expect(sinCosto.margenPct).toBe(100);
    expect(Number.isFinite(sinCosto.balanceNetoReal)).toBe(true);

    const sinIngresos = calcularRentabilidadProyecto({
      ac: 1200,
      ingresosCobrados: 0,
      ingresosPendientes: 0
    });
    expect(sinIngresos.margenPct).toBeNull();
    expect(sinIngresos.roiPct).toBe(-100);
    expect(sinIngresos.balanceNetoReal).toBe(-1200);

    const ambosCero = calcularRentabilidadProyecto({
      ac: 0,
      ingresosCobrados: 0,
      ingresosPendientes: 0
    });
    expect(ambosCero.margenPct).toBeNull();
    expect(ambosCero.roiPct).toBeNull();
  });
});
