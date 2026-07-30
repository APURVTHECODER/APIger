-- Add user ownership to projects for multi-tenancy
ALTER TABLE public.projects ADD COLUMN user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

-- Update existing projects to have no owner (will be cleaned up or reassigned)
UPDATE public.projects SET user_id = NULL WHERE user_id IS NULL;

-- Add index for user queries
CREATE INDEX projects_user_id_idx ON public.projects(user_id);

-- Drop existing public policies
DROP POLICY IF EXISTS "Projects are publicly readable" ON public.projects;
DROP POLICY IF EXISTS "Drift events are publicly readable" ON public.drift_events;

-- Create secure RLS policies for multi-tenancy
CREATE POLICY "Users can view their own projects" 
ON public.projects FOR SELECT 
TO authenticated 
USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own projects" 
ON public.projects FOR INSERT 
TO authenticated 
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own projects" 
ON public.projects FOR UPDATE 
TO authenticated 
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own projects" 
ON public.projects FOR DELETE 
TO authenticated 
USING (auth.uid() = user_id);

-- Drift events inherit security from projects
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
