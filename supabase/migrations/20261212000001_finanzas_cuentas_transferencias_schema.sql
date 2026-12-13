-- ============================================================================
-- MIGRACIÓN: 20261212000001_finanzas_cuentas_transferencias_schema.sql
-- REQUISITO: REQ-FINANZAS-03 (Fase 3 — Cuentas, Tarjetas de Crédito y Transferencias)
-- DESCRIPCIÓN: Crea tablas canónicas cuentas_financieras y transferencias_financieras
--              con RLS estricto, Realtime y columna opcional cuenta_id en gastos,
--              ingresos y cuotas (idempotente).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.cuentas_financieras (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  codigo_legado TEXT NOT NULL,
  nombre TEXT NOT NULL,
  tipo_cuenta TEXT NOT NULL CHECK (tipo_cuenta IN ('EFECTIVO', 'BANCO_AHORRO', 'BANCO_CORRIENTE', 'BILLETERA_DIGITAL', 'TARJETA_CREDITO')),
  entidad_financiera TEXT,
  moneda TEXT NOT NULL DEFAULT 'PEN' CHECK (moneda IN ('PEN', 'USD', 'EUR')),
  saldo_inicial NUMERIC(14, 2) NOT NULL DEFAULT 0,
  linea_credito_total NUMERIC(14, 2),
  dia_corte INTEGER CHECK (dia_corte IS NULL OR (dia_corte >= 1 AND dia_corte <= 31)),
  dia_pago INTEGER CHECK (dia_pago IS NULL OR (dia_pago >= 1 AND dia_pago <= 31)),
  desgravamen_tipo TEXT DEFAULT 'NINGUNO' CHECK (desgravamen_tipo IN ('NINGUNO', 'FIJO', 'PORCENTAJE')),
  desgravamen_valor NUMERIC(10, 4),
  desgravamen_exonerar_saldo_cero BOOLEAN NOT NULL DEFAULT TRUE,
  membresia_anual NUMERIC(12, 2),
  tea_referencial NUMERIC(8, 4),
  es_predeterminada BOOLEAN NOT NULL DEFAULT FALSE,
  activa BOOLEAN NOT NULL DEFAULT TRUE,
  notas TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  sync_status TEXT NOT NULL DEFAULT 'synced',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cuentas_financieras_user ON public.cuentas_financieras (user_id);
CREATE INDEX IF NOT EXISTS idx_cuentas_financieras_tipo ON public.cuentas_financieras (user_id, tipo_cuenta);

ALTER TABLE public.cuentas_financieras ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'cuentas_financieras' AND policyname = 'cuentas_financieras_owner_all'
  ) THEN
    CREATE POLICY cuentas_financieras_owner_all
      ON public.cuentas_financieras
      FOR ALL
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.transferencias_financieras (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  codigo_legado TEXT NOT NULL,
  tipo_transferencia TEXT NOT NULL CHECK (tipo_transferencia IN ('TRANSFERENCIA', 'PAGO_TARJETA')),
  cuenta_origen_id UUID NOT NULL,
  cuenta_destino_id UUID NOT NULL,
  monto_origen NUMERIC(14, 2) NOT NULL DEFAULT 0,
  moneda_origen TEXT NOT NULL DEFAULT 'PEN' CHECK (moneda_origen IN ('PEN', 'USD', 'EUR')),
  monto_destino NUMERIC(14, 2) NOT NULL DEFAULT 0,
  moneda_destino TEXT NOT NULL DEFAULT 'PEN' CHECK (moneda_destino IN ('PEN', 'USD', 'EUR')),
  tipo_cambio NUMERIC(10, 4) NOT NULL DEFAULT 1,
  fecha DATE NOT NULL DEFAULT CURRENT_DATE,
  descripcion TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  sync_status TEXT NOT NULL DEFAULT 'synced',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transferencias_financieras_user ON public.transferencias_financieras (user_id);
CREATE INDEX IF NOT EXISTS idx_transferencias_financieras_fecha ON public.transferencias_financieras (user_id, fecha DESC);
CREATE INDEX IF NOT EXISTS idx_transferencias_financieras_origen ON public.transferencias_financieras (cuenta_origen_id);
CREATE INDEX IF NOT EXISTS idx_transferencias_financieras_destino ON public.transferencias_financieras (cuenta_destino_id);

ALTER TABLE public.transferencias_financieras ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'transferencias_financieras' AND policyname = 'transferencias_financieras_owner_all'
  ) THEN
    CREATE POLICY transferencias_financieras_owner_all
      ON public.transferencias_financieras
      FOR ALL
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;

-- Columna opcional cuenta_id en gastos, ingresos y cuotas
ALTER TABLE public.gastos ADD COLUMN IF NOT EXISTS cuenta_id UUID NULL;
ALTER TABLE public.ingresos ADD COLUMN IF NOT EXISTS cuenta_id UUID NULL;
ALTER TABLE public.cuotas ADD COLUMN IF NOT EXISTS cuenta_id UUID NULL;

-- Publicación Realtime (idempotente)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'cuentas_financieras'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.cuentas_financieras;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'transferencias_financieras'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.transferencias_financieras;
    END IF;
  END IF;
END $$;
