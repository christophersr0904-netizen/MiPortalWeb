-- ============================================================================
-- MIGRACIÓN: 20261211000003_hitos_wbs_calendar_cols.sql
-- REQUISITO: REQ-PORTAFOLIO-08 (Fase 7 — Sincronización Opcional de Hitos WBS
--            hacia Google Calendar)
-- DESCRIPCIÓN: Añade columnas opcionales `agendado_calendar` e `id_evento_calendar`
--              a `hitos_wbs` de manera idempotente.
-- ============================================================================

ALTER TABLE hitos_wbs
    ADD COLUMN IF NOT EXISTS agendado_calendar TEXT DEFAULT 'No';

ALTER TABLE hitos_wbs
    ADD COLUMN IF NOT EXISTS id_evento_calendar TEXT;
