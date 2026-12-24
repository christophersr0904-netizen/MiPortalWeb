-- ============================================================================
-- MIGRACIÓN: 20261224000001_portafolio_rls_local_first_realtime.sql
-- REQUISITO: REQ-PORTAFOLIO-13 (Fase A — RLS Local-First + Realtime)
-- DESCRIPCIÓN:
--   1. Alinea de forma idempotente las políticas RLS FOR ALL de
--      riesgos_proyecto, proyectos_relaciones y tareas_proyectos_vinculos con
--      el patrón Local-First (auth.uid() = user_id OR auth.uid() IS NULL),
--      idéntico a proyectos, hitos_wbs y decisiones_tradeoff.
--   2. Incorpora de forma idempotente decisiones_tradeoff, riesgos_proyecto,
--      proyectos_relaciones y tareas_proyectos_vinculos a supabase_realtime.
-- ============================================================================

-- 1. Políticas RLS Local-First (idempotente)
DROP POLICY IF EXISTS "Usuarios gestionan sus propios riesgos_proyecto" ON public.riesgos_proyecto;
CREATE POLICY "Usuarios gestionan sus propios riesgos_proyecto"
    ON public.riesgos_proyecto
    FOR ALL
    USING (auth.uid() = user_id OR auth.uid() IS NULL)
    WITH CHECK (auth.uid() = user_id OR auth.uid() IS NULL);

DROP POLICY IF EXISTS "Usuarios gestionan sus propias proyectos_relaciones" ON public.proyectos_relaciones;
CREATE POLICY "Usuarios gestionan sus propias proyectos_relaciones"
    ON public.proyectos_relaciones
    FOR ALL
    USING (auth.uid() = user_id OR auth.uid() IS NULL)
    WITH CHECK (auth.uid() = user_id OR auth.uid() IS NULL);

DROP POLICY IF EXISTS "Usuarios gestionan sus propios tareas_proyectos_vinculos" ON public.tareas_proyectos_vinculos;
CREATE POLICY "Usuarios gestionan sus propios tareas_proyectos_vinculos"
    ON public.tareas_proyectos_vinculos
    FOR ALL
    USING (auth.uid() = user_id OR auth.uid() IS NULL)
    WITH CHECK (auth.uid() = user_id OR auth.uid() IS NULL);

-- 2. Alta idempotente de las 4 tablas secundarias en supabase_realtime
DO $$
DECLARE
    tbl TEXT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        FOREACH tbl IN ARRAY ARRAY[
            'decisiones_tradeoff',
            'riesgos_proyecto',
            'proyectos_relaciones',
            'tareas_proyectos_vinculos'
        ] LOOP
            IF EXISTS (
                SELECT 1 FROM information_schema.tables
                WHERE table_schema = 'public' AND table_name = tbl
            ) AND NOT EXISTS (
                SELECT 1 FROM pg_publication_tables
                WHERE pubname = 'supabase_realtime'
                  AND schemaname = 'public'
                  AND tablename = tbl
            ) THEN
                EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
            END IF;
        END LOOP;
    END IF;
END $$;
