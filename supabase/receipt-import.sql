create table if not exists public.receipt_imports (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  idempotency_key uuid not null,
  access_key text,
  transaction_id uuid references public.transactions(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (household_id, idempotency_key),
  check (access_key is null or access_key ~ '^[0-9]{44}$')
);

create unique index if not exists receipt_imports_access_key_unique_idx
  on public.receipt_imports(household_id, access_key)
  where access_key is not null;

alter table public.receipt_imports enable row level security;
revoke all on public.receipt_imports from public, anon, authenticated;

create or replace function public.import_household_receipt(
  target_household_id uuid,
  request_idempotency_key uuid,
  receipt_access_key text,
  receipt_merchant text,
  receipt_date date,
  receipt_total numeric,
  receipt_items jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  receipt_import_id uuid;
  created_transaction_id uuid;
  existing_transaction_id uuid;
  line jsonb;
  target_item_id uuid;
  target_item_name text;
  target_item_unit text;
  target_quantity numeric;
  target_unit_price numeric;
  target_category text;
  target_unit text;
  new_item_name text;
begin
  if not public.is_household_member(target_household_id) then
    raise exception 'Household access denied';
  end if;
  if request_idempotency_key is null then
    raise exception 'Receipt request identifier is required';
  end if;
  if receipt_total is null or receipt_total < 0 or receipt_total > 10000000 then
    raise exception 'Receipt total is invalid';
  end if;
  if receipt_date is null then
    raise exception 'Receipt date is required';
  end if;
  if receipt_access_key is not null and (
    receipt_access_key !~ '^[0-9]{44}$'
    or substring(receipt_access_key from 21 for 2) <> '65'
  ) then
    raise exception 'NFC-e access key is invalid';
  end if;
  if receipt_items is null or jsonb_typeof(receipt_items) <> 'array' then
    raise exception 'Receipt must contain between 1 and 100 items';
  end if;
  if jsonb_array_length(receipt_items) < 1 or jsonb_array_length(receipt_items) > 100 then
    raise exception 'Receipt must contain between 1 and 100 items';
  end if;

  select ri.transaction_id
    into existing_transaction_id
  from public.receipt_imports ri
  where ri.household_id = target_household_id
    and ri.idempotency_key = request_idempotency_key;
  if existing_transaction_id is not null then
    return existing_transaction_id;
  end if;
  if receipt_access_key is not null and exists (
    select 1
    from public.receipt_imports ri
    where ri.household_id = target_household_id
      and ri.access_key = receipt_access_key
  ) then
    raise exception 'This receipt has already been imported';
  end if;

  begin
    insert into public.receipt_imports (household_id, idempotency_key, access_key)
    values (target_household_id, request_idempotency_key, receipt_access_key)
    returning id into receipt_import_id;
  exception when unique_violation then
    raise exception 'This receipt has already been imported';
  end;

  for line in select value from jsonb_array_elements(receipt_items)
  loop
    target_quantity := nullif(line ->> 'quantity', '')::numeric;
    target_unit_price := nullif(line ->> 'unitPrice', '')::numeric;
    target_item_id := nullif(line ->> 'inventoryItemId', '')::uuid;
    target_unit := line ->> 'unit';
    target_category := line ->> 'category';
    new_item_name := nullif(trim(line ->> 'newItemName'), '');

    if target_quantity is null or target_quantity <= 0 or target_quantity > 100000 then
      raise exception 'Receipt item quantity is invalid';
    end if;
    if target_unit_price is not null and (target_unit_price < 0 or target_unit_price > 10000000) then
      raise exception 'Receipt item price is invalid';
    end if;

    if target_item_id is not null then
      select i.name, i.unit
        into target_item_name, target_item_unit
      from public.inventory_items i
      where i.id = target_item_id
        and i.household_id = target_household_id
      for update;
      if target_item_name is null then
        raise exception 'Inventory item not found in this household';
      end if;
      if target_unit is distinct from target_item_unit then
        raise exception 'Receipt quantity unit does not match the selected inventory item';
      end if;

      update public.inventory_items
      set quantity = quantity + target_quantity,
          last_bought_price = coalesce(target_unit_price, last_bought_price),
          updated_at = now()
      where id = target_item_id
        and household_id = target_household_id;
    else
      if new_item_name is null or length(new_item_name) not between 1 and 120 then
        raise exception 'New inventory item name must contain 1 to 120 characters';
      end if;
      if target_unit is null or target_unit not in ('un', 'L', 'ml', 'Kg', 'g') then
        raise exception 'Unsupported receipt item unit';
      end if;
      if target_category is null or target_category not in ('Alimentos', 'Temperos', 'Bebidas', 'Limpeza', 'Lavanderia', 'Higiene pessoal', 'Pet', 'Outros') then
        raise exception 'Unsupported receipt item category';
      end if;

      insert into public.inventory_items (
        household_id, name, category, quantity, min_quantity, unit, last_bought_price, updated_at
      )
      values (
        target_household_id, trim(new_item_name), target_category, target_quantity, 1, target_unit,
        target_unit_price, now()
      )
      returning id into target_item_id;
    end if;

    insert into public.consumption_logs (
      household_id, item_id, action, quantity_delta, unit_price
    )
    values (
      target_household_id, target_item_id, 'restock', target_quantity, target_unit_price
    );
  end loop;

  insert into public.transactions (household_id, title, amount, type, category, date)
  values (
    target_household_id,
    left('Compra - ' || coalesce(nullif(trim(receipt_merchant), ''), 'mercado'), 120),
    receipt_total,
    'expense',
    'Compras',
    receipt_date
  )
  returning id into created_transaction_id;

  update public.receipt_imports
  set transaction_id = created_transaction_id
  where id = receipt_import_id;

  return created_transaction_id;
end;
$$;

revoke all on function public.import_household_receipt(uuid, uuid, text, text, date, numeric, jsonb) from public, anon;
grant execute on function public.import_household_receipt(uuid, uuid, text, text, date, numeric, jsonb) to authenticated;
