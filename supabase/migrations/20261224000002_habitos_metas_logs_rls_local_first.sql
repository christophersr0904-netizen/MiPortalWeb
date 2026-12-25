-- ============================================================================
-- MIGRACIÓN: 20261224000002_habitos_metas_logs_rls_local_first.sql
-- REQUISITO: REQ-HABITOS-11 (Fase A — Seguridad Crítica Hábitos, Metas y Sueño)
-- DESCRIPCIÓN:
--   1. Flexibiliza de forma idempotente la FK estricta `user_id REFERENCES auth.users(id)`
--      en `metas_planes`, `planes_accion_hitos`, `habitos_metas_vinculos` y
--      `habito_cumplimiento_logs` (alineándolas con `actividades_personales` y
--      `registros_sueno`) para evitar rechazos 23503 en modo Local-First.
--   2. Garantiza políticas RLS Local-First (`auth.uid() = user_id OR auth.uid() IS NULL`).
--   3. Registra de forma idempotente las 4 tablas en `supabase_realtime`.
-- ============================================================================

-- 1. Eliminar FKs estrictas sobre `user_id` hacia `auth.users` sin depender de nombre fijo
DO $$
DECLARE
  v_table TEXT;
  v_constraint TEXT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'metas_planes',
    'planes_accion_hitos',
    'habitos_metas_vinculos',
    'habito_cumplimiento_logs'
  ] LOOP
    IF to_regclass('public.' || v_table) IS NOT NULL THEN
      FOR v_constraint IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
        WHERE n.nspname = 'public'
          AND t.relname = v_table
          AND c.contype = 'f'
          AND a.attname = 'user_id'
      LOOP
        EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I;', v_table, v_constraint);
      END LOOP;

      EXECUTE format(
        'ALTER TABLE public.%I ALTER COLUMN user_id SET DEFAULT ''00000000-0000-0000-0000-000000000001''::uuid;',
        v_table
      );
    END IF;
  END LOOP;
END $$;

-- 2. Políticas RLS Local-First idempotentes
DO $$
BEGIN
  IF to_regclass('public.metas_planes') IS NOT NULL THEN
    ALTER TABLE public.metas_planes ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "Allow all on metas_planes" ON public.metas_planes;
    DROP POLICY IF EXISTS "Usuarios gestionan sus propias metas_planes" ON public.metas_planes;
    CREATE POLICY "Usuarios gestionan sus propias metas_planes"
      ON public.metas_planes
      FOR ALL
      USING (auth.uid() = user_id OR auth.uid() IS NULL)
      WITH CHECK (auth.uid() = user_id OR auth.uid() IS NULL);
  END IF;

  IF to_regclass('public.planes_accion_hitos') IS NOT NULL THEN
    ALTER TABLE public.planes_accion_hitos ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "Allow all on planes_accion_hitos" ON public.planes_accion_hitos;
    DROP POLICY IF EXISTS "Usuarios gestionan sus propios planes_accion_hitos" ON public.planes_accion_hitos;
    CREATE POLICY "Usuarios gestionan sus propios planes_accion_hitos"
      ON public.planes_accion_hitos
      FOR ALL
      USING (auth.uid() = user_id OR auth.uid() IS NULL)
      WITH CHECK (auth.uid() = user_id OR auth.uid() IS NULL);
  END IF;

  IF to_regclass('public.habitos_metas_vinculos') IS NOT NULL THEN
    ALTER TABLE public.habitos_metas_vinculos ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "Allow all on habitos_metas_vinculos" ON public.habitos_metas_vinculos;
    DROP POLICY IF EXISTS "Usuarios gestionan sus propios habitos_metas_vinculos" ON public.habitos_metas_vinculos;
    CREATE POLICY "Usuarios gestionan sus propios habitos_metas_vinculos"
      ON public.habitos_metas_vinculos
      FOR ALL
      USING (auth.uid() = user_id OR auth.uid() IS NULL)
      WITH CHECK (auth.uid() = user_id OR auth.uid() IS NULL);
  END IF;

  IF to_regclass('public.habito_cumplimiento_logs') IS NOT NULL THEN
    ALTER TABLE public.habito_cumplimiento_logs ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "Allow all on habito_cumplimiento_logs" ON public.habito_cumplimiento_logs;
    DROP POLICY IF EXISTS "Usuarios gestionan sus propios habito_cumplimiento_logs" ON public.habito_cumplimiento_logs;
    CREATE POLICY "Usuarios gestionan sus propios habito_cumplimiento_logs"
      ON public.habito_cumplimiento_logs
      FOR ALL
      USING (auth.uid() = user_id OR auth.uid() IS NULL)
      WITH CHECK (auth.uid() = user_id OR auth.uid() IS NULL);
  END IF;
END $$;

-- 3. Registro idempotente en publicación supabase_realtime
DO $$
DECLARE
  v_table TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY ARRAY[
      'metas_planes',
      'planes_accion_hitos',
      'habitos_metas_vinculos',
      'habito_cumplimiento_logs'
    ] LOOP
      IF to_regclass('public.' || v_table) IS NOT NULL
         AND NOT EXISTS (
           SELECT 1
           FROM pg_publication_tables
           WHERE pubname = 'supabase_realtime'
             AND schemaname = 'public'
             AND tablename = v_table
         )
      THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', v_table);
      END IF;
    END LOOP;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
