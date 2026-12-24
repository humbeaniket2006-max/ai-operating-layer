import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "../../../components/Badge";
import { Button } from "../../../components/Button";
import { Callout } from "../../../components/Callout";
import { EmptyState, PanelError } from "../../../components/EmptyState";
import { Table } from "../../../components/Table";
import { cardsHref, parseCardFilters } from "../../../lib/brain-shared";
import { listCards, staleCards } from "../../../lib/cards";
import { panel } from "../../../lib/panel";
import { listPeople } from "../../../lib/people";
import { teamNodes } from "../../../lib/teams";
import { Filters } from "./client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Orgroot · Brain" };

/** Brain (design/screens/brain.html): every card, the stale ones first, or the cards one person may read. */
export default async function BrainPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const filters = parseCardFilters(await searchParams);
  const { data, requestId } = await panel("Cards", Promise.all([listCards(filters), staleCards(), listPeople(), teamNodes()]));
  const [cards, stale, people, teams] = data ?? [];
  const teamName = (path: string) => teams?.find((t) => t.path === path)?.name ?? path;
  const viewer = people?.find((p) => p.id === filters.as);
  return (
    <>
      <div className="head">
        <div>
          <div className="eyebrow">Brain</div>
          <h1 className="title">
            Company cards. <span className="soft">AI tools get only the cards each person may read.</span>
          </h1>
        </div>
        <Button href="/brain/new" arrow>
          New card
        </Button>
      </div>
      {stale && stale.length > 0 && (
        <section className="card rise" style={{ marginTop: 28 }} aria-label="Stale cards">
          <div className="card-h">
            Stale cards <small>
              {stale[0]!.all} past their date{stale[0]!.all > stale.length && `, the oldest ${stale.length} shown`} · AI tools show a warning with them
            </small>
          </div>
          <Table minWidth={0} columns={[{ label: "Card" }, { label: "Owner" }, { label: "Valid until", num: true }]}>
            {stale.map((c) => (
              <tr key={c.id}>
                <td>
                  <Link href={`/brain/${c.id}`}>{c.title}</Link>
                </td>
                <td>{c.owner ?? "No owner"}</td>
                <td className="num">{c.until}</td>
              </tr>
            ))}
          </Table>
        </section>
      )}
      {cards && cards.total > 0 && <Filters key={cardsHref({ ...filters, q: undefined })} value={filters} teams={teams!} people={people!.map(({ id, name }) => ({ id, name }))} />}
      {cards?.readable !== undefined && (
        <div style={{ marginTop: 14 }}>
          <Callout tone="warn">
            {viewer ? `Viewing as ${viewer.name} (${teamName(viewer.path)}, level ${viewer.level}).` : "This person no longer exists."} This person’s AI tools can read {cards.readable} of {cards.total} cards.
          </Callout>
        </div>
      )}
      <section className="card rise" style={{ marginTop: 14, animationDelay: ".08s" }} aria-label="Cards">
        {!cards ? (
          <PanelError requestId={requestId!} />
        ) : cards.total === 0 ? (
          <EmptyState image="no-cards" title="No cards yet" action={<Button href="/brain/new">Write the first card</Button>}>
            A card holds one fact or rule, such as a discount limit. Add people first if you want each card to have an owner.
          </EmptyState>
        ) : cards.matching === 0 ? (
          <EmptyState
            image="no-cards"
            title="Nothing matches"
            action={
              <Button variant="secondary" small href="/brain">
                Clear filters
              </Button>
            }
          >
            No card matches these filters.
          </EmptyState>
        ) : (
          <>
            <div className="card-h">
              Cards{" "}
              <small>
                {cards.rows.length} of {cards.matching}
                {cards.rows.length < cards.matching && " · use the filters to see the rest"}
              </small>
            </div>
            <Table minWidth={820} columns={[{ label: "ID", num: true }, { label: "Card" }, { label: "Team" }, { label: "Label" }, { label: "Owner" }, { label: "Valid until", num: true }]}>
              {cards.rows.map((c) => (
                <tr key={c.id}>
                  <td className="num mono">{c.id}</td>
                  <td>
                    <Link href={`/brain/${c.id}`}>{c.title}</Link>
                  </td>
                  <td>{teamName(c.path)}</td>
                  <td>
                    <Badge kind="neutral">{c.label}</Badge>
                  </td>
                  <td>{c.owner ?? "No owner"}</td>
                  <td className="num">{c.stale ? <span className="grade-low">Stale · {c.until}</span> : (c.until ?? "No date")}</td>
                </tr>
              ))}
            </Table>
          </>
        )}
      </section>
    </>
  );
}
