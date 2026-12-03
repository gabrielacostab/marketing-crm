export type Role = "owner" | "admin" | "manager" | "sales" | "finance" | "viewer";
export type Permission =
  | "crm:write"
  | "crm:delete"
  | "finance:read"
  | "finance:write"
  | "reports:read"
  | "settings:manage"
  | "team:manage"
  | "lgpd:manage"
  | "data:export"
  | "data:import";

// Matriz RBAC — princípio do menor privilégio.
// "data:export" (baixar a base em massa) fica restrito a perfis de gestão para reduzir risco de vazamento.
const MATRIX: Record<Role, Permission[]> = {
  owner: ["crm:write", "crm:delete", "finance:read", "finance:write", "reports:read", "settings:manage", "team:manage", "lgpd:manage", "data:export", "data:import"],
  admin: ["crm:write", "crm:delete", "finance:read", "finance:write", "reports:read", "settings:manage", "team:manage", "lgpd:manage", "data:export", "data:import"],
  manager: ["crm:write", "crm:delete", "finance:read", "reports:read", "lgpd:manage", "data:export", "data:import"],
  sales: ["crm:write"],
  finance: ["finance:read", "finance:write", "reports:read"],
  viewer: ["reports:read"],
};

export const can = (role: Role, perm: Permission) => MATRIX[role]?.includes(perm) ?? false;

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Proprietário",
  admin: "Administrador",
  manager: "Gestor comercial",
  sales: "Vendedor / CS",
  finance: "Financeiro",
  viewer: "Somente leitura",
};
