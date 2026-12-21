import { NextResponse } from "next/server";
import { db, dbConfigured } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!dbConfigured()) return NextResponse.json({ error: "database not configured" }, { status: 503 });
  const { rows } = await (await db()).query(`
    with p as (
      select creator as wallet, case winner when 0 then 'w' when 1 then 'l' else 'd' end as r, stake from matches
      union all
      select opponent, case winner when 1 then 'w' when 0 then 'l' else 'd' end, stake from matches
    )
    select wallet,
           count(*)::int                                   as played,
           (count(*) filter (where r = 'w'))::int          as wins,
           (count(*) filter (where r = 'd'))::int          as draws,
           (count(*) filter (where r = 'l'))::int          as losses,
           coalesce(sum(case r when 'w' then stake when 'l' then -stake else 0 end), 0)::text as net_stake
    from p group by wallet
    order by wins desc, played asc, wallet
    limit 50`);
  return NextResponse.json({ players: rows });
}
