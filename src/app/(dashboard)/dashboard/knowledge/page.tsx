import { BookOpen, Plus, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { ActionForm } from "@/components/action-form";
import {
  EmptyState,
  Page,
  PageHeader,
  Skeleton,
  TabLinks,
} from "@/components/layout/page";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { KnowledgeKind } from "@/db/types";
import { getCurrentUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { REPLY_LANGUAGES } from "@/server/ai/prompt";
import { MAX_UPLOAD_MB } from "@/server/knowledge/limits";
import { knowledgeMeta } from "@/server/knowledge/metadata";

import {
  addKnowledgeItem,
  deleteKnowledgeItem,
  saveBrandProfile,
  saveReplyStyle,
} from "./actions";
import { FileImport } from "./file-import";
import { loadItems, type Item } from "./items";
import { SizePanel } from "./size-panel";
import { UploadedFiles } from "./uploaded-files";

export const metadata: Metadata = { title: "Knowledge base" };

type FactKind = Exclude<KnowledgeKind, "brand_profile">;
type Tab = "brand" | FactKind;

const TABS: { tab: Tab; label: string }[] = [
  { tab: "brand", label: "Brand and style" },
  { tab: "product", label: "Products" },
  { tab: "faq", label: "FAQs" },
  { tab: "policy", label: "Policies" },
];

export default function KnowledgePage({
  searchParams,
}: PageProps<"/dashboard/knowledge">) {
  return (
    <Page>
      <PageHeader
        title="Knowledge base"
        description="What the AI knows about your business. It only answers from what you add here, and asks you when something is missing."
      />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <KnowledgeContent searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

async function KnowledgeContent({
  searchParams,
}: {
  searchParams: PageProps<"/dashboard/knowledge">["searchParams"];
}) {
  const [user, supabase, params] = await Promise.all([
    getCurrentUser(),
    createClient(),
    searchParams,
  ]);
  const { items, migrated } = await loadItems(supabase, user.id);
  const tab = TABS.find((t) => t.tab === params.tab)?.tab ?? "brand";

  return (
    <>
      <TabLinks
        label="Knowledge base sections"
        tabs={TABS.map((t) => ({
          label: t.label,
          href:
            t.tab === "brand"
              ? "/dashboard/knowledge"
              : `/dashboard/knowledge?tab=${t.tab}`,
          active: t.tab === tab,
          count:
            t.tab === "brand"
              ? undefined
              : items.filter((item) => item.kind === t.tab).length,
        }))}
      />
      {tab === "brand" ? (
        <BrandTab profile={items.find((i) => i.kind === "brand_profile")} />
      ) : (
        <FactsTab
          key={tab}
          userId={user.id}
          kind={tab}
          items={items.filter((item) => item.kind === tab)}
        />
      )}
      <SizePanel items={items} migrated={migrated} />
    </>
  );
}

async function BrandTab({ profile }: { profile: Item | undefined }) {
  const user = await getCurrentUser();
  const supabase = await createClient();
  const { data: settings, error } = await supabase
    .from("settings")
    .select("tone, reply_language, blocked_words")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw new Error(`Loading settings: ${error.message}`);

  const savedLanguage = settings?.reply_language ?? "";
  const replyLanguage = (REPLY_LANGUAGES as readonly string[]).includes(
    savedLanguage,
  )
    ? savedLanguage
    : "match_customer";

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Your brand</CardTitle>
          <CardDescription>Replies are written in this name.</CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={saveBrandProfile} submitLabel="Save brand">
            <Field label="Brand name" htmlFor="name">
              <Input
                id="name"
                name="name"
                defaultValue={profile?.title ?? ""}
                placeholder="Blue Thread Co."
                required
              />
            </Field>
            <Field
              label="About your brand"
              htmlFor="about"
              hint="A few sentences on what you sell, where you are and what makes you different."
            >
              <Textarea
                id="about"
                name="about"
                defaultValue={profile?.content ?? ""}
                placeholder="Handmade cotton hoodies and tees, made in Jaipur. We ship across India."
                rows={3}
              />
            </Field>
          </ActionForm>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>How replies sound</CardTitle>
        </CardHeader>
        <CardContent>
          <ActionForm action={saveReplyStyle} submitLabel="Save style">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Tone" htmlFor="tone">
                <Select
                  id="tone"
                  name="tone"
                  defaultValue={settings?.tone ?? "friendly"}
                >
                  <option value="friendly">Friendly</option>
                  <option value="professional">Professional</option>
                  <option value="playful">Playful</option>
                  <option value="concise">Short and direct</option>
                </Select>
              </Field>
              <Field label="Language" htmlFor="replyLanguage">
                <Select
                  id="replyLanguage"
                  name="replyLanguage"
                  defaultValue={replyLanguage}
                >
                  <option value="match_customer">Same as the customer</option>
                  <option value="english">Always English</option>
                </Select>
              </Field>
            </div>
            <Field
              label="Words to avoid"
              htmlFor="blockedWords"
              hint="Separate them with commas. A reply that uses one always waits for you."
            >
              <Input
                id="blockedWords"
                name="blockedWords"
                defaultValue={(settings?.blocked_words ?? []).join(", ")}
                placeholder="cheap, guarantee, free"
              />
            </Field>
          </ActionForm>
        </CardContent>
      </Card>
    </>
  );
}

const FACTS: Record<
  FactKind,
  {
    title: string;
    description: string;
    empty: { title: string; text: string };
    add: string;
    upload: {
      accept: string;
      title: string;
      hint: string;
      templateHref: string;
    };
    fields: React.ReactNode;
  }
> = {
  product: {
    title: "Add products",
    description: "The AI never quotes a price that isn't listed here.",
    empty: {
      title: "No products yet",
      text: "Add a few and the AI can answer questions about prices, sizes and stock.",
    },
    add: "Add one product",
    upload: {
      accept: ".xlsx,.csv,.pdf",
      title: "Upload your product list",
      hint: `Excel or CSV with columns Name, Price and Description, or a PDF catalogue. Up to ${MAX_UPLOAD_MB} MB.`,
      templateHref: "/templates/products.csv",
    },
    fields: (
      <>
        <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
          <Field label="Product" htmlFor="product-title">
            <Input
              id="product-title"
              name="title"
              placeholder="Blue cotton hoodie"
              required
            />
          </Field>
          <Field label="Price" htmlFor="product-price">
            <Input id="product-price" name="price" placeholder="₹1,499" />
          </Field>
        </div>
        <Field label="Details" htmlFor="product-content">
          <Textarea
            id="product-content"
            name="content"
            placeholder="Sizes S–XL. 100% cotton. Also in black."
            rows={2}
          />
        </Field>
      </>
    ),
  },
  faq: {
    title: "Add FAQs",
    description: "Questions customers ask often, with your answers.",
    empty: {
      title: "No FAQs yet",
      text: "Add the questions you answer again and again, and the AI answers them for you.",
    },
    add: "Add one question",
    upload: {
      accept: ".xlsx,.csv,.pdf",
      title: "Upload your FAQs",
      hint: `Excel or CSV with columns Question and Answer, or a PDF. Up to ${MAX_UPLOAD_MB} MB.`,
      templateHref: "/templates/faqs.csv",
    },
    fields: (
      <>
        <Field label="Question" htmlFor="faq-title">
          <Input
            id="faq-title"
            name="title"
            placeholder="Do you ship outside India?"
            required
          />
        </Field>
        <Field label="Answer" htmlFor="faq-content">
          <Textarea
            id="faq-content"
            name="content"
            placeholder="Not yet, we only ship within India."
            rows={2}
            required
          />
        </Field>
      </>
    ),
  },
  policy: {
    title: "Add policies",
    description: "Shipping times, returns, exchanges and payment options.",
    empty: {
      title: "No policies yet",
      text: "Add your shipping and return rules, so customers get the right answer.",
    },
    add: "Add one policy",
    upload: {
      accept: ".pdf,.txt,.xlsx,.csv",
      title: "Upload your policies",
      hint: `PDF or text files, or a spreadsheet with columns Title and Details. Up to ${MAX_UPLOAD_MB} MB.`,
      templateHref: "/templates/policies.csv",
    },
    fields: (
      <>
        <Field label="Title" htmlFor="policy-title">
          <Input
            id="policy-title"
            name="title"
            placeholder="Returns"
            required
          />
        </Field>
        <Field label="Details" htmlFor="policy-content">
          <Textarea
            id="policy-content"
            name="content"
            placeholder="Free exchanges within 7 days of delivery. No cash refunds."
            rows={2}
            required
          />
        </Field>
      </>
    ),
  },
};

function FactsTab({
  userId,
  kind,
  items,
}: {
  userId: string;
  kind: FactKind;
  items: Item[];
}) {
  const facts = FACTS[kind];
  const typedIn = items.filter((item) => !knowledgeMeta(item.metadata).source);

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{facts.title}</CardTitle>
          <CardDescription>{facts.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <FileImport userId={userId} kind={kind} {...facts.upload} />
          <details className="group rounded-lg border">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-4 py-3 text-sm font-medium outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50">
              <Plus
                className="size-4 text-primary transition-transform group-open:rotate-45"
                aria-hidden
              />
              {facts.add}
            </summary>
            <div className="border-t p-4">
              <ActionForm action={addKnowledgeItem} submitLabel="Add">
                <input type="hidden" name="kind" value={kind} />
                {facts.fields}
              </ActionForm>
            </div>
          </details>
        </CardContent>
      </Card>

      {items.length === 0 ? (
        <EmptyState icon={BookOpen} title={facts.empty.title}>
          {facts.empty.text}
        </EmptyState>
      ) : (
        <section aria-labelledby="added" className="flex flex-col gap-3">
          <h2 id="added" className="font-semibold">
            What you&apos;ve added
          </h2>
          <UploadedFiles kind={kind} items={items} />
          {typedIn.length > 0 && <TypedInList items={typedIn} />}
        </section>
      )}
    </>
  );
}

function TypedInList({ items }: { items: Item[] }) {
  return (
    <ul className="flex flex-col divide-y rounded-lg border bg-card">
      {items.map((item) => {
        const { price } = knowledgeMeta(item.metadata);
        return (
          <li key={item.id} className="flex items-start gap-3 px-3.5 py-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
              <span className="font-medium">
                {item.title}
                {price && (
                  <span className="ml-2 font-normal text-muted-foreground">
                    {price}
                  </span>
                )}
              </span>
              {item.content && (
                <span className="whitespace-pre-line text-muted-foreground">
                  {item.content}
                </span>
              )}
            </div>
            <ConfirmButton
              action={deleteKnowledgeItem}
              fields={{ id: item.id }}
              title={`Delete "${item.title}"?`}
              description="The AI will stop using it in replies. This can't be undone."
              confirmLabel="Delete"
              variant="ghost"
              size="icon-sm"
              aria-label={`Delete ${item.title}`}
            >
              <Trash2 aria-hidden />
            </ConfirmButton>
          </li>
        );
      })}
    </ul>
  );
}
