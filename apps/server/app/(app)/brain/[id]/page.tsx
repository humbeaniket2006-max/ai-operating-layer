import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PanelError } from "../../../../components/EmptyState";
import { type CardInput, getCard } from "../../../../lib/cards";
import { panel } from "../../../../lib/panel";
import { listPeople } from "../../../../lib/people";
import { teamNodes } from "../../../../lib/teams";
import { CardForm } from "../client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Orgroot · Card" };

const NEW: CardInput = { title: "", body: "", path: "", label: "internal", shared: [], ownerId: null, validUntil: null };

/** Card editor (design/screens/brain-card.html). /brain/new starts an empty card. */
export default async function CardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const isNew = id === "new";
  if (!isNew && !/^[1-9]\d{0,17}$/.test(id)) notFound();
  const { data, requestId } = await panel("Card", Promise.all([isNew ? NEW : getCard(id), teamNodes(), listPeople()]));
  if (data && !data[0]) notFound();
  const [card, teams, people] = data ?? [];
  return (
    <>
      <div className="head">
        <div>
          <div className="eyebrow">
            <Link href="/brain" style={{ color: "inherit" }}>
              Brain
            </Link>{" "}
            / {isNew ? "New card" : `Card ${id}`}
          </div>
          <h1 className="title" style={{ overflowWrap: "anywhere" }}>
            {isNew ? "New card" : (card?.title ?? "Card")}
          </h1>
        </div>
      </div>
      {card ? (
        <CardForm
          id={isNew ? undefined : id}
          card={{ title: card.title, body: card.body, path: card.path, label: card.label, shared: card.shared, ownerId: card.ownerId, validUntil: card.validUntil }}
          teams={teams!}
          owners={people!.filter((p) => p.status !== "exited" || p.id === card.ownerId).map((p) => ({ id: p.id, name: p.status === "exited" ? `${p.name} (exited)` : p.name }))}
        />
      ) : (
        <section className="card rise" style={{ marginTop: 28 }} aria-label="Card">
          <PanelError requestId={requestId!} />
        </section>
      )}
    </>
  );
}
