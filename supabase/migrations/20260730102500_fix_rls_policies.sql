-- Fix RLS policies to allow public access for testing
-- This allows unauthenticated users to view data for testing purposes

-- Drop the restrictive policies
DROP POLICY IF EXISTS "Users can view their own projects" ON public.projects;
DROP POLICY IF EXISTS "Users can insert their own projects" ON public.projects;
DROP POLICY IF EXISTS "Users can update their own projects" ON public.projects;
DROP POLICY IF EXISTS "Users can delete their own projects" ON public.projects;

-- Allow public read access (for testing)
CREATE POLICY "Projects are publicly readable" 
ON public.projects FOR SELECT 
TO anon, authenticated 
USING (true);

-- Allow authenticated users to insert their own projects
CREATE POLICY "Users can insert their own projects" 
ON public.projects FOR INSERT 
TO authenticated 
WITH CHECK (auth.uid() = user_id);

-- Allow authenticated users to update their own projects  
CREATE POLICY "Users can update their own projects" 
ON public.projects FOR UPDATE 
TO authenticated 
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- Allow authenticated users to delete their own projects
CREATE POLICY "Users can delete their own projects" 
ON public.projects FOR DELETE 
TO authenticated 
USING (auth.uid() = user_id);

-- Drop restrictive drift events policies
DROP POLICY IF EXISTS "Users can view drift events for their projects" ON public.drift_events;
DROP POLICY IF EXISTS "Users can insert drift events for their projects" ON public.drift_events;

-- Allow public read access for drift events
CREATE POLICY "Drift events are publicly readable" 
ON public.drift_events FOR SELECT 
TO anon, authenticated 
USING (true);

-- Allow authenticated users to insert drift events for their projects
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
