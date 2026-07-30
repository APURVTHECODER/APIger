-- Disable RLS entirely for testing
-- This will help identify if the issue is RLS-related or API key-related

ALTER TABLE public.projects DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.drift_events DISABLE ROW LEVEL SECURITY;
