-- ============================================================================
-- MIGRACIÓN: 20261225000001_finanzas_auditoria_hardening.sql
-- REQUERIMIENTO: REQ-FINANZAS-11 (Fase A - Seguridad, Realtime y Constraints)
-- DESCRIPCIÓN:
--   1. Publica public.configuracion_usuario en supabase_realtime (idempotente).
--   2. Homologa DEFAULT de user_id en tablas financieras a
--      COALESCE(auth.uid(), '00000000-0000-0000-0000-000000000001'::uuid).
--   3. Añade constraints CHECK (NOT VALID) en public.transferencias_financieras.
-- ============================================================================

-- 1. Publicación Realtime para configuracion_usuario (idempotente)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'configuracion_usuario'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.configuracion_usuario;
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 2. Homologar DEFAULT de user_id para soporte Local-First anónimo + autenticado
DO $$
DECLARE
  v_tabla text;
  v_tablas text[] := ARRAY[
    'gastos',
    'ingresos',
    'cuotas',
    'cuentas_financieras',
    'transferencias_financieras',
    'reglas_recurrencia_financiera'
  ];
BEGIN
  FOREACH v_tabla IN ARRAY v_tablas LOOP
    IF EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = v_tabla
        AND column_name = 'user_id'
    ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I ALTER COLUMN user_id SET DEFAULT COALESCE(auth.uid(), ''00000000-0000-0000-0000-000000000001''::uuid);',
        v_tabla
      );
    END IF;
  END LOOP;
END $$;

-- 3. Constraints CHECK (NOT VALID) en public.transferencias_financieras
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'transferencias_financieras'
  ) THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint
      WHERE conname = 'chk_transferencias_distinta_cuenta'
        AND conrelid = 'public.transferencias_financieras'::regclass
    ) THEN
      ALTER TABLE public.transferencias_financieras
        ADD CONSTRAINT chk_transferencias_distinta_cuenta
        CHECK (cuenta_origen_id <> cuenta_destino_id) NOT VALID;
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint
      WHERE conname = 'chk_transferencias_montos_validos'
        AND conrelid = 'public.transferencias_financieras'::regclass
    ) THEN
      ALTER TABLE public.transferencias_financieras
        ADD CONSTRAINT chk_transferencias_montos_validos
        CHECK (monto_origen >= 0 AND monto_destino >= 0 AND tipo_cambio > 0) NOT VALID;
    END IF;
  END IF;
END $$;

-- Recargar schema cache de PostgREST
NOTIFY pgrst, 'reload schema';
