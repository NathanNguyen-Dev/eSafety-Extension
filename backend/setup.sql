-- Enable UUID extension
create extension if not exists "uuid-ossp";

-- 1. Create active_relationships table
create table public.active_relationships (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid references auth.users(id) not null,
  partner_id text not null,
  summary text,
  risk_score int default 0,
  stage text,
  updated_at timestamp with time zone default timezone('utc'::text, now()),
  unique(user_id, partner_id)
);

-- 2. Create relationship_history table
create table public.relationship_history (
  id uuid primary key default uuid_generate_v4(),
  relationship_id uuid references public.active_relationships(id) not null,
  risk_score int,
  reasoning text,
  created_at timestamp with time zone default timezone('utc'::text, now())
);

-- 3. Enable Row Level Security (RLS)
alter table public.active_relationships enable row level security;
alter table public.relationship_history enable row level security;

-- 4. Create Policies
-- Policy for active_relationships: Users can only see/edit their own data
create policy "Users can view own active relationships"
  on public.active_relationships for select
  using (auth.uid() = user_id);

create policy "Users can insert own active relationships"
  on public.active_relationships for insert
  with check (auth.uid() = user_id);

create policy "Users can update own active relationships"
  on public.active_relationships for update
  using (auth.uid() = user_id);

-- Policy for relationship_history: Users can only see history linked to their relationships
-- Note: Ideally we check via relationship_id -> user_id, but for simplicity/performance in MVP, 
-- we might rely on the application logic or add user_id to history too. 
-- For strict RLS without denormalization:
create policy "Users can view own history"
  on public.relationship_history for select
  using (
    exists (
      select 1 from public.active_relationships
      where active_relationships.id = relationship_history.relationship_id
      and active_relationships.user_id = auth.uid()
    )
  );

-- Allow insert if the relationship belongs to the user
create policy "Users can insert own history"
  on public.relationship_history for insert
  with check (
    exists (
      select 1 from public.active_relationships
      where active_relationships.id = relationship_history.relationship_id
      and active_relationships.user_id = auth.uid()
    )
  );
