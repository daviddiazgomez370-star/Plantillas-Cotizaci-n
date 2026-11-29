-- Terminos contractuales base por trabajo (Fase 8A).
-- Se agrega origin como nullable para poder clasificar los registros existentes
-- antes de imponer NOT NULL. billing_mode conserva 'normal' para todo historial.

SET @job_contract_origin_exists := (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'jobs'
    AND column_name = 'origin'
);
SET @job_contract_add_origin_sql := IF(
  @job_contract_origin_exists = 0,
  'ALTER TABLE jobs ADD COLUMN origin VARCHAR(30) NULL AFTER quotation_id',
  'SELECT 1'
);
PREPARE job_contract_add_origin FROM @job_contract_add_origin_sql;
EXECUTE job_contract_add_origin;
DEALLOCATE PREPARE job_contract_add_origin;

SET @job_contract_billing_mode_exists := (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'jobs'
    AND column_name = 'billing_mode'
);
SET @job_contract_add_billing_mode_sql := IF(
  @job_contract_billing_mode_exists = 0,
  'ALTER TABLE jobs ADD COLUMN billing_mode VARCHAR(20) NOT NULL DEFAULT ''normal'' AFTER origin',
  'SELECT 1'
);
PREPARE job_contract_add_billing_mode FROM @job_contract_add_billing_mode_sql;
EXECUTE job_contract_add_billing_mode;
DEALLOCATE PREPARE job_contract_add_billing_mode;

-- No se infiere acuerdo verbal para el historial: los trabajos sin cotizacion
-- quedan como other y los vinculados a una cotizacion quedan como quotation.
UPDATE jobs
SET origin = CASE
  WHEN quotation_id IS NOT NULL THEN 'quotation'
  ELSE 'other'
END
WHERE origin IS NULL;

-- Tambien normaliza una ejecucion reintentada tras un DDL parcial.
UPDATE jobs
SET billing_mode = 'normal'
WHERE billing_mode IS NULL;

ALTER TABLE jobs
  MODIFY COLUMN origin VARCHAR(30) NOT NULL,
  MODIFY COLUMN billing_mode VARCHAR(20) NOT NULL DEFAULT 'normal';
