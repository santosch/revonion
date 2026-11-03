import { z } from "zod";

/** Bumped on every breaking change to the bundle or answers format. */
export const SCHEMA_VERSION = 1;

/** Stable identifier, e.g. "group-invoice-export" or a content hash. */
export const Id = z.string().min(1);

export const Markdown = z.string().describe("GitHub-flavored Markdown");

/**
 * Bundles can come from anywhere (a URL, a CI artifact), and links in them end up in `href`s.
 * Only web links are allowed, so a bundle can't smuggle in `javascript:` URLs.
 */
export const WebUrl = z.url({ protocol: /^https?$/ });

/** Images may also be embedded as data URLs, so static HTML works without network access. */
export const ImageUrl = z.union([WebUrl, z.string().regex(/^data:image\/[a-z0-9.+-]+[;,]/i)]);

/**
 * How a review's texts are written: "ste" follows the rules of Simplified Technical English
 * (ASD-STE100, without its dictionary), "detailed" is fuller prose, "caveman" as short as it gets.
 */
export const WRITING_STYLES = ["ste", "detailed", "caveman"] as const;
export const WritingStyle = z.enum(WRITING_STYLES);
export type WritingStyle = z.infer<typeof WritingStyle>;
export const isWritingStyle = (value: unknown): value is WritingStyle => WritingStyle.safeParse(value).success;

export const LayerId = z.enum(["big-picture", "architecture", "details"]);
export type LayerId = z.infer<typeof LayerId>;

export const PrRef = z.object({
  owner: z.string().min(1),
  repo: z.string().min(1),
  number: z.number().int().positive(),
});
export type PrRef = z.infer<typeof PrRef>;

/**
 * Code embedded in the bundle. The viewer never has the repository, so any
 * code the reviewer is asked to look at must travel inside the bundle.
 */
export const CodeSnippet = z.object({
  path: z.string().min(1),
  /** 1-based line number of the first line of `code`. */
  startLine: z.number().int().positive(),
  code: z.string(),
  language: z.string().optional(),
  /** Which version of the file the snippet comes from. */
  ref: z.enum(["base", "head"]).default("head"),
});
export type CodeSnippet = z.infer<typeof CodeSnippet>;

/** Points at a range of lines; every claim in a bundle should have one. */
export const Anchor = z.object({
  path: z.string().min(1),
  side: z.enum(["old", "new"]).default("new"),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  /** Set when the range lies inside a diff hunk. */
  hunkId: Id.optional(),
  /** Set when the range lies outside the diff (e.g. code the change relies on). */
  snippet: CodeSnippet.optional(),
});
export type Anchor = z.infer<typeof Anchor>;
