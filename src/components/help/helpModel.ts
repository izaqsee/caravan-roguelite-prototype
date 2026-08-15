export type HelpFrom = "start" | "camp" | "run" | "result";

export interface HelpTocEntry {
  id: string;
  title: string;
}

export interface HelpParagraphBlock {
  type: "paragraph";
  text: string;
}

export interface HelpHeadingBlock {
  type: "h3";
  id: string;
  text: string;
}

export interface HelpTableBlock {
  type: "table";
  headers: string[];
  rows: string[][];
}

export interface HelpListItem {
  text: string;
  children: HelpListBlock[];
}

export interface HelpListBlock {
  type: "ul" | "ol";
  items: HelpListItem[];
}

export type HelpContentBlock = HelpParagraphBlock | HelpHeadingBlock | HelpListBlock | HelpTableBlock;

export interface HelpSection {
  id: string;
  title: string;
  blocks: HelpContentBlock[];
}

export interface HelpDocument {
  title: string;
  intro: HelpContentBlock[];
  sections: HelpSection[];
  toc: HelpTocEntry[];
}

interface ListMatch {
  indent: number;
  type: "ul" | "ol";
  text: string;
}

function normalizeHelpSlugSegment(value: string): string {
  const slug = value
    .normalize("NFKC")
    .trim()
    .replace(/^\d+[\s.)．、-]*/, "")
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}\s-]/gu, " ")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return slug || "section";
}

function createUniqueHelpSlug(value: string, used: Set<string>): string {
  const base = normalizeHelpSlugSegment(value);
  let slug = base;
  let suffix = 2;
  while (used.has(slug)) {
    slug = `${base}-${suffix}`;
    suffix += 1;
  }
  used.add(slug);
  return slug;
}

function normalizeMarkdown(markdown: string): string {
  return markdown.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
}

function matchListLine(line: string): ListMatch | null {
  const unordered = /^(\s*)-\s+(.+)$/.exec(line);
  if (unordered) {
    return {
      indent: unordered[1]?.length ?? 0,
      type: "ul",
      text: unordered[2]?.trim() ?? "",
    };
  }
  const ordered = /^(\s*)\d+\.\s+(.+)$/.exec(line);
  if (ordered) {
    return {
      indent: ordered[1]?.length ?? 0,
      type: "ol",
      text: ordered[2]?.trim() ?? "",
    };
  }
  return null;
}

function isMarkdownTableSeparator(line: string): boolean {
  return /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*(?:\s*:?-{3,}:?\s*)\|?\s*$/.test(line);
}

function splitMarkdownTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function isMarkdownTableRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || !trimmed.includes("|") || isMarkdownTableSeparator(trimmed)) {
    return false;
  }
  return splitMarkdownTableRow(trimmed).length >= 2;
}

function isMarkdownTableStart(lines: string[], index: number): boolean {
  return isMarkdownTableRow(lines[index] ?? "") && isMarkdownTableSeparator(lines[index + 1] ?? "");
}

function parseTableBlock(lines: string[], startIndex: number): { block: HelpTableBlock; nextIndex: number } {
  const headers = splitMarkdownTableRow(lines[startIndex] ?? "");
  const rows: string[][] = [];
  let index = startIndex + 2;

  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (!isMarkdownTableRow(line)) {
      break;
    }
    const row = splitMarkdownTableRow(line);
    if (row.length === 0) {
      break;
    }
    if (row.length < headers.length) {
      rows.push([...row, ...new Array(headers.length - row.length).fill("")]);
    } else {
      rows.push(row.slice(0, headers.length));
    }
    index += 1;
  }

  return {
    block: {
      type: "table",
      headers,
      rows,
    },
    nextIndex: index,
  };
}

function parseListBlock(lines: string[], startIndex: number): { block: HelpListBlock; nextIndex: number } {
  const first = matchListLine(lines[startIndex] ?? "");
  if (!first) {
    return { block: { type: "ul", items: [] }, nextIndex: startIndex };
  }

  const items: HelpListItem[] = [];
  let index = startIndex;

  while (index < lines.length) {
    const match = matchListLine(lines[index] ?? "");
    if (!match || match.indent < first.indent || match.type !== first.type) {
      break;
    }
    if (match.indent > first.indent) {
      break;
    }

    const item: HelpListItem = { text: match.text, children: [] };
    index += 1;

    while (index < lines.length) {
      const nextLine = lines[index] ?? "";
      if (!nextLine.trim()) {
        break;
      }
      const nextMatch = matchListLine(nextLine);
      if (nextMatch) {
        if (nextMatch.indent > first.indent) {
          const nested = parseListBlock(lines, index);
          item.children.push(nested.block);
          index = nested.nextIndex;
          continue;
        }
        break;
      }

      const continuationIndent = /^(\s*)/.exec(nextLine)?.[1]?.length ?? 0;
      if (continuationIndent > first.indent) {
        item.text = `${item.text} ${nextLine.trim()}`;
        index += 1;
        continue;
      }
      break;
    }

    items.push(item);
  }

  return {
    block: {
      type: first.type,
      items,
    },
    nextIndex: index,
  };
}

function parseContentBlocks(lines: string[], sectionSlug: string): HelpContentBlock[] {
  const blocks: HelpContentBlock[] = [];
  let index = 0;
  const usedHeadingIds = new Set<string>();

  while (index < lines.length) {
    const line = lines[index] ?? "";
    const trimmed = line.trim();
    if (!trimmed) {
      index += 1;
      continue;
    }

    const h3Match = /^###\s+(.+)$/.exec(trimmed);
    if (h3Match) {
      const headingText = h3Match[1]?.trim() ?? "";
      const headingId = `${sectionSlug}-${createUniqueHelpSlug(headingText, usedHeadingIds)}`;
      blocks.push({
        type: "h3",
        id: headingId,
        text: headingText,
      });
      index += 1;
      continue;
    }

    if (isMarkdownTableStart(lines, index)) {
      const parsed = parseTableBlock(lines, index);
      blocks.push(parsed.block);
      index = parsed.nextIndex;
      continue;
    }

    const listMatch = matchListLine(line);
    if (listMatch) {
      const parsed = parseListBlock(lines, index);
      blocks.push(parsed.block);
      index = parsed.nextIndex;
      continue;
    }

    const paragraphLines: string[] = [];
    while (index < lines.length) {
      const current = lines[index] ?? "";
      const currentTrimmed = current.trim();
      if (!currentTrimmed) {
        break;
      }
      if (/^###\s+/.test(currentTrimmed) || matchListLine(current) || isMarkdownTableStart(lines, index)) {
        break;
      }
      paragraphLines.push(currentTrimmed);
      index += 1;
    }
    if (paragraphLines.length > 0) {
      blocks.push({
        type: "paragraph",
        text: paragraphLines.join(" "),
      });
    } else {
      index += 1;
    }
  }

  return blocks;
}

export function getHelpFrom(from: string | null | undefined): HelpFrom {
  return from === "camp" || from === "run" || from === "result" ? from : "start";
}

export function getHelpBackHref(from: HelpFrom): string {
  return `/${from}`;
}

export function getHelpHref(from: HelpFrom, sectionId?: string | null): string {
  const baseHref = `/help?from=${from}`;
  if (!sectionId) {
    return baseHref;
  }
  return `${baseHref}#${encodeURIComponent(sectionId)}`;
}

export function parseHelpMarkdown(markdown: string): HelpDocument {
  const normalized = normalizeMarkdown(markdown);
  const lines = normalized.split("\n");

  let title = "Player Help";
  const introLines: string[] = [];
  const sections: HelpSection[] = [];
  const usedSectionIds = new Set<string>();
  let currentSectionTitle: string | null = null;
  let currentSectionLines: string[] = [];

  const flushSection = () => {
    if (!currentSectionTitle) {
      return;
    }
    const id = createUniqueHelpSlug(currentSectionTitle, usedSectionIds);
    sections.push({
      id,
      title: currentSectionTitle,
      blocks: parseContentBlocks(currentSectionLines, id),
    });
    currentSectionTitle = null;
    currentSectionLines = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    const h1Match = /^#\s+(.+)$/.exec(trimmed);
    if (h1Match && !trimmed.startsWith("##")) {
      title = h1Match[1]?.trim() ?? title;
      continue;
    }

    const h2Match = /^##\s+(.+)$/.exec(trimmed);
    if (h2Match && !trimmed.startsWith("###")) {
      flushSection();
      currentSectionTitle = h2Match[1]?.trim() ?? "";
      continue;
    }

    if (currentSectionTitle) {
      currentSectionLines.push(rawLine);
    } else {
      introLines.push(rawLine);
    }
  }

  flushSection();

  const intro = parseContentBlocks(introLines, "intro");
  const toc = sections.map((section) => ({ id: section.id, title: section.title }));

  return {
    title,
    intro,
    sections,
    toc,
  };
}
