-- ============================================================================
-- MIGRACIÓN: 20261225000002_finanzas_recurrencia_unique.sql
-- REQUERIMIENTO: REQ-FINANZAS-12 (Fase B — Idempotencia Multi-Dispositivo)
-- DESCRIPCIÓN:
--   Crea índices únicos parciales sobre (user_id, recurrencia_id, fecha_ocurrencia_original)
--   en public.gastos y public.ingresos solo si no existen duplicados legados.
-- ============================================================================

DO $$
DECLARE
  v_dups_gastos integer := 0;
  v_dups_ingresos integer := 0;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'gastos'
  ) THEN
    SELECT COUNT(*) INTO v_dups_gastos
    FROM (
      SELECT user_id, recurrencia_id, fecha_ocurrencia_original
      FROM public.gastos
      WHERE recurrencia_id IS NOT NULL
        AND fecha_ocurrencia_original IS NOT NULL
      GROUP BY user_id, recurrencia_id, fecha_ocurrencia_original
      HAVING COUNT(*) > 1
    ) d;

    IF v_dups_gastos = 0 THEN
      CREATE UNIQUE INDEX IF NOT EXISTS idx_gastos_recurrencia_unica
        ON public.gastos (user_id, recurrencia_id, fecha_ocurrencia_original)
        WHERE recurrencia_id IS NOT NULL AND fecha_ocurrencia_original IS NOT NULL;
    ELSE
      RAISE NOTICE 'Omitido idx_gastos_recurrencia_unica: % grupos duplicados legados detectados en public.gastos.', v_dups_gastos;
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'ingresos'
  ) THEN
    SELECT COUNT(*) INTO v_dups_ingresos
    FROM (
      SELECT user_id, recurrencia_id, fecha_ocurrencia_original
      FROM public.ingresos
      WHERE recurrencia_id IS NOT NULL
        AND fecha_ocurrencia_original IS NOT NULL
      GROUP BY user_id, recurrencia_id, fecha_ocurrencia_original
      HAVING COUNT(*) > 1
    ) d;

    IF v_dups_ingresos = 0 THEN
      CREATE UNIQUE INDEX IF NOT EXISTS idx_ingresos_recurrencia_unica
        ON public.ingresos (user_id, recurrencia_id, fecha_ocurrencia_original)
        WHERE recurrencia_id IS NOT NULL AND fecha_ocurrencia_original IS NOT NULL;
    ELSE
      RAISE NOTICE 'Omitido idx_ingresos_recurrencia_unica: % grupos duplicados legados detectados en public.ingresos.', v_dups_ingresos;
    END IF;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
