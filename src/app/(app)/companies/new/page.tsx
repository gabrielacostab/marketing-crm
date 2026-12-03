import { Card, PageHeader } from "@/components/ui";
import { requirePermission } from "@/lib/auth";
import { listUsers } from "@/server/queries";
import { CompanyForm } from "../form";

export const metadata = { title: "Nova empresa" };

export default async function NewCompanyPage() {
  const user = await requirePermission("crm:write");
  return (
    <div className="max-w-3xl">
      <PageHeader title="Nova empresa" />
      <Card className="p-5"><CompanyForm users={await listUsers(user.orgId)} /></Card>
    </div>
  );
}
