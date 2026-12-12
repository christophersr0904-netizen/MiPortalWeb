-- ============================================================================
-- REQ-FIX-FINANZAS-SYNC-PARIDAD-01: Tablas Canónicas Financieras en Supabase
-- Crea public.gastos, public.ingresos y public.cuotas alineadas 1:1 con
-- syncPayloadSanitizer.ts, RLS por auth.uid() y publicación Realtime.
-- ============================================================================

-- 1. TABLA CANÓNICA: public.gastos
CREATE TABLE IF NOT EXISTS public.gastos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  codigo_legado TEXT,
  tipo_origen TEXT DEFAULT 'PERSONAL',
  id_origen_vinculado TEXT,
  categoria_gasto TEXT DEFAULT 'General',
  fecha_gasto DATE,
  fecha_ejecucion_real DATE,
  descripcion_gasto TEXT NOT NULL DEFAULT 'Gasto sin descripción',
  moneda_original TEXT DEFAULT 'PEN',
  monto_original NUMERIC(14, 2) NOT NULL DEFAULT 0,
  tipo_cambio NUMERIC(10, 4) NOT NULL DEFAULT 1.0,
  monto_pen NUMERIC(14, 2) NOT NULL DEFAULT 0,
  modalidad TEXT DEFAULT 'CONTADO',
  metodo_pago TEXT DEFAULT 'EFECTIVO',
  estado_pago TEXT DEFAULT 'PAGADO',
  comprobante_url TEXT,
  id_evento_calendar TEXT,
  sync_status TEXT DEFAULT 'synced',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_gastos_user_id ON public.gastos (user_id);
CREATE INDEX IF NOT EXISTS idx_gastos_fecha ON public.gastos (fecha_gasto);

ALTER TABLE public.gastos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "gastos_owner_all" ON public.gastos;
CREATE POLICY "gastos_owner_all"
  ON public.gastos
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 2. TABLA CANÓNICA: public.ingresos
CREATE TABLE IF NOT EXISTS public.ingresos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  codigo_legado TEXT,
  tipo_origen TEXT DEFAULT 'HONORARIO',
  id_origen_vinculado TEXT,
  categoria_ingreso TEXT DEFAULT 'General',
  fecha_ingreso DATE,
  fecha_ejecucion_real DATE,
  descripcion_ingreso TEXT NOT NULL DEFAULT 'Ingreso sin descripción',
  moneda_original TEXT DEFAULT 'PEN',
  monto_original NUMERIC(14, 2) NOT NULL DEFAULT 0,
  tipo_cambio NUMERIC(10, 4) NOT NULL DEFAULT 1.0,
  monto_pen NUMERIC(14, 2) NOT NULL DEFAULT 0,
  metodo_cobro TEXT DEFAULT 'TRANSFERENCIA',
  cuenta_destino TEXT DEFAULT 'Principal',
  estado_cobro TEXT DEFAULT 'COBRADO',
  id_evento_calendar TEXT,
  sync_status TEXT DEFAULT 'synced',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ingresos_user_id ON public.ingresos (user_id);
CREATE INDEX IF NOT EXISTS idx_ingresos_fecha ON public.ingresos (fecha_ingreso);

ALTER TABLE public.ingresos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ingresos_owner_all" ON public.ingresos;
CREATE POLICY "ingresos_owner_all"
  ON public.ingresos
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 3. TABLA CANÓNICA: public.cuotas
CREATE TABLE IF NOT EXISTS public.cuotas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  codigo_legado TEXT,
  id_credito_padre TEXT,
  entidad_financiera TEXT DEFAULT 'Banco',
  numero_cuota INTEGER NOT NULL DEFAULT 1,
  total_cuotas INTEGER NOT NULL DEFAULT 1,
  monto_cuota NUMERIC(14, 2) NOT NULL DEFAULT 0,
  moneda TEXT DEFAULT 'PEN',
  fecha_vencimiento DATE,
  estado_cuota TEXT DEFAULT 'PENDIENTE',
  sync_status TEXT DEFAULT 'synced',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cuotas_user_id ON public.cuotas (user_id);
CREATE INDEX IF NOT EXISTS idx_cuotas_vencimiento ON public.cuotas (fecha_vencimiento);

ALTER TABLE public.cuotas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cuotas_owner_all" ON public.cuotas;
CREATE POLICY "cuotas_owner_all"
  ON public.cuotas
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 4. PUBLICACIÓN REALTIME (IDEMPOTENTE)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.gastos;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.ingresos;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.cuotas;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
