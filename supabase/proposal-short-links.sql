-- Short proposal links: emtinting.com/p/?<code>
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- Stores each sent proposal under a short random code. Customers can only read the one
-- proposal whose code they have; only signed-in CRM users can create codes.

create table if not exists public.proposal_links (
  code       text primary key check (code ~ '^[0-9a-f]{8}$'),
  payload    text not null check (length(payload) < 200000),
  quote_id   text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists proposal_links_quote_idx on public.proposal_links (quote_id);

-- No table policies: nobody reads or writes the table directly, only through the two functions below.
alter table public.proposal_links enable row level security;
revoke all on public.proposal_links from anon, authenticated;

-- CRM: save a proposal and get its code. Re-sending the same proposal returns the same code.
create or replace function public.create_proposal_link(p_payload text, p_quote_id text default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare v_code text;
begin
  if auth.uid() is null then raise exception 'Sign in to create proposal links'; end if;
  if p_payload is null or length(p_payload) = 0 or length(p_payload) >= 200000 then raise exception 'Invalid proposal'; end if;

  select code into v_code from proposal_links
   where quote_id is not distinct from p_quote_id and payload = p_payload
   order by created_at desc limit 1;
  if v_code is not null then return v_code; end if;

  loop
    v_code := substr(md5(gen_random_uuid()::text), 1, 8);
    exit when not exists (select 1 from proposal_links where code = v_code);
  end loop;

  insert into proposal_links (code, payload, quote_id) values (v_code, p_payload, p_quote_id);
  return v_code;
end $$;

-- Customer page: read one proposal by its code.
create or replace function public.get_proposal_link(p_code text)
returns text
language sql
stable
security definer
set search_path = public
as $$ select payload from proposal_links where code = lower(trim(p_code)) $$;

revoke all on function public.create_proposal_link(text, text) from public, anon;
grant execute on function public.create_proposal_link(text, text) to authenticated;
revoke all on function public.get_proposal_link(text) from public;
grant execute on function public.get_proposal_link(text) to anon, authenticated;
