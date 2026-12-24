import type { Metadata } from "next";
import Link from "next/link";
import { PanelError } from "../../../components/EmptyState";
import { StatusDot } from "../../../components/StatusDot";
import { Table } from "../../../components/Table";
import { cardsHref, levelName, STATUSES } from "../../../lib/brain-shared";
import { env } from "../../../lib/env";
import { panel } from "../../../lib/panel";
import { listPeople, listTokens } from "../../../lib/people";
import { teamNodes } from "../../../lib/teams";
import { AddPerson, EditPerson, Tokens } from "./client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Orgroot · People" };

const DOT = { active: "ok", notice: "wait", exited: "off" } as const;

/** People (design/screens/people.html): who reads what, and the tokens their AI tools use. ?id= opens a person. */
export default async function PeoplePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const open = /^[1-9]\d{0,17}$/.exec(String((await searchParams).id))?.[0];
  const { data, requestId } = await panel("People", Promise.all([listPeople(), teamNodes(), open ? listTokens(open) : []]));
  const [people, teams, tokens] = data ?? [];
  const teamName = (path: string) => teams?.find((t) => t.path === path)?.name ?? path;
  const person = people?.find((p) => p.id === open);
  return (
    <>
      <div className="head">
        <div>
          <div className="eyebrow">People</div>
          <h1 className="title">
            Who reads what. <span className="soft">Team and level decide which cards a person’s AI tools get.</span>
          </h1>
        </div>
      </div>
      <section className="card rise" style={{ marginTop: 28 }} aria-label="People">
        <div className="card-h">People {people && <small>{people.length}</small>}</div>
        {!people ? (
          <PanelError requestId={requestId!} />
        ) : (
          <>
            {people.length === 0 ? (
              <div className="card-b" style={{ color: "var(--text-2)" }}>
                No people yet. Add one, then create a personal token for their AI tools.
              </div>
            ) : (
              <Table columns={[{ label: "Name" }, { label: "Team" }, { label: "Level" }, { label: "Status" }, { label: "Tokens", num: true }]}>
                {people.map((p) => (
                  <tr key={p.id} className={p.status === "exited" ? "stale" : undefined} style={p.id === open ? { background: "var(--surface-hover)" } : undefined}>
                    <td>
                      <Link href={`/people?id=${p.id}#person`} aria-current={p.id === open ? "true" : undefined}>
                        {p.name}
                      </Link>
                    </td>
                    <td>{teamName(p.path)}</td>
                    <td>{levelName(p.level)}</td>
                    <td>
                      <StatusDot state={DOT[p.status]}>{STATUSES[p.status]}</StatusDot>
                    </td>
                    <td className="num">{p.tokens}</td>
                  </tr>
                ))}
              </Table>
            )}
            <AddPerson teams={teams!} />
          </>
        )}
      </section>
      {person && (
        <section id="person" className="card rise" style={{ marginTop: 14, animationDelay: ".08s" }} aria-label={person.name}>
          <div className="card-h">
            {person.name}{" "}
            <small>
              <Link href={cardsHref({ as: person.id })}>See the cards this person can read</Link>
            </small>
          </div>
          <EditPerson key={`${person.id} ${person.path} ${person.level} ${person.status}`} person={person} teams={teams!} />
          <Tokens key={person.id} person={{ id: person.id, name: person.name, exited: person.status === "exited" }} tokens={[...tokens!]} publicUrl={env().ORGROOT_PUBLIC_URL.replace(/\/+$/, "")} />
        </section>
      )}
    </>
  );
}
