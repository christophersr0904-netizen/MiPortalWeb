-- ============================================================================
-- MIGRACIÓN: 20261211000001_riesgos_proyecto_schema.sql
-- REQUISITO: REQ-PORTAFOLIO-06 (Fase 5 — Radar de Riesgos e Impedimentos 360°)
-- DESCRIPCIÓN: Crea la tabla `riesgos_proyecto` con RLS e índices, y prepara
--              el índice opcional `proyecto_id` en `metas_planes` para Fase 7.
-- ============================================================================

CREATE TABLE IF NOT EXISTS riesgos_proyecto (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL DEFAULT auth.uid(),
    proyecto_id UUID NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
    codigo_legado VARCHAR(32) NOT NULL UNIQUE,
    titulo TEXT NOT NULL,
    descripcion TEXT,
    categoria VARCHAR(30) DEFAULT 'TECNICO' CHECK (
        categoria IS NULL OR categoria IN ('CRONOGRAMA', 'PRESUPUESTO', 'ALCANCE', 'TECNICO', 'EXTERNO')
    ),
    probabilidad VARCHAR(15) NOT NULL DEFAULT 'MEDIA' CHECK (
        probabilidad IN ('BAJA', 'MEDIA', 'ALTA')
    ),
    impacto VARCHAR(15) NOT NULL DEFAULT 'MEDIO' CHECK (
        impacto IN ('BAJO', 'MEDIO', 'ALTO')
    ),
    plan_mitigacion TEXT,
    estado VARCHAR(20) NOT NULL DEFAULT 'ACTIVO' CHECK (
        estado IN ('ACTIVO', 'MITIGADO', 'MATERIALIZADO', 'CERRADO')
    ),
    sync_status VARCHAR(20) DEFAULT 'synced' CHECK (
        sync_status IN ('synced', 'pending', 'conflict')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_riesgos_proyecto_id ON riesgos_proyecto(proyecto_id);
CREATE INDEX IF NOT EXISTS idx_riesgos_proyecto_user_estado ON riesgos_proyecto(user_id, estado);

ALTER TABLE riesgos_proyecto ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'riesgos_proyecto'
          AND policyname = 'Usuarios gestionan sus propios riesgos_proyecto'
    ) THEN
        CREATE POLICY "Usuarios gestionan sus propios riesgos_proyecto"
            ON riesgos_proyecto
            FOR ALL
            USING (auth.uid() = user_id)
            WITH CHECK (auth.uid() = user_id);
    END IF;
END $$;

-- Preparación no disruptiva para vínculo Metas <-> Proyectos (Fase 7)
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'metas_planes'
    ) THEN
        ALTER TABLE metas_planes
            ADD COLUMN IF NOT EXISTS proyecto_id UUID REFERENCES proyectos(id) ON DELETE SET NULL;
        CREATE INDEX IF NOT EXISTS idx_metas_proyecto_id ON metas_planes(proyecto_id);
    END IF;
END $$;
