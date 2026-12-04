import { PageTitle } from "@/components/ui";
import { RegisterImport } from "./RegisterImport";

export default function SalesRegisterPage() {
  return (
    <div>
      <PageTitle title="Sales Register Import" subtitle="Record bikes already sold from the paper bill book — by photo of the register or by typing rows. Each sale keeps its bill book number and goes into GST for its month." />
      <RegisterImport />
    </div>
  );
}
