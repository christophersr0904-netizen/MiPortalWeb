-- ============================================================================
-- REQ-HABITOS-03: Taxonomía Dual (META_FINITA vs. PLAN_PROGRESIVO)
-- Migración idempotente para metas_planes.tipo_enfoque
-- ============================================================================

ALTER TABLE public.metas_planes
  ADD COLUMN IF NOT EXISTS tipo_enfoque TEXT DEFAULT 'META_FINITA';
