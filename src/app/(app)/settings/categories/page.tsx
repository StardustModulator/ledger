import { PageHeader } from "@/components/app/page-header";
import { requireSession } from "@/server/auth/session";
import { listCategoryTree } from "@/server/data/categories";
import { CategoryEditor } from "./category-editor";

export default async function CategoriesPage() {
  await requireSession();
  return (
    <>
      <PageHeader
        title="Categories"
        description="Archived categories keep their history but disappear from pickers."
        back={{ href: "/settings", label: "Settings" }}
      />
      <CategoryEditor groups={await listCategoryTree({ includeArchived: true })} />
    </>
  );
}
