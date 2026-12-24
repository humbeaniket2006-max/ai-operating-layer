-- Cards are short: a search returns up to 10 of them to an AI tool. Safe to run more than once.
-- "not valid" keeps longer cards that someone already added with SQL; every new or changed card is checked.
do $$
begin
  if not exists (select from pg_constraint where conname = 'cards_length' and conrelid = 'cards'::regclass) then
    alter table cards add constraint cards_length
      check (char_length(title) between 1 and 120 and char_length(body) between 1 and 2000) not valid;
  end if;
end $$;
