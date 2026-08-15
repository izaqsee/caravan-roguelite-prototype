import { notFound } from "next/navigation";

import { ExpeditionMapLab } from "@/components/expedition/ExpeditionMapLab";

export default function ExpeditionMapLabPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <ExpeditionMapLab />;
}
