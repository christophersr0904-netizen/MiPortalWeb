-- ============================================================================
-- MIGRACIÓN: 20261226000002_notas_ideas_rls_realtime_hardening.sql
-- REQUISITO: REQ-NOTAS-08 (Fase A — Hardening RLS Local-First y Realtime)
-- DESCRIPCIÓN:
--   1. Homologa DEFAULT de user_id en public.notas y public.ideas a
--      COALESCE(auth.uid(), '00000000-0000-0000-0000-000000000001'::uuid)
--      para compatibilidad Local-First anónima y autenticada.
--   2. Publica public.ideas en supabase_realtime de forma idempotente.
-- ============================================================================

ALTER TABLE IF EXISTS public.notas
  ALTER COLUMN user_id SET DEFAULT COALESCE(auth.uid(), '00000000-0000-0000-0000-000000000001'::uuid);

ALTER TABLE IF EXISTS public.ideas
  ALTER COLUMN user_id SET DEFAULT COALESCE(auth.uid(), '00000000-0000-0000-0000-000000000001'::uuid);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_publication
    WHERE pubname = 'supabase_realtime'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'ideas'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.ideas;
  END IF;
EXCEPTION
  WHEN duplicate_object THEN
    NULL;
END $$;
