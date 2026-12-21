-- Last Shot read model. Everything here is copied from finished Match accounts on Solana
-- (verified by the server before insert), so it can be dropped and rebuilt from the chain.
create table if not exists matches (
  game            text primary key,          -- match account address
  creator         text not null,
  opponent        text not null,
  shots           smallint not null,
  stake           bigint not null default 0, -- per player, token base units (0 = unstaked)
  mint            text,
  score_creator   smallint not null,
  score_opponent  smallint not null,
  winner          smallint not null,         -- 0 creator, 1 opponent, 2 draw
  end_reason      smallint not null,         -- 1 completed, 2 abandoned, 3 oracle timeout, 4 inactivity forfeit
  kicks           smallint not null,
  indexed_at      timestamptz not null default now()
);
create index if not exists matches_creator_idx  on matches (creator,  indexed_at desc);
create index if not exists matches_opponent_idx on matches (opponent, indexed_at desc);
create index if not exists matches_recent_idx   on matches (indexed_at desc);
