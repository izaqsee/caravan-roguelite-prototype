import { readFile } from "node:fs/promises";
import path from "node:path";

import { HelpPageClient } from "@/components/help/HelpPageClient";

type HelpPageProps = {
  searchParams?: Promise<{
    from?: string | string[] | undefined;
  }>;
};

export default async function HelpPage({ searchParams }: HelpPageProps) {
  const markdownPath = path.join(process.cwd(), "docs", "help", "help_ForPlayer.md");
  const markdown = await readFile(markdownPath, "utf8");
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const from = Array.isArray(resolvedSearchParams?.from) ? resolvedSearchParams?.from[0] : resolvedSearchParams?.from;

  return <HelpPageClient markdown={markdown} from={from ?? null} />;
}
