-- ============================================================================
-- MIGRACIÓN: 20261211000002_multiproyecto_relaciones_schema.sql
-- REQUISITO: REQ-PORTAFOLIO-07 (Fase 6 — Red de Proyectos Interrelacionados y
--            Tareas Multi-Proyecto)
-- DESCRIPCIÓN: Crea `proyectos_relaciones` y `tareas_proyectos_vinculos` con
--              restricciones UNIQUE anti-duplicados, RLS e índices.
-- ============================================================================

CREATE TABLE IF NOT EXISTS proyectos_relaciones (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL DEFAULT auth.uid(),
    proyecto_origen_id UUID NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
    proyecto_destino_id UUID NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
    tipo_relacion VARCHAR(30) NOT NULL CHECK (
        tipo_relacion IN ('DEPENDE_DE', 'RELACIONADO_CON', 'PROGRAMA_PADRE')
    ),
    nota TEXT,
    sync_status VARCHAR(20) DEFAULT 'synced' CHECK (
        sync_status IN ('synced', 'pending', 'conflict')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_proyectos_relaciones_no_auto CHECK (proyecto_origen_id <> proyecto_destino_id),
    CONSTRAINT uq_proyectos_relaciones_par UNIQUE (user_id, proyecto_origen_id, proyecto_destino_id, tipo_relacion)
);

CREATE INDEX IF NOT EXISTS idx_proyectos_relaciones_origen ON proyectos_relaciones(proyecto_origen_id);
CREATE INDEX IF NOT EXISTS idx_proyectos_relaciones_destino ON proyectos_relaciones(proyecto_destino_id);

ALTER TABLE proyectos_relaciones ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'proyectos_relaciones'
          AND policyname = 'Usuarios gestionan sus propias proyectos_relaciones'
    ) THEN
        CREATE POLICY "Usuarios gestionan sus propias proyectos_relaciones"
            ON proyectos_relaciones
            FOR ALL
            USING (auth.uid() = user_id)
            WITH CHECK (auth.uid() = user_id);
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS tareas_proyectos_vinculos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL DEFAULT auth.uid(),
    tarea_id UUID NOT NULL REFERENCES tareas(id) ON DELETE CASCADE,
    proyecto_id UUID NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
    proyecto_codigo VARCHAR(32) NOT NULL,
    sync_status VARCHAR(20) DEFAULT 'synced' CHECK (
        sync_status IN ('synced', 'pending', 'conflict')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_tareas_proyectos_vinculos_par UNIQUE (user_id, tarea_id, proyecto_id)
);

CREATE INDEX IF NOT EXISTS idx_tareas_proyectos_vinculos_tarea ON tareas_proyectos_vinculos(tarea_id);
CREATE INDEX IF NOT EXISTS idx_tareas_proyectos_vinculos_proyecto ON tareas_proyectos_vinculos(proyecto_id);
CREATE INDEX IF NOT EXISTS idx_tareas_proyectos_vinculos_codigo ON tareas_proyectos_vinculos(proyecto_codigo);

ALTER TABLE tareas_proyectos_vinculos ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'tareas_proyectos_vinculos'
          AND policyname = 'Usuarios gestionan sus propios tareas_proyectos_vinculos'
    ) THEN
        CREATE POLICY "Usuarios gestionan sus propios tareas_proyectos_vinculos"
            ON tareas_proyectos_vinculos
            FOR ALL
            USING (auth.uid() = user_id)
            WITH CHECK (auth.uid() = user_id);
    END IF;
END $$;
