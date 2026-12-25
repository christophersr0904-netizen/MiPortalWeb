/**
 * ============================================================================
 * TEST: src/services/__tests__/finanzasSeguridadFaseA.test.ts
 * REQUERIMIENTO: REQ-FINANZAS-11 (Fase A — Seguridad, Sanitizers y Helpers)
 * ============================================================================
 */
import { describe, it, expect } from 'vitest';
import {
  sanitizarGastoPayload,
  sanitizarIngresoPayload,
  sanitizarCuentaFinancieraPayload,
  sanitizarTransferenciaFinancieraPayload
} from '../syncPayloadSanitizer';
import { convertirAMonedaDestino } from '../../utils/cuentasFinancierasHelpers';
import { DEFAULT_TIPO_CAMBIO } from '../../utils/finanzasHelpers';
import type {
  GastoRecord,
  IngresoRecord,
  CuentaFinancieraRecord,
  TransferenciaFinancieraRecord
} from '../../types';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

describe('REQ-FINANZAS-11: Seguridad y Blindaje Numérico (Fase A)', () => {
  it('1. sanitizarGastoPayload y sanitizarIngresoPayload acotan NaN, Infinity, overflow y tipo_cambio <= 0', () => {
    const gastoCorrupto: GastoRecord = {
      id: UUID_1,
      user_id: '00000000-0000-0000-0000-000000000001',
      codigo_legado: 'GAS-001',
      tipo_origen: 'PERSONAL',
      categoria_gasto: 'Alimentación',
      fecha_gasto: '2026-12-25',
      descripcion_gasto: 'Prueba overflow',
      moneda_original: 'USD',
      monto_original: Number.POSITIVE_INFINITY,
      tipo_cambio: -3.75,
      monto_pen: 1e15,
      estado_pago: 'PAGADO',
      updated_at: '2026-12-25T10:00:00.000Z',
      sync_status: 'pending'
    };

    const gSan = sanitizarGastoPayload(gastoCorrupto, UUID_USER);
    expect(gSan.user_id).toBe(UUID_USER);
    expect(Number.isFinite(gSan.monto_original)).toBe(true);
    expect(gSan.monto_original).toBe(0);
    expect(gSan.tipo_cambio).toBe(3.75);
    expect(gSan.monto_pen).toBe(999_999_999_999.99);

    const ingresoCorrupto: IngresoRecord = {
      id: UUID_2,
      user_id: '00000000-0000-0000-0000-000000000001',
      codigo_legado: 'ING-001',
      tipo_origen: 'HONORARIO',
      categoria_ingreso: 'Consultoría',
      fecha_ingreso: '2026-12-25',
      descripcion_ingreso: 'Ingreso NaN',
      moneda_original: 'EUR',
      monto_original: Number.NaN,
      tipo_cambio: 0,
      monto_pen: -500,
      estado_cobro: 'COBRADO',
      updated_at: '2026-12-25T10:00:00.000Z',
      sync_status: 'pending'
    };

    const iSan = sanitizarIngresoPayload(ingresoCorrupto, UUID_USER);
    expect(iSan.monto_original).toBe(0);
    expect(iSan.tipo_cambio).toBe(4.05);
    expect(iSan.monto_pen).toBe(0);
  });

  it('2. sanitizarCuentaFinancieraPayload redondea/acota dia_corte y dia_pago a [1, 31] y desgravamen % a [0, 100]', () => {
    const cuenta: CuentaFinancieraRecord = {
      id: UUID_1,
      user_id: '00000000-0000-0000-0000-000000000001',
      codigo_legado: 'CTA-001',
      nombre: 'Visa Signature',
      tipo_cuenta: 'TARJETA_CREDITO',
      moneda: 'PEN',
      saldo_inicial: -250.5,
      linea_credito_total: -5000,
      dia_corte: 35.7,
      dia_pago: 0.2,
      desgravamen_tipo: 'PORCENTAJE',
      desgravamen_valor: 150,
      tea_referencial: 2500,
      es_predeterminada: false,
      activa: true,
      version: 1,
      sync_status: 'pending',
      created_at: '2026-12-25T10:00:00.000Z',
      updated_at: '2026-12-25T10:00:00.000Z'
    };

    const cSan = sanitizarCuentaFinancieraPayload(cuenta, UUID_USER);
    expect(cSan.saldo_inicial).toBe(-250.5);
    expect(cSan.linea_credito_total).toBe(0);
    expect(cSan.dia_corte).toBe(31);
    expect(cSan.dia_pago).toBe(1);
    expect(cSan.desgravamen_valor).toBe(100);
    expect(cSan.tea_referencial).toBe(999.99);
  });

  it('3. sanitizarTransferenciaFinancieraPayload rechaza cuenta_origen_id === cuenta_destino_id o UUID inválido', () => {
    const autoTrf: TransferenciaFinancieraRecord = {
      id: UUID_1,
      user_id: '00000000-0000-0000-0000-000000000001',
      codigo_legado: 'TRF-001',
      tipo_transferencia: 'TRANSFERENCIA',
      cuenta_origen_id: UUID_1,
      cuenta_destino_id: UUID_1,
      monto_origen: 100,
      moneda_origen: 'PEN',
      monto_destino: 100,
      moneda_destino: 'PEN',
      tipo_cambio: 1,
      fecha: '2026-12-25',
      version: 1,
      sync_status: 'pending',
      created_at: '2026-12-25T10:00:00.000Z',
      updated_at: '2026-12-25T10:00:00.000Z'
    };
    expect(sanitizarTransferenciaFinancieraPayload(autoTrf, UUID_USER)).toBeNull();

    const uuidInvalido: TransferenciaFinancieraRecord = {
      ...autoTrf,
      cuenta_origen_id: '',
      cuenta_destino_id: UUID_2
    };
    expect(sanitizarTransferenciaFinancieraPayload(uuidInvalido, UUID_USER)).toBeNull();

    const valida: TransferenciaFinancieraRecord = {
      ...autoTrf,
      cuenta_origen_id: UUID_1,
      cuenta_destino_id: UUID_2,
      tipo_cambio: -2
    };
    const res = sanitizarTransferenciaFinancieraPayload(valida, UUID_USER);
    expect(res).not.toBeNull();
    expect(res?.tipo_cambio).toBe(1);
  });

  it('4. convertirAMonedaDestino aplica fallback DEFAULT_TIPO_CAMBIO.usd cuando tcUsd <= 0', () => {
    const resCero = convertirAMonedaDestino(375, 'PEN', 'USD', 0, 4.05);
    expect(resCero).toBeCloseTo(375 / DEFAULT_TIPO_CAMBIO.usd, 4);

    const resNeg = convertirAMonedaDestino(375, 'PEN', 'USD', -3.5, 4.05);
    expect(resNeg).toBeCloseTo(375 / DEFAULT_TIPO_CAMBIO.usd, 4);

    const resEur = convertirAMonedaDestino(405, 'PEN', 'EUR', 3.75, Number.NaN);
    expect(resEur).toBeCloseTo(405 / DEFAULT_TIPO_CAMBIO.eur, 4);
  });
});
