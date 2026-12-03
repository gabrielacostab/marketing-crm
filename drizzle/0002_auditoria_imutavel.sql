-- Trilha de auditoria imutável: bloqueia UPDATE e DELETE no banco, inclusive para a própria aplicação.
-- Expurgo por política de retenção só é possível numa transação que declare: SET LOCAL app.audit_purge = 'on';
CREATE OR REPLACE FUNCTION audit_logs_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.audit_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_logs é somente-inserção (operação % bloqueada)', TG_OP;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS audit_logs_no_change ON audit_logs;
--> statement-breakpoint
CREATE TRIGGER audit_logs_no_change BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION audit_logs_immutable();
--> statement-breakpoint
-- Tokens de autenticação expirados não têm valor; índice para limpeza periódica
CREATE INDEX IF NOT EXISTS auth_tokens_expires_idx ON auth_tokens (expires_at);
