-- Confirmações de Porta/Trânsito, independentes da última edição do frete.
CREATE TABLE IF NOT EXISTS freight_movement_confirmations (
  tenant_id TEXT NOT NULL,
  module_id TEXT NOT NULL,
  freight_id TEXT NOT NULL,
  porta TEXT NOT NULL,
  transito TEXT NOT NULL,
  confirmed_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, module_id, freight_id)
);
