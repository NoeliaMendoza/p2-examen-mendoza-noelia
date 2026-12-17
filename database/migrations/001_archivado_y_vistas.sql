ALTER TABLE public.movie ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE public.tv_show ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE public.season ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE public.movie ADD COLUMN IF NOT EXISTS preview_url text;
