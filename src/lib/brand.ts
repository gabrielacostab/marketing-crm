/**
 * Marca exibida no sistema. Configurável por instalação (white-label):
 * NEXT_PUBLIC_APP_NAME="Marketing CRM" (padrão).
 */
export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME?.trim() || "Marketing CRM";
export const APP_INITIAL = APP_NAME.charAt(0).toUpperCase();
