-- ============================================================================
-- MIGRACIÓN: 20261212000002_finanzas_recurrencias_schema.sql
-- REQUISITO: REQ-FINANZAS-04 (Fase 4 — Motor Real de Pagos Fijos y Suscripciones)
-- DESCRIPCIÓN: Crea tabla canónica reglas_recurrencia_financiera con RLS estricto,
--              Realtime y columnas opcionales recurrencia_id + fecha_ocurrencia_original
--              en gastos e ingresos (idempotente).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.reglas_recurrencia_financiera (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  codigo_legado TEXT NOT NULL,
  tipo_flujo TEXT NOT NULL CHECK (tipo_flujo IN ('GASTO', 'INGRESO')),
  descripcion TEXT NOT NULL,
  categoria TEXT NOT NULL DEFAULT 'Varios',
  moneda_original TEXT NOT NULL DEFAULT 'PEN' CHECK (moneda_original IN ('PEN', 'USD', 'EUR')),
  monto_original NUMERIC(14, 2) NOT NULL DEFAULT 0,
  tipo_cambio NUMERIC(10, 4) NOT NULL DEFAULT 1,
  cuenta_id UUID NULL,
  metodo_pago TEXT,
  frecuencia TEXT NOT NULL CHECK (frecuencia IN ('SEMANAL', 'QUINCENAL', 'MENSUAL', 'BIMESTRAL', 'ANUAL')),
  dia_del_mes INTEGER CHECK (dia_del_mes IS NULL OR (dia_del_mes >= 1 AND dia_del_mes <= 31)),
  fecha_inicio DATE NOT NULL,
  fecha_fin DATE NULL,
  proxima_fecha_generacion DATE NOT NULL,
  horizonte_meses INTEGER NOT NULL DEFAULT 3,
  activa BOOLEAN NOT NULL DEFAULT TRUE,
  notas TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  sync_status TEXT NOT NULL DEFAULT 'synced',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reglas_recurrencia_fin_user ON public.reglas_recurrencia_financiera (user_id);
CREATE INDEX IF NOT EXISTS idx_reglas_recurrencia_fin_activa ON public.reglas_recurrencia_financiera (user_id, activa, proxima_fecha_generacion);

ALTER TABLE public.reglas_recurrencia_financiera ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'reglas_recurrencia_financiera' AND policyname = 'reglas_recurrencia_fin_owner_all'
  ) THEN
    CREATE POLICY reglas_recurrencia_fin_owner_all
      ON public.reglas_recurrencia_financiera
      FOR ALL
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;

-- Columnas opcionales de vínculo de recurrencia en gastos e ingresos
ALTER TABLE public.gastos
  ADD COLUMN IF NOT EXISTS recurrencia_id UUID NULL,
  ADD COLUMN IF NOT EXISTS fecha_ocurrencia_original DATE NULL;

ALTER TABLE public.ingresos
  ADD COLUMN IF NOT EXISTS recurrencia_id UUID NULL,
  ADD COLUMN IF NOT EXISTS fecha_ocurrencia_original DATE NULL;

-- Publicación Realtime (idempotente)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'reglas_recurrencia_financiera'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.reglas_recurrencia_financiera;
    END IF;
  END IF;
END $$;
