"use client";

import type { ReactNode } from "react";
import { useEffect, useMemo } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  getHelpBackHref,
  getHelpFrom,
  parseHelpMarkdown,
  type HelpContentBlock,
  type HelpListBlock,
  type HelpTableBlock,
} from "@/components/help/helpModel";
import { t } from "@/i18n";
import { useUiStore } from "@/store/uiStore";

type HelpPageClientProps = {
  markdown: string;
  from?: string | null;
};

function renderInlineText(text: string): ReactNode[] {
  return text.split(/(`[^`]+`)/g).filter(Boolean).map((part, index) => {
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code key={`code:${index}`} className="rounded bg-[#f2ead9] px-1.5 py-0.5 text-[0.92em] text-zinc-900">
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

function HelpList({ block }: { block: HelpListBlock }) {
  const Tag = block.type === "ol" ? "ol" : "ul";
  const listClassName =
    block.type === "ol"
      ? "list-decimal space-y-2 pl-5 text-sm leading-7 text-zinc-700"
      : "list-disc space-y-2 pl-5 text-sm leading-7 text-zinc-700";

  return (
    <Tag className={listClassName}>
      {block.items.map((item, index) => (
        <li key={`${block.type}:${index}`} className="space-y-2">
          <span>{renderInlineText(item.text)}</span>
          {item.children.map((child, childIndex) => (
            <HelpList key={`${block.type}:${index}:child:${childIndex}`} block={child} />
          ))}
        </li>
      ))}
    </Tag>
  );
}

function HelpTable({ block }: { block: HelpTableBlock }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-black/10 bg-[#fcf7ee] shadow-sm">
      <table className="min-w-full border-collapse text-sm text-zinc-700">
        <thead>
          <tr className="bg-[#f3ead8] text-left text-zinc-900">
            {block.headers.map((header, index) => (
              <th key={`th:${index}`} className="border-b border-black/10 px-4 py-3 font-semibold">
                {renderInlineText(header)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, rowIndex) => (
            <tr key={`row:${rowIndex}`} className="align-top odd:bg-white even:bg-[#fdf9f2]">
              {block.headers.map((_, cellIndex) => (
                <td key={`row:${rowIndex}:cell:${cellIndex}`} className="border-t border-black/8 px-4 py-3 leading-7">
                  {renderInlineText(row[cellIndex] ?? "")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function HelpBlocks({ blocks }: { blocks: HelpContentBlock[] }) {
  return (
    <>
      {blocks.map((block, index) => {
        if (block.type === "paragraph") {
          return (
            <p key={`p:${index}`} className="text-sm leading-7 text-zinc-700">
              {renderInlineText(block.text)}
            </p>
          );
        }
        if (block.type === "h3") {
          return (
            <h3 key={block.id} id={block.id} className="scroll-mt-28 text-lg font-semibold tracking-tight text-zinc-900">
              {block.text}
            </h3>
          );
        }
        if (block.type === "table") {
          return <HelpTable key={`table:${index}`} block={block} />;
        }
        return <HelpList key={`${block.type}:${index}`} block={block} />;
      })}
    </>
  );
}

export function HelpPageClient({ markdown, from: rawFrom }: HelpPageClientProps) {
  const locale = useUiStore((s) => s.locale);
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params);
  const from = getHelpFrom(rawFrom);
  const backHref = getHelpBackHref(from);
  const helpDocument = useMemo(() => parseHelpMarkdown(markdown), [markdown]);
  const backKey =
    from === "camp"
      ? "help.page.back.camp"
      : from === "run"
        ? "help.page.back.run"
        : from === "result"
          ? "help.page.back.result"
          : "help.page.back.start";

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const jumpToHashTarget = () => {
      const hash = window.location.hash.replace(/^#/, "");
      if (!hash) {
        return;
      }
      const sectionId = decodeURIComponent(hash);
      const target = globalThis.document?.getElementById(sectionId);
      if (!target) {
        return;
      }
      window.requestAnimationFrame(() => {
        target.scrollIntoView({ behavior: "auto", block: "start" });
      });
    };

    jumpToHashTarget();
    window.addEventListener("hashchange", jumpToHashTarget);
    return () => window.removeEventListener("hashchange", jumpToHashTarget);
  }, [helpDocument.sections]);

  function jumpTo(sectionId: string): void {
    if (!sectionId) {
      return;
    }
    const target = globalThis.document?.getElementById(sectionId);
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", `#${encodeURIComponent(sectionId)}`);
    }
  }

  return (
    <main
      data-ui-screen="help"
      className="min-h-screen bg-[radial-gradient(circle_at_top,#fff4d9_0%,#efe2c0_42%,#dcc8a8_100%)] px-4 py-8 text-zinc-900"
    >
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
        <div
          data-ui-area="header"
          className="flex flex-col gap-4 rounded-[28px] border border-black/10 bg-white/85 p-5 shadow-lg backdrop-blur md:flex-row md:items-start md:justify-between"
        >
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-zinc-500">{tr("help.page.eyebrow")}</p>
            <h1 className="text-3xl font-semibold tracking-tight">{tr("help.page.title")}</h1>
            <p className="max-w-3xl text-sm text-zinc-600">{tr("help.page.subtitle")}</p>
          </div>
          <Button asChild variant="outline">
            <Link data-ui-area="back-link" data-testid="help-back-link" href={backHref}>
              <ArrowLeft className="size-4" />
              {tr(backKey)}
            </Link>
          </Button>
        </div>

        {locale === "en" ? (
          <div
            data-testid="help-locale-notice"
            className="rounded-[24px] border border-amber-300 bg-amber-50 px-5 py-4 text-sm text-amber-900 shadow-sm"
          >
            {tr("help.page.languageNotice")}
          </div>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
          <aside
            data-ui-area="toc"
            className="rounded-[28px] border border-black/10 bg-white/85 p-5 shadow-md backdrop-blur"
          >
            <div className="space-y-5">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">{tr("help.page.toc")}</p>
                <p className="mt-1 text-xs text-zinc-500">{tr("help.page.tocDesc")}</p>
              </div>

              <div className="lg:hidden">
                <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600">
                  <span>{tr("help.page.mobileToc")}</span>
                  <select
                    data-testid="help-mobile-toc"
                    className="rounded-xl border border-black/10 bg-white px-3 py-2 text-sm text-zinc-900"
                    defaultValue=""
                    onChange={(event) => jumpTo(event.target.value)}
                  >
                    <option value="" disabled>
                      {tr("help.page.mobileToc")}
                    </option>
                    {helpDocument.toc.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.title}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <nav className="hidden lg:block">
                <ul className="space-y-2">
                  {helpDocument.toc.map((entry) => (
                    <li key={entry.id}>
                      <button
                        type="button"
                        data-testid={`help-toc-item-${entry.id}`}
                        className="w-full rounded-2xl border border-transparent bg-[#f8f2e7] px-4 py-3 text-left text-sm font-medium text-zinc-700 transition hover:border-black/10 hover:bg-white"
                        onClick={() => jumpTo(entry.id)}
                      >
                        {entry.title}
                      </button>
                    </li>
                  ))}
                </ul>
              </nav>
            </div>
          </aside>

          <section
            data-ui-area="content"
            className="rounded-[32px] border border-black/10 bg-white/90 p-6 shadow-lg backdrop-blur"
          >
            <div className="space-y-8">
              {helpDocument.intro.length > 0 ? (
                <section className="space-y-4">
                  <HelpBlocks blocks={helpDocument.intro} />
                </section>
              ) : null}

              {helpDocument.sections.map((section) => (
                <section
                  key={section.id}
                  id={section.id}
                  data-help-section={section.id}
                  className="scroll-mt-24 space-y-4 border-t border-black/8 pt-8 first:border-t-0 first:pt-0"
                >
                  <h2 className="text-2xl font-semibold tracking-tight text-zinc-900">{section.title}</h2>
                  <HelpBlocks blocks={section.blocks} />
                </section>
              ))}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
