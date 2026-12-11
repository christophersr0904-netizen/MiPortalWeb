-- ============================================================================
-- MIGRACIÓN: 20261211000001_tareas_nullable_proyecto_hito.sql
-- SISTEMA: PMO Personal Modular & Life OS
-- REQUISITO: REQ-FIX-SYNC-TAREAS-CUARENTENA-01
-- DESCRIPCIÓN: Permite tareas sueltas sin proyecto_id y/o sin hito_id en
--              Supabase eliminando las restricciones NOT NULL heredadas de
--              20261016000001_init_schema.sql de forma idempotente.
-- ============================================================================

ALTER TABLE IF EXISTS tareas ALTER COLUMN proyecto_id DROP NOT NULL;
ALTER TABLE IF EXISTS tareas ALTER COLUMN hito_id DROP NOT NULL;
