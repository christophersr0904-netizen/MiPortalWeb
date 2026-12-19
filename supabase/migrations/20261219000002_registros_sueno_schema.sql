-- ============================================================================
-- REQ-SUENO-01: Esquema canónico de public.registros_sueno (Sueño y Siestas)
-- Idempotente, RLS Local-First alineado a configuracion_usuario + Realtime.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.registros_sueno (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
  fecha_clave DATE NOT NULL,
  hora_dormir TEXT NOT NULL,
  hora_despertar TEXT NOT NULL,
  duracion_real_min INTEGER NOT NULL DEFAULT 0,
  despertares_min INTEGER NOT NULL DEFAULT 0,
  calidad_1_5 SMALLINT,
  energia_despertar_1_5 SMALLINT,
  etiquetas_contexto JSONB NOT NULL DEFAULT '[]'::jsonb,
  siestas_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  nota TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_registros_sueno_user_fecha
  ON public.registros_sueno (user_id, fecha_clave);

ALTER TABLE public.registros_sueno ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "registros_sueno_owner_all" ON public.registros_sueno;
CREATE POLICY "registros_sueno_owner_all"
  ON public.registros_sueno
  FOR ALL
  USING (auth.uid() = user_id OR auth.uid() IS NULL)
  WITH CHECK (auth.uid() = user_id OR auth.uid() IS NULL);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'registros_sueno'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.registros_sueno;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
