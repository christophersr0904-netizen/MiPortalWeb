-- ============================================================================
-- REQ-FIX-CONFIG-USER-ID-400: Esquema canónico, columna user_id y RLS Local-First
-- para public.configuracion_usuario + recarga de schema cache PostgREST.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.configuracion_usuario (
  id TEXT PRIMARY KEY,
  user_id UUID DEFAULT '00000000-0000-0000-0000-000000000001',
  codigo_legado TEXT,
  valor JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.configuracion_usuario
  ADD COLUMN IF NOT EXISTS user_id UUID DEFAULT '00000000-0000-0000-0000-000000000001';

UPDATE public.configuracion_usuario
  SET user_id = '00000000-0000-0000-0000-000000000001'
  WHERE user_id IS NULL;

ALTER TABLE public.configuracion_usuario ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "configuracion_usuario_owner_all" ON public.configuracion_usuario;
CREATE POLICY "configuracion_usuario_owner_all"
  ON public.configuracion_usuario
  FOR ALL
  USING (auth.uid() = user_id OR auth.uid() IS NULL)
  WITH CHECK (auth.uid() = user_id OR auth.uid() IS NULL);

NOTIFY pgrst, 'reload schema';
