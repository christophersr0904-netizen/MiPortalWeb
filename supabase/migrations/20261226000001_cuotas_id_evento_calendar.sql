-- ============================================================================
-- MIGRACIÓN: 20261226000001_cuotas_id_evento_calendar.sql
-- REQUISITO: REQ-CALENDARIO-11 (Fase A — Alineación id_evento_calendar en cuotas)
-- DESCRIPCIÓN: Agrega la columna id_evento_calendar en public.cuotas de forma
--              idempotente para persistir el vínculo con Google Calendar API v3
--              entre dispositivos y evitar duplicados en push retroactivo.
-- ============================================================================

ALTER TABLE public.cuotas
  ADD COLUMN IF NOT EXISTS id_evento_calendar TEXT;

NOTIFY pgrst, 'reload schema';
