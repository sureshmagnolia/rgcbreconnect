import { requireVerified } from "@/lib/auth";
import { OpportunityForm } from "./OpportunityForm";

export const metadata = { title: "Post an opportunity" };

export default async function NewOpportunity() {
  await requireVerified();
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-4 text-2xl font-bold">Post an opportunity</h1>
      <OpportunityForm />
    </div>
  );
}
