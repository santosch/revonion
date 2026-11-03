import type { ReviewBundleInput } from "@onion-review/schema";

// A hand-written review of a realistic PR, used by the app's demo mode and the UI tests.
// Round 2: the agent has already reacted to one round of feedback.

type Role = "code" | "test" | "config" | "docs" | "generated" | "lockfile";

/** A hunk from diff lines prefixed with " ", "+" or "-"; line counts are derived. */
function hunk(id: string, oldStart: number, newStart: number, lines: string[], role: Role = "code") {
  return {
    id,
    oldStart,
    oldLines: lines.filter((l) => !l.startsWith("+")).length,
    newStart,
    newLines: lines.filter((l) => !l.startsWith("-")).length,
    patch: lines.join("\n"),
    role,
  };
}

/** A hunk for a new file: every line added. */
function added(id: string, code: string, role: Role = "code") {
  return hunk(
    id,
    0,
    1,
    code.split("\n").map((l) => `+${l}`),
    role
  );
}

type DemoHunk = ReturnType<typeof hunk>;

/** A changed file. New files take their content from the hunk; changed files from CONTENTS. */
function file(
  path: string,
  status: "added" | "modified" | "renamed",
  hunks: DemoHunk[],
  extra: { previousPath?: string; language?: string } = {}
) {
  const lines = hunks.flatMap((h) => h.patch.split("\n"));
  const contents =
    status === "added"
      ? { headContent: `${lines.map((l) => l.slice(1)).join("\n")}\n` }
      : CONTENTS[path]
        ? { baseContent: CONTENTS[path].base, headContent: CONTENTS[path].head }
        : {};
  return {
    path,
    status,
    ...extra,
    additions: lines.filter((l) => l.startsWith("+")).length,
    deletions: lines.filter((l) => l.startsWith("-")).length,
    hunks,
    ...contents,
  };
}

/** Removes the given 1-based lines from a file's content (to derive the version before a change). */
const without = (content: string, ...lineNumbers: number[]) =>
  `${content
    .trimEnd()
    .split("\n")
    .filter((_, i) => !lineNumbers.includes(i + 1))
    .join("\n")}\n`;

const SCHEMA_HEAD = `import { integer, serial, table, text, timestamp } from "./drizzle";

export const customers = table("customers", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  name: text("name").notNull(),
});

export const orders = table("orders", {
  id: serial("id").primaryKey(),
  customerId: integer("customer_id").notNull().references(() => customers.id),
  items: text("items").notNull(),
  totalCents: integer("total_cents").notNull(),
  currency: text("currency").notNull().default("EUR"),
  shippingAddress: text("shipping_address").notNull(),
  billingAddress: text("billing_address"),
  paidAt: timestamp("paid_at"),
  status: text("status").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  invoiceStatus: text("invoice_status", { enum: ["pending", "ready", "failed"] }).notNull().default("pending"),
  invoiceKey: text("invoice_key"),
});

export const shipments = table("shipments", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").notNull().references(() => orders.id),
  carrier: text("carrier").notNull(),
});

export const payments = table("payments", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").notNull().references(() => orders.id),
  status: text("status", { enum: ["pending", "paid", "failed"] }).notNull(),
  providerRef: text("provider_ref"),
});
`;

const PACKAGE_HEAD = `{
  "name": "shop",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/server.ts",
    "build": "tsc",
    "test": "vitest run"
  },
  "dependencies": {
    "@aws-sdk/client-s3": "^3.700.0",
    "@hono/node-server": "^1.13.0",
    "dotenv": "^16.4.0",
    "drizzle-orm": "^0.45.0",
    "hono": "^4.9.0",
    "pdf-lib": "^1.17.1",
    "zod": "^4.1.0"
  },
  "devDependencies": {
    "tsx": "^4.19.0",
    "typescript": "^5.9.0",
    "vitest": "^5.0.0"
  }
}
`;

const SERVER_HEAD = `import { serve } from "@hono/node-server";
import { Hono, type ErrorHandler, type MiddlewareHandler } from "hono";
import { router } from "./api/router";
import { startInvoiceRenderJob } from "./invoices/render-job";
import { logger } from "./logger";

const port = Number(process.env.PORT ?? 3000);
export const app = new Hono();

const requestLog: MiddlewareHandler = async (c, next) => {
  const started = Date.now();
  await next();
  logger.info({ path: c.req.path, status: c.res.status, ms: Date.now() - started }, "request");
};

const hsts: MiddlewareHandler = async (c, next) => {
  c.header("Strict-Transport-Security", "max-age=63072000");
  await next();
};

const onError: ErrorHandler = (err, c) => {
  logger.error({ err, path: c.req.path }, "request failed");
  return c.json({ error: "internal" }, 500);
};

export function start() {
  if (process.env.NODE_ENV === "production") app.use("*", hsts);
  app.use("*", requestLog);
  app.onError(onError);
  app.get("/health", (c) => c.text("ok"));
  app.route("/api", router);
  startInvoiceRenderJob();
  serve({ fetch: app.fetch, port });
}
`;

const ROUTER_HEAD = `import { Hono } from "hono";
import { cancelOrder, getOrder, listOrders } from "./orders";
import { getInvoicePdf } from "./orders/invoice";
import { getProfile, updateProfile } from "./profile";
import { withAuth } from "./auth";

export const router = new Hono();

router.get("/profile", withAuth(getProfile));
router.put("/profile", withAuth(updateProfile));

// Orders
router.get("/orders", withAuth(listOrders));
router.get("/orders/:id", withAuth(getOrder));
router.get("/orders/:id/invoice.pdf", getInvoicePdf);
router.post("/orders/:id/cancel", withAuth(cancelOrder));
`;

const ORDER_PAGE_HEAD = `import { useParams } from "react-router";
import { OrderItems } from "../components/OrderItems";
import { OrderSummary } from "../components/OrderSummary";
import { Page } from "../components/Page";
import { useOrder } from "../hooks/useOrder";
import { formatDate } from "../lib/format";

export function OrderPage() {
  const { id } = useParams();
  const { order, loading, error } = useOrder(Number(id));

  if (loading) return <Page title="Order" loading />;
  if (error || !order) {
    return (
      <Page title="Order">
        <p className="error">This order couldn't be loaded.</p>
      </Page>
    );
  }

  const canCancel = order.status === "pending" || order.status === "paid";

  return (
    <Page
      title={\`Order #\${order.id}\`}
      subtitle={\`Placed \${formatDate(order.createdAt)} · \${order.status}\`}
      actions={
        canCancel && (
          <form method="post" action={\`/api/orders/\${order.id}/cancel\`}>
            <button className="btn btn-danger" type="submit">
              Cancel order
            </button>
          </form>
        )
      }
    >
      <section className="order-meta">
        <span>{order.items.length} items</span>
        <span>{order.currency}</span>
      </section>
      <OrderSummary order={order} />
      <OrderItems items={order.items} />
      {order.invoiceStatus === "ready" && (
        <a className="btn btn-secondary" href={\`/api/orders/\${order.id}/invoice.pdf\`} download>
          Download invoice
        </a>
      )}
    </Page>
  );
}
`;

const ORDER_RECORD_HEAD = `export interface OrderRecord {
  id: number;
  customerId: number;
  items: { sku: string; quantity: number; priceCents: number }[];
  totalCents: number;
  status: "pending" | "paid" | "shipped" | "cancelled";
  createdAt: Date;
}
`;

const REPOSITORY_HEAD = `import type { OrderRecord } from "./order-record";

export async function findOrder(id: number) {
  return db.orders.findUnique({ where: { id } }) as Promise<OrderRecord | null>;
}

export async function listOrders(customerId: number) {
  return db.orders.findMany({ where: { customerId }, orderBy: { createdAt: "desc" } });
}
`;

/** Both versions of the changed files, for revealing unchanged lines and the whole-file view. */
const CONTENTS: Record<string, { base: string; head: string }> = {
  "src/db/schema.ts": { base: without(SCHEMA_HEAD, 20, 21), head: SCHEMA_HEAD },
  "package.json": { base: without(PACKAGE_HEAD, 16), head: PACKAGE_HEAD },
  "src/server.ts": { base: without(SERVER_HEAD, 4, 32), head: SERVER_HEAD },
  "src/api/router.ts": { base: without(ROUTER_HEAD, 3, 15), head: ROUTER_HEAD },
  "web/src/pages/OrderPage.tsx": { base: without(ORDER_PAGE_HEAD, 43, 44, 45, 46, 47), head: ORDER_PAGE_HEAD },
  "src/orders/order-record.ts": { base: ORDER_RECORD_HEAD.replace("OrderRecord", "OrderDTO"), head: ORDER_RECORD_HEAD },
  "src/orders/repository.ts": {
    base: REPOSITORY_HEAD.replaceAll("OrderRecord", "OrderDTO").replace("./order-record", "./order-dto"),
    head: REPOSITORY_HEAD,
  },
};

const anchor = (path: string, startLine: number, endLine: number, hunkId: string) => ({
  path,
  startLine,
  endLine,
  hunkId,
});

const SCREENSHOT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="420" viewBox="0 0 800 420" font-family="system-ui, sans-serif">
<rect width="800" height="420" fill="#f4f4f5"/>
<rect x="0" y="0" width="800" height="56" fill="#18181b"/>
<text x="32" y="35" fill="#fafafa" font-size="18" font-weight="600">acme shop</text>
<rect x="32" y="88" width="736" height="300" rx="12" fill="#ffffff" stroke="#e4e4e7"/>
<text x="64" y="132" fill="#18181b" font-size="22" font-weight="600">Order #7</text>
<text x="64" y="160" fill="#71717a" font-size="14">Placed 12 Oct 2026 · Delivered</text>
<rect x="64" y="188" width="672" height="1" fill="#e4e4e7"/>
<text x="64" y="224" fill="#18181b" font-size="15">2 × Coffee beans, 1 kg</text>
<text x="660" y="224" fill="#18181b" font-size="15">€ 38.00</text>
<text x="64" y="256" fill="#18181b" font-size="15">1 × Grinder</text>
<text x="660" y="256" fill="#18181b" font-size="15">€ 89.00</text>
<rect x="64" y="290" width="672" height="1" fill="#e4e4e7"/>
<text x="64" y="322" fill="#18181b" font-size="15" font-weight="600">Total</text>
<text x="660" y="322" fill="#18181b" font-size="15" font-weight="600">€ 127.00</text>
<rect x="64" y="340" width="176" height="36" rx="8" fill="#ffffff" stroke="#6d28d9" stroke-width="2"/>
<text x="84" y="363" fill="#6d28d9" font-size="14" font-weight="600">⤓ Download invoice</text>
</svg>`;

const files = [
  file("db/migrations/0042_invoice_status.sql", "added", [
    added(
      "h-migration",
      `-- Track PDF invoice rendering per order.
ALTER TABLE orders ADD COLUMN invoice_status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE orders ADD COLUMN invoice_key TEXT;`
    ),
  ]),
  file("src/db/schema.ts", "modified", [
    hunk("h-schema", 18, 18, [
      `   status: text("status").notNull(),`,
      `   createdAt: timestamp("created_at").notNull().defaultNow(),`,
      `+  invoiceStatus: text("invoice_status", { enum: ["pending", "ready", "failed"] }).notNull().default("pending"),`,
      `+  invoiceKey: text("invoice_key"),`,
      ` });`,
    ]),
  ]),
  file(
    "package.json",
    "modified",
    [
      hunk(
        "h-package",
        14,
        14,
        [
          `     "drizzle-orm": "^0.45.0",`,
          `     "hono": "^4.9.0",`,
          `+    "pdf-lib": "^1.17.1",`,
          `     "zod": "^4.1.0"`,
        ],
        "config"
      ),
    ],
    { language: "json" }
  ),
  file(
    "pnpm-lock.yaml",
    "modified",
    [
      hunk(
        "h-lockfile",
        210,
        210,
        [
          `   hono@4.9.0:`,
          `     resolution: {integrity: sha512-9kQw…}`,
          ` `,
          `+  pdf-lib@1.17.1:`,
          `+    resolution: {integrity: sha512-V/mpyJAoTsN4cnP31vc0wfNA1+p20evqqnap0KLoRUN0Yk/p3wN52DOEsL4oBFcLdb76hlpKPtzJIgo67j/XLw==}`,
          `+    dependencies:`,
          `+      '@pdf-lib/standard-fonts': 1.0.0`,
          `+      '@pdf-lib/upng': 1.0.1`,
          `+      pako: 1.0.11`,
          `+`,
        ],
        "lockfile"
      ),
    ],
    { language: "yaml" }
  ),
  file("src/invoices/render-job.ts", "added", [
    added(
      "h-job",
      `import { PDFDocument, StandardFonts } from "pdf-lib";
import { db } from "../db";
import { uploadToBucket } from "../storage";
import { renderInvoice } from "./template";

const POLL_INTERVAL_MS = 30_000;

export function startInvoiceRenderJob() {
  setInterval(async () => {
    const pending = await db.orders.findMany({ where: { invoiceStatus: "pending" }, take: 50 });
    for (const order of pending) {
      try {
        const pdf = await PDFDocument.create();
        const font = await pdf.embedFont(StandardFonts.Helvetica);
        renderInvoice(pdf, font, order);
        const key = \`invoices/\${order.id}.pdf\`;
        await uploadToBucket(key, await pdf.save());
        await db.orders.update({ where: { id: order.id }, data: { invoiceStatus: "ready", invoiceKey: key } });
      } catch (error) {
        console.error("invoice render failed", order.id, error);
      }
    }
  }, POLL_INTERVAL_MS);
}`
    ),
  ]),
  file("src/invoices/render-job.test.ts", "added", [
    added(
      "h-job-test",
      `import { describe, expect, it, vi } from "vitest";
import { startInvoiceRenderJob } from "./render-job";

vi.mock("pdf-lib");
vi.mock("../storage");
vi.mock("../db");

describe("startInvoiceRenderJob", () => {
  it("starts polling", () => {
    const spy = vi.spyOn(globalThis, "setInterval");
    startInvoiceRenderJob();
    expect(spy).toHaveBeenCalled();
  });
});`,
      "test"
    ),
  ]),
  file("src/server.ts", "modified", [
    hunk("h-server-import", 3, 3, [
      ` import { router } from "./api/router";`,
      `+import { startInvoiceRenderJob } from "./invoices/render-job";`,
    ]),
    hunk("h-server-start", 30, 31, [
      `   app.route("/api", router);`,
      `+  startInvoiceRenderJob();`,
      `   serve({ fetch: app.fetch, port });`,
    ]),
  ]),
  file("src/api/orders/invoice.ts", "added", [
    added(
      "h-api",
      `import type { Handler } from "../types";
import { db } from "../../db";
import { signedUrl } from "../../storage";

export const getInvoicePdf: Handler = async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (Number.isNaN(id)) return res.status(400).send("invalid id");

  const order = await db.orders.findUnique({ where: { id } });
  if (!order || order.invoiceStatus !== "ready" || !order.invoiceKey) {
    return res.status(404).send("invoice not ready");
  }
  return res.redirect(await signedUrl(order.invoiceKey, { expiresIn: 300 }));
};`
    ),
  ]),
  file("src/api/orders/invoice.test.ts", "added", [
    added(
      "h-api-test",
      `import { describe, expect, it } from "vitest";
import { app } from "../../app";
import { seedOrder } from "../../test/seed";

describe("GET /orders/:id/invoice.pdf", () => {
  it("rejects a non-numeric id", async () => {
    const res = await app.request("/api/orders/abc/invoice.pdf");
    expect(res.status).toBe(400);
  });

  it("redirects to the signed URL when the invoice is ready", async () => {
    await seedOrder({ id: 7, invoiceStatus: "ready", invoiceKey: "invoices/7.pdf" });
    const res = await app.request("/api/orders/7/invoice.pdf");
    expect(res.status).toBe(302);
  });
});`,
      "test"
    ),
  ]),
  file("src/api/router.ts", "modified", [
    hunk("h-router-import", 2, 2, [
      ` import { cancelOrder, getOrder, listOrders } from "./orders";`,
      `+import { getInvoicePdf } from "./orders/invoice";`,
    ]),
    hunk("h-router-route", 12, 13, [
      ` router.get("/orders", withAuth(listOrders));`,
      ` router.get("/orders/:id", withAuth(getOrder));`,
      `+router.get("/orders/:id/invoice.pdf", getInvoicePdf);`,
      ` router.post("/orders/:id/cancel", withAuth(cancelOrder));`,
    ]),
  ]),
  file("web/src/pages/OrderPage.tsx", "modified", [
    hunk("h-order-page", 41, 41, [
      `       <OrderSummary order={order} />`,
      `       <OrderItems items={order.items} />`,
      `+      {order.invoiceStatus === "ready" && (`,
      `+        <a className="btn btn-secondary" href={\`/api/orders/\${order.id}/invoice.pdf\`} download>`,
      `+          Download invoice`,
      `+        </a>`,
      `+      )}`,
      `     </Page>`,
    ]),
  ]),
  file(
    "src/orders/order-record.ts",
    "renamed",
    [
      hunk("h-rename-type", 1, 1, [
        `-export interface OrderDTO {`,
        `+export interface OrderRecord {`,
        `   id: number;`,
        `   customerId: number;`,
      ]),
    ],
    { previousPath: "src/orders/order-dto.ts" }
  ),
  file("src/orders/repository.ts", "modified", [
    hunk("h-rename-usage", 1, 1, [
      `-import type { OrderDTO } from "./order-dto";`,
      `+import type { OrderRecord } from "./order-record";`,
      ` `,
      ` export async function findOrder(id: number) {`,
      `-  return db.orders.findUnique({ where: { id } }) as Promise<OrderDTO | null>;`,
      `+  return db.orders.findUnique({ where: { id } }) as Promise<OrderRecord | null>;`,
      ` }`,
    ]),
  ]),
];

export const demoBundle: ReviewBundleInput = {
  schemaVersion: 1,
  generatedAt: "2026-10-21T09:30:00.000Z",
  generator: { name: "onion-review", version: "0.0.0", model: "claude-opus-5-5" },
  pr: {
    owner: "acme",
    repo: "shop",
    number: 482,
    url: "https://github.com/acme/shop/pull/482",
    title: "Download invoices as PDF",
    body: "Closes #311.\n\nAdds a download button to the order page. PDFs are rendered in the background so downloads are instant.\n\n![Order page with download button](demo-screenshot.png)",
    author: "a-colleague",
    isDraft: false,
    baseRef: "main",
    headRef: "feat/invoice-pdf",
    baseSha: "4c1d2e3f405162738495a6b7c8d9e0f1a2b3c4d5",
    headSha: "9f8e7d6c5b4a39281706f5e4d3c2b1a098765432",
    labels: ["billing"],
    linkedIssues: [
      {
        number: 311,
        title: "Customers want to download their invoice as PDF",
        url: "https://github.com/acme/shop/issues/311",
      },
    ],
  },
  round: { number: 2, previous: { number: 1, headSha: "1a2b3c4d5e6f708192a3b4c5d6e7f80912345678" } },
  files,
  omitted: [{ path: "web/public/invoice-logo.png", reason: "binary" }],
  groups: [
    {
      id: "g-model",
      title: "Invoice status on orders",
      summary: "Two new columns on `orders` track whether an invoice PDF is rendered and where it's stored.",
      order: 0,
      triage: { level: "needs-you", reason: "Migration changes every existing order." },
      hunkIds: ["h-migration", "h-schema"],
      outline: [
        {
          kind: "table",
          name: "orders.invoice_status",
          signature: "TEXT NOT NULL DEFAULT 'pending'",
          change: "added",
          anchor: anchor("db/migrations/0042_invoice_status.sql", 2, 2, "h-migration"),
        },
        {
          kind: "table",
          name: "orders.invoice_key",
          signature: "TEXT",
          change: "added",
          anchor: anchor("db/migrations/0042_invoice_status.sql", 3, 3, "h-migration"),
        },
      ],
      contentHash: "sha256:model-1",
      sinceLastRound: "unchanged",
    },
    {
      id: "g-job",
      title: "Background job renders invoice PDFs",
      summary:
        "Every 30 seconds, a loop inside the web server renders up to 50 pending invoices with `pdf-lib`, uploads them to S3 and marks them ready.",
      order: 1,
      triage: { level: "needs-you", reason: "New background-work pattern; runs on every server instance." },
      hunkIds: ["h-package", "h-job", "h-job-test", "h-server-import", "h-server-start"],
      outline: [
        {
          kind: "function",
          name: "startInvoiceRenderJob",
          signature: "startInvoiceRenderJob(): void",
          change: "added",
          anchor: anchor("src/invoices/render-job.ts", 8, 24, "h-job"),
        },
        {
          kind: "module",
          name: "server.ts",
          signature: "calls startInvoiceRenderJob() on start-up",
          change: "modified",
          anchor: anchor("src/server.ts", 32, 32, "h-server-start"),
        },
        {
          kind: "config",
          name: "pdf-lib",
          signature: "new dependency ^1.17.1",
          change: "added",
          anchor: anchor("package.json", 16, 16, "h-package"),
        },
      ],
      dependsOn: ["g-model"],
      contentHash: "sha256:job-2",
      sinceLastRound: "changed",
    },
    {
      id: "g-api",
      title: "Endpoint: GET /orders/:id/invoice.pdf",
      summary: "Redirects to a signed S3 URL once the invoice is ready, otherwise answers 404.",
      order: 2,
      triage: { level: "needs-you", reason: "Serves customer documents; not behind withAuth." },
      hunkIds: ["h-api", "h-api-test", "h-router-import", "h-router-route"],
      outline: [
        {
          kind: "route",
          name: "GET /orders/:id/invoice.pdf",
          change: "added",
          anchor: anchor("src/api/router.ts", 15, 15, "h-router-route"),
        },
        {
          kind: "function",
          name: "getInvoicePdf",
          signature: "getInvoicePdf: Handler",
          change: "added",
          anchor: anchor("src/api/orders/invoice.ts", 5, 14, "h-api"),
        },
      ],
      dependsOn: ["g-model"],
      contentHash: "sha256:api-2",
      sinceLastRound: "changed",
    },
    {
      id: "g-ui",
      title: "Download button on the order page",
      summary: "Shows a download link once the invoice is ready.",
      order: 3,
      triage: { level: "routine", reason: "Follows the existing link-button pattern on OrderPage; no logic." },
      hunkIds: ["h-order-page"],
      outline: [
        {
          kind: "component",
          name: "OrderPage",
          signature: "renders a download link when invoiceStatus is ready",
          change: "modified",
          anchor: anchor("web/src/pages/OrderPage.tsx", 43, 47, "h-order-page"),
        },
      ],
      dependsOn: ["g-api"],
      contentHash: "sha256:ui-1",
      sinceLastRound: "unchanged",
    },
    {
      id: "g-rename",
      title: "Rename OrderDTO → OrderRecord",
      summary: "Mechanical rename of the order type and its file.",
      order: 4,
      triage: {
        level: "verified-harmless",
        proof: "rename-only",
        reason: "Syntax trees are identical apart from the renamed identifier and import path.",
      },
      hunkIds: ["h-rename-type", "h-rename-usage"],
      contentHash: "sha256:rename-1",
      sinceLastRound: "unchanged",
    },
    {
      id: "g-lockfile",
      title: "Lockfile: pdf-lib and its dependencies",
      summary: "Adds `pdf-lib` and three transitive packages to `pnpm-lock.yaml`.",
      order: 5,
      triage: { level: "verified-harmless", proof: "lockfile-only", reason: "Only pnpm-lock.yaml changed." },
      hunkIds: ["h-lockfile"],
      contentHash: "sha256:lock-1",
      sinceLastRound: "unchanged",
    },
  ],
  layers: {
    bigPicture: {
      explanation:
        "Customers can download a PDF invoice from the order page. The PDFs aren't rendered when someone clicks: a background job renders them ahead of time for every order marked `pending` and stores them in S3. Two new columns on `orders` track this.",
      statedIntent:
        "Closes **#311**: customers want to download their invoice as a PDF from the order page.\n\nFrom the description: *“PDFs are rendered in the background so downloads are instant.”*",
      delivered:
        "- A download link on the order page, shown once the invoice is ready\n- An endpoint that redirects to a signed S3 URL\n- A job inside the web server that renders pending invoices every 30 s\n- Two new columns on `orders` and a migration\n- An unrelated rename: `OrderDTO` → `OrderRecord`",
      scopeNotes: [
        "The `OrderDTO` → `OrderRecord` rename isn't mentioned in #311 or the PR description.",
        "#311 doesn't ask for invoices of past orders, but the migration marks every existing order as pending.",
      ],
      visuals: [
        {
          kind: "screenshot",
          id: "v-screenshot",
          url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(SCREENSHOT_SVG)}`,
          alt: "Order page with a Download invoice button",
          caption: "From the PR description: the order page with the new button.",
        },
        {
          kind: "flow-diagram",
          id: "v-flow",
          title: "Where the pieces sit",
          direction: "LR",
          nodes: [
            { id: "page", label: "Order page", groupId: "g-ui", change: "modified" },
            { id: "api", label: "GET /orders/:id/invoice.pdf", groupId: "g-api", change: "added" },
            { id: "job", label: "Invoice render job", groupId: "g-job", change: "added" },
            { id: "orders", label: "orders table", groupId: "g-model", shape: "store", change: "modified" },
            { id: "s3", label: "S3 bucket", shape: "store" },
            { id: "pdflib", label: "pdf-lib", shape: "external", change: "added" },
          ],
          edges: [
            { from: "page", to: "api", label: "download", change: "added" },
            { from: "api", to: "orders", label: "read status", change: "added" },
            { from: "api", to: "s3", label: "signed URL", change: "added" },
            { from: "job", to: "orders", label: "poll & mark ready", change: "added" },
            { from: "job", to: "pdflib", label: "render", change: "added" },
            { from: "job", to: "s3", label: "upload", change: "added" },
          ],
        },
        {
          kind: "sequence-diagram",
          id: "v-sequence",
          title: "From pending order to download",
          participants: [
            { id: "customer", label: "Customer", shape: "actor" },
            { id: "page", label: "Order page", groupId: "g-ui", change: "modified" },
            { id: "api", label: "Invoice endpoint", groupId: "g-api", change: "added" },
            { id: "job", label: "Render job", groupId: "g-job", change: "added" },
            { id: "s3", label: "S3", shape: "store" },
          ],
          messages: [
            { from: "job", to: "s3", label: "every 30 s: render + upload", style: "async", change: "added" },
            { from: "customer", to: "page", label: "open order #7" },
            { from: "page", to: "api", label: "GET /orders/7/invoice.pdf", change: "added" },
            { from: "api", to: "page", label: "302 → signed URL", style: "return", change: "added" },
            { from: "page", to: "s3", label: "download PDF", change: "added" },
          ],
        },
      ],
    },
    architecture: {
      explanation:
        "Three new building blocks: a background job inside the web server, a file endpoint, and invoice state on the `orders` table. One new dependency. Two of these set patterns that others will copy.",
      dependencyChanges: [{ name: "pdf-lib", ecosystem: "npm", change: "added", to: "1.17.1", license: "MIT" }],
    },
    details: { explanation: "" },
  },
  warnings: [
    {
      id: "w-route-other-customer",
      groupId: "g-api",
      anchor: anchor("src/api/orders/invoice.ts", 9, 9, "h-api"),
      text: "No test calls this route as another customer. CI can't show a missing access check.",
      comment: "Please add a test that asks for another customer's invoice and expects a 403 or 404.",
    },
    {
      id: "w-pdf-unchecked",
      groupId: "g-job",
      anchor: anchor("src/invoices/render-job.ts", 15, 15, "h-job"),
      text: "No test checks the rendered PDF. Layout, amounts and VAT are not tested.",
      comment: "Can we add a test that renders one invoice and checks its amounts and VAT?",
    },
    {
      id: "w-job-instances",
      groupId: "g-job",
      anchor: anchor("src/invoices/render-job.ts", 9, 10, "h-job"),
      text: "Every server instance starts this job. No test covers two instances that render the same order.",
      comment:
        "What happens when two instances pick up the same pending order? A lock or a status update first would prevent double work.",
    },
    {
      id: "w-job-error-log",
      groupId: "g-job",
      anchor: anchor("src/invoices/render-job.ts", 19, 21, "h-job"),
      text: "A failed render only goes to the log. The order stays pending, and the job tries again every 30 seconds.",
      comment: "Should a failed order get a failed status, so it isn't retried forever?",
    },
  ],
  questions: [
    {
      id: "q-scope-prerender",
      kind: "scope",
      layer: "big-picture",
      groupId: "g-job",
      title: "Pre-render every invoice in the background",
      context:
        "#311 asks for a download button. Instead of rendering a PDF when it's requested, the PR adds a job that renders invoices ahead of time and stores them in S3.\n\n- **For it:** downloads are instant, rendering load is spread out.\n- **Against it:** more moving parts (job, storage, status columns), and invoices are rendered that nobody may ever download.",
      question: "Is background pre-rendering the approach we want?",
      options: [
        { id: "keep", label: "Yes, pre-render in the background", outcome: "fine" },
        { id: "on-demand", label: "No, render on request instead" },
        {
          id: "decide-first",
          label: "Stop: needs a decision first",
          description: "Ends the review here until the approach is decided.",
          stopsReview: true,
        },
      ],
      priority: 80,
    },
    {
      id: "q-scope-rename",
      kind: "scope",
      layer: "big-picture",
      groupId: "g-rename",
      title: "Unrelated rename in this PR",
      context:
        "The PR also renames `OrderDTO` to `OrderRecord`. It's mechanical and verified harmless, but it's not part of #311.",
      question: "Should the rename stay in this PR?",
      options: [
        { id: "keep", label: "Keep it here", outcome: "fine" },
        { id: "split", label: "Move it to its own PR" },
      ],
      priority: 40,
    },
    {
      id: "q-pattern-job",
      kind: "pattern",
      layer: "architecture",
      groupId: "g-job",
      title: "A second way to run background work",
      context:
        "Background work in this repo goes through the job queue in `src/jobs/queue.ts`: retries, one worker per job, visible in the admin. This PR starts a `setInterval` loop inside the web server process instead. Whichever pattern people see last is the one they copy.",
      question: "Which pattern should background work follow?",
      options: [
        { id: "keep", label: "Keep setInterval for this job", outcome: "fine" },
        { id: "queue", label: "Move it onto the existing job queue" },
        { id: "both", label: "Allow both, document when to use which" },
      ],
      anchors: [anchor("src/invoices/render-job.ts", 8, 9, "h-job")],
      existing: [
        {
          path: "src/jobs/send-receipt.ts",
          startLine: 12,
          language: "typescript",
          code: `queue.register("send-receipt", { retries: 3 }, async ({ orderId }) => {
  const order = await findOrder(orderId);
  await sendReceipt(order);
});`,
        },
      ],
      priority: 85,
      previousAnswer: { round: 1, optionId: "both", comment: "Not sure yet, let's see the final version." },
    },
    {
      id: "q-pattern-status",
      kind: "pattern",
      layer: "architecture",
      groupId: "g-model",
      title: "Invoice state as columns on orders",
      context:
        "Invoice status and storage key are two columns on `orders`. Payments and shipments each have their own table linked by `order_id`.",
      question: "Keep invoice state on orders, or give invoices their own table?",
      options: [
        { id: "columns", label: "Columns on orders are fine", outcome: "fine" },
        { id: "table", label: "Own invoices table, like payments" },
      ],
      anchors: [anchor("src/db/schema.ts", 20, 21, "h-schema")],
      existing: [
        {
          path: "src/db/schema.ts",
          startLine: 30,
          language: "typescript",
          code: `export const payments = table("payments", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").notNull().references(() => orders.id),
  status: text("status", { enum: ["pending", "paid", "failed"] }).notNull(),
  providerRef: text("provider_ref"),
});`,
        },
      ],
      priority: 60,
    },
    {
      id: "q-risk-auth",
      kind: "risk",
      category: "auth",
      layer: "details",
      groupId: "g-api",
      title: "Invoice route isn't behind withAuth",
      context:
        "Every other `/orders` route is wrapped in `withAuth(...)`; the new one isn't, and `getInvoicePdf` doesn't check that the order belongs to the caller. Anyone who guesses an order id gets a signed link to that customer's invoice.\n\nThe new test calls the route **without signing in** and expects a redirect.",
      question: "Is this route meant to be public?",
      options: [
        { id: "public", label: "Yes, invoices are public by id", outcome: "fine" },
        { id: "auth", label: "No, add withAuth and an ownership check" },
      ],
      anchors: [
        anchor("src/api/router.ts", 15, 15, "h-router-route"),
        anchor("src/api/orders/invoice.ts", 9, 13, "h-api"),
        anchor("src/api/orders/invoice.test.ts", 11, 14, "h-api-test"),
      ],
      priority: 98,
    },
    {
      id: "q-risk-backfill",
      kind: "risk",
      category: "migration",
      layer: "details",
      groupId: "g-model",
      title: "Every existing order starts as pending",
      context:
        "`invoice_status` defaults to `'pending'`, so the migration marks **all existing orders** as pending. The job then renders the whole order history at 50 orders per 30 s, i.e. 6,000 per hour. A backlog of a million orders keeps it busy for about a week, with an S3 upload each.",
      question: "Should historical orders get invoices rendered?",
      options: [
        { id: "backfill", label: "Yes, backfill everything", outcome: "fine" },
        { id: "new-only", label: "No, existing orders shouldn't be pending" },
        { id: "recent", label: "Only recent orders (say which in a comment)" },
      ],
      anchors: [
        anchor("db/migrations/0042_invoice_status.sql", 2, 2, "h-migration"),
        anchor("src/invoices/render-job.ts", 10, 10, "h-job"),
      ],
      priority: 92,
    },
    {
      id: "q-risk-instances",
      kind: "risk",
      category: "concurrency",
      layer: "details",
      groupId: "g-job",
      title: "Every server instance runs the job",
      context:
        "The job starts in `server.ts`, so each web instance runs its own loop. With two or more instances, they pick up the same pending orders and render and upload the same invoice twice. The existing queue prevents this by running one worker per job.",
      question: "How many instances does this service run in production?",
      options: [
        { id: "single", label: "One instance, fine for now", outcome: "fine" },
        { id: "multi", label: "Several, needs locking or the queue" },
      ],
      anchors: [
        anchor("src/server.ts", 32, 32, "h-server-start"),
        anchor("src/invoices/render-job.ts", 9, 11, "h-job"),
      ],
      priority: 75,
    },
    {
      id: "q-atypical-errors",
      kind: "atypical",
      layer: "details",
      groupId: "g-job",
      title: "Failures go to console.error and retry forever",
      context:
        "When rendering fails, the error goes to `console.error` and the order stays `pending`, so it's retried every 30 s indefinitely. Elsewhere in the repo, failures go through `logger` and mark the record as failed.",
      question: "How should a failed render be handled?",
      options: [
        { id: "fine", label: "Retrying forever is fine", outcome: "fine" },
        { id: "fail", label: "Log with logger and mark as failed" },
      ],
      anchors: [anchor("src/invoices/render-job.ts", 19, 21, "h-job")],
      typical: [
        {
          path: "src/jobs/send-receipt.ts",
          startLine: 18,
          language: "typescript",
          code: `} catch (err) {
  logger.error({ err, orderId }, "receipt failed");
  await markReceipt(orderId, "failed");
  throw err;
}`,
        },
      ],
      priority: 65,
    },
    {
      id: "q-evidence-job",
      kind: "evidence",
      layer: "details",
      groupId: "g-job",
      title: "The job's test only checks that a timer starts",
      context:
        "`render-job.test.ts` mocks pdf-lib, storage and the database, then only asserts that `setInterval` was called. No test renders a PDF, uploads it or updates the status. CI is green, but it doesn't say much about this job.",
      question: "Is this enough evidence for the job?",
      options: [
        { id: "enough", label: "Enough for now", outcome: "fine" },
        { id: "more", label: "Needs a test that runs one iteration end to end" },
      ],
      anchors: [anchor("src/invoices/render-job.test.ts", 9, 13, "h-job-test")],
      evidenceIds: ["e-ci-test", "e-ai-review"],
      priority: 55,
    },
    {
      id: "q-feedback-id",
      kind: "feedback",
      layer: "details",
      groupId: "g-api",
      title: "Round 1: validate the id like other routes",
      context:
        "In round 1 you asked to validate `id` with the shared `orderParams` schema. The agent added `Number.parseInt` and an `isNaN` check instead.",
      question: "Accept this as addressed?",
      options: [
        { id: "accept", label: "Accept", outcome: "fine" },
        { id: "redo", label: "Not addressed, use orderParams" },
      ],
      anchors: [anchor("src/api/orders/invoice.ts", 6, 7, "h-api")],
      feedbackCheckId: "fc-validate-id",
      priority: 50,
    },
  ],
  evidence: [
    {
      id: "e-ci-test",
      kind: "ci-check",
      title: "CI / test",
      status: "pass",
      summary: "214 tests passed.",
      url: "https://github.com/acme/shop/actions/runs/1",
      groupIds: ["g-job", "g-api"],
    },
    { id: "e-ci-typecheck", kind: "ci-check", title: "CI / typecheck", status: "pass" },
    {
      id: "e-ci-e2e",
      kind: "ci-check",
      title: "CI / e2e",
      status: "neutral",
      summary: "Skipped: e2e only runs on main.",
    },
    {
      id: "e-ai-review",
      kind: "ai-review",
      title: "Claude Code Review",
      status: "pass",
      summary: "Round 1: 2 findings, both fixed. Round 2: no findings.",
    },
  ],
  feedbackChecks: [
    {
      id: "fc-validate-id",
      thread: {
        url: "https://github.com/acme/shop/pull/482#discussion_r1001",
        author: "you",
        body: "Please validate `id` with `orderParams` like the other `/orders` routes, otherwise `abc` ends up in the query.",
        createdAt: "2026-10-20T16:12:00.000Z",
        before: {
          path: "src/api/orders/invoice.ts",
          startLine: 5,
          language: "typescript",
          ref: "base",
          code: `export const getInvoicePdf: Handler = async (req, res) => {
  const order = await db.orders.findUnique({ where: { id: Number(req.params.id) } });`,
        },
      },
      verdict: "addressed-differently",
      explanation:
        "`abc` is rejected now, but not with the shared `orderParams` schema the comment asked for. `Number.parseInt` also accepts `7abc` (parsed as 7).",
      anchors: [anchor("src/api/orders/invoice.ts", 6, 7, "h-api")],
    },
  ],
};
