-- Enable proper multi-tenant RLS policies
-- Users can only see their own data

-- Drop all existing policies
DROP POLICY IF EXISTS "Projects are publicly readable" ON public.projects;
DROP POLICY IF EXISTS "Users can insert their own projects" ON public.projects;
DROP POLICY IF EXISTS "Users can update their own projects" ON public.projects;
DROP POLICY IF EXISTS "Users can delete their own projects" ON public.projects;
DROP POLICY IF EXISTS "Drift events are publicly readable" ON public.drift_events;
DROP POLICY IF EXISTS "Users can insert drift events for their projects" ON public.drift_events;

-- Enable RLS
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drift_events ENABLE ROW LEVEL SECURITY;

-- Projects: Users can only view their own projects
CREATE POLICY "Users can view their own projects" 
ON public.projects FOR SELECT 
TO authenticated 
USING (auth.uid() = user_id);

-- Projects: Users can insert their own projects
CREATE POLICY "Users can insert their own projects" 
ON public.projects FOR INSERT 
TO authenticated 
WITH CHECK (auth.uid() = user_id);

-- Projects: Users can update their own projects
CREATE POLICY "Users can update their own projects" 
ON public.projects FOR UPDATE 
TO authenticated 
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- Projects: Users can delete their own projects
CREATE POLICY "Users can delete their own projects" 
ON public.projects FOR DELETE 
TO authenticated 
USING (auth.uid() = user_id);

-- Drift events: Users can view events for their projects
CREATE POLICY "Users can view drift events for their projects" 
ON public.drift_events FOR SELECT 
TO authenticated 
USING (
  EXISTS (
    SELECT 1 FROM public.projects 
    WHERE projects.id = drift_events.project_id 
    AND projects.user_id = auth.uid()
  )
);

-- Drift events: Users can insert events for their projects
CREATE POLICY "Users can insert drift events for their projects" 
ON public.drift_events FOR INSERT 
TO authenticated 
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.projects 
    WHERE projects.id = drift_events.project_id 
    AND projects.user_id = auth.uid()
  )
);

-- Service role can do everything (for background workers)
GRANT ALL ON public.projects TO service_role;
GRANT ALL ON public.drift_events TO service_role;
