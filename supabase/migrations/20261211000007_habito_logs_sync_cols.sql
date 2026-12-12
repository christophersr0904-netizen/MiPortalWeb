-- ============================================================================
-- REQ-HABITOS-06: Columnas de Sync, Trazabilidad y Esfuerzo Real en
-- public.habito_cumplimiento_logs (idempotente)
-- ============================================================================

ALTER TABLE public.habito_cumplimiento_logs
  ADD COLUMN IF NOT EXISTS fecha_programada_original DATE,
  ADD COLUMN IF NOT EXISTS dias_desfase INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS duracion_estimada_horas NUMERIC(10, 4) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS duracion_real_horas NUMERIC(10, 4) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS valor_cuantitativo_sumado NUMERIC(12, 2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS es_rescate BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS es_rescate_minimo BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_habito_logs_user_habito_fecha
  ON public.habito_cumplimiento_logs (user_id, habito_id, fecha_registro);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.habito_cumplimiento_logs;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
