/**
 * ============================================================================
 * ARCHIVO: src/utils/alertasFinancierasHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FINANZAS-05 (Fase 5 — Motor Puro de Alertas Proactivas)
 * DESCRIPCIÓN: Evalúa techos de presupuesto, ciclos de tarjetas de crédito,
 *              vencimientos próximos/vencidos y déficit de flujo de caja.
 * ============================================================================
 */

import type {
  GastoRecord,
  IngresoRecord,
  CuotaRecord,
  CuentaFinancieraRecord,
  TransferenciaFinancieraRecord
} from '../types';
import { convertirAPen } from './finanzasHelpers';
import {
  calcularCiclosTarjeta,
  calcularEstadoCuentaCiclo
} from './cuentasFinancierasHelpers';
import {
  detectarDeficitProximo30Dias,
  type FilaFlujoCajaPeriodo
} from './flujoCajaHelpers';

export type SeveridadAlertaFinanciera = 'CRITICA' | 'ADVERTENCIA' | 'INFO';

export type TipoAlertaFinanciera =
  | 'TECHO_PRESUPUESTO'
  | 'TARJETA_CORTE_PAGO'
  | 'VENCIMIENTO_CUOTA_PAGO'
  | 'DEFICIT_FLUJO_CAJA';

export type AccionDestinoAlerta =
  | 'PRESUPUESTOS'
  | 'CUENTAS_CUOTAS'
  | 'MOVIMIENTOS'
  | 'FLUJO_SALUD';

export interface AlertaFinanciera {
  id: string;
  tipo: TipoAlertaFinanciera;
  severidad: SeveridadAlertaFinanciera;
  titulo: string;
  detalle: string;
  ctaLabel: string;
  accionDestino: AccionDestinoAlerta;
  entidadId?: string;
}

export interface TechoAlertaInput {
  categoria: string;
  asignado: number;
}

export interface GenerarAlertasFinancierasParams {
  gastos: readonly GastoRecord[];
  ingresos: readonly IngresoRecord[];
  cuotas: readonly CuotaRecord[];
  cuentas: readonly CuentaFinancieraRecord[];
  transferencias: readonly TransferenciaFinancieraRecord[];
  techos: readonly TechoAlertaInput[];
  filasFlujoMensual: readonly FilaFlujoCajaPeriodo[];
  tcUsd: number;
  tcEur: number;
  fechaHoyIso?: string;
}

const PESO_SEVERIDAD: Record<SeveridadAlertaFinanciera, number> = {
  CRITICA: 0,
  ADVERTENCIA: 1,
  INFO: 2
};

function parseFechaHoy(fechaHoyIso?: string): { hoyDate: Date; hoyIso: string; ymHoy: string } {
  if (fechaHoyIso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(fechaHoyIso.trim());
    if (m) {
      const anio = Number(m[1]);
      const mes = Number(m[2]);
      const dia = Number(m[3]);
      return {
        hoyDate: new Date(anio, mes - 1, dia),
        hoyIso: `${m[1]}-${m[2]}-${m[3]}`,
        ymHoy: `${m[1]}-${m[2]}`
      };
    }
  }
  const d = new Date();
  const anio = d.getFullYear();
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return {
    hoyDate: new Date(anio, d.getMonth(), d.getDate()),
    hoyIso: `${anio}-${mes}-${dia}`,
    ymHoy: `${anio}-${mes}`
  };
}

function diffDiasDesdeHoy(hoyDate: Date, fechaIso: string): number {
  const f = (fechaIso || '').split('T')[0];
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f);
  if (!m) return 999;
  const target = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Math.round((target.getTime() - hoyDate.getTime()) / 86400000);
}

export function generarAlertasFinancierasProactivas({
  gastos,
  ingresos,
  cuotas,
  cuentas,
  transferencias,
  techos,
  filasFlujoMensual,
  tcUsd,
  tcEur,
  fechaHoyIso
}: GenerarAlertasFinancierasParams): AlertaFinanciera[] {
  const { hoyDate, ymHoy } = parseFechaHoy(fechaHoyIso);
  const alertas: AlertaFinanciera[] = [];

  // 1. Déficit proyectado próximos 30 días
  const deficit = detectarDeficitProximo30Dias(filasFlujoMensual);
  if (deficit.hayDeficit) {
    alertas.push({
      id: `alerta-deficit-${deficit.periodoDeficit || 'proximo'}`,
      tipo: 'DEFICIT_FLUJO_CAJA',
      severidad: 'CRITICA',
      titulo: `Déficit proyectado en ${deficit.periodoDeficit || 'próximos 30 días'}`,
      detalle: `Tu saldo proyectado cae a -S/ ${Math.abs(deficit.montoMinimoPen).toFixed(2)}. Revisa compromisos o reprograma egresos.`,
      ctaLabel: 'Ver Flujo de Caja',
      accionDestino: 'FLUJO_SALUD'
    });
  }

  // 2. Techos de Presupuesto (>= 100% CRITICA, >= 80% ADVERTENCIA) en mes actual
  const gastosMesActual = gastos.filter((g) => (g.fecha_gasto || '').startsWith(ymHoy));
  for (const techo of techos) {
    const limite = Number(techo.asignado || 0);
    if (limite <= 0) continue;
    const catLower = techo.categoria.toLowerCase();
    const primerToken = catLower.split(' ')[0];

    let gastadoPen = 0;
    for (const g of gastosMesActual) {
      const gCat = (g.categoria_gasto || '').toLowerCase();
      if (gCat === catLower || (primerToken && gCat.includes(primerToken))) {
        gastadoPen +=
          Number.isFinite(Number(g.monto_pen)) && Number(g.monto_pen) > 0
            ? Number(g.monto_pen)
            : convertirAPen(Number(g.monto_original || 0), g.moneda_original || 'PEN', tcUsd, tcEur);
      }
    }

    const pct = Math.round((gastadoPen / limite) * 100);
    if (pct >= 100) {
      const exceso = gastadoPen - limite;
      alertas.push({
        id: `alerta-techo-crit-${techo.categoria}`,
        tipo: 'TECHO_PRESUPUESTO',
        severidad: 'CRITICA',
        titulo: `Techo superado: ${techo.categoria} (${pct}%)`,
        detalle: `Gastado S/ ${gastadoPen.toFixed(2)} de S/ ${limite.toFixed(2)} (+S/ ${exceso.toFixed(2)} sobre el límite).`,
        ctaLabel: 'Ver Presupuestos',
        accionDestino: 'PRESUPUESTOS'
      });
    } else if (pct >= 80) {
      const restante = Math.max(0, limite - gastadoPen);
      alertas.push({
        id: `alerta-techo-adv-${techo.categoria}`,
        tipo: 'TECHO_PRESUPUESTO',
        severidad: 'ADVERTENCIA',
        titulo: `Techo al ${pct}%: ${techo.categoria}`,
        detalle: `Quedan S/ ${restante.toFixed(2)} disponibles de tu límite mensual de S/ ${limite.toFixed(2)}.`,
        ctaLabel: 'Ver Presupuestos',
        accionDestino: 'PRESUPUESTOS'
      });
    }
  }

  // 3. Tarjetas de Crédito: días para pago <= 3 (CRITICA) o días para corte <= 3 (ADVERTENCIA)
  for (const cuenta of cuentas) {
    if (cuenta.activa === false || cuenta.tipo_cuenta !== 'TARJETA_CREDITO') continue;
    const ciclos = calcularCiclosTarjeta(cuenta.dia_corte || 25, cuenta.dia_pago || 10, hoyDate);
    const simbolo = cuenta.moneda === 'USD' ? '$' : cuenta.moneda === 'EUR' ? '€' : 'S/';

    if (ciclos.diasParaPago >= 0 && ciclos.diasParaPago <= 3) {
      const estadoCerrado = calcularEstadoCuentaCiclo(
        cuenta,
        gastos,
        ingresos,
        cuotas,
        transferencias,
        ciclos.cicloCerrado.inicio,
        ciclos.cicloCerrado.fin,
        tcUsd,
        tcEur,
        ciclos.cicloCerrado.fechaPago
      );
      const estadoActual = calcularEstadoCuentaCiclo(
        cuenta,
        gastos,
        ingresos,
        cuotas,
        transferencias,
        ciclos.cicloActual.inicio,
        ciclos.cicloActual.fin,
        tcUsd,
        tcEur,
        ciclos.cicloActual.fechaPago
      );
      const montoEstimado = estadoCerrado.totalAPagar > 0 ? estadoCerrado.totalAPagar : estadoActual.totalAPagar;
      alertas.push({
        id: `alerta-tc-pago-${cuenta.id}`,
        tipo: 'TARJETA_CORTE_PAGO',
        severidad: 'CRITICA',
        titulo: `Pago próximo: ${cuenta.nombre} (${ciclos.diasParaPago === 0 ? 'hoy' : `en ${ciclos.diasParaPago}d`})`,
        detalle: `Estimado a pagar del ciclo: ${simbolo} ${montoEstimado.toFixed(2)}.`,
        ctaLabel: 'Ver Estado',
        accionDestino: 'CUENTAS_CUOTAS',
        entidadId: cuenta.id
      });
    } else if (ciclos.diasParaCorte >= 0 && ciclos.diasParaCorte <= 3) {
      alertas.push({
        id: `alerta-tc-corte-${cuenta.id}`,
        tipo: 'TARJETA_CORTE_PAGO',
        severidad: 'ADVERTENCIA',
        titulo: `Cierre de ciclo: ${cuenta.nombre} (${ciclos.diasParaCorte === 0 ? 'hoy' : `en ${ciclos.diasParaCorte}d`})`,
        detalle: `Tu fecha de corte es el ${ciclos.cicloActual.fin}. Revisa tus consumos del periodo.`,
        ctaLabel: 'Ver Estado',
        accionDestino: 'CUENTAS_CUOTAS',
        entidadId: cuenta.id
      });
    }
  }

  // 4. Vencimientos de cuotas impagas y gastos programados
  for (const cuota of cuotas) {
    const est = (cuota.estado_cuota || '').toUpperCase();
    if (est === 'PAGADO' || est === 'PAGADA') continue;
    const diff = diffDiasDesdeHoy(hoyDate, cuota.fecha_vencimiento);
    if (diff < 0) {
      alertas.push({
        id: `alerta-cuota-venc-${cuota.id}`,
        tipo: 'VENCIMIENTO_CUOTA_PAGO',
        severidad: 'CRITICA',
        titulo: `Cuota vencida: ${cuota.entidad_financiera} (${cuota.numero_cuota}/${cuota.total_cuotas})`,
        detalle: `Venció hace ${Math.abs(diff)} día(s) · ${cuota.moneda} ${Number(cuota.monto_cuota || 0).toFixed(2)}.`,
        ctaLabel: 'Ir a Cuotas',
        accionDestino: 'CUENTAS_CUOTAS',
        entidadId: cuota.id
      });
    } else if (diff <= 7) {
      alertas.push({
        id: `alerta-cuota-prox-${cuota.id}`,
        tipo: 'VENCIMIENTO_CUOTA_PAGO',
        severidad: 'ADVERTENCIA',
        titulo: `Cuota próxima: ${cuota.entidad_financiera} (${diff === 0 ? 'hoy' : `en ${diff}d`})`,
        detalle: `Cuota ${cuota.numero_cuota}/${cuota.total_cuotas} por ${cuota.moneda} ${Number(cuota.monto_cuota || 0).toFixed(2)}.`,
        ctaLabel: 'Ir a Cuotas',
        accionDestino: 'CUENTAS_CUOTAS',
        entidadId: cuota.id
      });
    }
  }

  for (const gasto of gastos) {
    const est = (gasto.estado_pago || '').toUpperCase();
    if (est !== 'PROGRAMADO' && est !== 'PENDIENTE') continue;
    const diff = diffDiasDesdeHoy(hoyDate, gasto.fecha_gasto);
    if (diff < 0) {
      alertas.push({
        id: `alerta-gasto-venc-${gasto.id}`,
        tipo: 'VENCIMIENTO_CUOTA_PAGO',
        severidad: 'CRITICA',
        titulo: `Pago programado vencido: ${gasto.descripcion_gasto}`,
        detalle: `Venció hace ${Math.abs(diff)} día(s) · S/ ${Number(gasto.monto_pen || 0).toFixed(2)}.`,
        ctaLabel: 'Conciliar',
        accionDestino: 'MOVIMIENTOS',
        entidadId: gasto.id
      });
    } else if (diff <= 7) {
      alertas.push({
        id: `alerta-gasto-prox-${gasto.id}`,
        tipo: 'VENCIMIENTO_CUOTA_PAGO',
        severidad: 'ADVERTENCIA',
        titulo: `Pago próximo: ${gasto.descripcion_gasto} (${diff === 0 ? 'hoy' : `en ${diff}d`})`,
        detalle: `Compromiso programado por S/ ${Number(gasto.monto_pen || 0).toFixed(2)}.`,
        ctaLabel: 'Ver Programados',
        accionDestino: 'MOVIMIENTOS',
        entidadId: gasto.id
      });
    }
  }

  return alertas.sort((a, b) => PESO_SEVERIDAD[a.severidad] - PESO_SEVERIDAD[b.severidad]);
}
