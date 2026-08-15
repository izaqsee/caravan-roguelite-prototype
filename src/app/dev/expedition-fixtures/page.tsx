import { notFound } from "next/navigation";

import { ExpeditionFixtureLab } from "@/components/expedition/ExpeditionFixtureLab";

export default function ExpeditionFixturesPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <ExpeditionFixtureLab />;
}
