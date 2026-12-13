-- ============================================================================
-- REQ-FINANZAS-08: Alineación de Políticas RLS Local-First en Tablas de Finanzas
-- Alinea public.gastos, public.ingresos, public.cuotas, public.cuentas_financieras,
-- public.transferencias_financieras y public.reglas_recurrencia_financiera con el
-- modelo RLS de public.proyectos y public.tareas:
--   USING (auth.uid() = user_id OR auth.uid() IS NULL)
--   WITH CHECK (auth.uid() = user_id OR auth.uid() IS NULL)
-- ============================================================================

-- 1. public.gastos
ALTER TABLE public.gastos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "gastos_owner_all" ON public.gastos;
CREATE POLICY "gastos_owner_all"
  ON public.gastos
  FOR ALL
  USING (auth.uid() = user_id OR auth.uid() IS NULL)
  WITH CHECK (auth.uid() = user_id OR auth.uid() IS NULL);

-- 2. public.ingresos
ALTER TABLE public.ingresos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ingresos_owner_all" ON public.ingresos;
CREATE POLICY "ingresos_owner_all"
  ON public.ingresos
  FOR ALL
  USING (auth.uid() = user_id OR auth.uid() IS NULL)
  WITH CHECK (auth.uid() = user_id OR auth.uid() IS NULL);

-- 3. public.cuotas
ALTER TABLE public.cuotas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "cuotas_owner_all" ON public.cuotas;
CREATE POLICY "cuotas_owner_all"
  ON public.cuotas
  FOR ALL
  USING (auth.uid() = user_id OR auth.uid() IS NULL)
  WITH CHECK (auth.uid() = user_id OR auth.uid() IS NULL);

-- 4. public.cuentas_financieras
ALTER TABLE public.cuentas_financieras ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cuentas_financieras_owner_all ON public.cuentas_financieras;
CREATE POLICY cuentas_financieras_owner_all
  ON public.cuentas_financieras
  FOR ALL
  USING (auth.uid() = user_id OR auth.uid() IS NULL)
  WITH CHECK (auth.uid() = user_id OR auth.uid() IS NULL);

-- 5. public.transferencias_financieras
ALTER TABLE public.transferencias_financieras ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS transferencias_financieras_owner_all ON public.transferencias_financieras;
CREATE POLICY transferencias_financieras_owner_all
  ON public.transferencias_financieras
  FOR ALL
  USING (auth.uid() = user_id OR auth.uid() IS NULL)
  WITH CHECK (auth.uid() = user_id OR auth.uid() IS NULL);

-- 6. public.reglas_recurrencia_financiera
ALTER TABLE public.reglas_recurrencia_financiera ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS reglas_recurrencia_fin_owner_all ON public.reglas_recurrencia_financiera;
CREATE POLICY reglas_recurrencia_fin_owner_all
  ON public.reglas_recurrencia_financiera
  FOR ALL
  USING (auth.uid() = user_id OR auth.uid() IS NULL)
  WITH CHECK (auth.uid() = user_id OR auth.uid() IS NULL);
