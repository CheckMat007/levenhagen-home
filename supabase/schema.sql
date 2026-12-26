drop function if exists public.join_household_by_code(text);
drop function if exists public.is_household_creator(uuid);

create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.households drop column if exists invite_code;

create table if not exists public.household_members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create index if not exists household_members_user_id_idx on public.household_members(user_id);
create unique index if not exists households_created_by_unique_idx on public.households(created_by);

create table if not exists public.family_profiles (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 50),
  created_at timestamptz not null default now(),
  unique (household_id, name)
);

create table if not exists public.household_tasks (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 120),
  description text not null default '',
  due_date date,
  status text not null default 'pending' check (status in ('pending', 'completed')),
  assigned_profile_id uuid references public.family_profiles(id) on delete set null,
  created_by_profile_id uuid not null references public.family_profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  check (
    (status = 'pending' and completed_at is null)
    or (status = 'completed' and completed_at is not null)
  )
);

create index if not exists household_tasks_household_status_due_idx
  on public.household_tasks(household_id, status, due_date);

create or replace function public.is_household_member(target_household_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.households h
    join public.household_members hm on hm.household_id = h.id
    where h.id = target_household_id
      and h.created_by = (select auth.uid())
      and hm.role = 'owner'
      and hm.user_id = (select auth.uid())
  );
$$;

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  title text not null,
  amount numeric(12, 2) not null check (amount >= 0),
  type text not null check (type in ('income', 'expense')),
  category text not null default 'Outros',
  date date not null default current_date,
  profile_id uuid references public.family_profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.transactions
  add column if not exists profile_id uuid references public.family_profiles(id) on delete set null;

create table if not exists public.bills (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  title text not null,
  amount numeric(12, 2) not null check (amount >= 0),
  due_date date not null,
  paid boolean not null default false,
  category text not null default 'Outros',
  recurring boolean not null default false,
  profile_id uuid references public.family_profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.bills
  add column if not exists profile_id uuid references public.family_profiles(id) on delete set null;

create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null,
  category text not null default 'Outros',
  quantity numeric(12, 3) not null default 0 check (quantity >= 0),
  min_quantity numeric(12, 3) not null default 1 check (min_quantity >= 0),
  unit text not null default 'un',
  avg_days_per_unit numeric(10, 2),
  last_bought_price numeric(12, 2),
  low_stock_notified boolean not null default false,
  low_stock_episode integer not null default 0,
  updated_at timestamptz not null default now(),
  unique (id, household_id)
);

alter table public.inventory_items
  add column if not exists low_stock_notified boolean not null default false;
alter table public.inventory_items
  add column if not exists low_stock_episode integer not null default 0;
alter table public.inventory_items
  add column if not exists category text not null default 'Outros';

alter table public.inventory_items
  drop constraint if exists inventory_items_category_supported_check;

update public.inventory_items
set category = case
  when lower(trim(category)) in ('alimento', 'alimentos', 'mercearia', 'grãos', 'graos', 'hortifruti', 'laticínios', 'laticinios', 'massas', 'enlatados') then 'Alimentos'
  when lower(trim(category)) in ('tempero', 'temperos', 'condimentos', 'especiarias') then 'Temperos'
  when lower(trim(category)) in ('bebida', 'bebidas') then 'Bebidas'
  when lower(trim(category)) in ('lavanderia', 'roupas', 'lavagem', 'sabão', 'sabao', 'amaciante', 'lava-roupas') then 'Lavanderia'
  when lower(trim(category)) in ('limpeza', 'produtos de limpeza', 'limpeza doméstica', 'limpeza domestica') then 'Limpeza'
  when lower(trim(category)) in ('higiene', 'higiene pessoal', 'cuidados pessoais', 'higiene e beleza') then 'Higiene pessoal'
  when lower(trim(category)) in ('pet', 'pets', 'animal', 'animais', 'ração', 'racao') then 'Pet'
  else 'Outros'
end
where category not in ('Alimentos', 'Temperos', 'Bebidas', 'Limpeza', 'Lavanderia', 'Higiene pessoal', 'Pet', 'Outros');

alter table public.inventory_items
  add constraint inventory_items_category_supported_check
  check (category in ('Alimentos', 'Temperos', 'Bebidas', 'Limpeza', 'Lavanderia', 'Higiene pessoal', 'Pet', 'Outros'));

update public.inventory_items
set unit = case
  when lower(trim(unit)) in ('un', 'und', 'unid', 'unidade', 'unidades') then 'un'
  when lower(trim(unit)) in ('l', 'litro', 'litros') then 'L'
  when lower(trim(unit)) in ('ml', 'mililitro', 'mililitros') then 'ml'
  when lower(trim(unit)) in ('kg', 'quilo', 'quilos', 'quilograma', 'quilogramas') then 'Kg'
  when lower(trim(unit)) in ('g', 'grama', 'gramas') then 'g'
  else 'un'
end
where unit not in ('un', 'L', 'ml', 'Kg', 'g');

alter table public.inventory_items
  drop constraint if exists inventory_items_unit_supported_check;
alter table public.inventory_items
  add constraint inventory_items_unit_supported_check
  check (unit in ('un', 'L', 'ml', 'Kg', 'g'));

create table if not exists public.consumption_logs (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  item_id uuid not null,
  action text not null check (action in ('consume', 'restock')),
  quantity_delta numeric(12, 3) not null check (quantity_delta > 0),
  unit_price numeric(12, 2),
  created_at timestamptz not null default now(),
  foreign key (item_id, household_id)
    references public.inventory_items(id, household_id) on delete cascade
);

create table if not exists public.maintenances (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  title text not null,
  trigger_type text not null check (trigger_type in ('calendar', 'usage')),
  current_value numeric(12, 2) not null default 0 check (current_value >= 0),
  target_value numeric(12, 2) not null default 1 check (target_value > 0),
  unit_label text not null default 'dias',
  next_due_date date,
  estimated_cost numeric(12, 2),
  last_done_at timestamptz,
  created_at timestamptz not null default now()
);

update public.maintenances
set unit_label = case
  when trigger_type = 'calendar' then
    case lower(trim(unit_label))
      when 'dia' then 'dias'
      when 'day' then 'dias'
      when 'days' then 'dias'
      when 'mes' then 'meses'
      when 'mês' then 'meses'
      when 'month' then 'meses'
      when 'months' then 'meses'
      when 'ano' then 'anos'
      when 'year' then 'anos'
      when 'years' then 'anos'
      else 'dias'
    end
  else
    case lower(trim(unit_label))
      when 'hora' then 'horas'
      when 'hour' then 'horas'
      when 'hours' then 'horas'
      when 'ciclo' then 'ciclos'
      when 'cycle' then 'ciclos'
      when 'cycles' then 'ciclos'
      else 'horas'
    end
end
where (trigger_type = 'calendar' and unit_label not in ('dias', 'meses', 'anos'))
   or (trigger_type = 'usage' and unit_label not in ('horas', 'ciclos'));

alter table public.maintenances
  drop constraint if exists maintenances_unit_label_supported_check;
alter table public.maintenances
  add constraint maintenances_unit_label_supported_check
  check (
    (trigger_type = 'calendar' and unit_label in ('dias', 'meses', 'anos'))
    or (trigger_type = 'usage' and unit_label in ('horas', 'ciclos'))
  );

create table if not exists public.smart_events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  source text not null,
  event_type text not null,
  provider_event_id text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.smart_events add column if not exists provider_event_id text;
create unique index if not exists smart_events_provider_event_unique_idx
  on public.smart_events(household_id, source, provider_event_id)
  where provider_event_id is not null;

create table if not exists public.smart_devices (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  provider text not null check (provider in ('tuya', 'lg_thinq', 'smartthings')),
  external_id text not null,
  name text not null,
  device_category text,
  online boolean,
  state jsonb not null default '{}'::jsonb,
  metadata jsonb not null default '{}'::jsonb,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, provider, external_id)
);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, endpoint)
);

create table if not exists public.push_notifications (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  event_key text not null,
  title text not null,
  body text not null,
  url text not null default '/',
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (household_id, event_key)
);

create table if not exists public.push_notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.push_notifications(id) on delete cascade,
  subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
  delivered_at timestamptz not null default now(),
  unique (notification_id, subscription_id)
);

create table if not exists public.ai_insights (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  question text,
  content text not null,
  created_at timestamptz not null default now()
);

alter table public.ai_insights
  add column if not exists question text;

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.family_profiles enable row level security;
alter table public.household_tasks enable row level security;
alter table public.transactions enable row level security;
alter table public.bills enable row level security;
alter table public.inventory_items enable row level security;
alter table public.consumption_logs enable row level security;
alter table public.maintenances enable row level security;
alter table public.smart_events enable row level security;
alter table public.smart_devices enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.push_notifications enable row level security;
alter table public.push_notification_deliveries enable row level security;
alter table public.ai_insights enable row level security;

drop policy if exists "Authenticated users can create households" on public.households;
drop policy if exists "Users can add themselves as household owner" on public.household_members;
drop policy if exists "Members can read their households" on public.households;
drop policy if exists "Owners can update their households" on public.households;
drop policy if exists "Members can read household membership" on public.household_members;
drop policy if exists "Household members can access family profiles" on public.family_profiles;
drop policy if exists "Household members can access household tasks" on public.household_tasks;
drop policy if exists "Household members can access transactions" on public.transactions;
drop policy if exists "Household members can access bills" on public.bills;
drop policy if exists "Household members can access inventory" on public.inventory_items;
drop policy if exists "Household members can access consumption logs" on public.consumption_logs;
drop policy if exists "Household members can access maintenances" on public.maintenances;
drop policy if exists "Household members can access smart events" on public.smart_events;
drop policy if exists "Household owners can access smart devices" on public.smart_devices;
drop policy if exists "Household members can access push subscriptions" on public.push_subscriptions;
drop policy if exists "Household members can access AI insights" on public.ai_insights;

create policy "Members can read their households"
  on public.households for select to authenticated
  using (public.is_household_member(id) or created_by = (select auth.uid()));
create policy "Owners can update their households"
  on public.households for update to authenticated
  using (public.is_household_member(id))
  with check (public.is_household_member(id));

create policy "Members can read household membership"
  on public.household_members for select to authenticated
  using (public.is_household_member(household_id));

create policy "Household members can access family profiles"
  on public.family_profiles for all to authenticated
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

create policy "Household members can access household tasks"
  on public.household_tasks for all to authenticated
  using (public.is_household_member(household_id))
  with check (
    public.is_household_member(household_id)
    and exists (
      select 1 from public.family_profiles fp
      where fp.id = created_by_profile_id
        and fp.household_id = household_tasks.household_id
    )
    and (
      assigned_profile_id is null
      or exists (
        select 1 from public.family_profiles fp
        where fp.id = assigned_profile_id
          and fp.household_id = household_tasks.household_id
      )
    )
  );

create policy "Household members can access transactions"
  on public.transactions for all to authenticated
  using (
    public.is_household_member(household_id)
    and (profile_id is null or exists (
      select 1 from public.family_profiles fp
      where fp.id = profile_id and fp.household_id = transactions.household_id
    ))
  )
  with check (
    public.is_household_member(household_id)
    and (profile_id is null or exists (
      select 1 from public.family_profiles fp
      where fp.id = profile_id and fp.household_id = transactions.household_id
    ))
  );
create policy "Household members can access bills"
  on public.bills for all to authenticated
  using (
    public.is_household_member(household_id)
    and (profile_id is null or exists (
      select 1 from public.family_profiles fp
      where fp.id = profile_id and fp.household_id = bills.household_id
    ))
  )
  with check (
    public.is_household_member(household_id)
    and (profile_id is null or exists (
      select 1 from public.family_profiles fp
      where fp.id = profile_id and fp.household_id = bills.household_id
    ))
  );
create policy "Household members can access inventory"
  on public.inventory_items for all to authenticated
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));
create policy "Household members can access consumption logs"
  on public.consumption_logs for all to authenticated
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));
create policy "Household members can access maintenances"
  on public.maintenances for all to authenticated
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));
create policy "Household members can access smart events"
  on public.smart_events for all to authenticated
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));
create policy "Household owners can access smart devices"
  on public.smart_devices for all to authenticated
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));
create policy "Household members can access push subscriptions"
  on public.push_subscriptions for all to authenticated
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));
create policy "Household members can access AI insights"
  on public.ai_insights for all to authenticated
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

create or replace function public.reset_low_stock_notification()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.quantity > new.min_quantity then
    new.low_stock_notified := false;
  end if;
  return new;
end;
$$;

drop trigger if exists reset_low_stock_notification_trigger on public.inventory_items;
create trigger reset_low_stock_notification_trigger
  before insert or update of quantity, min_quantity on public.inventory_items
  for each row execute function public.reset_low_stock_notification();

revoke all on function public.is_household_member(uuid) from public;
grant execute on function public.is_household_member(uuid) to authenticated;

create or replace function public.claim_low_stock_notification(target_item_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  episode integer;
begin
  update public.inventory_items
  set low_stock_notified = true,
      low_stock_episode = low_stock_episode + 1
  where id = target_item_id
    and quantity <= min_quantity
    and low_stock_notified = false
  returning low_stock_episode into episode;

  return episode;
end;
$$;

revoke all on function public.claim_low_stock_notification(uuid) from public, anon, authenticated;
grant execute on function public.claim_low_stock_notification(uuid) to service_role;

create or replace function public.complete_household_purchase(
  target_household_id uuid,
  total_amount numeric
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  total_units numeric;
  item_count integer;
begin
  if not public.is_household_member(target_household_id) then
    raise exception 'Household access denied';
  end if;
  if total_amount is null or total_amount < 0 then
    raise exception 'Purchase total must be non-negative';
  end if;

  select coalesce(sum(greatest(i.min_quantity - i.quantity, 1)), 0), count(*)
    into total_units, item_count
  from public.inventory_items i
  where i.household_id = target_household_id
    and i.quantity <= i.min_quantity;

  if item_count = 0 then
    raise exception 'There are no low-stock items to purchase';
  end if;

  with low_stock as materialized (
    select i.id, greatest(i.min_quantity - i.quantity, 1) as refill_quantity
    from public.inventory_items i
    where i.household_id = target_household_id
      and i.quantity <= i.min_quantity
  ),
  restocks as (
    update public.inventory_items i
    set quantity = i.quantity + l.refill_quantity,
        last_bought_price = case when total_units > 0 then total_amount / total_units else 0 end,
        updated_at = now()
    from low_stock l
    where i.id = l.id
    returning i.id, l.refill_quantity as quantity_delta
  )
  insert into public.consumption_logs (household_id, item_id, action, quantity_delta, unit_price)
  select target_household_id, r.id, 'restock', r.quantity_delta,
         case when total_units > 0 then total_amount / total_units else 0 end
  from restocks r;

  insert into public.transactions (household_id, title, amount, type, category, date)
  values (target_household_id, 'Compra da despensa', total_amount, 'expense', 'Compras', current_date);

  return item_count;
end;
$$;

revoke all on function public.complete_household_purchase(uuid, numeric) from public;
grant execute on function public.complete_household_purchase(uuid, numeric) to authenticated;

create or replace function public.adjust_inventory_stock(
  target_item_id uuid,
  quantity_delta numeric,
  action_type text
)
returns numeric
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_household_id uuid;
  current_quantity numeric;
  current_average numeric;
  previous_action text;
  previous_action_at timestamptz;
  new_quantity numeric;
  elapsed_days numeric;
begin
  if quantity_delta is null or quantity_delta <= 0 or action_type not in ('consume', 'restock') then
    raise exception 'Invalid stock adjustment';
  end if;

  select i.household_id, i.quantity, i.avg_days_per_unit
    into target_household_id, current_quantity, current_average
  from public.inventory_items i
  where i.id = target_item_id
  for update;

  if target_household_id is null or not public.is_household_member(target_household_id) then
    raise exception 'Inventory access denied';
  end if;

  if action_type = 'consume' then
    new_quantity := current_quantity - quantity_delta;
    if new_quantity < 0 then
      raise exception 'Insufficient inventory';
    end if;
    select l.action, l.created_at into previous_action, previous_action_at
    from public.consumption_logs l
    where l.item_id = target_item_id
    order by l.created_at desc limit 1;
    if previous_action = 'consume' and previous_action_at is not null then
      elapsed_days := greatest(extract(epoch from (now() - previous_action_at)) / 86400 / quantity_delta, 0.1);
    end if;
  else
    new_quantity := current_quantity + quantity_delta;
  end if;

  update public.inventory_items
  set quantity = new_quantity,
      avg_days_per_unit = case
        when elapsed_days is null then current_average
        when current_average is null then elapsed_days
        else (current_average + elapsed_days) / 2
      end,
      updated_at = now()
  where id = target_item_id;

  insert into public.consumption_logs (household_id, item_id, action, quantity_delta)
  values (target_household_id, target_item_id, action_type, quantity_delta);

  return new_quantity;
end;
$$;

revoke all on function public.adjust_inventory_stock(uuid, numeric, text) from public;
grant execute on function public.adjust_inventory_stock(uuid, numeric, text) to authenticated;

create or replace function public.pay_household_bill(target_bill_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_household_id uuid;
  bill_title text;
  bill_amount numeric;
  bill_category text;
  bill_due_date date;
  bill_profile_id uuid;
  is_paid boolean;
begin
  select b.household_id, b.title, b.amount, b.category, b.due_date, b.profile_id, b.paid
    into target_household_id, bill_title, bill_amount, bill_category, bill_due_date, bill_profile_id, is_paid
  from public.bills b
  where b.id = target_bill_id
  for update;

  if target_household_id is null or not public.is_household_member(target_household_id) then
    raise exception 'Bill access denied';
  end if;
  if is_paid then
    raise exception 'Bill has already been paid';
  end if;

  update public.bills set paid = true where id = target_bill_id;
  insert into public.transactions (household_id, title, amount, type, category, date, profile_id)
  values (target_household_id, bill_title, bill_amount, 'expense', bill_category, current_date, bill_profile_id);
end;
$$;

revoke all on function public.pay_household_bill(uuid) from public;
grant execute on function public.pay_household_bill(uuid) to authenticated;

create or replace function public.alexa_add_inventory_item(
  target_household_id uuid,
  item_name text,
  item_category text,
  item_quantity numeric,
  minimum_quantity numeric,
  item_unit text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  created_item_id uuid;
begin
  if item_name is null or length(trim(item_name)) not between 1 and 120 then
    raise exception 'Inventory item name must contain 1 to 120 characters';
  end if;
  if item_quantity is null or item_quantity < 0 or minimum_quantity is null or minimum_quantity < 0 then
    raise exception 'Inventory quantities must be non-negative';
  end if;
  if item_unit is null or item_unit not in ('un', 'L', 'ml', 'Kg', 'g') then
    raise exception 'Unsupported inventory unit';
  end if;
  if item_category is null or item_category not in ('Alimentos', 'Temperos', 'Bebidas', 'Limpeza', 'Lavanderia', 'Higiene pessoal', 'Pet', 'Outros') then
    raise exception 'Unsupported inventory category';
  end if;

  insert into public.inventory_items (household_id, name, category, quantity, min_quantity, unit)
  values (target_household_id, trim(item_name), item_category, item_quantity, minimum_quantity, item_unit)
  returning id into created_item_id;

  if item_quantity > 0 then
    insert into public.consumption_logs (household_id, item_id, action, quantity_delta)
    values (target_household_id, created_item_id, 'restock', item_quantity);
  end if;
  return created_item_id;
end;
$$;

create or replace function public.alexa_adjust_inventory_stock(
  target_household_id uuid,
  target_item_id uuid,
  quantity_delta numeric,
  action_type text
)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  item_household_id uuid;
  current_quantity numeric;
  current_average numeric;
  previous_action text;
  previous_action_at timestamptz;
  new_quantity numeric;
  elapsed_days numeric;
begin
  if quantity_delta is null or quantity_delta <= 0 or action_type not in ('consume', 'restock') then
    raise exception 'Invalid stock adjustment';
  end if;

  select i.household_id, i.quantity, i.avg_days_per_unit
    into item_household_id, current_quantity, current_average
  from public.inventory_items i
  where i.id = target_item_id
  for update;

  if item_household_id is null or item_household_id <> target_household_id then
    raise exception 'Inventory item not found in this household';
  end if;

  if action_type = 'consume' then
    new_quantity := current_quantity - quantity_delta;
    if new_quantity < 0 then
      raise exception 'Insufficient inventory';
    end if;
    select l.action, l.created_at into previous_action, previous_action_at
    from public.consumption_logs l
    where l.item_id = target_item_id
    order by l.created_at desc limit 1;
    if previous_action = 'consume' and previous_action_at is not null then
      elapsed_days := greatest(extract(epoch from (now() - previous_action_at)) / 86400 / quantity_delta, 0.1);
    end if;
  else
    new_quantity := current_quantity + quantity_delta;
  end if;

  update public.inventory_items
  set quantity = new_quantity,
      avg_days_per_unit = case
        when elapsed_days is null then current_average
        when current_average is null then elapsed_days
        else (current_average + elapsed_days) / 2
      end,
      updated_at = now()
  where id = target_item_id and household_id = target_household_id;

  insert into public.consumption_logs (household_id, item_id, action, quantity_delta)
  values (target_household_id, target_item_id, action_type, quantity_delta);
  return new_quantity;
end;
$$;

create or replace function public.alexa_complete_household_purchase(
  target_household_id uuid,
  total_amount numeric
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  total_units numeric;
  item_count integer;
begin
  if total_amount is null or total_amount < 0 then
    raise exception 'Purchase total must be non-negative';
  end if;

  perform 1
  from public.inventory_items i
  where i.household_id = target_household_id and i.quantity <= i.min_quantity
  for update;

  select coalesce(sum(greatest(i.min_quantity - i.quantity, 1)), 0), count(*)
    into total_units, item_count
  from public.inventory_items i
  where i.household_id = target_household_id
    and i.quantity <= i.min_quantity;
  if item_count = 0 then
    raise exception 'There are no low-stock items to purchase';
  end if;

  with low_stock as materialized (
    select i.id, greatest(i.min_quantity - i.quantity, 1) as refill_quantity
    from public.inventory_items i
    where i.household_id = target_household_id and i.quantity <= i.min_quantity
  ),
  restocks as (
    update public.inventory_items i
    set quantity = i.quantity + l.refill_quantity,
        last_bought_price = total_amount / total_units,
        updated_at = now()
    from low_stock l
    where i.id = l.id and i.household_id = target_household_id
    returning i.id, l.refill_quantity as quantity_delta
  )
  insert into public.consumption_logs (household_id, item_id, action, quantity_delta, unit_price)
  select target_household_id, r.id, 'restock', r.quantity_delta, total_amount / total_units
  from restocks r;

  insert into public.transactions (household_id, title, amount, type, category, date)
  values (target_household_id, 'Compra da despensa', total_amount, 'expense', 'Compras', current_date);
  return item_count;
end;
$$;

create or replace function public.alexa_pay_household_bill(
  target_household_id uuid,
  target_bill_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  bill_title text;
  bill_amount numeric;
  bill_category text;
  bill_profile_id uuid;
  is_paid boolean;
begin
  select b.title, b.amount, b.category, b.profile_id, b.paid
    into bill_title, bill_amount, bill_category, bill_profile_id, is_paid
  from public.bills b
  where b.id = target_bill_id and b.household_id = target_household_id
  for update;

  if bill_title is null then
    raise exception 'Bill not found in this household';
  end if;
  if is_paid then
    raise exception 'Bill has already been paid';
  end if;

  update public.bills set paid = true
  where id = target_bill_id and household_id = target_household_id;
  insert into public.transactions (household_id, title, amount, type, category, date, profile_id)
  values (target_household_id, bill_title, bill_amount, 'expense', bill_category, current_date, bill_profile_id);
end;
$$;

create or replace function public.alexa_complete_maintenance(
  target_household_id uuid,
  target_maintenance_id uuid,
  target_next_due_date date,
  include_estimated_cost boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  maintenance_title text;
  maintenance_cost numeric;
  maintenance_trigger text;
begin
  select m.title, m.estimated_cost, m.trigger_type
    into maintenance_title, maintenance_cost, maintenance_trigger
  from public.maintenances m
  where m.id = target_maintenance_id and m.household_id = target_household_id
  for update;

  if maintenance_title is null then
    raise exception 'Maintenance not found in this household';
  end if;
  if include_estimated_cost and (maintenance_cost is null or maintenance_cost <= 0) then
    raise exception 'Maintenance has no positive estimated cost';
  end if;

  update public.maintenances
  set current_value = 0,
      last_done_at = now(),
      next_due_date = case when maintenance_trigger = 'calendar' then target_next_due_date else null end
  where id = target_maintenance_id and household_id = target_household_id;

  if include_estimated_cost then
    insert into public.transactions (household_id, title, amount, type, category, date)
    values (target_household_id, 'Manutenção: ' || maintenance_title, maintenance_cost, 'expense', 'Manutenção', current_date);
  end if;
end;
$$;

create or replace function public.alexa_increment_maintenance(
  target_household_id uuid,
  target_maintenance_id uuid,
  amount_to_add numeric,
  expected_unit text
)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  maintenance_unit text;
  maintenance_trigger text;
  new_value numeric;
begin
  if amount_to_add is null or amount_to_add <= 0 then
    raise exception 'Maintenance increment must be positive';
  end if;

  select m.unit_label, m.trigger_type, m.current_value
    into maintenance_unit, maintenance_trigger, new_value
  from public.maintenances m
  where m.id = target_maintenance_id and m.household_id = target_household_id
  for update;
  if maintenance_unit is null then
    raise exception 'Maintenance not found in this household';
  end if;
  if expected_unit is null or maintenance_trigger <> 'usage' or maintenance_unit <> expected_unit then
    raise exception 'Maintenance unit does not match';
  end if;

  new_value := new_value + amount_to_add;
  update public.maintenances
  set current_value = new_value
  where id = target_maintenance_id and household_id = target_household_id;
  return new_value;
end;
$$;

revoke all on function public.alexa_add_inventory_item(uuid, text, text, numeric, numeric, text) from public, anon, authenticated;
revoke all on function public.alexa_adjust_inventory_stock(uuid, uuid, numeric, text) from public, anon, authenticated;
revoke all on function public.alexa_complete_household_purchase(uuid, numeric) from public, anon, authenticated;
revoke all on function public.alexa_pay_household_bill(uuid, uuid) from public, anon, authenticated;
revoke all on function public.alexa_complete_maintenance(uuid, uuid, date, boolean) from public, anon, authenticated;
revoke all on function public.alexa_increment_maintenance(uuid, uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.alexa_add_inventory_item(uuid, text, text, numeric, numeric, text) to service_role;
grant execute on function public.alexa_adjust_inventory_stock(uuid, uuid, numeric, text) to service_role;
grant execute on function public.alexa_complete_household_purchase(uuid, numeric) to service_role;
grant execute on function public.alexa_pay_household_bill(uuid, uuid) to service_role;
grant execute on function public.alexa_complete_maintenance(uuid, uuid, date, boolean) to service_role;
grant execute on function public.alexa_increment_maintenance(uuid, uuid, numeric, text) to service_role;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'inventory_items') then
    alter publication supabase_realtime add table public.inventory_items;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'bills') then
    alter publication supabase_realtime add table public.bills;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'maintenances') then
    alter publication supabase_realtime add table public.maintenances;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'smart_devices') then
    alter publication supabase_realtime add table public.smart_devices;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'family_profiles') then
    alter publication supabase_realtime add table public.family_profiles;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'household_tasks') then
    alter publication supabase_realtime add table public.household_tasks;
  end if;
end;
$$;
